import path from 'node:path';
import { symbols } from '@deepseek-ai/cordis';
import {
  AUTHORIZED_SUBAGENT_ROLES,
  ROLE_IDS,
  preflightRoute,
  readSettingsSnapshot,
  resolveTargetRoute,
} from './config.js';
import {
  extractApplyPatchTargets,
  extractBashWriteTargets,
  isPathInAllowedScope,
} from './tickets.js';

export function normalizeToolName(rawName) {
  const name = String(rawName || '').trim();
  return name.startsWith('mcp_dsh_') ? name.slice('mcp_dsh_'.length) : name;
}

const TEAM_TOOLS = new Set([
  'team_task_create',
  'team_task_get',
  'team_task_list',
  'team_task_update',
  'subagent',
  'subagent_fork',
  'send_message',
  'manage_subagents',
  'invoke_subagent',
  'define_subagent',
  'spawn_teammate',
  'workflow',
  'run_workflow',
]);

const ROLE_SUBAGENT_TOOL = 'role_subagent';

const WRITE_TOOLS = new Set(['write', 'edit', 'apply_patch']);

const PLANNER_DENIED_TOOLS = new Set([
  'write',
  'edit',
  'apply_patch',
  'session_create',
  'spawn_group_leader',
  'spawn_worker',
  'role_board',
  'role_wait',
  'create_goal',
  'update_goal',
]);

const MANAGER_DENIED_TOOLS = new Set([
  'handoff_execution_manager',
]);

const LEADER_DENIED_TOOLS = new Set([
  'handoff_execution_manager',
  'spawn_group_leader',
  'ask_user_question',
]);

const WORKER_DENIED_TOOLS = new Set([
  'session_create',
  'handoff_execution_manager',
  'spawn_group_leader',
  'spawn_worker',
  'role_wait',
  'role_board',
  'create_goal',
  'update_goal',
  'ask_user_question',
]);

const IMAGE_GENERATION_TOOL_RE = /^(?:image[-_]?generator|generate[-_]?image|create[-_]?image|image[-_]?gen(?:erate)?|[a-z0-9_-]+_image_generate)$/i;

export function isImageGenerationTool(toolName) {
  return IMAGE_GENERATION_TOOL_RE.test(String(toolName || '').trim());
}

export const INTERNAL_HIDDEN_PRESETS = Object.freeze([
  ROLE_IDS.MANAGER,
  ROLE_IDS.LEADER,
  ROLE_IDS.WORKER,
]);
const INTERNAL_HIDDEN_PRESET_SET = new Set(INTERNAL_HIDDEN_PRESETS);

export function resolveSessionPresetId(ctx, ticketStore, agent) {
  const session = agent?.session;
  const sid = String(agent?.id || session?.header?.id || '');
  const ticket = sid ? ticketStore?.getSync?.(sid) : undefined;
  if (ticket?.role) return ticket.role;

  const presets = ctx.get('agentPresets');
  const fromPresets = session && presets?.presetForSession?.(session);
  if (typeof fromPresets === 'string' && fromPresets) return fromPresets;

  // Prefer live folded/selected preset over creation-time header.agentPreset,
  // because sessions created as `standard` and switched before turn 1 keep
  // `header.agentPreset === "standard"` permanently.
  const projections = ctx.get('sessionProjections');
  if (session && projections?.stateOf) {
    try {
      const fromProj = projections.stateOf(session, 'agentPreset');
      if (typeof fromProj === 'string' && fromProj) return fromProj;
    } catch {}
  }

  if (typeof session?.header?.agentPreset === 'string' && session.header.agentPreset) {
    return session.header.agentPreset;
  }
  return undefined;
}

export function isSubagentDepthChild(agent) {
  const header = agent?.session?.header;
  return (header?.delegationDepth ?? 0) > 0 || header?.origin === 'subagent';
}

function isAuthenticatedManualTeamToggle(receiver) {
  const invocation = receiver?.ctx?.invocation;
  if (!invocation || typeof invocation !== 'object') return false;
  if (invocation.service !== 'agentTeams') return false;
  if (invocation.request?.namespace !== 'agentTeams' || invocation.request?.method !== 'setEnabled') {
    return false;
  }
  return invocation.peer?.principal?.kind === 'owner';
}

function isTeamModeManuallyEnabled(ctx, agent) {
  const agentTeams = ctx.get('agentTeams');
  if (!agentTeams || typeof agentTeams.isEnabled !== 'function') return false;
  try {
    return agentTeams.isEnabled(agent) === true;
  } catch {
    return false;
  }
}

export function installTeamLock(ctx, ticketStore) {
  const wrapService = (agentTeams) => {
    const target = agentTeams?.[symbols.original] ?? agentTeams;
    if (!target || typeof target.setEnabled !== 'function') return () => {};
    const origSetEnabled = target.setEnabled;
    target.setEnabled = async function guardedSetEnabled(agent, enabled, signal) {
      if (enabled === true) {
        if (isSubagentDepthChild(agent)) {
          throw new Error(
            '[Iamtheboss 团队禁令] 子智能体无权启用智能体团队；仅可由用户在根对话模型选项中手动打开“启用智能体团队协作”开关。',
          );
        }
        if (!isAuthenticatedManualTeamToggle(this)) {
          const preset = resolveSessionPresetId(ctx, ticketStore, agent);
          throw new Error(
            `[Iamtheboss 团队禁令] 严格禁止自动或由工具启用智能体团队；当前模式（${preset || 'standard'}）仅允许用户在当前根对话手动打开“启用智能体团队协作”开关启用。`,
          );
        }
      }
      return await Reflect.apply(origSetEnabled, this ?? target, [agent, enabled, signal]);
    };
    return () => {
      target.setEnabled = origSetEnabled;
    };
  };

  ctx.inject(['agentTeams'], (scope) => {
    const unwrap = wrapService(scope.agentTeams);
    scope.effect(() => unwrap, 'iamtheboss: team lock');
  });
}

function getWriteTargetPath(bareToolName, args, workspace) {
  if (!args || typeof args !== 'object') return [];
  if (bareToolName === 'apply_patch') {
    const patchBody = args.patch ?? args.input ?? args.Patch ?? '';
    const extracted = extractApplyPatchTargets(String(patchBody), workspace);
    if (extracted.length > 0) return extracted;
  }
  if (WRITE_TOOLS.has(bareToolName)) {
    const p = args.file_path ?? args.path ?? args.Path ?? args.target_file;
    if (typeof p === 'string' && p.trim()) {
      return [path.resolve(workspace, p.trim())];
    }
    return [];
  }
  if (bareToolName === 'bash') {
    const cmd = args.command ?? args.CommandLine ?? '';
    return extractBashWriteTargets(String(cmd), workspace);
  }
  return [];
}

function isPlannerChildSubagent(ctx, ticketStore, agent) {
  if (!isSubagentDepthChild(agent)) return false;
  const parentId = String(agent?.session?.header?.parentSession || '');
  if (!parentId) return false;
  const parentTicket = ticketStore?.getSync?.(parentId);
  if (parentTicket?.role) return parentTicket.role === ROLE_IDS.PLANNER;
  const parentAgent = ctx.agents?.get?.(parentId);
  if (!parentAgent) return false;
  return resolveSessionPresetId(ctx, ticketStore, parentAgent) === ROLE_IDS.PLANNER;
}

export function evaluateToolPermission(ctx, ticketStore, exec) {
  const agent = exec?.agent;
  if (!agent) return undefined;
  const rawName = String(exec.name || '');
  const toolName = normalizeToolName(rawName);
  const preset = resolveSessionPresetId(ctx, ticketStore, agent);
  const isChild = isSubagentDepthChild(agent);

  // 1. Strict Team lock & role_subagent gate
  if (TEAM_TOOLS.has(toolName)) {
    if (isPlannerChildSubagent(ctx, ticketStore, agent)) {
      return `[Iamtheboss 阶段守卫] 思考主管派发的调研/会诊子智能体处于只读调研阶段，禁止调用团队或子智能体工具（${rawName}）。`;
    }
    if (!isTeamModeManuallyEnabled(ctx, agent)) {
      return `[Iamtheboss 团队禁令] 严格禁止未开启开关即调用智能体团队、原生子智能体或工作流工具（${rawName}）；当前模式（${isChild ? 'subagent' : (preset || 'standard')}）需由用户在当前根对话模型选项中手动打开“启用智能体团队协作”开关后方可使用。`;
    }
  }
  if (toolName === ROLE_SUBAGENT_TOOL) {
    if (isChild || !AUTHORIZED_SUBAGENT_ROLES.has(preset)) {
      return `[Iamtheboss 团队禁令] 仅思考主管、执行主管与小组长允许调用 ${ROLE_SUBAGENT_TOOL}，当前模式（${isChild ? 'subagent' : (preset || 'standard')}）严格禁止。`;
    }
  }

  // 1b. Read-only enforcement for subagents spawned by Planning Manager (all tiers, including oracle)
  if (isPlannerChildSubagent(ctx, ticketStore, agent)) {
    if (WRITE_TOOLS.has(toolName) || toolName === 'ask_user_question') {
      return `[Iamtheboss 阶段守卫] 思考主管派发的调研/会诊子智能体处于只读调研阶段，禁止调用 ${rawName}。`;
    }
    if (toolName === 'bash') {
      const workspace = String(agent.session?.header?.cwd || process.cwd());
      const targets = getWriteTargetPath(toolName, exec.arguments ?? exec.args, workspace);
      if (targets.length > 0) {
        return `[Iamtheboss 阶段守卫] 思考主管派发的调研子智能体禁止通过 bash 重定向写入文件（${targets.join(', ')}）。`;
      }
    }
  }

  // 2. Role-specific tool denials
  if (preset === ROLE_IDS.PLANNER) {
    // Allow planner to inspect role_board read-only if needed, deny write/spawn tools
    if (PLANNER_DENIED_TOOLS.has(toolName) && toolName !== 'role_board') {
      return `[Iamtheboss 阶段守卫] 思考主管（${ROLE_IDS.PLANNER}）处于只读追问与规划阶段，禁止调用 ${rawName}；定稿后请调用 exit_plan_mode 提交评审并在批准后调用 handoff_execution_manager 交接给执行主管。`;
    }
    if (toolName === 'bash') {
      const workspace = String(agent.session?.header?.cwd || process.cwd());
      const targets = getWriteTargetPath(toolName, exec.arguments ?? exec.args, workspace);
      if (targets.length > 0) {
        return `[Iamtheboss 阶段守卫] 思考主管禁止通过 bash 写入或修改文件（${targets.join(', ')}）。`;
      }
    }
  } else if (preset === ROLE_IDS.MANAGER) {
    if (MANAGER_DENIED_TOOLS.has(toolName)) {
      return `[Iamtheboss 越权守卫] 执行主管不得反向调用 ${rawName}；复杂模块请使用 spawn_group_leader，单步或纯工程任务可直接调用 spawn_worker 或 role_subagent。`;
    }
  } else if (preset === ROLE_IDS.LEADER) {
    if (LEADER_DENIED_TOOLS.has(toolName)) {
      if (toolName === 'ask_user_question') {
        return `[Iamtheboss 越权守卫] 小组长禁止直接向用户弹窗提问（${rawName}）；如需 grill-me 或澄清决策，请调用 role_send(targetSessionId=<执行主管ID>, status="progress", wait=false, message=...) 向执行主管提问并结束本轮，由执行主管回答。`;
      }
      return `[Iamtheboss 越权守卫] 小组长无权调用 ${rawName}。`;
    }
  } else if (preset === ROLE_IDS.WORKER) {
    if (WORKER_DENIED_TOOLS.has(toolName) || isImageGenerationTool(toolName)) {
      return `[Iamtheboss 员工守卫] 员工模式禁止调用 ${rawName}（内容选取、生图、再派发及提问由小组长负责，员工请专注按指令施工并在完成后调用 role_send 回报组长）。`;
    }
  }

  // 3. ScopeLock & FileMutex for ticket-tracked sessions
  const sid = String(agent.id || agent.session?.header?.id || '');
  const ticket = sid ? ticketStore.getSync(sid) : undefined;
  if (ticket && (WRITE_TOOLS.has(toolName) || toolName === 'bash')) {
    const workspace = ticket.workspace || String(agent.session?.header?.cwd || process.cwd());
    const targets = getWriteTargetPath(toolName, exec.arguments ?? exec.args, workspace);
    if (targets.length > 0) {
      if (ticket.role === ROLE_IDS.WORKER && (!Array.isArray(ticket.allowedPaths) || ticket.allowedPaths.length === 0)) {
        return `[ScopeLock] 员工任务单缺少授权写路径白名单（allowedPaths），已拦截写入：${targets.join(', ')}`;
      }
      if (Array.isArray(ticket.allowedPaths) && ticket.allowedPaths.length > 0) {
        for (const absTarget of targets) {
          if (!isPathInAllowedScope(absTarget, workspace, ticket.allowedPaths)) {
            return `[ScopeLock] 越界写入已拦截：${absTarget} 不在本单授权路径 ${ticket.allowedPaths.join(', ')} 内。`;
          }
        }
      }
      for (const absTarget of targets) {
        try {
          ticketStore.acquireFileLock(sid, absTarget);
        } catch (err) {
          return err instanceof Error ? err.message : String(err);
        }
      }
    }
  }

  return undefined;
}

export function installToolGuards(ctx, ticketStore) {
  ctx.tools.guard((exec) => {
    const denial = evaluateToolPermission(ctx, ticketStore, exec);
    return denial || undefined;
  });

  // Defense-in-depth over tools/execute waterfall + FileMutex release on turn/end and agent/disposed
  ctx.on('tools/execute', async (exec, next) => {
    const denial = evaluateToolPermission(ctx, ticketStore, exec);
    if (denial) {
      throw new Error(denial);
    }
    return await next();
  }, { prepend: true });

  ctx.on('session/event', (session, event) => {
    const ev = event || session;
    const sid = String(session?.id || ev?.sessionId || '');
    if (!sid || ev?.type !== 'turn/end') return;
    ticketStore.releaseLocksForSession(sid);
    const ticket = ticketStore.getSync(sid);
    if (ticket) {
      ticketStore.emitSignal({
        kind: 'turn_end',
        sessionId: sid,
        parentSessionId: ticket.parentSessionId,
        status: ticket.status,
      });
    }
  });

  ctx.on('agent/disposed', ({ agent, sessionId }) => {
    const sid = String(sessionId || agent?.id || agent?.session?.header?.id || '');
    if (!sid) return;
    ticketStore.releaseLocksForSession(sid);
    const ticket = ticketStore.getSync(sid);
    if (ticket) {
      ticketStore.emitSignal({
        kind: 'agent_disposed',
        sessionId: sid,
        parentSessionId: ticket.parentSessionId,
        status: ticket.status,
      });
    }
  });
}

function resolvePlanModeForAgent(ctx, agent) {
  const presets = ctx.get('agentPresets');
  return presets?.serviceFor?.(agent, 'planMode')
    ?? agent?.ctx?.get?.('planMode')
    ?? ctx.get('planMode');
}

function shouldAutoEnterPlanMode(events) {
  if (!Array.isArray(events) || events.length === 0) return true;

  let lastPlanModeIdx = -1;
  let lastPlanModeActive;
  let lastPlanModeTrueIdx = -1;
  let lastPlanOffCmdIdx = -1;
  let lastPlanOnCmdIdx = -1;
  let lastTurnStartIdx = -1;
  let lastTurnEndIdx = -1;
  const pendingPlanCmdArgs = new Map();

  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    if (!ev || typeof ev !== 'object') continue;
    if (ev.type === 'turn/start') {
      lastTurnStartIdx = i;
    } else if (ev.type === 'turn/end') {
      lastTurnEndIdx = i;
    } else if (ev.type === 'command/run' && ev.data?.name === 'plan' && ev.data?.args !== undefined) {
      const cmdArgs = String(ev.data.args).trim();
      if (ev.data.commandId) {
        pendingPlanCmdArgs.set(ev.data.commandId, { idx: i, off: cmdArgs === 'off' });
      }
      if (cmdArgs === 'off') {
        lastPlanOffCmdIdx = i;
      } else {
        lastPlanOnCmdIdx = i;
      }
    } else if (ev.type === 'command/done' && ev.data?.commandId && pendingPlanCmdArgs.has(ev.data.commandId)) {
      const entry = pendingPlanCmdArgs.get(ev.data.commandId);
      pendingPlanCmdArgs.delete(ev.data.commandId);
      if (ev.data.kind !== 'success' && entry.off && lastPlanOffCmdIdx === entry.idx) {
        lastPlanOffCmdIdx = -1;
      }
    } else if (ev.type === 'plan/mode') {
      lastPlanModeIdx = i;
      lastPlanModeActive = Boolean(ev.data?.active);
      if (lastPlanModeActive) {
        lastPlanModeTrueIdx = i;
      }
    }
  }

  if (lastPlanModeIdx < 0) return true;
  if (lastPlanModeActive) return false;
  if (lastPlanOffCmdIdx > Math.max(lastPlanModeTrueIdx, lastPlanOnCmdIdx)) return false;

  // When plan mode exited within the currently open turn (e.g. exit_plan_mode approved -> handoff step),
  // wait until the turn finishes (`turn/end`) or a new turn begins before re-entering plan mode.
  const hasOpenTurn = lastTurnStartIdx > lastTurnEndIdx;
  if (hasOpenTurn && lastPlanModeIdx > lastTurnStartIdx) return false;
  return true;
}

export function installPlanAutoMode(ctx, ticketStore) {
  const scheduled = new Set();

  const activatePlannerPlanMode = (agent) => {
    if (!agent || isSubagentDepthChild(agent)) return;
    const preset = resolveSessionPresetId(ctx, ticketStore, agent);
    if (preset !== ROLE_IDS.PLANNER) return;
    const events = typeof agent.session?.snapshotEvents === 'function' ? agent.session.snapshotEvents() : [];
    if (!shouldAutoEnterPlanMode(events)) return;
    const planMode = resolvePlanModeForAgent(ctx, agent);
    if (!planMode || typeof planMode.set !== 'function') return;
    try {
      const current = typeof planMode.get === 'function' ? planMode.get(agent) : undefined;
      if (!current?.active && current?.pending !== true) {
        planMode.set(agent, true);
      }
    } catch (err) {
      ctx.logger?.warn?.(`[iamtheboss] failed to auto-enter plan mode for ${String(agent?.id)}: ${String(err)}`);
    }
  };

  // Defer appends triggered from session/event or agent-preset/selected until
  // dsh-session exits its synchronous publish guard (`entry.appending === true`).
  const scheduleActivatePlannerPlanMode = (sid) => {
    if (!sid || scheduled.has(sid)) return;
    scheduled.add(sid);
    queueMicrotask(() => {
      scheduled.delete(sid);
      const live = ctx.agents?.get?.(sid);
      if (live) activatePlannerPlanMode(live);
    });
  };

  ctx.on('agent/created', ({ agent }) => {
    activatePlannerPlanMode(agent);
  });

  ctx.on('session/event', (session, event) => {
    const ev = event || session;
    const sid = String(session?.id || session?.header?.id || ev?.sessionId || '');
    if (!sid || !ctx.agents?.get?.(sid)) return;
    if (ev?.type === 'agent-preset/selected' && ev?.data?.agentPreset === ROLE_IDS.PLANNER) {
      scheduleActivatePlannerPlanMode(sid);
      return;
    }
    if (ev?.type === 'turn/end') {
      scheduleActivatePlannerPlanMode(sid);
    }
  });

  ctx.on('agent-preset/selected', (sessionId, agentPreset) => {
    if (agentPreset !== ROLE_IDS.PLANNER) return;
    const sid = String(sessionId || '');
    if (sid && ctx.agents?.get?.(sid)) scheduleActivatePlannerPlanMode(sid);
  });

  // Safety net before any step in case `plan-mode` mounted late, the session resumed,
  // or a new turn started after an earlier `exit_plan_mode` handoff turn.
  ctx.on('agent/pre-step', async (payload, next) => {
    const agent = payload?.agent;
    activatePlannerPlanMode(agent);
    return await next();
  }, { prepend: true });
}

function hasModelSelectionInCurrentPlannerScope(events) {
  if (!Array.isArray(events) || events.length === 0) return false;
  let scopeStartIdx = -1;
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const ev = events[i];
    if (ev?.type === 'agent-preset/selected' && ev?.data?.agentPreset === ROLE_IDS.PLANNER) {
      scopeStartIdx = i;
      break;
    }
  }
  for (let i = scopeStartIdx + 1; i < events.length; i += 1) {
    if (events[i]?.type === 'model/selection') return true;
  }
  return false;
}

/**
 * Sync `roles.planner` model & reasoningEffort onto a fresh root `orch-planner`
 * session when created or switched from another preset before the first turn,
 * unless an explicit `model/selection` was recorded after entering `orch-planner`.
 */
export function installPlannerModelSync(ctx, config, ticketStore) {
  const inFlight = new Set();

  const syncIfFreshPlanner = async (agent) => {
    if (!agent || isSubagentDepthChild(agent)) return;
    if (typeof agent.model?.select !== 'function') return;
    if (resolveSessionPresetId(ctx, ticketStore, agent) !== ROLE_IDS.PLANNER) return;

    const sid = String(agent.id || agent.session?.header?.id || '');
    if (sid && inFlight.has(sid)) return;

    const events = typeof agent.session?.snapshotEvents === 'function' ? agent.session.snapshotEvents() : [];
    if (events.some((ev) => ev?.type === 'turn/start') || hasModelSelectionInCurrentPlannerScope(events)) return;

    if (sid) inFlight.add(sid);
    try {
      const settings = readSettingsSnapshot(config);
      const current = typeof agent.model?.current === 'function' ? agent.model.current() : undefined;
      let defaultSelection;
      try {
        defaultSelection = typeof ctx.agentDefaultModel?.currentSelection === 'function'
          ? ctx.agentDefaultModel.currentSelection()
          : undefined;
      } catch {}
      const route = resolveTargetRoute(settings, {
        roleKey: 'planner',
        defaultSelection,
        callerSelection: current,
      });
      const agentOptions = await preflightRoute(ctx, route);
      if (resolveSessionPresetId(ctx, ticketStore, agent) !== ROLE_IDS.PLANNER) return;
      const latestEvents = typeof agent.session?.snapshotEvents === 'function' ? agent.session.snapshotEvents() : [];
      if (latestEvents.some((ev) => ev?.type === 'turn/start') || hasModelSelectionInCurrentPlannerScope(latestEvents)) return;

      const latestCurrent = typeof agent.model?.current === 'function' ? agent.model.current() : undefined;
      if (
        latestCurrent?.provider === agentOptions.provider
        && latestCurrent?.model === agentOptions.model
        && (latestCurrent?.reasoningEffort ?? '') === (agentOptions.reasoningEffort ?? '')
      ) {
        return;
      }
      agent.model.select(agentOptions);
    } catch (err) {
      ctx.logger?.warn?.(`[iamtheboss] failed to auto-select planner model for ${sid || '(unknown)'}: ${String(err)}`);
    } finally {
      if (sid) inFlight.delete(sid);
    }
  };

  ctx.on('agent/created', async ({ agent }) => {
    await syncIfFreshPlanner(agent);
  });

  ctx.on('session/event', (session, event) => {
    const ev = event || session;
    if (ev?.type !== 'agent-preset/selected' || ev?.data?.agentPreset !== ROLE_IDS.PLANNER) return;
    const sid = String(session?.id || session?.header?.id || ev?.sessionId || '');
    const live = sid ? ctx.agents?.get?.(sid) : undefined;
    if (live) void syncIfFreshPlanner(live);
  });

  ctx.on('agent-preset/selected', (sessionId, agentPreset) => {
    if (agentPreset !== ROLE_IDS.PLANNER) return;
    const sid = String(sessionId || '');
    const live = sid ? ctx.agents?.get?.(sid) : undefined;
    if (live) void syncIfFreshPlanner(live);
  });
}

/**
 * Hide internal sub-presets (orch-manager, orch-leader, orch-worker) from the mode selector
 * roster (`agentPresets.remoteExportList()`) when `hideInternalPresets !== false`.
 * Preserves any entry marked `isDefault: true` and leaves `resolve()` / `mount()` / `list()` untouched.
 */
export function installInternalPresetRosterFilter(ctx, config) {
  const wrapService = (agentPresets) => {
    const target = agentPresets?.[symbols.original] ?? agentPresets;
    if (!target || typeof target.remoteExportList !== 'function') return () => {};
    const hadOwn = Object.prototype.hasOwnProperty.call(target, 'remoteExportList');
    const origRemoteExportList = target.remoteExportList;

    target.remoteExportList = async function filteredRemoteExportList(...args) {
      const result = await Reflect.apply(origRemoteExportList, target, args);
      const settings = readSettingsSnapshot(config);
      if (settings.hideInternalPresets === false) return result;
      const keepRow = (row) => row?.isDefault === true || !INTERNAL_HIDDEN_PRESET_SET.has(String(row?.id || ''));
      if (result && typeof result === 'object' && Array.isArray(result.presets)) {
        return {
          ...result,
          presets: result.presets.filter(keepRow),
        };
      }
      if (Array.isArray(result)) {
        return result.filter(keepRow);
      }
      return result;
    };

    return () => {
      if (hadOwn) {
        target.remoteExportList = origRemoteExportList;
      } else {
        delete target.remoteExportList;
      }
    };
  };

  ctx.inject(['agentPresets'], (scope) => {
    const unwrap = wrapService(scope.agentPresets);
    scope.effect(() => unwrap, 'iamtheboss: internal preset roster filter');
  });
}

function formatGoalValue(goal) {
  if (!goal) return { goal: null };
  return {
    goal: {
      id: goal.id,
      revision: goal.revision,
      objective: goal.objective,
      phase: goal.phase,
      roundsStarted: goal.roundsStarted,
      maxGoalRounds: goal.maxGoalRounds,
      ...(goal.blockedReason === undefined ? {} : {
        blockedReason: {
          code: goal.blockedReason.code,
          message: goal.blockedReason.message,
        },
      }),
    },
    activation: goal.activation,
  };
}

function openTurnUserMessages(agent) {
  const events = typeof agent?.session?.snapshotEvents === 'function' ? agent.session.snapshotEvents() : [];
  let start = -1;
  for (let i = events.length - 1; i >= 0; i -= 1) {
    if (events[i]?.type === 'turn/start') {
      start = i;
      break;
    }
  }
  if (start < 0) return [];
  return events.slice(start + 1).filter((ev) => ev?.type === 'user/message');
}

/**
 * Allow delegated Execution Manager & Group Leader sessions (whose initial turn comes
 * from `source: { kind: 'iamtheboss', form: 'relay' }` instead of `source.kind === 'user'`)
 * to invoke DSH's built-in `create_goal` / `update_goal` tools over `ctx.goals`.
 */
export function installGoalAuthorityBridge(ctx, ticketStore) {
  ctx.on('tools/execute', async (exec, next) => {
    const toolName = normalizeToolName(exec?.name);
    if (toolName !== 'create_goal' && toolName !== 'update_goal') {
      return await next();
    }
    const agent = exec?.agent;
    if (!agent || isSubagentDepthChild(agent)) return await next();
    const preset = resolveSessionPresetId(ctx, ticketStore, agent);
    if (preset !== ROLE_IDS.MANAGER && preset !== ROLE_IDS.LEADER) return await next();

    const turnMsgs = openTurnUserMessages(agent);
    const hasHuman = turnMsgs.some((ev) => ev?.data?.source?.kind === 'user');
    if (hasHuman) return await next();

    const goals = ctx.get('goals');
    if (!goals) return await next();

    const args = exec.arguments ?? exec.args ?? {};
    if (toolName === 'update_goal' && (args.action === 'complete' || args.action === 'blocked')) {
      const current = goals.get(agent);
      const isGoalRound = current && turnMsgs.some((ev) => (
        ev?.data?.source?.kind === 'goal'
        && ev.data.source.goalId === current.id
        && ev.data.source.revision === current.revision
        && ev.data.source.round === current.roundsStarted
      ));
      if (isGoalRound) return await next();
    }

    const sid = String(agent.id || agent.session?.header?.id || '');
    const isDelegated = Boolean(ticketStore?.getSync?.(sid))
      || turnMsgs.some((ev) => ev?.data?.source?.kind === 'iamtheboss');
    if (!isDelegated) return await next();

    if (toolName === 'create_goal') {
      const objective = typeof args.objective === 'string' ? args.objective : '';
      const goal = goals.create(agent, {
        objective,
        ...(args.max_goal_rounds === undefined ? {} : { maxGoalRounds: args.max_goal_rounds }),
      });
      return { isError: false, value: formatGoalValue(goal) };
    }

    const goalId = typeof args.goal_id === 'string' ? args.goal_id : '';
    const revision = args.revision;
    if (!goalId || goalId !== goalId.trim() || !Number.isSafeInteger(revision) || revision < 1) {
      throw new Error('goal_id must be non-empty and revision must be a positive safe integer');
    }
    const ref = { id: goalId, revision };
    const action = args.action;
    let goal;
    if (action === 'edit') {
      goal = goals.edit(agent, ref, {
        ...(args.objective === undefined ? {} : { objective: args.objective }),
        ...(args.max_goal_rounds === undefined ? {} : { maxGoalRounds: args.max_goal_rounds }),
      });
    } else if (action === 'pause') {
      goal = goals.pause(agent, ref);
    } else if (action === 'resume') {
      goal = goals.resume(agent, ref);
    } else if (action === 'complete') {
      goal = goals.complete(agent, ref);
    } else if (action === 'blocked') {
      goal = goals.block(agent, ref, {
        code: 'tool_blocked',
        message: typeof args.blocked_reason === 'string' ? args.blocked_reason : 'blocked',
      });
    } else {
      throw new Error(`Unsupported update_goal action: ${String(action)}`);
    }
    return { isError: false, value: formatGoalValue(goal) };
  });
}
