import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import {
  ROLE_IDS,
  categoryForProvider,
  deriveCategoryCatalogFromProviders,
  invalidateProviderCatalogCache,
  listProviderCatalog,
  preflightRoute,
  providerForCategory,
  readSettingsSnapshot,
  resolveTargetRoute,
  validateSettingsPayload,
} from '../lib/config.js';
import {
  evaluateToolPermission,
  installGoalAuthorityBridge,
  installInternalPresetRosterFilter,
  installPlanAutoMode,
  installPlannerModelSync,
  installTeamLock,
  installToolGuards,
} from '../lib/guards.js';
import { registerOrchestratorTools } from '../lib/orchestrator-tools.js';
import { installRoleScope } from '../lib/role-scope.js';
import { RPC_PATH, registerRpcRoute } from '../lib/rpc.js';
import { communicationPermissions } from '../lib/session/communication-permissions.js';
import { registerSessionCore } from '../lib/session/session-core.js';
import { createTicketStore, extractBashWriteTargets } from '../lib/tickets.js';

const PKG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function createMockHost(initialPresetBySession = new Map()) {
  const events = new Map();
  const tools = new Map();
  const guards = [];
  const createdAgents = new Map();
  const savedSessions = new Map();
  const resumedCalls = [];
  const subagentStarts = [];
  const teamModeBySession = new Map();
  const resolveCallConfigs = [];

  const resolveTeamRootId = (agent) => {
    const header = agent?.session?.header;
    if ((header?.delegationDepth ?? 0) > 0 || header?.origin === 'subagent') {
      return String(header?.parentSession || agent.id);
    }
    return String(agent.id);
  };

  const mockAgentTeams = {
    isEnabled(agent) {
      return teamModeBySession.get(resolveTeamRootId(agent)) === true;
    },
    async setEnabled(agent, enabled) {
      teamModeBySession.set(String(agent.id), Boolean(enabled));
    },
  };

  const invokeRemoteTeamToggle = async (agent, enabled, {
    service = 'agentTeams',
    namespace = 'agentTeams',
    method = 'setEnabled',
    principalKind = 'owner',
  } = {}) => {
    const receiver = {
      ...mockAgentTeams,
      ctx: {
        invocation: {
          service,
          request: { namespace, method },
          peer: { principal: { kind: principalKind } },
        },
      },
    };
    return await mockAgentTeams.setEnabled.call(receiver, agent, enabled);
  };

  const domainTables = new Map();
  const mockStorageDomain = {
    async open(spec) {
      if (!domainTables.has(spec.name)) {
        const tables = new Map();
        for (const tName of Object.keys(spec.tables || {})) {
          const map = new Map();
          tables.set(tName, {
            get: (k) => map.get(k),
            put: async (k, v) => { map.set(k, v); },
            entries: () => map.entries(),
            keys: () => map.keys(),
          });
        }
        domainTables.set(spec.name, { table: (n) => tables.get(n) });
      }
      return domainTables.get(spec.name);
    },
  };

  const attachedSessions = [];
  const ctx = {
    logger: { info() {}, warn() {}, error() {} },
    on(name, fn) {
      if (!events.has(name)) events.set(name, []);
      events.get(name).push(fn);
      return () => {};
    },
    async emitSerial(name, ...args) {
      for (const fn of events.get(name) || []) {
        await fn(...args);
      }
    },
    async runWaterfall(name, exec, baseFn) {
      const handlers = events.get(name) || [];
      let idx = 0;
      const next = async () => {
        if (idx < handlers.length) {
          const fn = handlers[idx++];
          return await fn(exec, next);
        }
        return await baseFn();
      };
      return await next();
    },
    effect(fn) {
      const cleanup = typeof fn === 'function' ? fn() : undefined;
      return () => { if (typeof cleanup === 'function') cleanup(); };
    },
    inject(deps, cb) {
      const scope = {
        ...ctx,
        agentTeams: mockAgentTeams,
        typert: { register() {} },
        connection: { operator: {} },
        sessionProjections: { register() {}, stateOf() {} },
        storageDomain: undefined,
        plugin() { return () => {}; },
      };
      cb(scope);
    },
    get(key) {
      if (key === 'llm') return ctx.llm;
      if (key === 'agentTeams') return mockAgentTeams;
      if (key === 'subagents') return ctx.subagents;
      if (key === 'agentPresets') return ctx.agentPresets;
      if (key === 'workspaceRegistry') return ctx.workspaceRegistry;
      if (key === 'sessionTitle') return ctx.sessionTitle;
      if (key === 'approval') return ctx.approval;
      if (key === 'sandboxPolicy') return ctx.sandboxPolicy;
      if (key === 'sessionQuery') return ctx.sessionQuery;
      if (key === 'agentDefaultModel') return ctx.agentDefaultModel;
      if (key === 'storageDomain') return mockStorageDomain;
      if (key === 'goals') return ctx.goals;
      if (key === 'sessionProjections') return ctx.sessionProjections;
      return undefined;
    },
    tools: {
      register(def) {
        tools.set(def.name, def);
        return () => tools.delete(def.name);
      },
      guard(fn) {
        guards.push(fn);
        return () => {};
      },
    },
    llm: {
      async resolveCallConfig(q) {
        resolveCallConfigs.push(q);
        if (q.model === 'broken-model') throw new Error('MODEL_UNAVAILABLE');
        if (q.model === 'no-max-model' && q.reasoningEffort === 'max') throw new Error('UNSUPPORTED_REASONING_EFFORT');
        if (q.reasoningEffort === 'unsupported') throw new Error('UNSUPPORTED_REASONING_EFFORT');
        return q;
      },
      async resolveModelInfo(_provider, model) {
        if (model === 'no-max-model') {
          return { reasoning: { efforts: [{ id: 'low' }, { id: 'medium' }, { id: 'high' }], defaultEffort: 'high' } };
        }
        return { reasoning: { efforts: [{ id: 'low' }, { id: 'medium' }, { id: 'high' }, { id: 'max' }], defaultEffort: 'high' } };
      },
    },
    subagents: {
      async startActivation(spec) {
        subagentStarts.push(spec);
        return { name: spec.name || `agent-${subagentStarts.length}` };
      },
    },
    agentPresets: {
      presetForSession(session) {
        return session.header.agentPreset ?? initialPresetBySession.get(String(session.header.id));
      },
      async resolve(id) {
        return { id: id || 'standard' };
      },
      async mount() {},
    },
    workspaceRegistry: {
      list() {
        return [{ id: 'ws-1', title: 'Repo', path: '/tmp/repo', archivedSessionIds: [] }];
      },
      async resolveByPath(p) {
        if (p === '/tmp/repo') {
          return {
            id: 'ws-1',
            path: '/tmp/repo',
            async attachSession(sid) { attachedSessions.push(String(sid)); },
            async detachSession() {},
          };
        }
        return undefined;
      },
    },
    sessionTitle: {
      rename(session, title) { session._title = title; },
      get(session) { return { title: session._title || '' }; },
    },
    approval: {
      config: { policy: 'never' },
      overrideOf() { return 'never'; },
      async request() { return 'allowed-once'; },
    },
    sandboxPolicy: {
      resolve() { return { mode: 'danger-full-access' }; },
    },
    agentDefaultModel: {
      currentSelection() { return { provider: 'agy-acp', model: 'gemini-4-hydrogen', reasoningEffort: 'max' }; },
    },
    agents: {
      get(id) { return createdAgents.get(String(id)); },
      async create({ sessionId, agentOptions, meta }) {
        const sid = String(sessionId);
        const session = {
          id: sid,
          header: { id: sid, cwd: meta.cwd, parentSession: meta.parentSession, agentPreset: meta.agentPreset },
          snapshotEvents: () => [],
        };
        const agent = {
          id: sid,
          status: 'idle',
          session,
          _agentOptions: agentOptions,
          async followup(msg) { return msg; },
          async steer(msg) { return msg; },
        };
        createdAgents.set(sid, agent);
        savedSessions.set(sid, { header: session.header });
        return { agent, async dispose() { createdAgents.delete(sid); } };
      },
      async resume({ resumeSessionId, agentOptions }) {
        resumedCalls.push({ resumeSessionId, agentOptions });
        const session = {
          id: resumeSessionId,
          header: { id: resumeSessionId, cwd: '/tmp/repo', agentPreset: initialPresetBySession.get(resumeSessionId) || ROLE_IDS.WORKER },
        };
        const agent = {
          id: resumeSessionId,
          status: 'idle',
          session,
          async steer(msg) { return msg; },
        };
        createdAgents.set(resumeSessionId, agent);
        return { agent };
      },
    },
    sessionQuery: {
      async listSessions() {
        return [...savedSessions.values()];
      },
    },
    // Test helpers
    _tools: tools,
    _guards: guards,
    _createdAgents: createdAgents,
    _attachedSessions: attachedSessions,
    _resumedCalls: resumedCalls,
    _subagentStarts: subagentStarts,
    _teamModeBySession: teamModeBySession,
    _mockAgentTeams: mockAgentTeams,
    _invokeRemoteTeamToggle: invokeRemoteTeamToggle,
    _resolveCallConfigs: resolveCallConfigs,
  };
  return ctx;
}

test('config routing: zero-config follow, configured providerPools, ephemeral override & strict no-silent-fallback', async () => {
  const zeroSettings = readSettingsSnapshot({});
  // 1. Manager follows planner by default
  const mgrRoute = resolveTargetRoute(zeroSettings, {
    roleKey: 'manager',
    callerSelection: { provider: 'openai-codex', model: 'gpt-6.2-astra', reasoningEffort: 'max' },
  });
  assert.equal(mgrRoute.provider, 'openai-codex');
  assert.equal(mgrRoute.model, 'gpt-6.2-astra');
  assert.equal(mgrRoute.reasoningEffort, 'max');
  assert.equal(mgrRoute.allowEffortClamp, true);

  // 2. Zero-config leaderSubagent follows caller exact model without inventing fake defaults
  const zeroSubRoute = resolveTargetRoute(zeroSettings, {
    roleKey: 'leaderSubagent',
    callerSelection: { provider: 'gemini-app', model: 'gemini-carbon', reasoningEffort: 'high' },
  });
  assert.equal(zeroSubRoute.provider, 'gemini-app');
  assert.equal(zeroSubRoute.model, 'gemini-carbon');
  assert.equal(zeroSubRoute.reasoningEffort, 'low');
  assert.equal(zeroSubRoute.allowEffortClamp, true);

  // Configured providerPools routes by caller provider without hardcoded fallback
  const pooledSettings = readSettingsSnapshot({
    providerPools: {
      'gemini-app': { explore: { model: 'gemini-hydrogen', reasoningEffort: 'low' } },
      'deepseek-official': { explore: { model: 'deepseek-flash', reasoningEffort: 'off' } },
      'openai-codex': { explore: { model: 'gpt-6.2-sol', reasoningEffort: 'low' } },
    },
  });
  const subRoute = resolveTargetRoute(pooledSettings, {
    roleKey: 'leaderSubagent',
    callerSelection: { provider: 'gemini-app', model: 'gemini-carbon', reasoningEffort: 'high' },
  });
  assert.equal(subRoute.category, 'gemini');
  assert.equal(subRoute.provider, 'gemini-app');
  assert.equal(subRoute.model, 'gemini-hydrogen');
  assert.equal(subRoute.reasoningEffort, 'low');

  const dsRoute = resolveTargetRoute(pooledSettings, {
    roleKey: 'leaderSubagent',
    callerSelection: { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'high' },
  });
  assert.equal(dsRoute.category, 'deepseek');
  assert.equal(dsRoute.provider, 'deepseek-official');
  assert.equal(dsRoute.model, 'deepseek-flash');
  assert.equal(dsRoute.reasoningEffort, 'off');

  // 3. Ephemeral override does not mutate settings
  const ovRoute = resolveTargetRoute(pooledSettings, {
    roleKey: 'worker',
    callerSelection: { provider: 'agy-acp', model: 'gemini-4-hydrogen' },
    override: { category: 'gpt', reasoningEffort: 'low' },
  });
  assert.equal(ovRoute.provider, 'openai-codex');
  assert.equal(ovRoute.model, 'gpt-6.2-sol');
  assert.equal(pooledSettings.roles.worker.mode, 'followDefault');
  assert.equal(pooledSettings.roles.worker.provider, '');

  // 4. Strict preflight throws loudly on unavailable model or unsupported effort
  const ctx = createMockHost();
  await assert.rejects(
    () => preflightRoute(ctx, { provider: 'gemini-app', model: 'broken-model', reasoningEffort: 'low' }),
    /禁止静默替换/,
  );
  await assert.rejects(
    () => preflightRoute(ctx, { provider: 'agy-acp', model: 'gemini-4-hydrogen', reasoningEffort: 'unsupported' }),
    /UNSUPPORTED_REASONING_EFFORT/,
  );

  // 5. Validation rejects incomplete explicit role or subagent override slots
  assert.throws(() => validateSettingsPayload({
    providerPools: pooledSettings.providerPools,
    roles: {
      ...pooledSettings.roles,
      worker: { mode: 'explicit', provider: 'agy-acp', model: '' },
    },
    limits: pooledSettings.limits,
  }), /必须完整选择供应商与模型/);
});

test('team lock: rejects automatic/tool/non-owner enabling across all presets; allows only authenticated UI toggle and preserves on resume/compact', async () => {
  const ctx = createMockHost();
  const ticketStore = createTicketStore(ctx);
  installTeamLock(ctx, ticketStore);

  const mkAgent = (id, preset, depth = 0, parentSession = undefined) => ({
    id,
    session: {
      id,
      header: {
        id,
        agentPreset: preset,
        delegationDepth: depth,
        origin: depth > 0 ? 'subagent' : 'user',
        ...(parentSession ? { parentSession } : {}),
      },
    },
  });

  // In-process / automatic / tool-driven enabling rejected across ALL presets
  await assert.rejects(() => ctx._mockAgentTeams.setEnabled(mkAgent('s1', 'standard'), true), /团队禁令/);
  await assert.rejects(() => ctx._mockAgentTeams.setEnabled(mkAgent('s2', 'cordis'), true), /团队禁令/);
  await assert.rejects(() => ctx._mockAgentTeams.setEnabled(mkAgent('s3', ROLE_IDS.PLANNER), true), /团队禁令/);
  await assert.rejects(() => ctx._mockAgentTeams.setEnabled(mkAgent('s4', ROLE_IDS.MANAGER), true), /团队禁令/);
  await assert.rejects(() => ctx._mockAgentTeams.setEnabled(mkAgent('s5', ROLE_IDS.LEADER), true), /团队禁令/);
  await assert.rejects(() => ctx._mockAgentTeams.setEnabled(mkAgent('s6', ROLE_IDS.WORKER), true), /团队禁令/);

  // Non-owner or mismatched remote invocation rejected; subagent child rejected even via remote
  await assert.rejects(
    () => ctx._invokeRemoteTeamToggle(mkAgent('s1', 'standard'), true, { principalKind: 'guest' }),
    /团队禁令/,
  );
  await assert.rejects(
    () => ctx._invokeRemoteTeamToggle(mkAgent('s1', 'standard'), true, { method: 'otherMethod' }),
    /团队禁令/,
  );
  await assert.rejects(
    () => ctx._invokeRemoteTeamToggle(mkAgent('s-child', 'standard', 1, 's1'), true),
    /团队禁令/,
  );

  // Authenticated UI remote owner toggle succeeds per root session (standard & manager)
  const stdRoot = mkAgent('s-std', 'standard');
  const mgrRoot = mkAgent('s-mgr', ROLE_IDS.MANAGER);
  await ctx._invokeRemoteTeamToggle(stdRoot, true);
  assert.equal(ctx._teamModeBySession.get('s-std'), true);
  assert.equal(ctx._teamModeBySession.get('s-mgr'), undefined);

  await ctx._invokeRemoteTeamToggle(mgrRoot, true);
  assert.equal(ctx._teamModeBySession.get('s-mgr'), true);

  // Resume / compact / child creation must NOT erase manual toggle or mutate shared root
  await ctx.emitSerial('agent/created', { agent: stdRoot, source: 'resume' });
  await ctx.emitSerial('agent/created', { agent: mgrRoot, source: 'compact' });
  await ctx.emitSerial('agent/created', { agent: mkAgent('s-std-child', 'standard', 1, 's-std'), source: 'startup' });
  assert.equal(ctx._teamModeBySession.get('s-std'), true);
  assert.equal(ctx._teamModeBySession.get('s-mgr'), true);

  // Disabling works via remote toggle and in-process reset
  await ctx._invokeRemoteTeamToggle(stdRoot, false);
  assert.equal(ctx._teamModeBySession.get('s-std'), false);
  await ctx._mockAgentTeams.setEnabled(mgrRoot, false);
  assert.equal(ctx._teamModeBySession.get('s-mgr'), false);
});

test('tool guards: role isolation, button-bound native Team tools, ScopeLock, FileMutex, and bash redirections', async () => {
  const ctx = createMockHost();
  const ticketStore = createTicketStore(ctx);
  installTeamLock(ctx, ticketStore);
  installToolGuards(ctx, ticketStore);

  const mkAgent = (id, preset, depth = 0, parentSession = undefined) => ({
    id,
    session: {
      id,
      header: {
        id,
        cwd: '/tmp/repo',
        agentPreset: preset,
        delegationDepth: depth,
        origin: depth > 0 ? 'subagent' : 'user',
        ...(parentSession ? { parentSession } : {}),
      },
    },
  });

  // Native Team/subagent/workflow tools (direct and mcp_dsh_* aliases) blocked across ALL presets when button is OFF
  const nativeTools = [
    'team_task_create',
    'team_task_list',
    'subagent',
    'subagent_fork',
    'send_message',
    'manage_subagents',
    'invoke_subagent',
    'define_subagent',
    'spawn_teammate',
    'workflow',
    'run_workflow',
    'mcp_dsh_subagent',
    'mcp_dsh_send_message',
    'mcp_dsh_run_workflow',
    'mcp_dsh_team_task_update',
  ];
  for (const [id, preset] of [
    ['std', 'standard'],
    ['crd', 'cordis'],
    ['pln', ROLE_IDS.PLANNER],
    ['mgr', ROLE_IDS.MANAGER],
    ['ldr', ROLE_IDS.LEADER],
    ['wrk', ROLE_IDS.WORKER],
  ]) {
    const ag = mkAgent(id, preset);
    for (const toolName of nativeTools) {
      assert.match(evaluateToolPermission(ctx, ticketStore, { agent: ag, name: toolName, arguments: {} }) || '', /团队禁令/, `${preset} must deny ${toolName} when Team toggle is OFF`);
    }
  }

  // Iamtheboss 4-tier tools remain independent of the Team toggle
  assert.equal(evaluateToolPermission(ctx, ticketStore, { agent: mkAgent('pln', ROLE_IDS.PLANNER), name: 'role_subagent', arguments: {} }), undefined);
  assert.equal(evaluateToolPermission(ctx, ticketStore, { agent: mkAgent('pln', ROLE_IDS.PLANNER), name: 'handoff_execution_manager', arguments: {} }), undefined);
  assert.equal(evaluateToolPermission(ctx, ticketStore, { agent: mkAgent('mgr', ROLE_IDS.MANAGER), name: 'role_subagent', arguments: {} }), undefined);
  assert.equal(evaluateToolPermission(ctx, ticketStore, { agent: mkAgent('mgr', ROLE_IDS.MANAGER), name: 'spawn_group_leader', arguments: {} }), undefined);
  assert.equal(evaluateToolPermission(ctx, ticketStore, { agent: mkAgent('mgr', ROLE_IDS.MANAGER), name: 'spawn_worker', arguments: {} }), undefined);
  assert.equal(evaluateToolPermission(ctx, ticketStore, { agent: mkAgent('ldr', ROLE_IDS.LEADER), name: 'role_subagent', arguments: {} }), undefined);
  assert.equal(evaluateToolPermission(ctx, ticketStore, { agent: mkAgent('ldr', ROLE_IDS.LEADER), name: 'role_send', arguments: {} }), undefined);

  // Manual UI toggle unlocks native tools ONLY for that root & its native teammate, NOT for other root sessions
  const stdEnabled = mkAgent('std-on', 'standard');
  const stdOther = mkAgent('std-off', 'standard');
  const mgrDelegatedChild = mkAgent('mgr-child', ROLE_IDS.LEADER);
  await ctx._invokeRemoteTeamToggle(stdEnabled, true);
  assert.equal(evaluateToolPermission(ctx, ticketStore, { agent: stdEnabled, name: 'subagent', arguments: {} }), undefined);
  assert.equal(evaluateToolPermission(ctx, ticketStore, { agent: stdEnabled, name: 'mcp_dsh_team_task_create', arguments: {} }), undefined);
  assert.equal(evaluateToolPermission(ctx, ticketStore, { agent: stdEnabled, name: 'workflow', arguments: {} }), undefined);
  assert.equal(evaluateToolPermission(ctx, ticketStore, { agent: mkAgent('std-mate', 'standard', 1, 'std-on'), name: 'team_task_update', arguments: {} }), undefined);
  assert.match(evaluateToolPermission(ctx, ticketStore, { agent: stdOther, name: 'subagent', arguments: {} }) || '', /团队禁令/);
  assert.match(evaluateToolPermission(ctx, ticketStore, { agent: mgrDelegatedChild, name: 'subagent', arguments: {} }) || '', /团队禁令/);

  // Role-specific guards remain intact
  assert.match(evaluateToolPermission(ctx, ticketStore, { agent: mkAgent('pln', ROLE_IDS.PLANNER), name: 'write', arguments: { file_path: 'a.js' } }) || '', /阶段守卫/);
  assert.match(evaluateToolPermission(ctx, ticketStore, { agent: mkAgent('pln', ROLE_IDS.PLANNER), name: 'bash', arguments: { command: 'echo x > a.js' } }) || '', /阶段守卫/);
  assert.match(evaluateToolPermission(ctx, ticketStore, { agent: mkAgent('mgr', ROLE_IDS.MANAGER), name: 'handoff_execution_manager', arguments: {} }) || '', /越权守卫/);
  assert.match(evaluateToolPermission(ctx, ticketStore, { agent: mkAgent('wrk', ROLE_IDS.WORKER), name: 'codex_image_generate', arguments: {} }) || '', /员工守卫/);
  assert.match(evaluateToolPermission(ctx, ticketStore, { agent: mkAgent('wrk', ROLE_IDS.WORKER), name: 'ask_user_question', arguments: {} }) || '', /员工守卫/);
  assert.equal(evaluateToolPermission(ctx, ticketStore, { agent: mkAgent('ldr', ROLE_IDS.LEADER), name: 'codex_image_generate', arguments: {} }), undefined);

  // Leader cannot pop ask_user_question to human user (must ask Manager via role_send)
  assert.match(evaluateToolPermission(ctx, ticketStore, { agent: mkAgent('ldr', ROLE_IDS.LEADER), name: 'ask_user_question', arguments: {} }) || '', /总监/);

  // Planner's child subagent is strictly read-only and blocked from native Team tools even if planner enabled Team
  const plannerAgent = mkAgent('pln-live', ROLE_IDS.PLANNER);
  ctx._createdAgents.set('pln-live', plannerAgent);
  await ctx._invokeRemoteTeamToggle(plannerAgent, true);
  const plannerSubChild = {
    id: 'pln-sub-1',
    session: {
      id: 'pln-sub-1',
      header: { id: 'pln-sub-1', cwd: '/tmp/repo', origin: 'subagent', delegationDepth: 1, parentSession: 'pln-live' },
    },
  };
  assert.match(evaluateToolPermission(ctx, ticketStore, { agent: plannerSubChild, name: 'write', arguments: { file_path: 'x.txt' } }) || '', /只读调研阶段/);
  assert.match(evaluateToolPermission(ctx, ticketStore, { agent: plannerSubChild, name: 'bash', arguments: { command: 'echo x > x.txt' } }) || '', /禁止通过 bash 重定向写入文件/);
  assert.match(evaluateToolPermission(ctx, ticketStore, { agent: plannerSubChild, name: 'team_task_create', arguments: {} }) || '', /只读调研阶段/);
  assert.equal(evaluateToolPermission(ctx, ticketStore, { agent: plannerSubChild, name: 'read', arguments: { file_path: 'x.txt' } }), undefined);

  // ScopeLock + FileMutex for workers
  await ticketStore.put({
    sessionId: 'w1',
    role: ROLE_IDS.WORKER,
    parentSessionId: 'ldr',
    rootSessionId: 'pln',
    workspace: '/tmp/repo',
    category: 'antigravity',
    provider: 'agy-acp',
    model: 'gemini-4-hydrogen',
    reasoningEffort: 'low',
    allowedPaths: ['lessons/lesson1'],
    goalBudget: 0,
    status: 'active',
    createdAt: 1,
    updatedAt: 1,
  });
  await ticketStore.put({
    sessionId: 'w2',
    role: ROLE_IDS.WORKER,
    parentSessionId: 'ldr',
    rootSessionId: 'pln',
    workspace: '/tmp/repo',
    category: 'antigravity',
    provider: 'agy-acp',
    model: 'gemini-4-hydrogen',
    reasoningEffort: 'low',
    allowedPaths: ['lessons/lesson1', 'lessons/lesson2'],
    goalBudget: 0,
    status: 'active',
    createdAt: 1,
    updatedAt: 1,
  });

  // Out of scope write & bash redirection rejected
  assert.match(evaluateToolPermission(ctx, ticketStore, {
    agent: mkAgent('w1', ROLE_IDS.WORKER),
    name: 'write',
    arguments: { file_path: 'lessons/lesson2/index.html' },
  }) || '', /ScopeLock/);
  assert.match(evaluateToolPermission(ctx, ticketStore, {
    agent: mkAgent('w1', ROLE_IDS.WORKER),
    name: 'bash',
    arguments: { command: 'cat foo | tee lessons/lesson2/out.txt' },
  }) || '', /ScopeLock/);

  // In-scope write acquires FileMutex; w2 blocked until turn/end
  assert.equal(evaluateToolPermission(ctx, ticketStore, {
    agent: mkAgent('w1', ROLE_IDS.WORKER),
    name: 'edit',
    arguments: { file_path: 'lessons/lesson1/index.html' },
  }), undefined);
  assert.match(evaluateToolPermission(ctx, ticketStore, {
    agent: mkAgent('w2', ROLE_IDS.WORKER),
    name: 'write',
    arguments: { file_path: 'lessons/lesson1/index.html' },
  }) || '', /FileMutex/);

  await ctx.emitSerial('session/event', { id: 'w1' }, { type: 'turn/end' });
  assert.equal(evaluateToolPermission(ctx, ticketStore, {
    agent: mkAgent('w2', ROLE_IDS.WORKER),
    name: 'write',
    arguments: { file_path: 'lessons/lesson1/index.html' },
  }), undefined);

  assert.deepEqual(
    extractBashWriteTargets('echo hi >> a.txt && printf 1 | tee -a b.txt > /dev/null', '/tmp/repo'),
    ['/tmp/repo/a.txt', '/tmp/repo/b.txt'],
  );
});

test('orchestrator tools: handoff, concurrency limits, subagent routing, and dormant resume model lock', async () => {
  const presets = new Map();
  const ctx = createMockHost(presets);
  const ticketStore = createTicketStore(ctx);
  const config = readSettingsSnapshot({});
  config.limits.maxLeaders = 1;
  config.limits.maxWorkersPerLeader = 1;

  registerOrchestratorTools(ctx, config, ticketStore);

  const plannerSession = {
    id: 'session-planner',
    header: { id: 'session-planner', cwd: '/tmp/repo', agentPreset: ROLE_IDS.PLANNER },
    _agentOptions: { provider: 'openai-codex', model: 'gpt-6.2-astra', reasoningEffort: 'max' },
  };
  const plannerAgent = { id: 'session-planner', session: plannerSession };

  // 1. Handoff requires userConfirmed === true
  await assert.rejects(
    () => ctx._tools.get('handoff_execution_manager').execute({ plan: 'P', userConfirmed: false }, { agent: plannerAgent }),
    /userConfirmed/,
  );

  // 2. Handoff creates manager with planner's strong model + max
  const handoffRes = await ctx._tools.get('handoff_execution_manager').execute(
    { plan: 'Full Plan', userConfirmed: true },
    { agent: plannerAgent },
  );
  assert.equal(handoffRes.provider, 'agy-acp'); // default selection fallback when sessionProjections absent
  const managerAgent = ctx._createdAgents.get(handoffRes.sessionId);
  assert.equal(managerAgent.session.header.agentPreset, ROLE_IDS.MANAGER);

  // 3. Execution Manager calls role_subagent (follows its category antigravity -> gemini-4-hydrogen low)
  const mgrSubRes = await ctx._tools.get('role_subagent').execute(
    { description: 'check repo', prompt: 'list files' },
    { agent: managerAgent },
  );
  assert.equal(mgrSubRes.provider, 'agy-acp');
  assert.equal(ctx._subagentStarts[0].maxDepth, 1);

  // 4. Execution Manager spawns 1 Group Leader, second hits maxLeaders=1
  const leaderRes = await ctx._tools.get('spawn_group_leader').execute(
    { title: 'L1', brief: 'Build unit 1', allowedPaths: ['unit1'] },
    { agent: managerAgent },
  );
  const leaderAgent = ctx._createdAgents.get(leaderRes.sessionId);
  assert.equal(leaderAgent.session.header.agentPreset, ROLE_IDS.LEADER);
  assert.equal(leaderRes.provider, 'agy-acp');
  assert.equal(leaderRes.model, 'gemini-4-hydrogen');
  assert.equal(leaderRes.reasoningEffort, 'high');

  await assert.rejects(
    () => ctx._tools.get('spawn_group_leader').execute(
      { title: 'L2', brief: 'Build unit 2', allowedPaths: ['unit2'] },
      { agent: managerAgent },
    ),
    /并发限流/,
  );

  // 5. Group Leader spawns Worker with required allowedPaths
  await assert.rejects(
    () => ctx._tools.get('spawn_worker').execute(
      { title: 'W1', brief: 'Do task', allowedPaths: [] },
      { agent: leaderAgent },
    ),
    /allowedPaths/,
  );
  const workerRes = await ctx._tools.get('spawn_worker').execute(
    { title: 'W1', brief: 'Do task', allowedPaths: ['unit1/a.html'] },
    { agent: leaderAgent },
  );
  assert.equal(workerRes.provider, 'agy-acp');
  assert.equal(workerRes.model, 'gemini-4-hydrogen');
  assert.equal(workerRes.reasoningEffort, 'low');

  // 6. Simulate Worker going dormant (removed from live agents), Group Leader resumes via role_send -> MUST preserve Worker Ticket model!
  const workerId = workerRes.sessionId;
  presets.set(workerId, ROLE_IDS.WORKER);
  ctx._createdAgents.delete(workerId);

  await ctx._tools.get('role_send').execute(
    { targetSessionId: workerId, message: 'Next item', allowedPaths: ['unit1/b.html'] },
    { agent: leaderAgent },
  );
  assert.equal(ctx._resumedCalls.length, 1);
  assert.deepEqual(ctx._resumedCalls[0].agentOptions, {
    provider: 'agy-acp',
    model: 'gemini-4-hydrogen',
    reasoningEffort: 'low',
  });
  assert.deepEqual(ticketStore.getSync(workerId).allowedPaths, ['unit1/b.html']);
});

test('client.js loads cleanly via __ModuleLoader__ and registers settings & toolview slots', () => {
  const code = fs.readFileSync(path.join(PKG_DIR, 'lib/client.js'), 'utf8');
  let loadedModule;
  const slotsRegistered = [];
  const localesRegistered = [];

  const mockReact = {
    createElement: (...args) => ({ args }),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useLayoutEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useRef: (v) => ({ current: v }),
    useSyncExternalStore: (_sub, snap) => snap(),
  };

  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(mod) { loadedModule = mod; },
      },
      addEventListener() {},
      removeEventListener() {},
    },
    Object,
    Array,
    Map,
    Set,
    JSON,
    Error,
    TypeError,
    Number,
    String,
    Boolean,
    Promise,
    structuredClone,
    console,
    fetch: async () => ({ ok: true, text: async () => JSON.stringify({ ok: true, value: {} }) }),
  };

  vm.runInNewContext(code, sandbox);
  assert.equal(loadedModule.id, 'iamtheboss');

  const clientExports = loadedModule.factory((id) => {
    if (id === 'react') return mockReact;
    throw new Error(`unexpected require: ${id}`);
  });

  const ctx = {
    locale: {
      bind: () => (k) => k,
      register: (ns, dict) => { localesRegistered.push({ ns, dict }); return () => {}; },
    },
    slots: {
      inject: (_name, cb) => {
        const res = cb();
        if (res && typeof res[Symbol.iterator] === 'function') [...res];
        return () => {};
      },
      register: (opts, comp) => {
        slotsRegistered.push({ opts, comp });
        return () => {};
      },
    },
    sessions: { open() {} },
    effect: (fn) => fn(),
    inject: () => {},
  };

  clientExports.apply(ctx);
  const slotNames = slotsRegistered.map((s) => `${s.opts.name}:${s.opts.id || s.opts.key}`);
  assert.ok(slotNames.includes('settings.section:iamtheboss'));
  assert.ok(slotNames.includes('settings.section.icon:iamtheboss'));
  assert.ok(slotNames.includes('tool.call.toolview:handoff_execution_manager'));
  assert.ok(slotNames.includes('tool.call.toolview:spawn_group_leader'));
  assert.ok(slotNames.includes('tool.call.toolview:spawn_worker'));
  assert.ok(slotNames.includes('tool.call.toolview:session_create'));
  assert.ok(slotNames.includes('tool.call.toolview:role_send'));
  assert.ok(slotNames.includes('tool.call.toolview:role_wait'));
  assert.ok(slotNames.includes('tool.call.toolview:role_board'));
  assert.ok(localesRegistered.length === 1);
  const zhDict = localesRegistered[0].dict.zh;
  assert.equal(zhDict.section, '今天当老板');
  assert.match(zhDict.followPlanner, /总监跟随主理人/);
  assert.match(zhDict.maxLeaders, /总监最多并行组长数/);
  assert.equal(zhDict.expandBoardBtn, '展开');
  assert.equal(zhDict.collapseBoardBtn, '收起');
});

test('IamthebossSettings collapses live orchestration board by default and toggles on click', () => {
  const code = fs.readFileSync(path.join(PKG_DIR, 'lib/client.js'), 'utf8');
  let loadedModule;
  const slotsRegistered = [];
  let registeredZh = {};

  const stateSlots = [];
  let stateCursor = 0;
  const mockReact = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (init) => {
      const idx = stateCursor++;
      if (!(idx in stateSlots)) {
        stateSlots[idx] = typeof init === 'function' ? init() : init;
      }
      const setState = (updater) => {
        stateSlots[idx] = typeof updater === 'function' ? updater(stateSlots[idx]) : updater;
      };
      return [stateSlots[idx], setState];
    },
    useEffect: () => {},
    useLayoutEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useRef: (v) => ({ current: v }),
    useSyncExternalStore: (_sub, snap) => snap(),
  };

  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(mod) { loadedModule = mod; },
      },
      addEventListener() {},
      removeEventListener() {},
    },
    Object,
    Array,
    Map,
    Set,
    JSON,
    Error,
    TypeError,
    Number,
    String,
    Boolean,
    Promise,
    structuredClone,
    console,
    fetch: async () => ({ ok: true, text: async () => JSON.stringify({ ok: true, value: {} }) }),
  };

  vm.runInNewContext(code, sandbox);
  const clientExports = loadedModule.factory((id) => {
    if (id === 'react') return mockReact;
    throw new Error(`unexpected require: ${id}`);
  });

  const ctx = {
    locale: {
      bind: () => (k) => registeredZh[k] ?? k,
      register: (_ns, dict) => { registeredZh = dict.zh; return () => {}; },
    },
    slots: {
      inject: (_name, cb) => {
        const res = cb();
        if (res && typeof res[Symbol.iterator] === 'function') [...res];
        return () => {};
      },
      register: (opts, comp) => {
        slotsRegistered.push({ opts, comp });
        return () => {};
      },
    },
    sessions: { open() {} },
    effect: (fn) => fn(),
    inject: () => {},
  };

  clientExports.apply(ctx);
  const SettingsComp = slotsRegistered.find((s) => s.opts.name === 'settings.section' && s.opts.id === 'iamtheboss').comp;

  const renderTree = () => {
    stateCursor = 0;
    const expand = (node) => {
      if (node == null || typeof node !== 'object') return node;
      if (Array.isArray(node)) return node.map(expand);
      if (typeof node.type === 'function') {
        return expand(node.type({ ...node.props, children: node.children }));
      }
      return { ...node, children: (node.children || []).map(expand) };
    };
    return expand(SettingsComp({ t: (k) => registeredZh[k] ?? k, openSession: () => {} }));
  };

  const findNodes = (node, pred, acc = []) => {
    if (node == null || typeof node !== 'object') return acc;
    if (Array.isArray(node)) {
      for (const item of node) findNodes(item, pred, acc);
      return acc;
    }
    if (pred(node)) acc.push(node);
    for (const child of node.children || []) findNodes(child, pred, acc);
    return acc;
  };
  const collectText = (node) => {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(collectText).join(' ');
    if (node && typeof node === 'object') return (node.children || []).map(collectText).join(' ');
    return '';
  };

  // Seed initial form & switch to Tab 'board' (slot 0 = tab, slot 11 = savedSettings, slot 12 = form)
  renderTree();
  const sampleForm = {
    providerPools: {},
    roles: {
      planner: { mode: 'followDefault', provider: '', model: '', reasoningEffort: 'max' },
      manager: { mode: 'followDefault', followPlanner: true, provider: '', model: '', reasoningEffort: 'max' },
      leader: { mode: 'followDefault', provider: '', model: '', reasoningEffort: 'high' },
      worker: { mode: 'followDefault', provider: '', model: '', reasoningEffort: 'low' },
      plannerSubagent: {},
      managerSubagent: {},
      leaderSubagent: {},
    },
    roleScope: { enabled: true, diagnostics: false, groups: {}, roles: {} },
    hideInternalPresets: true,
    limits: { maxLeaders: 3, maxWorkersPerLeader: 4, managerMaxGoalRounds: 24, leaderMaxGoalRounds: 16 },
    strictNoSilentFallback: true,
  };
  stateSlots[0] = 'board';
  stateSlots[11] = sampleForm;
  stateSlots[12] = sampleForm;

  const collapsedTree = renderTree();
  assert.ok(!collectText(collapsedTree).includes(registeredZh.noTickets));
  const expandBtns = findNodes(
    collapsedTree,
    (n) => n.type === 'button' && n.props['aria-expanded'] === false,
  );
  assert.equal(expandBtns.length, 2);

  // Click expand button -> TicketTreeList renders
  expandBtns[1].props.onClick();
  const expandedTree = renderTree();
  assert.ok(collectText(expandedTree).includes(registeredZh.noTickets));
  const collapseBtns = findNodes(
    expandedTree,
    (n) => n.type === 'button' && n.props['aria-expanded'] === true,
  );
  assert.equal(collapseBtns.length, 2);
});

test('rpc route registers handler property and serves get/save JSON responses', async () => {
  const registered = [];
  const savedConfigs = [];
  const config = readSettingsSnapshot({});

  const mockScope = {
    webServer: {
      register(spec) {
        registered.push(spec);
        return () => {};
      },
    },
    connection: {
      requestRejection() { return undefined; },
    },
    effect(fn) { return fn(); },
  };

  const mockCtx = {
    fiber: { entry: { id: 'iamtheboss' } },
    inject(deps, cb) {
      assert.deepEqual(deps, ['webServer', 'connection']);
      cb(mockScope);
    },
    get(key) {
      if (key === 'llm') {
        return {
          listProviders: () => [
            { id: 'deepseek-official', name: 'DeepSeek' },
            { id: 'agy-acp', name: 'Antigravity' },
          ],
          listModels: async (provider) => provider === 'deepseek-official'
            ? [{ id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash' }]
            : [{ id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen' }],
          resolveModelInfo: async () => ({ reasoning: { efforts: [{ id: 'off' }, { id: 'low' }, { id: 'max' }], defaultEffort: 'high' } }),
        };
      }
      if (key === 'configEditor') {
        return {
          async edit(_entry, updater) {
            const next = updater({});
            savedConfigs.push(next);
            config.fastPool = next.fastPool;
            config.roles = next.roles;
            config.limits = next.limits;
          },
        };
      }
      return undefined;
    },
  };

  const fakeTicketStore = {
    listSync: () => [],
    snapshotFileLocks: () => ({}),
  };

  registerRpcRoute(mockCtx, config, fakeTicketStore);
  assert.equal(registered.length, 1);
  assert.equal(registered[0].kind, 'exact');
  assert.equal(registered[0].path, RPC_PATH);
  assert.equal(typeof registered[0].handler, 'function');

  async function invokeRpc(payload) {
    const bodyText = JSON.stringify(payload);
    const req = {
      method: 'POST',
      async *[Symbol.asyncIterator]() {
        yield Buffer.from(bodyText, 'utf8');
      },
    };
    let statusCode = 0;
    let headers = {};
    let responseBody = '';
    const res = {
      writeHead(status, hdrs) {
        statusCode = status;
        headers = hdrs;
      },
      end(chunk) {
        responseBody = String(chunk || '');
      },
    };
    await registered[0].handler(req, res);
    return { statusCode, headers, json: JSON.parse(responseBody) };
  }

  const getRes = await invokeRpc({ endpoint: 'get' });
  assert.equal(getRes.statusCode, 200);
  assert.equal(getRes.json.ok, true);
  assert.equal(getRes.json.value.writable, true);
  assert.equal(getRes.json.value.categories.find((c) => c.id === 'antigravity').available, true);
  assert.equal(getRes.json.value.categories.find((c) => c.id === 'deepseek').provider, 'deepseek-official');
  assert.equal(getRes.json.value.categories.find((c) => c.id === 'deepseek').available, true);
  assert.equal(getRes.json.value.categories.find((c) => c.id === 'deepseek').models[0].id, 'deepseek-flash');

  const nextSettings = structuredClone(getRes.json.value.settings);
  nextSettings.limits.maxLeaders = 2;
  const saveRes = await invokeRpc({ endpoint: 'save', settings: nextSettings });
  assert.equal(saveRes.statusCode, 200);
  assert.equal(saveRes.json.ok, true);
  assert.equal(saveRes.json.value.settings.limits.maxLeaders, 2);
  assert.equal(savedConfigs.length, 1);
});

test('plan auto-mode, goal authority bridge, auto-approve dispatch, auto-enabled comms, and anti-deadlock role_send', async () => {
  const presets = new Map();
  const ctx = createMockHost(presets);
  const ticketStore = createTicketStore(ctx);
  const config = readSettingsSnapshot({});

  // Mock strict workspace-write + ask approval to verify orchestration tools still auto-dispatch
  let approvalRequests = 0;
  ctx.approval = {
    config: { policy: 'ask' },
    overrideOf() { return 'ask'; },
    async request() {
      approvalRequests += 1;
      return 'rejected';
    },
  };
  ctx.sandboxPolicy = {
    resolve() { return { mode: 'workspace-write' }; },
  };

  // Mock planMode service per preset
  const planSetCalls = [];
  const planStateBySession = new Map();
  const mockPlanMode = {
    get(agent) {
      return { active: planStateBySession.get(agent.id) === true };
    },
    set(agent, active) {
      planSetCalls.push({ id: agent.id, active });
      planStateBySession.set(agent.id, Boolean(active));
      return 'committed';
    },
  };
  ctx.agentPresets.serviceFor = (agent, name) => (name === 'planMode' && agent.session.header.agentPreset === ROLE_IDS.PLANNER ? mockPlanMode : undefined);

  // Mock goals service
  const goalCalls = [];
  const goalsBySession = new Map();
  ctx.goals = {
    get(agent) { return goalsBySession.get(agent.id); },
    create(agent, req) {
      const g = { id: `goal-${agent.id}`, revision: 1, objective: req.objective, phase: 'active', roundsStarted: 0, maxGoalRounds: req.maxGoalRounds ?? 24, activation: 'armed' };
      goalsBySession.set(agent.id, g);
      goalCalls.push({ op: 'create', id: agent.id, req });
      return g;
    },
    edit(agent, ref, req) {
      const cur = goalsBySession.get(agent.id);
      const next = { ...cur, revision: ref.revision + 1, ...(req.objective ? { objective: req.objective } : {}) };
      goalsBySession.set(agent.id, next);
      goalCalls.push({ op: 'edit', id: agent.id, req });
      return next;
    },
    pause(agent, ref) {
      const cur = goalsBySession.get(agent.id);
      const next = { ...cur, revision: ref.revision + 1, phase: 'paused', activation: 'disarmed' };
      goalsBySession.set(agent.id, next);
      return next;
    },
    resume(agent, ref) {
      const cur = goalsBySession.get(agent.id);
      const next = { ...cur, revision: ref.revision + 1, phase: 'active', activation: 'armed' };
      goalsBySession.set(agent.id, next);
      return next;
    },
    complete(agent, ref) {
      const cur = goalsBySession.get(agent.id);
      const next = { ...cur, revision: ref.revision + 1, phase: 'complete', activation: 'disarmed' };
      goalsBySession.set(agent.id, next);
      goalCalls.push({ op: 'complete', id: agent.id });
      return next;
    },
    block(agent, ref, reason) {
      const cur = goalsBySession.get(agent.id);
      const next = { ...cur, revision: ref.revision + 1, phase: 'blocked', blockedReason: reason, activation: 'disarmed' };
      goalsBySession.set(agent.id, next);
      return next;
    },
  };

  installToolGuards(ctx, ticketStore);
  installPlanAutoMode(ctx, ticketStore);
  installGoalAuthorityBridge(ctx, ticketStore);
  registerSessionCore(ctx, ticketStore);
  registerOrchestratorTools(ctx, config, ticketStore);

  // 1. Planner auto-enters plan mode and auto-enables communication permissions on agent/created
  const plannerEvents = [];
  const plannerAgent = {
    id: 'session-planner-auto',
    status: 'idle',
    session: {
      id: 'session-planner-auto',
      header: { id: 'session-planner-auto', cwd: '/tmp/repo', agentPreset: ROLE_IDS.PLANNER },
      snapshotEvents: () => plannerEvents,
    },
  };
  ctx._createdAgents.set(plannerAgent.id, plannerAgent);
  const perms = communicationPermissions(ctx);
  await perms.set(plannerAgent.id, { send: false, receive: false }, 0);
  await ctx.emitSerial('agent/created', { agent: plannerAgent });
  assert.equal(planSetCalls.length, 1);
  assert.deepEqual(planSetCalls[0], { id: 'session-planner-auto', active: true });
  const plannerComms = await perms.get(plannerAgent.id);
  assert.equal(plannerComms.send, true);
  assert.equal(plannerComms.receive, true);

  // Explicit /plan off -> should respect user override and not re-enter plan mode
  plannerEvents.push(
    { type: 'plan/mode', data: { active: true } },
    { type: 'command/run', data: { commandId: 'cmd-off-1', name: 'plan', args: 'off' } },
    { type: 'plan/mode', data: { active: false } },
    { type: 'command/done', data: { commandId: 'cmd-off-1', kind: 'success' } },
  );
  await ctx.emitSerial('agent/created', { agent: plannerAgent });
  assert.equal(planSetCalls.length, 1);

  // Plan exit via exit_plan_mode during open turn -> stays off mid-turn, auto re-enters on turn/end
  plannerEvents.push(
    { type: 'command/run', data: { commandId: 'cmd-on-1', name: 'plan', args: '' } },
    { type: 'plan/mode', data: { active: true } },
    { type: 'command/done', data: { commandId: 'cmd-on-1', kind: 'success' } },
    { type: 'turn/start', data: { turn: 2 } },
    { type: 'plan/mode', data: { active: false } },
  );
  planStateBySession.set(plannerAgent.id, false);
  await ctx.runWaterfall('agent/pre-step', { agent: plannerAgent }, async () => ({ kind: 'allow', messages: [] }));
  assert.equal(planSetCalls.length, 1);

  plannerEvents.push({ type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } });
  await ctx.emitSerial('session/event', plannerAgent.session, { type: 'turn/end', data: { turn: 2 } });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(planSetCalls.length, 2);
  assert.deepEqual(planSetCalls[1], { id: 'session-planner-auto', active: true });

  // 2. Planner can call role_subagent (routes to plannerSubagent fast pool)
  const plnSubRes = await ctx._tools.get('role_subagent').execute(
    { description: 'inspect repo', prompt: 'find files' },
    { agent: plannerAgent },
  );
  assert.equal(plnSubRes.provider, 'agy-acp');
  assert.equal(plnSubRes.model, 'gemini-4-hydrogen');
  assert.match(ctx._subagentStarts.at(-1).prompt[0].text, /只读调研约束/);

  // 3. Handoff auto-approves without asking boss and auto-enables comms on both sessions
  const handoff = await ctx._tools.get('handoff_execution_manager').execute(
    { plan: '# Plan\n1. Do it', userConfirmed: true },
    { agent: plannerAgent },
  );
  assert.equal(approvalRequests, 0);
  const mgrComms = await perms.get(handoff.sessionId);
  assert.equal(mgrComms.send, true);
  assert.equal(mgrComms.receive, true);

  // 4. Execution Manager creates & completes DSH built-in goal during iamtheboss relay turn
  const mgrAgent = ctx._createdAgents.get(handoff.sessionId);
  mgrAgent.session.snapshotEvents = () => [
    { type: 'turn/start', data: { turn: 1 } },
    { type: 'user/message', data: { source: { kind: 'iamtheboss', form: 'relay' } } },
  ];
  const createdGoal = await ctx.runWaterfall(
    'tools/execute',
    { agent: mgrAgent, name: 'create_goal', arguments: { objective: 'Ship feature', max_goal_rounds: 12 } },
    async () => { throw new Error('GOAL_TOOL_AUTHORITY_REQUIRED'); },
  );
  assert.equal(createdGoal.isError, false);
  assert.equal(createdGoal.value.goal.objective, 'Ship feature');
  assert.equal(createdGoal.value.goal.maxGoalRounds, 12);

  const editedGoal = await ctx.runWaterfall(
    'tools/execute',
    { agent: mgrAgent, name: 'update_goal', arguments: { goal_id: createdGoal.value.goal.id, revision: 1, action: 'edit', objective: 'Ship feature v2' } },
    async () => { throw new Error('should be bridged'); },
  );
  assert.equal(editedGoal.value.goal.objective, 'Ship feature v2');

  // Direct human turn delegates cleanly to native tool-goal
  let delegatedToNative = false;
  mgrAgent.session.snapshotEvents = () => [
    { type: 'turn/start', data: { turn: 2 } },
    { type: 'user/message', data: { source: { kind: 'user' } } },
  ];
  await ctx.runWaterfall(
    'tools/execute',
    { agent: mgrAgent, name: 'create_goal', arguments: { objective: 'Human goal' } },
    async () => { delegatedToNative = true; return { isError: false, value: { goal: null } }; },
  );
  assert.equal(delegatedToNative, true);

  // 5. Group Leader spawns under Manager, disables comms -> role_send re-enables, and reporting up while Manager is running avoids deadlock
  const leaderRes = await ctx._tools.get('spawn_group_leader').execute(
    { title: 'L-auto', brief: 'Handle module A', allowedPaths: ['src/a'] },
    { agent: mgrAgent },
  );
  assert.equal(approvalRequests, 0);
  const leaderAgent = ctx._createdAgents.get(leaderRes.sessionId);
  mgrAgent.status = 'running';
  await perms.set(leaderAgent.id, { send: false, receive: false }, (await perms.get(leaderAgent.id)).revision);

  const upReport = await ctx._tools.get('role_send').execute(
    { targetSessionId: mgrAgent.id, status: 'progress', message: 'grill-me: 请确认配色方案', wait: true },
    { agent: leaderAgent },
  );
  assert.equal(approvalRequests, 0);
  assert.match(upReport.attributionNote || '', /防互锁/);
  assert.equal((await perms.get(leaderAgent.id)).send, true);
  assert.equal((await perms.get(leaderAgent.id)).receive, true);
});

test('optimization fixes: workspace auto-attach, followPlanner effort clamp, and manager direct spawn_worker', async () => {
  const ctx = createMockHost();
  const ticketStore = createTicketStore(ctx);
  const config = readSettingsSnapshot({});
  config.limits.maxWorkersPerLeader = 1;

  registerOrchestratorTools(ctx, config, ticketStore);
  installToolGuards(ctx, ticketStore);

  // 1. followPlanner clamps unsupported 'max' effort on the exact inherited model without model substitution
  const clampedRoute = resolveTargetRoute(config, {
    roleKey: 'manager',
    callerSelection: { provider: 'agy-acp', model: 'no-max-model', reasoningEffort: 'high' },
  });
  clampedRoute.reasoningEffort = 'max';
  const checked = await preflightRoute(ctx, clampedRoute);
  assert.equal(checked.provider, 'agy-acp');
  assert.equal(checked.model, 'no-max-model');
  assert.equal(checked.reasoningEffort, 'high');

  // Explicit override with unsupported effort still rejects strictly
  const explicitBadRoute = resolveTargetRoute(config, {
    roleKey: 'manager',
    callerSelection: { provider: 'agy-acp', model: 'no-max-model' },
    override: { category: 'antigravity', model: 'no-max-model', reasoningEffort: 'max' },
  });
  await assert.rejects(() => preflightRoute(ctx, explicitBadRoute), /UNSUPPORTED_REASONING_EFFORT/);

  // 2. Execution Manager can dispatch spawn_worker directly (fast-path) and worker inherits workspace when workspacePath is omitted
  const managerSession = {
    id: 'session-mgr-fast',
    header: { id: 'session-mgr-fast', cwd: '/tmp/repo', agentPreset: ROLE_IDS.MANAGER },
  };
  const managerAgent = {
    id: 'session-mgr-fast',
    status: 'idle',
    session: managerSession,
    async followup(msg) { return msg; },
    async steer(msg) { return msg; },
  };
  ctx._createdAgents.set(managerAgent.id, managerAgent);

  const workerRes = await ctx._tools.get('spawn_worker').execute(
    { title: 'W-fast', brief: 'Run zip packaging script', allowedPaths: ['_delivery'] },
    { agent: managerAgent },
  );
  assert.equal(workerRes.grouped, true);
  assert.equal(workerRes.workspaceId, 'ws-1');
  assert.equal(workerRes.workspacePath, '/tmp/repo');
  assert.ok(ctx._attachedSessions.includes(workerRes.sessionId));

  // Concurrency limit applies to manager -> worker as well, and releases on role_send completion
  await assert.rejects(
    () => ctx._tools.get('spawn_worker').execute(
      { title: 'W-fast-2', brief: 'Second worker', allowedPaths: ['_delivery'] },
      { agent: managerAgent },
    ),
    /并发限流/,
  );

  const workerAgent = ctx._createdAgents.get(workerRes.sessionId);
  await ctx._tools.get('role_send').execute(
    { targetSessionId: managerAgent.id, status: 'completed', wait: false, message: 'ZIP ready' },
    { agent: workerAgent },
  );

  const workerRes2 = await ctx._tools.get('spawn_worker').execute(
    { title: 'W-fast-2', brief: 'Second worker after completion', allowedPaths: ['_delivery'] },
    { agent: managerAgent },
  );
  assert.equal(workerRes2.grouped, true);
  assert.ok(ctx._attachedSessions.includes(workerRes2.sessionId));
});

test('3-tier subagentPools migration, per-role tier overrides & role_subagent tier routing', async () => {
  // 1. Legacy fastPool + single-tier role subagent config migrates cleanly without injecting fake defaults
  const migrated = readSettingsSnapshot({
    fastPool: {
      deepseek: { model: 'deepseek-legacy', reasoningEffort: 'low' },
    },
    roles: {
      leaderSubagent: { mode: 'override', category: 'gpt', model: 'gpt-6.2-sol', reasoningEffort: 'low' },
    },
  });
  assert.equal(migrated.providerPools['deepseek-official'].explore.model, 'deepseek-legacy');
  assert.equal(migrated.providerPools['deepseek-official'].oracle.model, '');
  assert.equal(migrated.subagentPools.deepseek.explore.model, 'deepseek-legacy');
  assert.equal(migrated.subagentPools.deepseek.oracle.model, '');
  assert.equal(migrated.roles.leaderSubagent.explore.mode, 'override');
  assert.equal(migrated.roles.leaderSubagent.explore.provider, 'openai-codex');
  assert.equal(migrated.roles.leaderSubagent.explore.model, 'gpt-6.2-sol');
  assert.equal(migrated.roles.leaderSubagent.oracle.mode, 'follow');
  assert.equal(migrated.roles.leader.reasoningEffort, 'high');
  assert.equal(migrated.roles.manager.reasoningEffort, 'max');

  // 2. Role subagent tier routing (explore vs librarian vs oracle)
  const ctx = createMockHost();
  const ticketStore = createTicketStore(ctx);
  const config = readSettingsSnapshot({});
  config.subagentPools.gemini.oracle = { model: 'gemini-carbon', reasoningEffort: 'high' };
  config.roles.managerSubagent.oracle = { mode: 'override', category: 'gpt', model: 'gpt-6.2-sol', reasoningEffort: 'high' };

  registerOrchestratorTools(ctx, config, ticketStore);
  installToolGuards(ctx, ticketStore);

  const mgrAgent = {
    id: 'mgr-tiers',
    session: { id: 'mgr-tiers', header: { id: 'mgr-tiers', cwd: '/tmp/repo', agentPreset: ROLE_IDS.MANAGER } },
  };
  const oracleRes = await ctx._tools.get('role_subagent').execute(
    { description: 'diagnose failure', prompt: 'find root cause', tier: 'oracle' },
    { agent: mgrAgent },
  );
  assert.equal(oracleRes.tier, 'oracle');
  assert.equal(oracleRes.provider, 'openai-codex');
  assert.equal(oracleRes.model, 'gpt-6.2-sol');

  const plnAgent = {
    id: 'pln-tiers',
    session: { id: 'pln-tiers', header: { id: 'pln-tiers', cwd: '/tmp/repo', agentPreset: ROLE_IDS.PLANNER } },
  };
  const plnOracle = await ctx._tools.get('role_subagent').execute(
    { description: 'review plan gaps', prompt: 'verify paths', tier: 'oracle' },
    { agent: plnAgent },
  );
  assert.equal(plnOracle.tier, 'oracle');
  assert.match(ctx._subagentStarts.at(-1).prompt[0].text, /只读调研约束/);
});

test('mcp_dsh_* prefix normalization, apply_patch/bash ScopeLock & immediate FileMutex release on role_send', async () => {
  const ctx = createMockHost();
  const ticketStore = createTicketStore(ctx);
  const config = readSettingsSnapshot({});
  registerOrchestratorTools(ctx, config, ticketStore);
  installToolGuards(ctx, ticketStore);
  installGoalAuthorityBridge(ctx, ticketStore);

  const mkAgent = (id, preset) => ({
    id,
    status: 'idle',
    session: { id, header: { id, cwd: '/tmp/repo', agentPreset: preset }, snapshotEvents: () => [] },
    async followup(m) { return m; },
    async steer(m) { return m; },
  });

  // 1. mcp_dsh_* prefixed tools cannot bypass role guards
  assert.match(evaluateToolPermission(ctx, ticketStore, { agent: mkAgent('p1', ROLE_IDS.PLANNER), name: 'mcp_dsh_write', arguments: { file_path: 'a.js' } }) || '', /阶段守卫/);
  assert.match(evaluateToolPermission(ctx, ticketStore, { agent: mkAgent('p1', ROLE_IDS.PLANNER), name: 'mcp_dsh_spawn_worker', arguments: {} }) || '', /阶段守卫/);
  assert.match(evaluateToolPermission(ctx, ticketStore, { agent: mkAgent('s1', 'standard'), name: 'mcp_dsh_subagent', arguments: {} }) || '', /团队禁令/);
  assert.match(evaluateToolPermission(ctx, ticketStore, { agent: mkAgent('s1', 'standard'), name: 'mcp_dsh_role_subagent', arguments: {} }) || '', /团队禁令/);

  // 2. apply_patch, mcp_dsh_edit and cp/mv/rm bash extraction enforce ScopeLock
  const mgr = mkAgent('mgr-scope', ROLE_IDS.MANAGER);
  ctx._createdAgents.set(mgr.id, mgr);
  const wrkRes = await ctx._tools.get('spawn_worker').execute(
    { title: 'W-scope', brief: 'Edit dir1', allowedPaths: ['dir1'] },
    { agent: mgr },
  );
  const wrk = ctx._createdAgents.get(wrkRes.sessionId);

  assert.match(evaluateToolPermission(ctx, ticketStore, {
    agent: wrk,
    name: 'mcp_dsh_edit',
    arguments: { file_path: 'dir2/a.js' },
  }) || '', /ScopeLock/);

  assert.match(evaluateToolPermission(ctx, ticketStore, {
    agent: wrk,
    name: 'mcp_dsh_apply_patch',
    arguments: { patch: '*** Begin Patch\n*** Update File: dir2/secret.js\n@@\n*** End Patch' },
  }) || '', /ScopeLock/);
  assert.match(evaluateToolPermission(ctx, ticketStore, {
    agent: wrk,
    name: 'mcp_dsh_bash',
    arguments: { command: 'mv dir1/a.txt dir2/b.txt' },
  }) || '', /ScopeLock/);

  // 3. Immediate FileMutex release when worker reports completed via role_send (before turn/end)
  assert.equal(evaluateToolPermission(ctx, ticketStore, {
    agent: wrk,
    name: 'mcp_dsh_write',
    arguments: { file_path: 'dir1/out.txt' },
  }), undefined);
  assert.equal(ticketStore.snapshotFileLocks().length, 1);

  await ctx._tools.get('role_send').execute(
    { targetSessionId: mgr.id, status: 'completed', wait: false, message: 'done dir1/out.txt' },
    { agent: wrk },
  );
  assert.equal(ticketStore.snapshotFileLocks().length, 0);
});

test('ticket lifecycle: failed spawn rollback, archived reconcile, 2-failure Oracle alert & role_board', async () => {
  const ctx = createMockHost();
  const ticketStore = createTicketStore(ctx);
  const config = readSettingsSnapshot({});
  config.limits.maxWorkersPerLeader = 1;
  registerOrchestratorTools(ctx, config, ticketStore);

  const mgr = {
    id: 'mgr-life',
    status: 'idle',
    session: { id: 'mgr-life', header: { id: 'mgr-life', cwd: '/tmp/repo', agentPreset: ROLE_IDS.MANAGER } },
    async followup(m) { return m; },
    async steer(m) { return m; },
  };
  ctx._createdAgents.set(mgr.id, mgr);

  // 1. Creation failure rolls back active ticket so concurrency slot is NOT leaked
  const origCreate = ctx.agents.create.bind(ctx.agents);
  ctx.agents.create = async () => { throw new Error('BOOM_CREATE'); };
  await assert.rejects(
    () => ctx._tools.get('spawn_worker').execute(
      { title: 'W-fail', brief: 'will fail', allowedPaths: ['src'] },
      { agent: mgr },
    ),
    /BOOM_CREATE/,
  );
  assert.equal(ticketStore.countActiveChildren(mgr.id, ROLE_IDS.WORKER), 0);
  ctx.agents.create = origCreate;

  // 2. Two failures on same worker trigger needsOracle: true
  const w1 = await ctx._tools.get('spawn_worker').execute(
    { title: 'W-retry', brief: 'fix bug', allowedPaths: ['src'] },
    { agent: mgr },
  );
  const w1Agent = ctx._createdAgents.get(w1.sessionId);

  const rep1 = await ctx._tools.get('role_send').execute(
    { targetSessionId: mgr.id, status: 'failed', wait: false, message: 'err 1' },
    { agent: w1Agent },
  );
  assert.equal(rep1.failCount, 1);
  assert.equal(rep1.needsOracle, false);

  // Re-assign and fail a second time
  await ctx._tools.get('role_send').execute(
    { targetSessionId: w1.sessionId, message: 'retry once', wait: false },
    { agent: mgr },
  );
  const rep2 = await ctx._tools.get('role_send').execute(
    { targetSessionId: mgr.id, status: 'failed', wait: false, message: 'err 2' },
    { agent: w1Agent },
  );
  assert.equal(rep2.failCount, 2);
  assert.equal(rep2.needsOracle, true);

  const boardSnap = await ctx._tools.get('role_board').execute({ action: 'snapshot' }, { agent: mgr });
  assert.equal(boardSnap.needsOracleCount, 1);

  // 3. Archived session auto-reconciles & frees concurrency slot
  const w2 = await ctx._tools.get('spawn_worker').execute(
    { title: 'W-arch', brief: 'arch test', allowedPaths: ['src'] },
    { agent: mgr },
  );
  assert.equal(ticketStore.countActiveChildren(mgr.id, ROLE_IDS.WORKER), 1);

  ctx.workspaceRegistry.list = () => [{ id: 'ws-1', title: 'Repo', path: '/tmp/repo', archivedSessionIds: [w2.sessionId] }];
  const recRes = await ctx._tools.get('role_board').execute({ action: 'reconcile' }, { agent: mgr });
  assert.equal(recRes.reconciledCount, 1);
  assert.equal(ticketStore.countActiveChildren(mgr.id, ROLE_IDS.WORKER), 0);
});

test('role_wait(any) wakes immediately on child grill-me report & rpc management endpoints', async () => {
  const ctx = createMockHost();
  const ticketStore = createTicketStore(ctx);
  const config = readSettingsSnapshot({});
  registerOrchestratorTools(ctx, config, ticketStore);

  const mgr = {
    id: 'mgr-wait',
    status: 'running',
    session: { id: 'mgr-wait', header: { id: 'mgr-wait', cwd: '/tmp/repo', agentPreset: ROLE_IDS.MANAGER } },
    async followup(m) { return m; },
    async steer(m) { return m; },
  };
  ctx._createdAgents.set(mgr.id, mgr);

  const l1 = await ctx._tools.get('spawn_group_leader').execute(
    { title: 'L1', brief: 'Module A', allowedPaths: ['a'] },
    { agent: mgr },
  );
  const l2 = await ctx._tools.get('spawn_group_leader').execute(
    { title: 'L2', brief: 'Module B', allowedPaths: ['b'] },
    { agent: mgr },
  );

  const l2Agent = ctx._createdAgents.get(l2.sessionId);
  const waitPromise = ctx._tools.get('role_wait').execute(
    { sessionIds: [l1.sessionId, l2.sessionId], mode: 'any', timeoutMs: 5000 },
    { agent: mgr },
  );

  setTimeout(() => {
    void ctx._tools.get('role_send').execute(
      { targetSessionId: mgr.id, status: 'progress', wait: false, message: 'grill-me: 请确认配色' },
      { agent: l2Agent },
    );
  }, 20);

  const waitRes = await waitPromise;
  assert.equal(waitRes.waitStatus, 'completed');
  assert.deepEqual(waitRes.readySessionIds, [l2.sessionId]);
  assert.deepEqual(waitRes.pendingSessionIds, [l1.sessionId]);
  assert.match(waitRes.events[0].lastReport, /grill-me/);

  // Verify RPC closeTicket & releaseLock endpoints
  const registered = [];
  const rpcCtx = {
    fiber: { entry: { id: 'iamtheboss' } },
    inject(_deps, cb) {
      cb({
        webServer: { register(spec) { registered.push(spec); return () => {}; } },
        connection: { requestRejection() { return undefined; } },
        effect(fn) { return fn(); },
      });
    },
    get(key) {
      if (key === 'llm') return { listProviders: () => [], listModels: async () => [] };
      if (key === 'sessionQuery') return ctx.sessionQuery;
      return undefined;
    },
  };
  registerRpcRoute(rpcCtx, config, ticketStore);
  ticketStore.acquireFileLock(l1.sessionId, '/tmp/repo/a/index.html');

  const callRpcEndpoint = async (payload) => {
    const bodyText = JSON.stringify(payload);
    let responseBody = '';
    await registered[0].handler(
      { method: 'POST', async *[Symbol.asyncIterator]() { yield Buffer.from(bodyText, 'utf8'); } },
      { writeHead() {}, end(c) { responseBody = String(c || ''); } },
    );
    return JSON.parse(responseBody);
  };

  const lockRes = await callRpcEndpoint({ endpoint: 'releaseLock', file: '/tmp/repo/a/index.html' });
  assert.equal(lockRes.ok, true);
  assert.equal(lockRes.value.fileLocks.length, 0);

  const closeRes = await callRpcEndpoint({ endpoint: 'closeTicket', sessionId: l1.sessionId, status: 'failed' });
  assert.equal(closeRes.ok, true);
  assert.equal(ticketStore.getSync(l1.sessionId).status, 'failed');
});

test('Iamtheboss: switching standard -> orch-planner before turn 1 activates guards, plan mode fallback, and planner model sync', async () => {
  const ctx = createMockHost();
  const ticketStore = createTicketStore(ctx);
  await ticketStore.init();

  const livePresetBySession = new Map([['switched-planner', 'standard']]);
  ctx.agentPresets = {
    presetForSession: (session) => livePresetBySession.get(session.id) || null,
    serviceFor: (agent, name) => (
      name === 'planMode' && livePresetBySession.get(agent.id) === ROLE_IDS.PLANNER && planModeMounted
        ? mockPlanMode
        : undefined
    ),
  };
  ctx.sessionProjections = {
    stateOf: (session, key) => (key === 'agentPreset' ? livePresetBySession.get(session.id) : undefined),
  };

  let planModeMounted = false;
  let planActive = false;
  const planSetCalls = [];
  const mockPlanMode = {
    get: () => ({ active: planActive, pending: false }),
    set: (_agent, active) => {
      planActive = Boolean(active);
      planSetCalls.push(planActive);
    },
  };

  const sessionEvents = [];
  const modelSelectCalls = [];
  const switchedAgent = {
    id: 'switched-planner',
    status: 'idle',
    session: {
      id: 'switched-planner',
      header: { id: 'switched-planner', cwd: '/tmp/repo', agentPreset: 'standard' },
      snapshotEvents: () => sessionEvents,
    },
    model: {
      current: () => ({ provider: 'agy-acp', model: 'gemini-4-hydrogen' }),
      select: (sel) => { modelSelectCalls.push(sel); },
    },
  };
  ctx._createdAgents.set(switchedAgent.id, switchedAgent);

  const config = {
    roles: {
      planner: { category: 'antigravity', model: 'gemini-4-neon', reasoningEffort: 'xhigh' },
    },
  };
  installToolGuards(ctx, ticketStore);
  installPlanAutoMode(ctx, ticketStore);
  installPlannerModelSync(ctx, config, ticketStore);

  // Created as standard -> no plan mode, no model sync, write allowed
  await ctx.emitSerial('agent/created', { agent: switchedAgent });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(planSetCalls.length, 0);
  assert.equal(modelSelectCalls.length, 0);
  assert.equal(evaluateToolPermission(ctx, ticketStore, { agent: switchedAgent, name: 'write', arguments: { file_path: 'a.js' } }), undefined);

  // Switch preset to orch-planner before turn 1; simulate planMode mounting slightly later
  livePresetBySession.set('switched-planner', ROLE_IDS.PLANNER);
  await ctx.emitSerial('session/event', switchedAgent.session, {
    type: 'agent-preset/selected',
    data: { agentPreset: ROLE_IDS.PLANNER },
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(modelSelectCalls.length, 1);
  assert.deepEqual(modelSelectCalls[0], { provider: 'agy-acp', model: 'gemini-4-neon', reasoningEffort: 'xhigh' });

  // Read-only guard enforces planner rules even though header.agentPreset is still 'standard'
  assert.match(
    evaluateToolPermission(ctx, ticketStore, { agent: switchedAgent, name: 'edit', arguments: { file_path: 'a.js' } }) || '',
    /阶段守卫/,
  );
  assert.equal(
    evaluateToolPermission(ctx, ticketStore, { agent: switchedAgent, name: 'role_subagent', arguments: {} }),
    undefined,
  );

  // Plan mode wasn't mounted during session/event, so pre-step safety net before step 1 activates it
  assert.equal(planSetCalls.length, 0);
  planModeMounted = true;
  await ctx.runWaterfall('agent/pre-step', { agent: switchedAgent }, async () => ({ action: 'continue' }));
  assert.deepEqual(planSetCalls, [true]);

  // If user already picked a model explicitly, planner model sync must not clobber it
  sessionEvents.push({ type: 'model/selection', data: { provider: 'agy-acp', model: 'gemini-4-hydrogen' } });
  await ctx.emitSerial('session/event', switchedAgent.session, {
    type: 'agent-preset/selected',
    data: { agentPreset: ROLE_IDS.PLANNER },
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(modelSelectCalls.length, 1);
});

test('listProviderCatalog: API & plugin source tags, error isolation, non-reasoning models & cache invalidation', async () => {
  let fetchCount = 0;
  const mockLlm = {
    listProviders() {
      return [
        { id: 'deepseek-official', name: 'DeepSeek' },
        { id: 'agy-acp', name: 'Antigravity' },
        { id: 'flaky-provider', name: 'Flaky' },
      ];
    },
    listConfigurableProviders() {
      return [
        {
          provider: 'deepseek-official',
          displayName: 'DeepSeek Official',
          declared: true,
          settingsNs: 'deepseek',
          settingsPath: ['providers', 'deepseek'],
        },
        {
          provider: 'agy-acp',
          displayName: 'Antigravity',
          nativeAuth: { oauth: true, env: [] },
          settingsPath: ['providers', 'agy'],
        },
        {
          provider: 'unconfigured-api',
          displayName: 'Unconfigured API',
          defaultBaseURL: 'https://api.example.invalid/v1',
          baseURLEnv: ['EXAMPLE_BASE_URL'],
          settingsPath: ['providers', 'example'],
        },
      ];
    },
    async listModels(providerId) {
      if (providerId === 'deepseek-official') {
        fetchCount += 1;
        return [
          { id: 'deepseek-chat', name: 'DeepSeek Chat' },
          { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner' },
        ];
      }
      if (providerId === 'agy-acp') {
        return [{ id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen' }];
      }
      if (providerId === 'flaky-provider') {
        throw new Error('PROVIDER_TIMEOUT');
      }
      return [];
    },
    async resolveModelInfo(_providerId, modelId) {
      if (modelId === 'deepseek-chat') {
        return { id: 'deepseek-chat', name: 'DeepSeek Chat' };
      }
      if (modelId === 'deepseek-reasoner') {
        return {
          id: 'deepseek-reasoner',
          reasoning: { efforts: [{ id: 'medium' }, { id: 'high' }], defaultEffort: 'high' },
        };
      }
      return {
        id: modelId,
        reasoning: { efforts: [{ id: 'low' }, { id: 'high' }], defaultEffort: 'high' },
      };
    },
  };

  const ctx = {
    get: (key) => (key === 'llm' ? mockLlm : undefined),
  };

  const settings = readSettingsSnapshot({
    providerPools: {
      'retired-provider': { explore: { model: 'old-model', reasoningEffort: 'low' } },
    },
  });

  const catalogDefault = await listProviderCatalog(ctx, { settings });
  assert.equal(fetchCount, 1);
  assert.equal(catalogDefault.some((p) => p.id === 'unconfigured-api'), false);

  const catalog1 = await listProviderCatalog(ctx, { settings, includeUnconfigured: true });
  assert.equal(fetchCount, 1);

  const ds = catalog1.find((p) => p.id === 'deepseek-official');
  assert.equal(ds.sourceType, 'api');
  assert.equal(ds.status, 'ready');
  const dsChat = ds.models.find((m) => m.id === 'deepseek-chat');
  assert.equal(dsChat.supportsReasoning, false);
  assert.deepEqual(dsChat.efforts, []);
  const dsReasoner = ds.models.find((m) => m.id === 'deepseek-reasoner');
  assert.equal(dsReasoner.supportsReasoning, true);
  assert.deepEqual(dsReasoner.efforts.map((e) => e.id), ['medium', 'high']);

  const agy = catalog1.find((p) => p.id === 'agy-acp');
  assert.equal(agy.sourceType, 'plugin');
  assert.equal(agy.status, 'ready');

  const flaky = catalog1.find((p) => p.id === 'flaky-provider');
  assert.equal(flaky.status, 'error');
  assert.match(flaky.errorMessage, /PROVIDER_TIMEOUT/);

  const uncfg = catalog1.find((p) => p.id === 'unconfigured-api');
  assert.equal(uncfg.sourceType, 'api');
  assert.equal(uncfg.status, 'unconfigured');

  const missing = catalog1.find((p) => p.id === 'retired-provider');
  assert.equal(missing.sourceType, 'missing');
  assert.equal(missing.status, 'missing');

  // Cache hit avoids redundant provider fetch
  await listProviderCatalog(ctx, { settings });
  assert.equal(fetchCount, 1);

  // Cache invalidation triggers fresh fetch
  invalidateProviderCatalogCache(ctx);
  await listProviderCatalog(ctx, { settings });
  assert.equal(fetchCount, 2);
});

test('legacy 5-family migration: subagentPools, fastPool & category migrate losslessly to providerPools & roles', () => {
  const migrated = readSettingsSnapshot({
    fastPool: {
      deepseek: { model: 'ds-fast-legacy', reasoningEffort: 'off' },
      gpt: { model: 'gpt-fast-legacy', reasoningEffort: 'low' },
    },
    subagentPools: {
      gemini: {
        explore: { model: 'gem-exp', reasoningEffort: 'low' },
        librarian: { model: 'gem-lib', reasoningEffort: 'medium' },
        oracle: { model: 'gem-ora', reasoningEffort: 'high' },
      },
      antigravity: {
        oracle: { model: 'agy-ora', reasoningEffort: 'max' },
      },
    },
    roles: {
      planner: { category: 'antigravity', model: 'gemini-4-neon', reasoningEffort: 'max' },
      worker: { category: 'deepseek', model: 'deepseek-chat', reasoningEffort: 'off' },
      plannerSubagent: { mode: 'override', category: 'gemini', model: 'gem-custom', reasoningEffort: 'high' },
    },
  });

  assert.equal(migrated.providerPools['deepseek-official'].explore.model, 'ds-fast-legacy');
  assert.equal(migrated.providerPools['deepseek-official'].explore.reasoningEffort, 'off');
  assert.equal(migrated.providerPools['openai-codex'].explore.model, 'gpt-fast-legacy');
  assert.equal(migrated.providerPools['gemini-app'].explore.model, 'gem-exp');
  assert.equal(migrated.providerPools['gemini-app'].librarian.model, 'gem-lib');
  assert.equal(migrated.providerPools['gemini-app'].oracle.model, 'gem-ora');
  assert.equal(migrated.providerPools['agy-acp'].oracle.model, 'agy-ora');
  assert.equal(migrated.providerPools['agy-acp'].explore.model, '');

  assert.equal(migrated.roles.planner.mode, 'explicit');
  assert.equal(migrated.roles.planner.provider, 'agy-acp');
  assert.equal(migrated.roles.planner.model, 'gemini-4-neon');
  assert.equal(migrated.roles.worker.mode, 'explicit');
  assert.equal(migrated.roles.worker.provider, 'deepseek-official');
  assert.equal(migrated.roles.worker.model, 'deepseek-chat');
  assert.equal(migrated.roles.plannerSubagent.explore.mode, 'override');
  assert.equal(migrated.roles.plannerSubagent.explore.provider, 'gemini-app');
  assert.equal(migrated.roles.plannerSubagent.explore.model, 'gem-custom');
});

test('zero-config followDefault clamps effort only on exact model; strictNoSilentFallback forbids silent model switch', async () => {
  const ctx = createMockHost();
  const settings = readSettingsSnapshot({
    strictNoSilentFallback: true,
    roles: {
      planner: { mode: 'followDefault', reasoningEffort: 'max' },
      worker: { mode: 'explicit', provider: 'agy-acp', model: 'no-max-model', reasoningEffort: 'max' },
    },
  });

  // Zero-config followDefault clamps max -> high on exact model `no-max-model`
  const followRoute = resolveTargetRoute(settings, {
    roleKey: 'planner',
    defaultSelection: { provider: 'agy-acp', model: 'no-max-model', reasoningEffort: 'high' },
  });
  assert.equal(followRoute.allowEffortClamp, true);
  const clamped = await preflightRoute(ctx, followRoute);
  assert.equal(clamped.provider, 'agy-acp');
  assert.equal(clamped.model, 'no-max-model');
  assert.equal(clamped.reasoningEffort, 'high');

  // Explicit pinned role must NOT clamp or silently swap models
  const pinnedRoute = resolveTargetRoute(settings, { roleKey: 'worker' });
  assert.equal(pinnedRoute.allowEffortClamp, undefined);
  await assert.rejects(
    () => preflightRoute(ctx, pinnedRoute),
    /禁止静默替换/,
  );

  // Unavailable model never falls back silently
  await assert.rejects(
    () => preflightRoute(ctx, { provider: 'agy-acp', model: 'broken-model', reasoningEffort: 'low' }),
    /禁止静默替换/,
  );
});

test('built-in role-scope: non-orchestration hides 7 orchestration tools, 4-tier rules, no tools/change listener & hot-toggle dispose', async () => {
  const registeredEvents = new Map();
  const agentsMap = new Map();
  let configRoleScope = { enabled: true, diagnostics: false, groups: {}, roles: {} };

  const restrictableNames = new Set([
    'handoff_execution_manager',
    'spawn_group_leader',
    'spawn_worker',
    'role_board',
    'role_subagent',
    'role_wait',
    'role_send',
    'subagent',
    'workflow',
    'mnemon_recall',
    'list_sessions',
    'schedule_list',
    'list_agents',
    'read',
  ]);

  const makeScopedAgent = (id, preset) => {
    const visible = new Set(restrictableNames);
    let restrictCalls = 0;
    let disposeCalls = 0;
    const agent = {
      id,
      session: { id, header: { id, agentPreset: preset } },
      ctx: {
        tools: {
          view: {
            restrictableNames,
            visible,
          },
          restrict({ deny }) {
            restrictCalls += 1;
            const prev = [...deny];
            for (const name of prev) visible.delete(name);
            return () => {
              disposeCalls += 1;
              for (const name of prev) visible.add(name);
            };
          },
        },
      },
      _stats: () => ({ restrictCalls, disposeCalls, visible: new Set(visible) }),
    };
    agentsMap.set(id, agent);
    return agent;
  };

  const ctx = {
    logger: { info() {}, warn() {} },
    on(name, fn) {
      if (!registeredEvents.has(name)) registeredEvents.set(name, []);
      registeredEvents.get(name).push(fn);
      return () => {};
    },
    effect(fn) { return fn(); },
    get(key) {
      if (key === 'agents') return { get: (id) => agentsMap.get(id) };
      if (key === 'agentPresets') return { presetForSession: (s) => s.header.agentPreset };
      return undefined;
    },
    tools: {
      definitions: () => [...restrictableNames].map((name) => ({ name })),
    },
  };

  const config = {
    roleScope: {
      get: () => configRoleScope,
    },
  };

  installRoleScope(ctx, config);

  // Must NOT subscribe to `tools/change`
  assert.equal(registeredEvents.has('tools/change'), false);
  assert.equal(registeredEvents.has('agent/pre-step'), true);

  // 1. Non-orchestration preset (`standard`) hides all 7 orchestration tools
  const std = makeScopedAgent('std-1', 'standard');
  for (const fn of registeredEvents.get('agent/created') || []) fn({ agent: std });
  const stdVis = std._stats().visible;
  for (const orchTool of ['handoff_execution_manager', 'spawn_group_leader', 'spawn_worker', 'role_board', 'role_subagent', 'role_wait', 'role_send']) {
    assert.equal(stdVis.has(orchTool), false, `standard should hide ${orchTool}`);
  }
  assert.equal(stdVis.has('read'), true);

  // 2. 4-tier role isolation checks
  const pln = makeScopedAgent('pln-1', ROLE_IDS.PLANNER);
  const mgr = makeScopedAgent('mgr-1', ROLE_IDS.MANAGER);
  const ldr = makeScopedAgent('ldr-1', ROLE_IDS.LEADER);
  const wrk = makeScopedAgent('wrk-1', ROLE_IDS.WORKER);
  for (const agent of [pln, mgr, ldr, wrk]) {
    for (const fn of registeredEvents.get('agent/created') || []) fn({ agent });
  }
  assert.equal(pln._stats().visible.has('spawn_group_leader'), false);
  assert.equal(pln._stats().visible.has('role_subagent'), true);
  assert.equal(mgr._stats().visible.has('handoff_execution_manager'), false);
  assert.equal(mgr._stats().visible.has('spawn_group_leader'), true);
  assert.equal(ldr._stats().visible.has('mnemon_recall'), false);
  assert.equal(ldr._stats().visible.has('spawn_worker'), true);
  assert.equal(wrk._stats().visible.has('role_board'), false);
  assert.equal(wrk._stats().visible.has('role_send'), true);

  // 3. Hot-toggle off immediately calls dispose() and restores visibility
  configRoleScope = { enabled: false, diagnostics: false, groups: {}, roles: {} };
  for (const fn of registeredEvents.get('loader/volatile-update') || []) fn();
  assert.equal(std._stats().disposeCalls, 1);
  assert.equal(std._stats().visible.has('spawn_worker'), true);
  assert.equal(wrk._stats().disposeCalls, 1);
  assert.equal(wrk._stats().visible.has('role_board'), true);
});

test('installInternalPresetRosterFilter: hides internal presets by default, keeps isDefault, leaves resolve/mount/list untouched & hot-toggles cleanly', async () => {
  const cleanups = [];
  let hideFlag = true;
  const fullRoster = [
    { id: 'standard', name: 'Standard', isDefault: false },
    { id: ROLE_IDS.PLANNER, name: '今天当老板 · 主理人', isDefault: false },
    { id: ROLE_IDS.MANAGER, name: '总监 [内部节点]', isDefault: false },
    { id: ROLE_IDS.LEADER, name: '组长 [内部节点]', isDefault: false },
    { id: ROLE_IDS.WORKER, name: '员工 [内部节点]', isDefault: false },
  ];

  const origRemoteExportList = async () => ({ presets: fullRoster.map((x) => ({ ...x })) });
  const mockPresets = {
    remoteExportList: origRemoteExportList,
    resolve: async (id) => ({ id }),
    mount: async (id) => ({ mounted: id }),
    list: () => fullRoster,
  };

  const ctx = {
    inject(_deps, cb) {
      cb({
        agentPresets: mockPresets,
        effect(fn) {
          const cleanup = fn();
          if (typeof cleanup === 'function') cleanups.push(cleanup);
          return cleanup;
        },
      });
    },
  };
  const config = {
    hideInternalPresets: { get: () => hideFlag },
  };

  installInternalPresetRosterFilter(ctx, config);

  // 1. Default hides manager/leader/worker while exposing planner & standard
  const filtered1 = await mockPresets.remoteExportList();
  assert.deepEqual(filtered1.presets.map((p) => p.id), ['standard', ROLE_IDS.PLANNER]);

  // 2. resolve / mount / list remain completely untouched
  assert.deepEqual(await mockPresets.resolve(ROLE_IDS.WORKER), { id: ROLE_IDS.WORKER });
  assert.deepEqual(await mockPresets.mount(ROLE_IDS.LEADER), { mounted: ROLE_IDS.LEADER });
  assert.equal(mockPresets.list().length, 5);

  // 3. Preserves an internal preset if marked isDefault: true
  fullRoster[2].isDefault = true;
  const filteredWithDefault = await mockPresets.remoteExportList();
  assert.deepEqual(filteredWithDefault.presets.map((p) => p.id), ['standard', ROLE_IDS.PLANNER, ROLE_IDS.MANAGER]);
  fullRoster[2].isDefault = false;

  // 4. Hot-toggle hideInternalPresets = false exposes all presets immediately
  hideFlag = false;
  const unfiltered = await mockPresets.remoteExportList();
  assert.equal(unfiltered.presets.length, 5);

  // 5. Dispose losslessly restores original remoteExportList
  for (const fn of cleanups) fn();
  assert.equal(mockPresets.remoteExportList, origRemoteExportList);
});

test('rpc v1.0.0 round-trip: get -> refreshCatalog -> save strips legacy keys and persists new schema', async () => {
  const registered = [];
  let persistedDoc = {
    subagentPools: { deepseek: { explore: { model: 'ds-old', reasoningEffort: 'off' } } },
    fastPool: { deepseek: { model: 'ds-old', reasoningEffort: 'off' } },
  };
  const config = {
    providerPools: { get: () => persistedDoc.providerPools },
    subagentPools: { get: () => persistedDoc.subagentPools },
    fastPool: { get: () => persistedDoc.fastPool },
    roles: { get: () => persistedDoc.roles },
    roleScope: { get: () => persistedDoc.roleScope },
    hideInternalPresets: { get: () => persistedDoc.hideInternalPresets },
    limits: { get: () => persistedDoc.limits },
    strictNoSilentFallback: { get: () => persistedDoc.strictNoSilentFallback },
  };

  let listModelsCalls = 0;
  const mockCtx = {
    fiber: { entry: { id: 'iamtheboss' } },
    inject(_deps, cb) {
      cb({
        webServer: { register(spec) { registered.push(spec); return () => {}; } },
        connection: { requestRejection() { return undefined; } },
        effect(fn) { return fn(); },
      });
    },
    get(key) {
      if (key === 'llm') {
        return {
          listProviders: () => [{ id: 'deepseek-official', name: 'DeepSeek' }],
          listConfigurableProviders: () => [{ provider: 'deepseek-official', declared: true, settingsPath: ['p'] }],
          listModels: async () => {
            listModelsCalls += 1;
            return [{ id: 'deepseek-chat', name: 'DeepSeek Chat' }];
          },
          resolveModelInfo: async () => ({ id: 'deepseek-chat' }),
        };
      }
      if (key === 'configEditor') {
        return {
          async edit(_entry, updater) {
            persistedDoc = updater(persistedDoc);
          },
        };
      }
      return undefined;
    },
  };

  registerRpcRoute(mockCtx, config, { listSync: () => [], snapshotFileLocks: () => [] });

  const callRpc = async (payload) => {
    const bodyText = JSON.stringify(payload);
    let bodyOut = '';
    await registered[0].handler(
      { method: 'POST', async *[Symbol.asyncIterator]() { yield Buffer.from(bodyText, 'utf8'); } },
      { writeHead() {}, end(chunk) { bodyOut = String(chunk || ''); } },
    );
    return JSON.parse(bodyOut);
  };

  const get1 = await callRpc({ endpoint: 'get' });
  assert.equal(get1.ok, true);
  assert.equal(get1.value.providers[0].sourceType, 'api');
  assert.equal(get1.value.providers[0].models[0].supportsReasoning, false);
  assert.equal(get1.value.settings.providerPools['deepseek-official'].explore.model, 'ds-old');
  assert.ok(get1.value.roleScopeDefaults.groups.handoff.includes('handoff_execution_manager'));
  assert.equal(listModelsCalls, 1);

  const refresh = await callRpc({ endpoint: 'refreshCatalog' });
  assert.equal(refresh.ok, true);
  assert.equal(typeof refresh.value.refreshedAt, 'number');
  assert.equal(listModelsCalls, 2);

  const nextSettings = structuredClone(get1.value.settings);
  nextSettings.hideInternalPresets = false;
  nextSettings.roleScope.enabled = false;
  nextSettings.providerPools['deepseek-official'].explore.model = 'deepseek-chat';

  const saveRes = await callRpc({ endpoint: 'save', settings: nextSettings });
  assert.equal(saveRes.ok, true);
  assert.equal('subagentPools' in persistedDoc, false);
  assert.equal('fastPool' in persistedDoc, false);
  assert.equal(saveRes.value.settings.hideInternalPresets, false);
  assert.equal(saveRes.value.settings.roleScope.enabled, false);
  assert.equal(saveRes.value.settings.providerPools['deepseek-official'].explore.model, 'deepseek-chat');
});

test('unified free provider adaptation: category mapping, legacy free-aggregate migration & resolveModelInfo fault isolation', async () => {
  assert.equal(providerForCategory('free'), 'free');
  assert.equal(providerForCategory('free-aggregate'), 'free');
  assert.equal(categoryForProvider('free'), 'free');
  assert.equal(categoryForProvider('free-aggregate'), 'free');

  const migrated = readSettingsSnapshot({
    providerPools: {
      'free-aggregate': {
        explore: { model: 'auto', reasoningEffort: 'none' },
        librarian: { model: 'deepseek-v4-1-flash', reasoningEffort: 'medium' },
        oracle: { model: 'qiniuapi/deepseek/deepseek-v4.1-flash-1017', reasoningEffort: 'high' },
      },
    },
    roles: {
      worker: { category: 'free', model: 'auto', reasoningEffort: 'none' },
      leader: { provider: 'free-aggregate', model: 'minimax-m4', reasoningEffort: 'high' },
    },
  });

  assert.equal('free-aggregate' in migrated.providerPools, false);
  assert.deepEqual(migrated.providerPools.free.explore, { model: 'aggregate/auto', reasoningEffort: 'none' });
  assert.deepEqual(migrated.providerPools.free.librarian, { model: 'aggregate/deepseek-v4-1-flash', reasoningEffort: 'medium' });
  assert.deepEqual(migrated.providerPools.free.oracle, { model: 'qiniuapi/deepseek/deepseek-v4.1-flash-1017', reasoningEffort: 'high' });
  assert.equal(migrated.roles.worker.provider, 'free');
  assert.equal(migrated.roles.worker.model, 'aggregate/auto');
  assert.equal(migrated.roles.leader.provider, 'free');
  assert.equal(migrated.roles.leader.model, 'aggregate/minimax-m4');

  const mockLlm = {
    listProviders: () => [{ id: 'free', name: 'free' }],
    listConfigurableProviders: () => [],
    listModels: async () => [
      { id: 'aggregate/auto', name: 'free聚合 / Auto（聚合 · 跨渠道）' },
      { id: 'code28~acc1/claude-plan-a', name: '可乐AI (1) / Claude Plan A' },
      { id: 'qiniuapi/deepseek/deepseek-v4.1-flash-1017', name: '七牛云 / DeepSeek V4.1 Flash' },
    ],
    resolveModelInfo: async (_provider, modelId) => {
      if (modelId === 'code28~acc1/claude-plan-a') {
        throw new Error('SINGLE_MODEL_RESOLVE_FAILED');
      }
      return {
        id: modelId,
        reasoning: { efforts: [{ id: 'none' }, { id: 'high' }], defaultEffort: 'high' },
      };
    },
  };

  const catalog = await listProviderCatalog({ get: (k) => (k === 'llm' ? mockLlm : undefined) }, {
    forceRefresh: true,
    settings: migrated,
  });
  assert.equal(catalog.length, 1);
  assert.equal(catalog[0].id, 'free');
  assert.equal(catalog[0].status, 'ready');
  assert.equal(catalog[0].models.length, 3);
  assert.equal(catalog[0].models[1].id, 'code28~acc1/claude-plan-a');
  assert.equal(catalog[0].models[1].supportsReasoning, false);
  assert.equal(catalog[0].models[2].supportsReasoning, true);

  const categories = deriveCategoryCatalogFromProviders(catalog);
  const freeCat = categories.find((c) => c.id === 'free');
  assert.equal(freeCat.provider, 'free');
  assert.equal(freeCat.available, true);
  assert.equal(freeCat.models.length, 3);
});

test('client.js renders grouped free sub-provider selector and separates error vs unconfigured providers', async () => {
  const code = fs.readFileSync(path.join(PKG_DIR, 'lib/client.js'), 'utf8');
  let loadedModule;
  const slotsRegistered = [];

  function flattenTree(node, out = []) {
    if (node == null || typeof node === 'boolean') return out;
    if (Array.isArray(node)) {
      for (const item of node) flattenTree(item, out);
      return out;
    }
    if (typeof node === 'object') {
      out.push(node);
      if (Array.isArray(node.children)) flattenTree(node.children, out);
    }
    return out;
  }

  const sampleSettings = {
    providerPools: { free: { explore: { model: 'aggregate/auto', reasoningEffort: '' }, librarian: { model: '', reasoningEffort: '' }, oracle: { model: '', reasoningEffort: '' } } },
    roles: { planner: { mode: 'followDefault', provider: '', model: '', reasoningEffort: '' }, manager: { followPlanner: true, mode: 'followDefault', provider: '', model: '', reasoningEffort: '' }, leader: { mode: 'followDefault', provider: '', model: '', reasoningEffort: '' }, worker: { mode: 'followDefault', provider: '', model: '', reasoningEffort: '' } },
    roleScope: { enabled: true, diagnostics: false, groups: {}, roles: {} },
    hideInternalPresets: true,
    limits: { maxLeaders: 2, maxWorkersPerLeader: 3, managerMaxGoalRounds: 24, leaderMaxGoalRounds: 16 },
    strictNoSilentFallback: true,
  };
  const stateValues = [
    'pools', false, false, null, false, '', '', '', '',
    [
      {
        id: 'free',
        name: 'free',
        sourceType: 'plugin',
        status: 'ready',
        models: [
          { id: 'aggregate/auto', name: 'free聚合 / Auto', efforts: [], supportsReasoning: false },
          { id: 'code28~acc1/claude-plan-a', name: '可乐AI (1) / Claude Plan A', efforts: [], supportsReasoning: false },
        ],
      },
      { id: 'empty-account', name: 'DeepSeek Account', sourceType: 'api', status: 'ready', models: [] },
      { id: 'broken-api', name: 'Broken API', sourceType: 'api', status: 'error', errorMessage: 'boom', models: [] },
      { id: 'openai', name: 'OpenAI', sourceType: 'api', status: 'unconfigured', configurable: { settingsNs: 'llm-pi-ai', settingsPath: [] }, models: [] },
    ],
    { groups: {}, roles: {} },
    sampleSettings,
    sampleSettings,
    [],
    [],
    true,
    'plannerSubagent',
  ];
  let idx = 0;

  const mockReact = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (init) => (idx < stateValues.length
      ? [stateValues[idx++], () => {}]
      : [typeof init === 'function' ? init() : init, () => {}]),
    useEffect: () => {},
    useLayoutEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useRef: (v) => ({ current: v }),
    useSyncExternalStore: (_sub, snap) => snap(),
  };

  const sandbox = {
    window: {
      __ModuleLoader__: { load(mod) { loadedModule = mod; } },
      addEventListener() {},
      removeEventListener() {},
    },
    Object,
    Array,
    Map,
    Set,
    JSON,
    Error,
    TypeError,
    Number,
    String,
    Boolean,
    Promise,
    structuredClone,
    console,
    fetch: async () => ({ ok: true, text: async () => JSON.stringify({ ok: true, value: {} }) }),
  };

  vm.runInNewContext(code, sandbox);
  const clientExports = loadedModule.factory((id) => {
    if (id === 'react') return mockReact;
    throw new Error(`unexpected require: ${id}`);
  });

  clientExports.apply({
    locale: { bind: () => (k) => k, register: () => () => {} },
    slots: {
      inject: (_name, cb) => {
        const res = cb();
        if (res && typeof res[Symbol.iterator] === 'function') [...res];
        return () => {};
      },
      register: (opts, comp) => {
        slotsRegistered.push({ opts, comp });
        return () => {};
      },
    },
    sessions: { open() {} },
    effect: (fn) => fn(),
    inject: () => {},
  });

  const settingsSlot = slotsRegistered.find((s) => s.opts.name === 'settings.section' && s.opts.id === 'iamtheboss');
  assert.ok(settingsSlot);

  function expand(node) {
    if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') return node;
    if (Array.isArray(node)) return node.map(expand);
    if (typeof node.type === 'function') {
      return expand(node.type({ ...(node.props || {}), children: node.children }));
    }
    return { ...node, children: (node.children || []).map(expand) };
  }

  const injectedProps = typeof settingsSlot.opts.inject === 'function' ? settingsSlot.opts.inject() : {};
  const tree = expand(mockReact.createElement(settingsSlot.comp, injectedProps));
  const nodes = flattenTree(tree);
  const options = nodes.filter((n) => n.type === 'option');
  const optionLabels = options.map((o) => (o.children || []).join(''));
  assert.ok(optionLabels.includes('Auto (free聚合)'));
  assert.ok(optionLabels.includes('Claude Plan A (可乐AI (1))'));
  assert.equal(nodes.filter((n) => n.type === 'optgroup').length, 0);
  assert.equal(nodes.filter((n) => n.type === 'select' && n.props['aria-label'] === '筛选 free 二级渠道').length, 0);

  const textChunks = [];
  (function collectText(n) {
    if (typeof n === 'string') textChunks.push(n);
    else if (Array.isArray(n)) n.forEach(collectText);
    else if (n && typeof n === 'object' && Array.isArray(n.children)) n.children.forEach(collectText);
  })(tree);
  const allText = textChunks.join('\n');
  assert.equal(allText.includes('DeepSeek Account'), false);
  assert.match(allText, /无模型 1/);
  assert.match(allText, /异常供应商 \(1\)/);
  assert.match(allText, /未配置的宿主内置供应商 \(1\)/);
});

test('real DSH runtime: switching standard (with prior model/selection) -> orch-planner activates planMode without reentry error and syncs planner model', async () => {
  const { Context } = await import('@deepseek-ai/cordis');
  const { default: Loader } = await import('@deepseek-ai/cordis-plugin-loader');
  const { default: SessionService } = await import('@deepseek-ai/dsh-session');
  const { default: SessionProjections } = await import('@deepseek-ai/dsh-session-projection');
  const { default: SystemPrompt } = await import('@deepseek-ai/dsh-system-prompt');
  const { default: ToolsService } = await import('@deepseek-ai/dsh-tools');
  const { default: AgentRegistry } = await import('@deepseek-ai/dsh-agent');
  const { default: AgentLoop } = await import('@deepseek-ai/dsh-agent-loop');
  const { default: AgentPresetRegistry } = await import('@deepseek-ai/dsh-agent-preset-registry');

  const tmpDir = fs.mkdtempSync('/tmp/iamtheboss-real-sync-');
  const ctx = new Context();
  const warnings = [];
  ctx.logger = { warn: (m) => warnings.push(String(m)), info: () => {}, error: () => {}, debug: () => {} };
  ctx.baseUrl = `file://${path.join(PKG_DIR, 'package.json')}`;
  ctx.provide('llm', {
    async resolveCallConfig(q) { return q; },
    async resolveModelInfo() {
      return { id: 'gemini-4-neon', reasoning: { efforts: [{ id: 'high' }, { id: 'xhigh' }], defaultEffort: 'high' } };
    },
    listProviders() { return [{ id: 'agy-acp', name: 'Antigravity' }]; },
    listModels() { return []; },
  });
  ctx.provide('storageDomain', {
    resolve: (domain) => ({ file: (name) => path.join(tmpDir, `${domain}-${name}.json`) }),
  });

  ctx.plugin(Loader, {});
  ctx.plugin(SessionProjections);
  ctx.plugin(SessionService);
  ctx.plugin(SystemPrompt);
  ctx.plugin(ToolsService);
  ctx.plugin(AgentRegistry);
  ctx.plugin(AgentLoop);
  ctx.plugin(AgentPresetRegistry, { default: 'standard' });

  try {
    await new Promise((resolve) => {
      ctx.inject(['sessionProjections', 'sessions', 'agents', 'agentPresets', 'tools', 'systemPrompt'], resolve);
    });
    await ctx.agentPresets.register({ id: 'standard', name: 'Standard', plugins: [] });
    await ctx.agentPresets.register({
      id: ROLE_IDS.PLANNER,
      name: 'Planning Manager',
      plugins: [
        { id: 'plan-mode', name: '@deepseek-ai/dsh-plan-mode', isolate: { planMode: true }, config: { section: 'Plan section' } },
      ],
    });

    const ticketStore = createTicketStore(ctx);
    await ticketStore.init();
    const config = {
      roles: {
        planner: { mode: 'explicit', provider: 'agy-acp', model: 'gemini-4-neon', reasoningEffort: 'high' },
      },
    };
    installPlanAutoMode(ctx, ticketStore);
    installPlannerModelSync(ctx, config, ticketStore);

    // 1. User starts in standard, manually picks a model first, then switches to orch-planner before turn 1
    const { agent: a1 } = await ctx.agents.create({
      sessionId: 'real-s1',
      agentOptions: { provider: 'free', model: 'qiniuapi/deepseek/deepseek-v4.1-flash-1017' },
      meta: { cwd: tmpDir, agentPreset: 'standard' },
      setup: async (agentCtx) => { await ctx.agentPresets.mount(agentCtx, 'standard'); },
    });
    a1.model.select({ provider: 'free', model: 'baizhi/deepseek-flash' });
    await ctx.agentPresets.select(a1, ROLE_IDS.PLANNER);
    await new Promise((r) => setTimeout(r, 40));

    assert.deepEqual(a1.model.current(), {
      provider: 'agy-acp',
      model: 'gemini-4-neon',
      reasoningEffort: 'high',
    });
    assert.equal(ctx.agentPresets.serviceFor(a1, 'planMode')?.get(a1)?.active, true);
    assert.deepEqual(warnings, []);

    // 2. Toggle orch-planner -> standard (change model) -> orch-planner again before turn 1
    await ctx.agentPresets.select(a1, 'standard');
    a1.model.select({ provider: 'free', model: 'sensenova/glm-5.3' });
    await ctx.agentPresets.select(a1, ROLE_IDS.PLANNER);
    await new Promise((r) => setTimeout(r, 40));
    assert.deepEqual(a1.model.current(), {
      provider: 'agy-acp',
      model: 'gemini-4-neon',
      reasoningEffort: 'high',
    });

    // 3. Explicit manual override *after* entering orch-planner must be respected if agent/created fires again before turn 1
    a1.model.select({ provider: 'agy-acp', model: 'gemini-4-hydrogen', reasoningEffort: 'xhigh' });
    await ctx.serial(a1.ctx, 'agent/created', { agent: a1, source: 'resume' });
    assert.deepEqual(a1.model.current(), {
      provider: 'agy-acp',
      model: 'gemini-4-hydrogen',
      reasoningEffort: 'xhigh',
    });

    // 4. Direct creation with orch-planner sets both planMode and planner model synchronously by create completion
    const { agent: a2 } = await ctx.agents.create({
      sessionId: 'real-s2',
      agentOptions: { provider: 'free', model: 'qiniuapi/deepseek/deepseek-v4.1-flash-1017' },
      meta: { cwd: tmpDir, agentPreset: ROLE_IDS.PLANNER },
      setup: async (agentCtx) => { await ctx.agentPresets.mount(agentCtx, ROLE_IDS.PLANNER); },
    });
    assert.equal(ctx.agentPresets.serviceFor(a2, 'planMode')?.get(a2)?.active, true);
    assert.deepEqual(a2.model.current(), {
      provider: 'agy-acp',
      model: 'gemini-4-neon',
      reasoningEffort: 'high',
    });

    // 5. After exit_plan_mode exits plan mode in a handoff turn, turn/end automatically re-activates plan mode
    const a2PlanMode = ctx.agentPresets.serviceFor(a2, 'planMode');
    a2.session.append('turn/start', { turn: 1 });
    a2.session.append('step/start', { turn: 1, step: 1 });
    a2.session.append('plan/mode', { active: false });
    assert.equal(a2PlanMode.get(a2).active, false);
    // Mid-turn pre-step (e.g. handoff_execution_manager step) must stay exited
    await ctx.waterfall(a2.ctx, 'agent/pre-step', { agent: a2, signal: new AbortController().signal }, async () => ({ kind: 'allow', messages: [] }));
    assert.equal(a2PlanMode.get(a2).active, false);
    // Once turn ends, plan mode automatically re-enters for subsequent boss communication
    a2.session.append('turn/end', { turn: 1, reason: { kind: 'completed' } });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(a2PlanMode.get(a2).active, true);

    // 6. Explicit /plan off is respected across turn/end and agent/pre-step
    a2.session.append('command/run', { commandId: 'manual-off-1', name: 'plan', args: 'off' });
    a2PlanMode.set(a2, false);
    a2.session.append('command/done', { commandId: 'manual-off-1', kind: 'success' });
    a2.session.append('turn/start', { turn: 2 });
    await ctx.waterfall(a2.ctx, 'agent/pre-step', { agent: a2, signal: new AbortController().signal }, async () => ({ kind: 'allow', messages: [] }));
    a2.session.append('turn/end', { turn: 2, reason: { kind: 'completed' } });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(a2PlanMode.get(a2).active, false);
  } finally {
    await ctx.stop?.();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});


