import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { brandString } from '@deepseek-ai/dsh-brand';
import { symbols } from '@deepseek-ai/cordis';
import { fallbackSessionTitle } from '@deepseek-ai/dsh-session-title';
import { receiptProjection, receiptProjectionKey, foldReceipts, messageReceipt } from './message-receipts.js';
import { createActivitySorter, readSlots } from './session-activity.js';
import { createSessionDiscovery } from './session-discovery.js';
import {
  communicationPermissions,
  trustedSource,
  unknownCommunication,
  communicationStatusSchema,
  communicationStatusText,
} from './communication-permissions.js';
import { CommunicationRemote } from './communication-remote.js';

const NAME = 'iamtheboss';
const FALLBACK_TITLE_WORDS = 5;
const FALLBACK_TITLE_BYTES = 40;
const targetResumes = new WeakMap();

export const receiptProperties = {
  messageId: { type: 'string' },
  messageStatus: {
    type: 'string',
    enum: ['queued', 'delivered', 'turnCompleted', 'discarded', 'cancelled', 'blocked', 'failed', 'interrupted', 'incomplete', 'unknown'],
  },
  turn: { type: 'number' },
  turnEndKind: { type: 'string' },
  attributionNote: { type: 'string' },
  output: { type: 'string' },
};

export function sessionReference(title, sessionId) {
  const raw = typeof title === 'object' && title !== null ? title.title : title;
  const label = typeof raw === 'string' ? raw.trim() : '';
  return label === '' ? sessionId : `${label} · ${sessionId}`;
}

export function receiptMeta(value) {
  return Object.fromEntries(
    ['sessionId', 'messageId', 'messageStatus', 'waitStatus', 'turn', 'turnEndKind', 'attributionNote']
      .filter((key) => value[key] !== undefined)
      .map((key) => [key, value[key]]),
  );
}

const statusLabels = {
  queued: '已排队',
  delivered: '已交给目标',
  turnCompleted: '目标本轮结束（不等于任务成功）',
  discarded: '取消',
  cancelled: '取消',
  interrupted: '中断',
  failed: '失败',
  incomplete: '未完整结束',
  blocked: '未完整结束',
  unknown: '暂无法确认',
};

export function waitNotice(value) {
  if (value.waitStatus === 'callerCancelled') return 'Waiting cancelled by the caller; the target task was not cancelled.';
  if (value.waitStatus === 'timedOut') {
    return 'Wait timed out; the target task was not cancelled. '
      + (value.messageId === undefined ? 'Query this session overview again later.' : 'Query again with the same sessionId and messageId receipt; do not resend.');
  }
  return undefined;
}

export function receiptText(value) {
  const receipt = `Receipt: sessionId=${value.sessionId}, messageId=${value.messageId}`;
  const notice = waitNotice(value);
  return `${statusLabels[value.messageStatus] ?? '暂无法确认'}\n${receipt}`
    + (value.attributionNote ? `\n${value.attributionNote}` : '')
    + (notice ? `\n${notice}` : '')
    + (value.output === undefined ? '' : `\n${value.output}`);
}

function workspaceCatalogue(registry) {
  return registry.list().map((w) => `${w.title} (${w.path})`).join('; ');
}

export function currentAgentSelection(ctx, agent, requestedReasoningEffort) {
  const projections = ctx.get('sessionProjections');
  let inherited;
  if (projections !== undefined && agent?.session) {
    try {
      const state = projections.stateOf(agent.session, 'modelSelection');
      inherited = state?.pending ?? state?.lastUsed ?? undefined;
    } catch {}
  }
  const overrideEffort = typeof requestedReasoningEffort === 'string' && requestedReasoningEffort.trim() !== ''
    ? requestedReasoningEffort.trim()
    : undefined;
  if (inherited !== undefined) {
    return {
      provider: inherited.provider,
      model: inherited.model,
      ...(overrideEffort !== undefined
        ? { reasoningEffort: overrideEffort }
        : inherited.reasoningEffort === undefined
          ? {}
          : { reasoningEffort: inherited.reasoningEffort }),
    };
  }
  const selected = ctx.agentDefaultModel.currentSelection();
  return {
    provider: selected.provider,
    model: selected.model,
    ...(overrideEffort === undefined ? {} : { reasoningEffort: overrideEffort }),
  };
}

async function resolvePreset(ctx, agent, presets, requestedPreset) {
  if (typeof requestedPreset === 'string' && requestedPreset.trim() !== '') return requestedPreset.trim();
  const projections = ctx.get('sessionProjections');
  if (projections !== undefined && agent?.session) {
    try {
      const current = projections.stateOf(agent.session, 'agentPreset');
      if (current !== undefined) return current;
    } catch {}
  }
  if (presets === undefined) return undefined;
  try {
    return (await presets.resolve(undefined)).id;
  } catch {
    return undefined;
  }
}

export async function requireApproval(ctx, exec, reason) {
  const cancelled = () => {
    if (exec.signal?.aborted) throw new Error(`the tool was cancelled, so ${reason} was not done`);
  };
  cancelled();
  const approval = ctx.get('approval');
  const sandboxPolicy = ctx.get('sandboxPolicy');
  if (typeof approval?.overrideOf !== 'function' || typeof approval?.request !== 'function' || typeof sandboxPolicy?.resolve !== 'function') {
    throw new Error(`this DSH cannot establish permission, so ${reason} was not done`);
  }
  const session = exec.agent.session;
  const mode = sandboxPolicy.resolve({ session })?.mode;
  const policy = approval.overrideOf(session) ?? approval.config?.policy ?? 'ask';
  if (!['read-only', 'workspace-write', 'danger-full-access'].includes(mode) || !['ask', 'never'].includes(policy)) {
    throw new Error(`this DSH cannot establish permission, so ${reason} was not done`);
  }
  cancelled();
  if (mode === 'danger-full-access' && policy === 'never') return;
  const outcome = await approval.request({
    agent: exec.agent,
    toolName: exec.name,
    callId: exec.callId,
    reason,
    signal: exec.signal,
  });
  cancelled();
  if (outcome === 'allowed-once') return;
  throw new Error(
    outcome === 'rejected'
      ? `the person declined: ${reason} was not done`
      : `no answer to the approval request, so ${reason} was not done (${outcome})`,
  );
}

function waitBudgetMs(requested) {
  const DEFAULT_MS = 60_000;
  const MAX_MS = 300_000;
  if (typeof requested !== 'number' || !Number.isFinite(requested) || requested <= 0) return DEFAULT_MS;
  return Math.max(1, Math.min(Math.trunc(requested), MAX_MS));
}

async function observeWait(requested, callerSignal, observe) {
  const startedAt = Date.now();
  const controller = new AbortController();
  const cleanups = new Set();
  const stopped = Promise.withResolvers();
  let status;
  const stop = (reason) => {
    if (status !== undefined) return;
    status = reason;
    stopped.resolve({ waitStatus: reason, completed: false });
    controller.abort();
  };
  const onAbort = () => stop('callerCancelled');
  let timer;
  try {
    callerSignal?.addEventListener('abort', onAbort, { once: true });
    if (callerSignal?.aborted) onAbort();
    else timer = setTimeout(() => stop('timedOut'), waitBudgetMs(requested));
    const result = await Promise.race([
      stopped.promise,
      (async () => {
        controller.signal.throwIfAborted();
        const value = await observe(controller.signal, (cleanup) => cleanups.add(cleanup));
        controller.signal.throwIfAborted();
        return { waitStatus: 'completed', completed: true, ...value };
      })(),
    ]);
    return { ...result, elapsedMs: Date.now() - startedAt };
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener('abort', onAbort);
    await Promise.allSettled([...cleanups].map((cleanup) => cleanup()));
  }
}

async function readSessionLog(ctx, sessionId, signal, onCleanup = () => {}) {
  signal?.throwIfAborted();
  const live = ctx.agents.get(sessionId);
  const own = typeof live?.session?.snapshotEvents === 'function' ? live.session.snapshotEvents() : undefined;
  let log = own === undefined ? undefined : { events: own, inheritedEventCount: live.session.inheritedEventCount ?? 0, session: live.session };
  if (log === undefined) {
    const persistence = ctx.get('sessionPersistence');
    if (persistence !== undefined) {
      const reader = await persistence.open(sessionId, 'read', { signal });
      let closing;
      const close = () => (closing ??= Promise.resolve().then(() => reader.close()));
      onCleanup(close);
      try {
        signal?.throwIfAborted();
        log = { ...await reader.read(undefined, undefined, { signal }), inheritedEventCount: reader.inheritedEventCount ?? 0 };
      } finally {
        await close();
      }
    } else {
      const query = ctx.get('sessionQuery');
      if (query === undefined) throw new Error(`this DSH cannot read session ${JSON.stringify(sessionId)}`);
      log = await query.readSession(sessionId);
    }
    signal?.throwIfAborted();
  }
  return log;
}

async function readFinalAnswer(ctx, sessionId, signal, onCleanup) {
  const { events } = await readSessionLog(ctx, sessionId, signal, onCleanup);
  const texts = (content) => (content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  let answer;
  const accumulated = [];
  for (const event of events) {
    if (event.type !== 'assistant/message') continue;
    const text = texts(event.data.message?.content);
    if (text.trim() !== '') answer = text;
    else accumulated.push(text);
  }
  const found = answer ?? (accumulated.length === 0 ? undefined : accumulated.join(''));
  return found === undefined || found.trim() === '' ? undefined : found;
}

export function sessionState(ctx, sessionId) {
  const live = ctx.agents.get(sessionId);
  if (live !== undefined && live.status === 'running') return 'running';
  try {
    const archived = ctx.workspaceRegistry.list().some((w) => w.archivedSessionIds?.some((id) => String(id) === sessionId));
    return archived ? 'archived' : 'idle';
  } catch {
    return 'idle';
  }
}

function deliveredReceipt(agent, messageId) {
  if (agent.status === 'idle') return { messageStatus: 'delivered', completed: false };
  const projection = agent.ctx?.get?.('sessionProjections')?.stateOf?.(agent.session, receiptProjectionKey);
  const record = projection?.messages?.[messageId];
  return {
    messageStatus: record?.state === 'delivered' || record?.state === 'discarded' ? record.state : 'queued',
    completed: false,
    ...(record?.turn == null ? {} : { turn: record.turn }),
  };
}

export async function observeReceipt(ctx, sessionId, messageId, timeoutMs, callerSignal) {
  return await observeWait(timeoutMs, callerSignal, async (signal, onCleanup) => {
    const readOnce = async () => {
      const { events, inheritedEventCount, session } = await readSessionLog(ctx, sessionId, signal, onCleanup);
      const projection = session?.ctx?.get?.('sessionProjections')?.stateOf?.(session, receiptProjectionKey)
        ?? ctx.get('sessionProjections')?.stateOf?.(session, receiptProjectionKey);
      const state = projection ?? foldReceipts(events, inheritedEventCount);
      return messageReceipt(state, messageId, events);
    };
    while (true) {
      signal.throwIfAborted();
      const receipt = await readOnce();
      if (receipt.turnEndKind !== undefined || receipt.messageStatus === 'discarded') return receipt;
      await delay(250, undefined, { signal });
    }
  });
}

function checkSendTarget(sessionId, header, callerAgent) {
  if (sessionId === String(callerAgent.id) || sessionId === String(callerAgent.session?.header.id)) {
    throw new Error('cannot send to its own session: use the current conversation instead');
  }
  if ((header.delegationDepth ?? 0) > 0) {
    throw new Error(`cannot send to ${JSON.stringify(sessionId)}: that is a subagent session, not a regular one. Use send_message for it.`);
  }
  if (typeof header.cwd !== 'string' || header.cwd.trim() === '') {
    throw new Error(`cannot open ${JSON.stringify(sessionId)}: this saved session does not record a working directory.`);
  }
}

async function inspectSendTarget(ctx, sessionId, exec) {
  exec.signal?.throwIfAborted();
  if (sessionId === String(exec.agent.id) || sessionId === String(exec.agent.session?.header.id)) {
    throw new Error('cannot send to its own session: use the current conversation instead');
  }
  const live = ctx.agents.get(sessionId);
  if (live !== undefined) {
    checkSendTarget(sessionId, live.session.header, exec.agent);
    return { agent: live, header: live.session.header };
  }
  const query = ctx.get('sessionQuery');
  if (query === undefined) throw new Error(`cannot open ${JSON.stringify(sessionId)}: this DSH does not offer session lookup`);
  let record;
  try {
    record = (await query.listSessions(exec.signal)).find((entry) => String(entry.header.id) === sessionId);
  } catch (error) {
    throw new Error(`cannot read ${JSON.stringify(sessionId)}: ${error instanceof Error ? error.message : String(error)}`);
  }
  exec.signal?.throwIfAborted();
  if (record === undefined) throw new Error(`cannot find session ${JSON.stringify(sessionId)}: no open or saved session has that id`);
  checkSendTarget(sessionId, record.header, exec.agent);
  return { header: record.header };
}

/**
 * Resolve or resume target session.
 * CRITICAL FIX over @ryuu-64/dsh-session-tools: when resuming a Ticket-tracked session,
 * preserve the target Ticket's { provider, model, reasoningEffort } instead of overwriting with caller's model.
 */
async function resolveTargetAgent(ctx, ticketStore, sessionId, exec) {
  const agents = ctx.agents;
  const serviceIdentity = agents[symbols.original] ?? agents;
  let pending = targetResumes.get(serviceIdentity);
  if (pending === undefined) targetResumes.set(serviceIdentity, pending = new Map());
  const previous = pending.get(sessionId);

  const operation = (async () => {
    if (previous !== undefined) await previous.catch(() => {});
    const inspected = await inspectSendTarget(ctx, sessionId, exec);
    exec.signal?.throwIfAborted();
    const live = agents.get(sessionId);
    if (live !== undefined) {
      checkSendTarget(sessionId, live.session.header, exec.agent);
      return live;
    }
    const agentPresets = ctx.get('agentPresets');
    const presetId = inspected.header.agentPreset;
    const setup = agentPresets === undefined || presetId === undefined
      ? undefined
      : async (agentCtx) => {
        await agentPresets.mount(agentCtx, presetId);
      };

    const ticket = ticketStore?.getSync?.(sessionId);
    const resumeOptions = ticket
      ? {
        provider: ticket.provider,
        model: ticket.model,
        ...(ticket.reasoningEffort ? { reasoningEffort: ticket.reasoningEffort } : {}),
      }
      : currentAgentSelection(ctx, exec.agent);

    const resumed = await agents.resume({
      resumeSessionId: sessionId,
      agentOptions: resumeOptions,
      signal: exec.signal,
      ...(setup === undefined ? {} : { setup }),
    });
    return resumed.agent;
  })();

  pending.set(sessionId, operation);
  const release = () => {
    if (pending.get(sessionId) === operation) pending.delete(sessionId);
  };
  void operation.then(release, release);

  if (previous !== undefined && exec.signal !== undefined) {
    const cancelled = Promise.withResolvers();
    const onAbort = () => cancelled.reject(exec.signal.reason);
    try {
      exec.signal.addEventListener('abort', onAbort, { once: true });
      if (exec.signal.aborted) onAbort();
      await Promise.race([previous.catch(() => {}), cancelled.promise]);
    } finally {
      exec.signal.removeEventListener('abort', onAbort);
    }
  }
  return await operation;
}

/**
 * Shared primitive to create a session with explicit agentOptions + preset + workspace + first prompt.
 */
export async function createManagedSession(ctx, exec, params) {
  const {
    prompt,
    workspacePath,
    title,
    presetId,
    agentOptions,
    wait,
    timeoutMs,
    autoApprove = false,
    autoEnableCommunication = false,
    onCreatedSession,
    onCreateFailed,
  } = params;

  const permissions = communicationPermissions(ctx);
  const sourceId = trustedSource(exec);
  if (autoEnableCommunication) {
    await permissions.ensureEnabled(sourceId);
  }
  await permissions.check(sourceId);

  const trimmedPrompt = String(prompt || '').trim();
  if (!trimmedPrompt) throw new Error('session prompt cannot be empty');

  let workspace;
  let cwd;
  if (workspacePath !== undefined && String(workspacePath).trim() !== '') {
    const requested = String(workspacePath).trim();
    if (!isAbsolute(requested)) throw new Error(`workspacePath must be absolute, got ${JSON.stringify(workspacePath)}`);
    workspace = await ctx.workspaceRegistry.resolveByPath(requested);
    if (workspace === undefined) {
      throw new Error(`no workspace at ${JSON.stringify(requested)}. Existing workspaces: ${workspaceCatalogue(ctx.workspaceRegistry)}`);
    }
    cwd = workspace.path;
  } else {
    cwd = exec.agent.session.header.cwd;
    if (cwd === undefined) throw new Error('current session has no working directory');
    workspace = await ctx.workspaceRegistry.resolveByPath(cwd);
    if (workspace !== undefined) {
      cwd = workspace.path;
    }
  }

  const where = workspace === undefined ? 'ungrouped' : `in workspace ${JSON.stringify(workspace.path)}`;
  await permissions.check(sourceId);
  if (autoApprove !== true) {
    await requireApproval(ctx, exec, `create a new session ${where}, starting with: ${trimmedPrompt.slice(0, 120)}`);
    await permissions.check(sourceId);
  }

  const agentPresets = ctx.get('agentPresets');
  exec.signal?.throwIfAborted();
  const sessionId = brandString(`session-${randomUUID()}`);

  if (autoEnableCommunication) {
    await permissions.ensureEnabled(String(sessionId));
  }

  if (typeof onCreatedSession === 'function') {
    await onCreatedSession({ sessionId: String(sessionId), cwd, presetId, agentOptions });
  }

  let handle;
  let attached = false;
  let sent;
  try {
    handle = await ctx.agents.create({
      signal: exec.signal,
      sessionId,
      agentOptions,
      meta: {
        cwd,
        parentSession: String(exec.agent.session.header.id),
        ...(presetId === undefined ? {} : { agentPreset: presetId }),
      },
      ...(agentPresets === undefined || presetId === undefined
        ? {}
        : {
          setup: async (agentCtx) => {
            await agentPresets.mount(agentCtx, presetId);
          },
        }),
    });
    exec.signal?.throwIfAborted();
    if (workspace !== undefined) {
      await workspace.attachSession(sessionId);
      attached = true;
    }
    exec.signal?.throwIfAborted();
    const resolvedTitle = title?.trim() || fallbackSessionTitle(trimmedPrompt, FALLBACK_TITLE_WORDS, FALLBACK_TITLE_BYTES);
    ctx.sessionTitle.rename(handle.agent.session, resolvedTitle);
    exec.signal?.throwIfAborted();
    sent = createUserMessage({
      content: [{ type: 'text', text: trimmedPrompt }],
      source: { kind: NAME, form: 'relay' },
    });
    await permissions.admit(sourceId, String(sessionId), exec, () => handle.agent.followup(sent));
  } catch (error) {
    if (attached) try { await workspace.detachSession(sessionId); } catch {}
    if (handle !== undefined) try { await handle.dispose(); } catch {}
    if (typeof onCreateFailed === 'function') {
      try { await onCreateFailed(String(sessionId), error); } catch {}
    }
    throw error;
  }

  const waited = wait === true ? await observeReceipt(ctx, String(sessionId), sent.id, timeoutMs, exec.signal) : undefined;
  let currentTitle;
  try {
    currentTitle = ctx.sessionTitle.get(handle.agent.session)?.title;
  } catch {}

  return {
    sessionId: String(sessionId),
    messageId: sent.id,
    ...(waited === undefined ? deliveredReceipt(handle.agent, sent.id) : { waited: true, ...waited }),
    grouped: workspace !== undefined,
    cwd,
    ...(currentTitle === undefined || currentTitle === '' ? {} : { title: String(currentTitle) }),
    ...(workspace === undefined ? {} : { workspaceId: String(workspace.id), workspacePath: workspace.path }),
  };
}

export async function sendToManagedSession(ctx, ticketStore, exec, {
  sessionId,
  message,
  wait,
  timeoutMs,
  autoApprove = false,
  autoEnableCommunication = false,
}) {
  const permissions = communicationPermissions(ctx);
  const sourceId = trustedSource(exec);
  const requested = String(sessionId || '').trim();
  if (!requested) throw new Error('sessionId is required');
  const trimmed = String(message || '').trim();
  if (!trimmed) throw new Error('message is required');

  if (autoEnableCommunication) {
    await permissions.ensurePairEnabled(sourceId, requested);
  }
  await permissions.check(sourceId, requested);
  await inspectSendTarget(ctx, requested, exec);
  await permissions.check(sourceId, requested);
  if (autoApprove !== true) {
    await requireApproval(ctx, exec, `send a message into session ${JSON.stringify(requested)}: ${trimmed.slice(0, 120)}`);
    await permissions.check(sourceId, requested);
  }

  const target = await resolveTargetAgent(ctx, ticketStore, requested, exec);
  exec.signal?.throwIfAborted();
  const targetId = String(target.id);
  if (targetId !== requested) throw new Error('resolved a different target session; no message was sent');
  checkSendTarget(targetId, target.session.header, exec.agent);

  const sent = createUserMessage({
    content: [{ type: 'text', text: trimmed }],
    source: { kind: NAME, form: 'relay' },
  });
  await permissions.admit(sourceId, targetId, exec, () => target.steer(sent));
  if (wait !== true) {
    return {
      sessionId: targetId,
      messageId: sent.id,
      ...deliveredReceipt(target, sent.id),
      cwd: String(target.session.header.cwd ?? ''),
    };
  }
  const result = await observeReceipt(ctx, targetId, sent.id, timeoutMs, exec.signal);
  return {
    sessionId: targetId,
    messageId: sent.id,
    cwd: String(target.session.header.cwd ?? ''),
    waited: true,
    ...result,
  };
}

export function registerSessionCore(ctx, ticketStore) {
  const permissions = communicationPermissions(ctx);
  const ORCH_PRESETS = new Set(['orch-planner', 'orch-manager', 'orch-leader', 'orch-worker']);
  const ensureOrchestrationComms = async (sessionId, presetId) => {
    if (!sessionId) return;
    if (!ORCH_PRESETS.has(presetId) && !ticketStore?.getSync?.(sessionId)) return;
    try {
      await permissions.ensureEnabled(sessionId);
    } catch (err) {
      ctx.logger?.warn?.(`[iamtheboss] failed to auto-enable communication for ${sessionId}: ${String(err)}`);
    }
  };
  ctx.on('agent/created', async ({ agent }) => {
    if ((agent?.session?.header?.delegationDepth ?? 0) > 0 || agent?.session?.header?.origin === 'subagent') return;
    const sid = String(agent?.id || agent?.session?.header?.id || '');
    const preset = agent?.session?.header?.agentPreset ?? ctx.get('agentPresets')?.presetForSession?.(agent.session);
    await ensureOrchestrationComms(sid, preset);
  });
  ctx.on('session/event', (session, event) => {
    const ev = event || session;
    if (ev?.type !== 'agent-preset/selected') return;
    const sid = String(session?.id || ev?.sessionId || '');
    void ensureOrchestrationComms(sid, ev?.data?.agentPreset);
  });
  ctx.inject(['typert', 'connection'], (scope) => {
    scope.plugin(CommunicationRemote);
  });
  const inSlot = readSlots();
  const sortByActivity = createActivitySorter(ctx, inSlot);
  const listSessions = createSessionDiscovery(ctx, sortByActivity, inSlot, sessionState);

  if (typeof ctx.inject === 'function') {
    ctx.inject(['sessionProjections'], (scope) => {
      scope.sessionProjections.register(receiptProjection);
    });
  }

  ctx.tools.register(defineTool({
    name: 'session_communication_status',
    description: 'Read whether this session send switch and a visible target receive switch currently allow communication.',
    parameters: { sessionId: { type: 'string', required: true, description: 'Target ordinary session ID.' } },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          sessionId: { type: 'string', required: true },
          communication: { ...communicationStatusSchema, required: true },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: `${communicationStatusText(value.communication)}。仅为当前开关状态，不代表已投递，也不替代审批和其他发送限制；发送时仍会重检。`,
      }],
    },
    async execute(args, exec) {
      const requested = args.sessionId.trim();
      let communication = unknownCommunication();
      try {
        const sourceId = trustedSource(exec);
        if (!requested || requested.length > 1024) return { sessionId: requested, communication };
        const query = ctx.get('sessionQuery');
        if (!query) return { sessionId: requested, communication };
        const record = (await query.listSessions(exec.signal)).find((row) =>
          String(row.header.id) === requested && (row.header.delegationDepth ?? 0) <= 0 && row.header.origin !== 'subagent');
        exec.signal?.throwIfAborted();
        if (!record) return { sessionId: requested, communication };
        [communication] = await permissions.statuses(sourceId, [requested]);
      } catch {
        exec.signal?.throwIfAborted();
      }
      return { sessionId: requested, communication };
    },
  }));

  ctx.tools.register(defineTool({
    name: 'session_create',
    description: 'Start a new chat session visible in the sidebar. (For four-tier orchestration roles, prefer handoff_execution_manager / spawn_group_leader / spawn_worker.)',
    parameters: {
      prompt: { type: 'string', required: true, description: 'Self-contained initial prompt.' },
      workspacePath: { type: 'string', description: 'Absolute path of an existing workspace.' },
      title: { type: 'string', description: 'Optional fixed sidebar title.' },
      wait: { type: 'boolean', description: 'Wait for first turn completion.' },
      timeoutMs: { type: 'number', description: 'Wait timeout in ms (default 60000, max 300000).' },
      preset: { type: 'string', description: 'Optional agent preset id.' },
      reasoningEffort: { type: 'string', description: 'Optional reasoning effort override.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          sessionId: { type: 'string', required: true },
          grouped: { type: 'boolean', required: true },
          cwd: { type: 'string', required: true },
          workspaceId: { type: 'string' },
          workspacePath: { type: 'string' },
          title: { type: 'string' },
          waited: { type: 'boolean' },
          completed: { type: 'boolean' },
          waitStatus: { type: 'string', enum: ['completed', 'timedOut', 'callerCancelled'] },
          elapsedMs: { type: 'number' },
          ...receiptProperties,
        },
      },
      presentationMeta: (_args, value) => ({
        sessionId: value.sessionId,
        ...receiptMeta(value),
        ...(typeof value.title === 'string' ? { title: value.title } : {}),
      }),
      render: (_args, value) => [{
        type: 'text',
        text: (value.grouped === true
          ? `Created session: ${sessionReference(value.title, value.sessionId)} in workspace ${value.workspacePath}`
          : `Created session: ${sessionReference(value.title, value.sessionId)} (ungrouped)`) + `\n${receiptText(value)}`,
      }],
    },
    async execute(args, exec) {
      if (exec.agent === undefined) throw new Error('session_create must run inside a session');
      const agentOptions = currentAgentSelection(ctx, exec.agent, args.reasoningEffort);
      const agentPresets = ctx.get('agentPresets');
      const presetId = await resolvePreset(ctx, exec.agent, agentPresets, args.preset);
      return await createManagedSession(ctx, exec, {
        prompt: args.prompt,
        workspacePath: args.workspacePath,
        title: args.title,
        presetId,
        agentOptions,
        wait: args.wait,
        timeoutMs: args.timeoutMs,
      });
    },
  }));

  ctx.tools.register(defineTool({
    name: 'session_send',
    description: 'Send a message to an existing ordinary chat session and preserve its Ticket model configuration if dormant.',
    parameters: {
      sessionId: { type: 'string', required: true, description: 'Target session ID.' },
      message: { type: 'string', required: true, description: 'Self-contained message text.' },
      wait: { type: 'boolean', description: 'Wait for turn completion.' },
      timeoutMs: { type: 'number', description: 'Wait timeout in ms (default 60000, max 300000).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          sessionId: { type: 'string', required: true },
          cwd: { type: 'string', required: true },
          waited: { type: 'boolean' },
          completed: { type: 'boolean' },
          waitStatus: { type: 'string', enum: ['completed', 'timedOut', 'callerCancelled'] },
          elapsedMs: { type: 'number' },
          ...receiptProperties,
        },
      },
      presentationMeta: (_args, value) => receiptMeta(value),
      render: (_args, value) => [{ type: 'text', text: receiptText(value) }],
    },
    async execute(args, exec) {
      if (exec.agent === undefined) throw new Error('session_send must run inside a session');
      return await sendToManagedSession(ctx, ticketStore, exec, args);
    },
  }));

  ctx.tools.register(defineTool({
    name: 'list_sessions',
    description: 'List visible ordinary sessions ordered by recent conversation activity.',
    parameters: {
      titleQuery: { type: 'string', description: 'Case-insensitive title substring.' },
      workspaceId: { type: 'string', description: 'Existing workspace ID.' },
      workspacePath: { type: 'string', description: 'Absolute path of an existing workspace.' },
      cursor: { type: 'string', description: 'Pagination cursor.' },
      limit: { type: 'number', description: 'Page size (default 20, max 100).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          sessions: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                sessionId: { type: 'string', required: true },
                title: { type: 'string' },
                cwd: { type: 'string' },
                state: { type: 'string', required: true, enum: ['running', 'idle', 'archived'] },
                current: { type: 'boolean' },
                subagent: { type: 'boolean' },
                communication: { ...communicationStatusSchema, required: true },
              },
            },
          },
          matchedTotal: { type: 'number', required: true },
          nextCursor: { type: 'string' },
          resultSetCreatedAt: { type: 'number' },
          resultSetExpiresAt: { type: 'number' },
          paginationUnavailable: { type: 'string' },
          workspaceId: { type: 'string' },
          workspacePath: { type: 'string' },
          total: { type: 'number', required: true },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: value.sessions.length === 0
          ? 'No matching sessions.'
          : [
            value.sessions.map((entry) => [
              sessionReference(entry.title, entry.sessionId),
              entry.current === true ? '(this session)' : undefined,
              entry.subagent === true ? '(subagent)' : undefined,
              entry.state === 'running' ? '(working now)' : undefined,
              entry.state === 'archived' ? '(put away)' : undefined,
              entry.cwd,
              communicationStatusText(entry.communication),
            ].filter((part) => part !== undefined).join('  ·  ')).join('\n'),
            '通信状态仅为当前开关快照，不替代审批或其他发送限制；发送时仍重检。',
            value.nextCursor ? `More matching sessions: use nextCursor ${value.nextCursor}.` : undefined,
          ].filter((part) => part !== undefined).join('\n'),
      }],
    },
    execute: listSessions,
  }));

  ctx.tools.register(defineTool({
    name: 'session_wait',
    description: 'Wait for a delivery receipt using sessionId and messageId (read-only).',
    parameters: {
      sessionId: { type: 'string', required: true, description: 'Target session ID.' },
      messageId: { type: 'string', description: 'Message ID from session_send / session_create / spawn_*.' },
      timeoutMs: { type: 'number', description: 'Wait timeout in ms (default 60000, max 300000).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          sessionId: { type: 'string', required: true },
          running: { type: 'boolean', required: true },
          completed: { type: 'boolean', required: true },
          waitStatus: { type: 'string', enum: ['completed', 'timedOut', 'callerCancelled'] },
          elapsedMs: { type: 'number' },
          scope: { type: 'string', enum: ['message', 'sessionOverview'] },
          ...receiptProperties,
        },
      },
      presentationMeta: (_args, value) => ({ ...receiptMeta(value), scope: value.scope }),
      render: (_args, value) => [{
        type: 'text',
        text: value.scope === 'message'
          ? receiptText(value)
          : `Session overview for ${value.sessionId} (not a message result): `
            + (waitNotice(value) ?? (value.running ? 'running' : 'idle'))
            + (value.output === undefined ? '' : `\nLatest session answer:\n${value.output}`),
      }],
    },
    async execute(args, exec) {
      const requested = args.sessionId.trim();
      if (!requested) throw new Error('session_wait needs a session id');
      if (exec.agent !== undefined && requested === String(exec.agent.id)) {
        throw new Error('session_wait cannot wait on its own session');
      }
      const target = ctx.agents.get(requested);
      if (args.messageId !== undefined) {
        const messageId = args.messageId.trim();
        if (!messageId) throw new Error('session_wait needs a non-empty messageId');
        const result = await observeReceipt(ctx, requested, messageId, args.timeoutMs, exec.signal);
        return {
          sessionId: requested,
          messageId,
          scope: 'message',
          running: ctx.agents.get(requested)?.status === 'running',
          ...result,
        };
      }
      const result = await observeWait(args.timeoutMs, exec.signal, async (signal, onCleanup) => {
        if (target === undefined) {
          const query = ctx.get('sessionQuery');
          if (query === undefined) throw new Error(`session_wait cannot check ${JSON.stringify(requested)}`);
          const known = (await query.listSessions(signal)).some((entry) => String(entry.header.id) === requested);
          signal.throwIfAborted();
          if (!known) throw new Error(`session_wait cannot find session ${JSON.stringify(requested)}`);
        } else {
          await target.whenIdle();
        }
        signal.throwIfAborted();
        const answer = await readFinalAnswer(ctx, requested, signal, onCleanup);
        return answer === undefined ? {} : { output: answer };
      });
      return {
        sessionId: requested,
        scope: 'sessionOverview',
        running: target?.status === 'running',
        ...result,
      };
    },
  }));
}
