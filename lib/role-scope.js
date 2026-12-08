import { readSettingsSnapshot } from './config.js';

export const DEFAULT_ROLE_SCOPE_GROUPS = Object.freeze({
  memory: Object.freeze([
    'mnemon_document_create',
    'mnemon_document_manage',
    'mnemon_document_search',
    'mnemon_forget',
    'mnemon_link',
    'mnemon_memory_bodies',
    'mnemon_memory_body_create',
    'mnemon_memory_body_merge',
    'mnemon_memory_body_update',
    'mnemon_recall',
    'mnemon_related',
    'mnemon_remember',
    'mnemon_runtime_memory',
    'mnemon_status',
    'mnemon_subagent_result',
    'mnemon_view_action',
    'mnemon_view_route',
  ]),
  sessions: Object.freeze([
    'list_sessions',
    'session_create',
    'session_send',
    'session_wait',
    'session_search',
    'session_event_read',
    'session_event_search',
    'session_event_trace',
    'session_trace',
    'session_communication_status',
  ]),
  schedule: Object.freeze([
    'schedule_create',
    'schedule_edit',
    'schedule_list',
    'schedule_view',
  ]),
  admin: Object.freeze([
    'list_agents',
    'send_message',
    'wait_agent',
    'cordis_inspect_list',
    'cordis_inspect_query',
    'free_provider_library',
    'github_api',
  ]),
  subagentsNative: Object.freeze([
    'subagent',
    'subagent_fork',
    'invoke_subagent',
    'define_subagent',
    'manage_subagents',
    'spawn_teammate',
    'team_task_create',
    'team_task_get',
    'team_task_list',
    'team_task_update',
    'workflow',
    'run_workflow',
  ]),
  handoff: Object.freeze(['handoff_execution_manager']),
  spawnLeader: Object.freeze(['spawn_group_leader']),
  spawnWorker: Object.freeze(['spawn_worker']),
  rolesAdmin: Object.freeze(['role_board', 'role_subagent', 'role_wait']),
  roleWait: Object.freeze(['role_wait']),
  roleSend: Object.freeze(['role_send']),
});

const NON_ORCHESTRATION_HIDE_GROUPS = Object.freeze([
  'handoff',
  'spawnLeader',
  'spawnWorker',
  'rolesAdmin',
  'roleSend',
]);

export const DEFAULT_ROLE_SCOPE_ROLES = Object.freeze({
  'orch-planner': Object.freeze({
    groups: Object.freeze(['subagentsNative', 'spawnLeader', 'spawnWorker', 'roleSend', 'roleWait']),
  }),
  'orch-manager': Object.freeze({
    groups: Object.freeze(['subagentsNative', 'handoff']),
  }),
  'orch-leader': Object.freeze({
    groups: Object.freeze(['memory', 'sessions', 'schedule', 'admin', 'subagentsNative', 'handoff', 'spawnLeader']),
  }),
  'orch-worker': Object.freeze({
    groups: Object.freeze([
      'memory',
      'sessions',
      'schedule',
      'admin',
      'subagentsNative',
      'handoff',
      'spawnLeader',
      'rolesAdmin',
      'spawnWorker',
    ]),
  }),
  standard: Object.freeze({ groups: NON_ORCHESTRATION_HIDE_GROUPS }),
  cordis: Object.freeze({ groups: NON_ORCHESTRATION_HIDE_GROUPS }),
  ptc: Object.freeze({ groups: NON_ORCHESTRATION_HIDE_GROUPS }),
  minimal: Object.freeze({ groups: NON_ORCHESTRATION_HIDE_GROUPS }),
});

/**
 * Merge built-in generic Role-Scope defaults with user-configured overrides.
 */
export function mergeRoleScopeConfig(roleScopeSettings = {}) {
  const enabled = roleScopeSettings?.enabled !== false;
  const diagnostics = roleScopeSettings?.diagnostics === true;

  const groups = new Map();
  for (const [groupName, tools] of Object.entries(DEFAULT_ROLE_SCOPE_GROUPS)) {
    groups.set(groupName, [...tools]);
  }
  if (roleScopeSettings?.groups && typeof roleScopeSettings.groups === 'object') {
    for (const [groupName, entry] of Object.entries(roleScopeSettings.groups)) {
      const list = Array.isArray(entry) ? entry : (Array.isArray(entry?.tools) ? entry.tools : []);
      groups.set(String(groupName), list.map(String).filter(Boolean));
    }
  }

  const roleGroups = new Map();
  for (const [roleId, entry] of Object.entries(DEFAULT_ROLE_SCOPE_ROLES)) {
    roleGroups.set(roleId, [...entry.groups]);
  }
  if (roleScopeSettings?.roles && typeof roleScopeSettings.roles === 'object') {
    for (const [roleId, entry] of Object.entries(roleScopeSettings.roles)) {
      const list = Array.isArray(entry) ? entry : (Array.isArray(entry?.groups) ? entry.groups : []);
      roleGroups.set(String(roleId), list.map(String).filter(Boolean));
    }
  }

  return { enabled, diagnostics, groups, roleGroups };
}

function sessionOf(ctx, agent) {
  let direct;
  try {
    direct = agent?.session;
  } catch {
    direct = undefined;
  }
  const directUsable = direct !== undefined && direct !== null && typeof direct === 'object' && direct.header !== undefined;
  if (directUsable) return direct;
  try {
    const sessions = ctx.get?.('sessions');
    const looked = sessions?.get?.(agent?.id);
    if (looked !== undefined && looked !== null) return looked;
  } catch {}
  return direct !== undefined && direct !== null && typeof direct === 'object' ? direct : undefined;
}

/**
 * Resolve effective agent preset ID using priority:
 * sessionProjections ('agentPreset') -> agentPresets.presetForSession -> session.header.agentPreset.
 * Uses ctx.get(...) soft-lookup and fails open.
 */
export function resolveAgentPresetId(ctx, agent) {
  const session = sessionOf(ctx, agent);
  const detail = { sessionFound: session !== undefined, projection: undefined, presets: undefined, header: undefined };
  const candidates = [];

  try {
    const projections = ctx.get?.('sessionProjections');
    const fromProjection = session === undefined ? undefined : projections?.stateOf?.(session, 'agentPreset');
    detail.projection = fromProjection;
    if (typeof fromProjection === 'string' && fromProjection.length > 0) candidates.push(fromProjection);
  } catch {}

  try {
    const presets = ctx.get?.('agentPresets');
    const fromPresets = session === undefined ? undefined : presets?.presetForSession?.(session);
    detail.presets = fromPresets;
    if (typeof fromPresets === 'string' && fromPresets.length > 0) candidates.push(fromPresets);
  } catch {}

  try {
    const fromHeader = session?.header?.agentPreset;
    detail.header = fromHeader;
    if (typeof fromHeader === 'string' && fromHeader.length > 0) candidates.push(fromHeader);
  } catch {}

  return { id: candidates[0], detail, candidates };
}

function viewOf(scoped) {
  try {
    const view = typeof scoped?.tools?.view === 'function' ? scoped.tools.view() : undefined;
    if (view !== undefined && view !== null && view.restrictableNames instanceof Set && view.visible instanceof Map) {
      return view;
    }
  } catch {}
  return undefined;
}

/**
 * Compute sorted list of existing tool names to deny for a given role preset.
 * Pure helper exported for unit testing.
 */
export function computeDenyList(roleId, knownToolNames, mergedRuleSet) {
  const groupNames = mergedRuleSet.roleGroups.get(roleId);
  if (groupNames === undefined) return [];
  const wanted = new Set();
  for (const groupName of groupNames) {
    const list = mergedRuleSet.groups.get(groupName);
    if (!Array.isArray(list)) continue;
    for (const toolName of list) {
      const normalized = String(toolName);
      if (knownToolNames.has(normalized)) wanted.add(normalized);
    }
  }
  return [...wanted].sort();
}

/**
 * Install built-in Role-Scope tool filtering on `ctx`.
 * - Soft-reads `sessions`, `sessionProjections`, `agentPresets`, `agents` via `ctx.get?.(...)` (fail-open).
 * - Never listens to `tools/change` (avoids restrict -> tools/change -> restrict self-loop).
 * - Supports hot toggle via `loader/volatile-update` and cleans up all restrictions on effect dispose.
 */
export function installRoleScope(ctx, config = {}) {
  const readRuleSet = () => {
    const settings = readSettingsSnapshot(config);
    return mergeRoleScopeConfig(settings.roleScope);
  };

  let rules = readRuleSet();

  const log = (level, message) => {
    try {
      ctx.logger?.('iamtheboss:role-scope')?.[level]?.(message);
    } catch {}
  };

  /** agentId -> { agent, dispose, applied } */
  const states = new Map();

  const release = (state, agent) => {
    state.applied = undefined;
    if (typeof state.dispose !== 'function') {
      state.dispose = undefined;
      return;
    }
    try {
      state.dispose();
      if (rules.diagnostics) log('info', `agent ${agent?.id}: role restrictions lifted`);
    } catch {}
    state.dispose = undefined;
  };

  const releaseAll = () => {
    for (const state of states.values()) {
      release(state, state.agent);
    }
  };

  let fallbackToolNames;
  const knownToolNames = (scoped) => {
    const view = viewOf(scoped);
    if (view !== undefined) return view.restrictableNames;
    if (fallbackToolNames !== undefined) return fallbackToolNames;
    try {
      const defs = ctx.tools?.definitions?.();
      fallbackToolNames = new Set(Array.isArray(defs) ? defs.map((d) => d.name) : []);
    } catch {
      fallbackToolNames = new Set();
    }
    return fallbackToolNames;
  };

  let reconciling = false;

  const reconcileInner = (agent) => {
    const scoped = agent?.ctx;
    if (scoped === undefined || scoped === null || typeof scoped.tools?.restrict !== 'function') return;

    const state = states.get(agent.id) ?? {};
    state.agent = agent;
    states.set(agent.id, state);

    if (!rules.enabled) {
      if (state.dispose !== undefined || state.applied !== undefined) {
        release(state, agent);
      }
      return;
    }

    const { id: roleId, detail, candidates } = resolveAgentPresetId(ctx, agent);
    if (rules.diagnostics) {
      log(
        'info',
        `agent ${agent.id}: session=${detail.sessionFound ? 'ok' : 'none'} candidates=${JSON.stringify(candidates)} => ${roleId}`,
      );
    }
    if (roleId === undefined) {
      if (rules.diagnostics) log('info', `agent ${agent.id}: preset unresolved; tools left visible`);
      return;
    }

    const view = viewOf(scoped);
    const deny = computeDenyList(roleId, knownToolNames(scoped), rules);
    const wanted = deny.join('\u0000');
    const leaked = view !== undefined && deny.some((toolName) => view.visible.has(toolName));

    if (state.applied === wanted && !leaked) return;
    if (state.dispose !== undefined) release(state, agent);

    state.applied = wanted;
    if (deny.length === 0) {
      if (rules.diagnostics) log('info', `agent ${agent.id} (${roleId}): nothing to hide`);
      return;
    }

    try {
      state.dispose = scoped.tools.restrict({ deny });
      if (rules.diagnostics) {
        log(
          'info',
          `agent ${agent.id} (${roleId}): hid ${deny.length} global tool(s)${leaked ? ' (re-applied for late registrations)' : ''}`,
        );
      }
    } catch (error) {
      state.applied = undefined;
      log('warn', `agent ${agent.id}: restrict() failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const reconcile = (agent) => {
    if (!agent || reconciling) return;
    reconciling = true;
    try {
      reconcileInner(agent);
    } catch (error) {
      log('warn', `agent ${agent?.id}: reconcile failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      reconciling = false;
    }
  };

  const resolveLiveAgent = (sid) => {
    if (!sid) return undefined;
    try {
      return ctx.get?.('agents')?.get?.(sid);
    } catch {
      return undefined;
    }
  };

  ctx.on('agent/created', (payload) => {
    reconcile(payload?.agent);
  });

  ctx.on('session/event', (session, event) => {
    const ev = event || session;
    if (ev?.type !== 'agent-preset/selected') return;
    const sid = String(session?.id || session?.header?.id || ev?.sessionId || '');
    const live = resolveLiveAgent(sid);
    if (live) reconcile(live);
  });

  ctx.on('agent-preset/selected', (sessionId) => {
    const live = resolveLiveAgent(String(sessionId || ''));
    if (live) reconcile(live);
  });

  // Re-check before each step to catch late-registered global tools without listening to `tools/change`.
  ctx.on('agent/pre-step', async (payload, next) => {
    reconcile(payload?.agent);
    return await next();
  });

  ctx.on('agent/disposed', (payload) => {
    const aid = payload?.agent?.id ?? payload?.sessionId;
    const state = states.get(aid);
    if (state === undefined) return;
    release(state, payload?.agent);
    states.delete(aid);
  });

  ctx.on('loader/volatile-update', () => {
    rules = readRuleSet();
    if (!rules.enabled) {
      releaseAll();
      return;
    }
    for (const state of states.values()) {
      if (state.agent) reconcile(state.agent);
    }
  });

  ctx.effect(() => () => {
    releaseAll();
    states.clear();
  }, 'iamtheboss: role-scope');

  return {
    reconcile,
    releaseAll,
    getRuleSet: () => rules,
  };
}
