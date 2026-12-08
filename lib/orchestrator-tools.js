import { defineTool } from '@deepseek-ai/dsh-tools';
import {
  ROLE_IDS,
  normalizeSubagentTier,
  preflightRoute,
  readSettingsSnapshot,
  resolveTargetRoute,
} from './config.js';
import { resolveSessionPresetId } from './guards.js';
import {
  createManagedSession,
  currentAgentSelection,
  receiptMeta,
  receiptProperties,
  receiptText,
  sendToManagedSession,
  sessionReference,
  sessionState,
} from './session/session-core.js';
import { truncateText } from './tickets.js';

function assertCallerRole(ctx, ticketStore, exec, allowedRoles, toolName) {
  if (!exec?.agent) throw new Error(`${toolName} 必须在会话内调用`);
  const preset = resolveSessionPresetId(ctx, ticketStore, exec.agent);
  if (!allowedRoles.includes(preset)) {
    throw new Error(`[Iamtheboss 越权拦截] ${toolName} 仅允许 ${allowedRoles.join('/')} 调用，当前会话模式为 ${preset || 'standard'}。`);
  }
  return preset;
}

function parseOverrideArgs(args) {
  if (!args || typeof args !== 'object') return undefined;
  const { category, provider, model, reasoningEffort, reasoning_effort } = args;
  if (!category && !provider && !model && reasoningEffort === undefined && reasoning_effort === undefined) {
    return undefined;
  }
  return {
    ...(category ? { category } : {}),
    ...(provider ? { provider } : {}),
    ...(model ? { model } : {}),
    ...(reasoningEffort !== undefined ? { reasoningEffort } : reasoning_effort !== undefined ? { reasoningEffort: reasoning_effort } : {}),
  };
}

function readDefaultSelection(ctx) {
  try {
    return ctx?.get?.('agentDefaultModel')?.currentSelection?.();
  } catch {
    return undefined;
  }
}

function buildSessionOutputSchema() {
  return {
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
      provider: { type: 'string' },
      model: { type: 'string' },
      reasoningEffort: { type: 'string' },
      ...receiptProperties,
    },
  };
}

function waitBudgetMs(requested, fallback = 120_000) {
  const MAX_MS = 300_000;
  if (typeof requested !== 'number' || !Number.isFinite(requested) || requested <= 0) return fallback;
  return Math.max(1, Math.min(Math.trunc(requested), MAX_MS));
}

function formatBoardNodes(ctx, ticketStore, callerId, callerRole, includeClosed = true) {
  const all = ticketStore.listSync();
  const callerTicket = ticketStore.getSync(callerId);
  const rootId = callerTicket?.rootSessionId || callerId;

  const filtered = all.filter((t) => {
    if (!includeClosed && t.status !== 'active') return false;
    if (callerRole === ROLE_IDS.LEADER) {
      return t.sessionId === callerId || t.parentSessionId === callerId;
    }
    return t.rootSessionId === rootId || t.parentSessionId === callerId || t.sessionId === callerId;
  });

  const nodes = filtered.map((t) => ({
    sessionId: t.sessionId,
    role: t.role,
    parentSessionId: t.parentSessionId,
    rootSessionId: t.rootSessionId,
    title: t.title || '',
    taskSummary: t.taskSummary || '',
    lastReport: t.lastReport || '',
    status: t.status,
    liveState: sessionState(ctx, t.sessionId),
    provider: t.provider,
    model: t.model,
    reasoningEffort: t.reasoningEffort || '',
    allowedPaths: t.allowedPaths || [],
    failCount: t.failCount || 0,
    needsOracle: (t.failCount || 0) >= 2,
    closedReason: t.closedReason || '',
    updatedAt: t.updatedAt,
  }));

  const trackedSet = new Set(nodes.map((n) => n.sessionId));
  const fileLocks = ticketStore.snapshotFileLocks().filter((l) => trackedSet.has(l.holder) || l.holder === callerId);
  const activeCount = nodes.filter((n) => n.status === 'active' && n.sessionId !== callerId).length;
  const needsOracleCount = nodes.filter((n) => n.needsOracle).length;

  return {
    rootSessionId: rootId,
    total: nodes.length,
    activeCount,
    needsOracleCount,
    nodes,
    fileLocks,
  };
}

export function registerOrchestratorTools(ctx, config, ticketStore) {
  // 1. handoff_execution_manager (Planning Manager -> Execution Manager)
  ctx.tools.register(defineTool({
    name: 'handoff_execution_manager',
    description: '思考主管在需求追问（grill）、Pre-Plan 预检与全局 Plan 经用户确认后，自动创建同等强力模型 + max 思考强度的「执行主管」新会话并注入 Plan 开跑 goal。',
    parameters: {
      plan: { type: 'string', required: true, description: '经用户确认后的完整可执行全局 Plan（包含目标、模块拆分、内容定稿策略与验收标准）。' },
      title: { type: 'string', description: '新执行主管会话的侧栏标题。' },
      workspacePath: { type: 'string', description: '工作区绝对路径（默认当前工作区）。' },
      userConfirmed: { type: 'boolean', required: true, description: '必须为 true：仅当用户明确确认 Plan 后才可调用交接。' },
      acceptanceCriteria: { type: 'array', items: { type: 'string' }, description: '可选：结构化验收标准清单（自动注入执行主管任务单）。' },
      disjointModules: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            title: { type: 'string', required: true },
            allowedPaths: { type: 'array', items: { type: 'string' }, required: true },
          },
        },
        description: '可选：互不重叠的并行模块与授权写路径切片清单。',
      },
      provider: { type: 'string', description: '可选单次点名覆写供应商 ID（不写则继承思考主管当前同等强模型）。' },
      category: { type: 'string', description: '旧版别名（兼容保留）：可选单次点名覆写供应商大类；优先使用 provider。' },
      model: { type: 'string', description: '可选单次点名覆写模型 ID。' },
      reasoningEffort: { type: 'string', description: '可选单次点名思考强度（默认 max）。' },
    },
    output: {
      schema: buildSessionOutputSchema(),
      presentationMeta: (_args, value) => ({
        sessionId: value.sessionId,
        ...receiptMeta(value),
        ...(typeof value.title === 'string' ? { title: value.title } : {}),
      }),
      render: (_args, value) => [{
        type: 'text',
        text: `已交接给执行主管会话：${sessionReference(value.title, value.sessionId)} (${value.provider}/${value.model}${value.reasoningEffort ? ` · ${value.reasoningEffort}` : ''})\n${receiptText(value)}`,
      }],
    },
    async execute(args, exec) {
      assertCallerRole(ctx, ticketStore, exec, [ROLE_IDS.PLANNER], 'handoff_execution_manager');
      if (args.userConfirmed !== true) {
        throw new Error('交接执行主管前必须先向用户展示全局 Plan 并取得明确确认（userConfirmed 必须为 true）。');
      }
      const settings = readSettingsSnapshot(config);
      const callerSelection = currentAgentSelection(ctx, exec.agent);
      const route = resolveTargetRoute(settings, {
        roleKey: 'manager',
        callerSelection,
        defaultSelection: readDefaultSelection(ctx),
        override: parseOverrideArgs(args),
      });
      const agentOptions = await preflightRoute(ctx, route, exec.signal);
      const plannerId = String(exec.agent.session.header.id);
      const goalRounds = settings.limits.managerMaxGoalRounds;
      const resolvedTitle = args.title?.trim() || '执行主管 · 全局统筹';

      const criteriaBlock = Array.isArray(args.acceptanceCriteria) && args.acceptanceCriteria.length > 0
        ? ['## 结构化验收标准', ...args.acceptanceCriteria.map((c, i) => `${i + 1}. ${String(c)}`), ''].join('\n')
        : '';
      const modulesBlock = Array.isArray(args.disjointModules) && args.disjointModules.length > 0
        ? [
            '## 并行模块切片与路径边界',
            ...args.disjointModules.map((m) => `- **${m.title}**: \`${(m.allowedPaths || []).join(', ')}\``),
            '',
          ].join('\n')
        : '';

      const handoffPrompt = [
        '【执行主管交接任务单】',
        `上游思考主管会话 ID: ${plannerId}`,
        `全局 Goal 轮数预算上限: ${goalRounds}`,
        '',
        '## 已由用户确认的全局 Plan',
        String(args.plan || '').trim(),
        '',
        criteriaBlock,
        modulesBlock,
        '## 执行主管强制工作流契约',
        `1. 先调用 DSH 自带目标工具 create_goal(max_goal_rounds=${goalRounds}) 立项全局目标。`,
        '2. **自动分诊与快道派发（严禁询问老板是否派发）**：',
        '   - 轻量只读查询或单点状态检查：调用 `role_subagent(tier="explore")`；外部文档查证调 `tier="librarian"`；架构或连续失败疑难会诊调 `tier="oracle"`；',
        '   - 单步施工/纯工程脚本（如构建、同步、格式转换、单点修复，无多模块协调或复杂设计决策）：可直接调用 `spawn_worker(wait=false, allowedPaths=[...])` 跳过小组长直派员工（传索引文件路径与验收命令，避免把大清单全文复制）；',
        '   - 多模块并行、成批独立任务或需深度内容/设计定稿：调用 `spawn_group_leader(wait=false)` 派生「小组长」独立会话，各组 `allowedPaths` 互不重叠。',
        '3. **所有核验只做一次（严禁跨层重复核查）**：全链条中任何前置核查与后置验收均只执行一次。Plan 已附上游实测路径/字节/哈希基线时，下游直接信任引用不再重查；下级或脚本已输出完整校验（退出码 0 及实测指标）时，上级直接采信收口，严禁再开 `role_subagent` 重验。',
        '4. **连续失败 2 次触发 Oracle 会诊**：若同一子任务/员工连续失败 2 次（`failCount >= 2` / `needsOracle: true`），严禁盲目重试，立即调用 `role_subagent(tier="oracle")` 做只读根因诊断后调整方案再派发。',
        '5. **并发等待与即时响应 `grill-me`**：调用 `spawn_group_leader` / `spawn_worker` 一律传 `wait: false`，派完多路后优先用 `role_wait(mode="any", timeoutMs=120000)` 聚合等待（任一小组长发来 `grill-me` 提问或完成即刻唤醒，再用 `role_send` 作答）；可用 `role_board` 随时查看全树状态与清理僵死票据。',
        '6. **总检交付**：收齐全部下级实测验收证据后，调用 `update_goal(action="complete")` 结束 Goal 并向用户提交精炼结果。',
      ].filter(Boolean).join('\n');

      const result = await createManagedSession(ctx, exec, {
        prompt: handoffPrompt,
        workspacePath: args.workspacePath,
        title: resolvedTitle,
        presetId: ROLE_IDS.MANAGER,
        agentOptions,
        wait: false,
        autoApprove: true,
        autoEnableCommunication: true,
        onCreatedSession: async ({ sessionId, cwd }) => {
          const now = Date.now();
          await ticketStore.put({
            sessionId,
            role: ROLE_IDS.MANAGER,
            parentSessionId: plannerId,
            rootSessionId: plannerId,
            workspace: cwd,
            title: resolvedTitle,
            taskSummary: truncateText(args.plan, 240),
            lastReport: '',
            category: route.category,
            provider: agentOptions.provider,
            model: agentOptions.model,
            reasoningEffort: agentOptions.reasoningEffort || '',
            allowedPaths: [],
            goalBudget: goalRounds,
            failCount: 0,
            closedReason: '',
            status: 'active',
            createdAt: now,
            updatedAt: now,
          });
        },
        onCreateFailed: async (sessionId, err) => {
          await ticketStore.closeTicket(sessionId, 'failed', 'create_failed', err?.message || String(err));
        },
      });
      return {
        ...result,
        provider: agentOptions.provider,
        model: agentOptions.model,
        ...(agentOptions.reasoningEffort ? { reasoningEffort: agentOptions.reasoningEffort } : {}),
      };
    },
  }));

  // 2. spawn_group_leader (Execution Manager -> Group Leader)
  ctx.tools.register(defineTool({
    name: 'spawn_group_leader',
    description: '执行主管将独立模块或成批任务单元派发给新的「小组长」独立会话。小组长将先以 high 思考完成方案与关键内容定稿，再建组内 goal 并分派员工。',
    parameters: {
      title: { type: 'string', required: true, description: '小组长侧栏标题，一眼可辨负责模块。' },
      brief: { type: 'string', required: true, description: '自包含任务单：目标、已查实背景、本组负责范围、验收标准与升级条件。' },
      allowedPaths: {
        type: 'array',
        items: { type: 'string' },
        description: '本小组长及下属员工允许写入的工作区相对或绝对路径白名单（建议各组互不相交）。',
      },
      workspacePath: { type: 'string', description: '工作区绝对路径（默认当前工作区）。' },
      wait: { type: 'boolean', description: '是否等待小组长首轮结束（并行派发多个小组长时请传 false，派完后统一 role_wait）。' },
      timeoutMs: { type: 'number', description: '等待超时毫秒（建议 >= 120000）。' },
      provider: { type: 'string', description: '可选单次点名供应商 ID（如 deepseek-official / agy-acp / openai-codex / 自定义供应商；不写则按角色配置或跟随当前会话模型）。' },
      category: { type: 'string', description: '旧版别名（兼容保留）：可选单次点名大类；优先使用 provider。' },
      model: { type: 'string', description: '可选单次点名模型 ID。' },
      reasoningEffort: { type: 'string', description: '可选单次点名思考强度（默认 high）。' },
    },
    output: {
      schema: buildSessionOutputSchema(),
      presentationMeta: (_args, value) => ({
        sessionId: value.sessionId,
        ...receiptMeta(value),
        ...(typeof value.title === 'string' ? { title: value.title } : {}),
      }),
      render: (_args, value) => [{
        type: 'text',
        text: `已派发小组长：${sessionReference(value.title, value.sessionId)} (${value.provider}/${value.model}${value.reasoningEffort ? ` · ${value.reasoningEffort}` : ''})\n${receiptText(value)}`,
      }],
    },
    async execute(args, exec) {
      assertCallerRole(ctx, ticketStore, exec, [ROLE_IDS.MANAGER], 'spawn_group_leader');
      const managerId = String(exec.agent.session.header.id);
      const settings = readSettingsSnapshot(config);
      const activeCount = ticketStore.countActiveChildren(managerId, ROLE_IDS.LEADER);
      if (activeCount >= settings.limits.maxLeaders) {
        throw new Error(`[并发限流] 当前执行主管已有 ${activeCount} 个活跃小组长会话（上限 ${settings.limits.maxLeaders}）。请先等待现有小组长完成，或通过 role_board 收口已失联小组长后再派新组长。`);
      }

      const route = resolveTargetRoute(settings, {
        roleKey: 'leader',
        callerSelection: currentAgentSelection(ctx, exec.agent),
        defaultSelection: readDefaultSelection(ctx),
        override: parseOverrideArgs(args),
      });
      const agentOptions = await preflightRoute(ctx, route, exec.signal);
      const goalRounds = settings.limits.leaderMaxGoalRounds;
      const allowedPaths = Array.isArray(args.allowedPaths) ? args.allowedPaths.map((p) => String(p).trim()).filter(Boolean) : [];
      const managerTicket = ticketStore.getSync(managerId);

      const leaderPrompt = [
        '【小组长任务单】',
        `上级执行主管会话 ID: ${managerId}`,
        `组内 Goal 轮数预算上限: ${goalRounds}`,
        `本组授权写路径白名单: ${allowedPaths.length > 0 ? allowedPaths.join(', ') : '(按工作区最小范围自律)'}`,
        '',
        '## 任务详情',
        String(args.brief || '').trim(),
        '',
        '## 小组长强制工作流契约（务必依次执行）',
        '1. **所有核验只做一次（复用上游基线）**：上游任务单已给出只读核查基线与索引文件路径时直接信任引用，**严禁再开 `role_subagent` 重查同一批只读输入**；仅对缺失事实或命令行检查调 `role_subagent(tier="explore")` 一次查清。核心架构方案、接口契约、关键文案与资产选取必须由你本体思考定稿。',
        `2. **如有需要 grill-me，由执行主管回答**：小组长严禁向用户弹窗提问（ask_user_question 已禁用）。若遇到模糊决策或需 grill-me 澄清，整理好问题与选项后立即调用 role_send(targetSessionId=${JSON.stringify(managerId)}, status="progress", wait=false, message=...) 发给执行主管，并直接结束本轮等待执行主管回复。`,
        `3. **再立项组内 Goal**：内容定稿后调用 DSH 自带目标工具 create_goal(max_goal_rounds=${goalRounds})。`,
        '4. **最后自动异步分派下级（严禁询问老板是否派发）**：纯辅助杂活调 `role_subagent(tier="explore")`; 独立单件施工调 `spawn_worker(wait=false)`（在 `brief` 中传索引文件路径、现成内容/已选图片路径、`allowedPaths` 白名单与自带校验的验收命令，避免全文复制超长清单），多路员工优先用 `role_wait(mode="any", timeoutMs=120000)` 并发等待。',
        '5. **连续失败 2 次触发 Oracle 会诊**：若同一员工任务连续失败 2 次（`failCount >= 2`），停止盲目重派，调用 `role_subagent(tier="oracle")` 做只读根因诊断再调整施工指令。',
        `6. **单次验收直接收口**：员工输出已含完整退出码与实测校验结果时直接采信收口（严禁再派 role_subagent 重复核验；全链所有核验只做一次），调用 update_goal(action="complete") 后立即调用 role_send(targetSessionId=${JSON.stringify(managerId)}, status="completed"|"failed", wait=false, message=...) 汇报执行主管。`,
      ].join('\n');

      const result = await createManagedSession(ctx, exec, {
        prompt: leaderPrompt,
        workspacePath: args.workspacePath,
        title: args.title,
        presetId: ROLE_IDS.LEADER,
        agentOptions,
        wait: args.wait === true,
        timeoutMs: args.timeoutMs,
        autoApprove: true,
        autoEnableCommunication: true,
        onCreatedSession: async ({ sessionId, cwd }) => {
          const now = Date.now();
          await ticketStore.put({
            sessionId,
            role: ROLE_IDS.LEADER,
            parentSessionId: managerId,
            rootSessionId: managerTicket?.rootSessionId || managerId,
            workspace: cwd,
            title: String(args.title || '').trim(),
            taskSummary: truncateText(args.brief, 240),
            lastReport: '',
            category: route.category,
            provider: agentOptions.provider,
            model: agentOptions.model,
            reasoningEffort: agentOptions.reasoningEffort || '',
            allowedPaths,
            goalBudget: goalRounds,
            failCount: 0,
            closedReason: '',
            status: 'active',
            createdAt: now,
            updatedAt: now,
          });
        },
        onCreateFailed: async (sessionId, err) => {
          await ticketStore.closeTicket(sessionId, 'failed', 'create_failed', err?.message || String(err));
        },
      });
      return {
        ...result,
        provider: agentOptions.provider,
        model: agentOptions.model,
        ...(agentOptions.reasoningEffort ? { reasoningEffort: agentOptions.reasoningEffort } : {}),
      };
    },
  }));

  // 3. spawn_worker (Execution Manager or Group Leader -> Worker)
  ctx.tools.register(defineTool({
    name: 'spawn_worker',
    description: '执行主管（单步纯工程快道）或小组长将已定稿内容的单个明确单元派发给快速执行「员工」独立会话（low/off 思考强度）。建议传 wait=false 后用 role_wait 或 session_wait 等待；员工完成后调用 role_send 回报直属上级。',
    parameters: {
      title: { type: 'string', required: true, description: '员工侧栏标题（如：员工·核心模块测试修复）。' },
      brief: { type: 'string', required: true, description: '已定稿的完整施工指令：优先传基线索引文件路径与构建/校验规则（避免复制超长清单）、已选定资产或参考路径、以及精确验收命令与通过标准。' },
      allowedPaths: {
        type: 'array',
        required: true,
        items: { type: 'string' },
        description: '必填：授权该员工写入的文件或目录白名单（ScopeLock 硬拦截越界写入）。',
      },
      workspacePath: { type: 'string', description: '工作区绝对路径（默认自动继承并绑定当前工作区）。' },
      wait: { type: 'boolean', description: '是否阻塞等待员工首轮结束（建议传 false，派发后改用 role_wait / session_wait 等待）。' },
      timeoutMs: { type: 'number', description: '等待超时毫秒。' },
      provider: { type: 'string', description: '可选单次点名快模型供应商 ID（不写则按角色或动态供应商模型池路由）。' },
      category: { type: 'string', description: '旧版别名（兼容保留）：可选单次点名快模型大类；优先使用 provider。' },
      model: { type: 'string', description: '可选单次点名快模型 ID。' },
      reasoningEffort: { type: 'string', description: '可选单次点名思考强度（默认 low/off）。' },
    },
    output: {
      schema: buildSessionOutputSchema(),
      presentationMeta: (_args, value) => ({
        sessionId: value.sessionId,
        ...receiptMeta(value),
        ...(typeof value.title === 'string' ? { title: value.title } : {}),
      }),
      render: (_args, value) => [{
        type: 'text',
        text: `已派发员工：${sessionReference(value.title, value.sessionId)} (${value.provider}/${value.model}${value.reasoningEffort ? ` · ${value.reasoningEffort}` : ''})\n${receiptText(value)}`,
      }],
    },
    async execute(args, exec) {
      assertCallerRole(ctx, ticketStore, exec, [ROLE_IDS.MANAGER, ROLE_IDS.LEADER], 'spawn_worker');
      const callerId = String(exec.agent.session.header.id);
      const allowedPaths = Array.isArray(args.allowedPaths)
        ? args.allowedPaths.map((p) => String(p).trim()).filter(Boolean)
        : [];
      if (allowedPaths.length === 0) {
        throw new Error('[ScopeLock] spawn_worker 必须提供非空的 allowedPaths 写路径白名单，防止员工越界改动。');
      }

      const settings = readSettingsSnapshot(config);
      const activeCount = ticketStore.countActiveChildren(callerId, ROLE_IDS.WORKER);
      if (activeCount >= settings.limits.maxWorkersPerLeader) {
        throw new Error(`[并发限流] 当前上级已有 ${activeCount} 个活跃员工会话（上限 ${settings.limits.maxWorkersPerLeader}）。请等待已有员工回报、复用已完成员工，或通过 role_board 收口僵死员工。`);
      }

      const route = resolveTargetRoute(settings, {
        roleKey: 'worker',
        callerSelection: currentAgentSelection(ctx, exec.agent),
        defaultSelection: readDefaultSelection(ctx),
        override: parseOverrideArgs(args),
      });
      const agentOptions = await preflightRoute(ctx, route, exec.signal);
      const callerTicket = ticketStore.getSync(callerId);

      const workerPrompt = [
        '【员工执行任务单】',
        `直属上级会话 ID: ${callerId}`,
        `授权写路径白名单 (ScopeLock): ${allowedPaths.join(', ')}`,
        '',
        '## 施工指令与已定稿内容',
        String(args.brief || '').trim(),
        '',
        '## 员工铁律',
        '1. 严格按上述已定稿内容与路径执行并运行指定验收命令；严禁自行更改上级已定稿的设计或架构方案、严禁擅自生成或替换核心资产、严禁向用户提问或向下派工。',
        '2. 如连续报错或缺少权限/素材导致无法执行，立即停手保留现场，不要盲猜重试。',
        `3. 完成后（或遇阻停手时）必须调用 role_send(targetSessionId=${JSON.stringify(callerId)}, status="completed"|"failed", wait=false, message=...) 汇报改动文件路径、命令退出码与实测输出并结束本轮。`,
      ].join('\n');

      const result = await createManagedSession(ctx, exec, {
        prompt: workerPrompt,
        workspacePath: args.workspacePath,
        title: args.title,
        presetId: ROLE_IDS.WORKER,
        agentOptions,
        wait: args.wait === true,
        timeoutMs: args.timeoutMs,
        autoApprove: true,
        autoEnableCommunication: true,
        onCreatedSession: async ({ sessionId, cwd }) => {
          const now = Date.now();
          await ticketStore.put({
            sessionId,
            role: ROLE_IDS.WORKER,
            parentSessionId: callerId,
            rootSessionId: callerTicket?.rootSessionId || callerId,
            workspace: cwd,
            title: String(args.title || '').trim(),
            taskSummary: truncateText(args.brief, 240),
            lastReport: '',
            category: route.category,
            provider: agentOptions.provider,
            model: agentOptions.model,
            reasoningEffort: agentOptions.reasoningEffort || '',
            allowedPaths,
            goalBudget: 0,
            failCount: 0,
            closedReason: '',
            status: 'active',
            createdAt: now,
            updatedAt: now,
          });
        },
        onCreateFailed: async (sessionId, err) => {
          await ticketStore.closeTicket(sessionId, 'failed', 'create_failed', err?.message || String(err));
        },
      });
      return {
        ...result,
        provider: agentOptions.provider,
        model: agentOptions.model,
        ...(agentOptions.reasoningEffort ? { reasoningEffort: agentOptions.reasoningEffort } : {}),
      };
    },
  }));

  // 4. role_send (Controlled parent-child reporting and serial queue reuse)
  ctx.tools.register(defineTool({
    name: 'role_send',
    description: '在四级协同链中向上级汇报结果（并标记本单 completed/failed 释放并发槽位与文件锁），或由上级向已有直属下级会话串行派入下一单（自动保留下级原本模型配置）。',
    parameters: {
      targetSessionId: { type: 'string', required: true, description: '目标会话 ID（下级汇报时填直属上级 ID；上级复派时填直属下级 ID）。' },
      message: { type: 'string', required: true, description: '汇报或续派消息正文。' },
      status: { type: 'string', enum: ['progress', 'completed', 'failed'], description: '下级向直属上级汇报时使用：completed/failed 会标记本单结束并立即释放并发名额与文件锁。' },
      allowedPaths: { type: 'array', items: { type: 'string' }, description: '上级串行复用同一员工发下一单时，可同步更新其允许写入的路径白名单。' },
      wait: { type: 'boolean', description: '是否等待目标轮次结束。' },
      timeoutMs: { type: 'number', description: '等待超时毫秒。' },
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
          failCount: { type: 'number' },
          needsOracle: { type: 'boolean' },
          ...receiptProperties,
        },
      },
      presentationMeta: (_args, value) => receiptMeta(value),
      render: (_args, value) => [{
        type: 'text',
        text: receiptText(value) + (value.needsOracle ? '\n[Oracle 升级提示] 该任务已连续失败 >= 2 次，建议上级调用 role_subagent(tier="oracle") 做只读根因会诊后再派发。' : ''),
      }],
    },
    async execute(args, exec) {
      if (!exec?.agent) throw new Error('role_send 必须在会话内调用');
      const callerId = String(exec.agent.session.header.id);
      const targetId = String(args.targetSessionId || '').trim();
      const callerTicket = ticketStore.getSync(callerId);
      const targetTicket = ticketStore.getSync(targetId);

      let isReportingUp = false;
      let isAssigningDown = false;
      let updatedCallerTicket;

      // Hierarchy check when either side is a Ticket-tracked session: only direct parent <-> child allowed
      if (callerTicket || targetTicket) {
        isReportingUp = Boolean(callerTicket && callerTicket.parentSessionId === targetId);
        isAssigningDown = Boolean(targetTicket && targetTicket.parentSessionId === callerId);
        if (!isReportingUp && !isAssigningDown) {
          const callerDesc = callerTicket ? callerTicket.role : 'root';
          const targetDesc = targetTicket ? targetTicket.role : 'unknown';
          throw new Error(`[Iamtheboss 层级通信拦截] ${callerId} (${callerDesc}) 与 ${targetId} (${targetDesc}) 不是直属上下级关系，严禁越级或同级跨组通信。`);
        }
        if (isReportingUp) {
          updatedCallerTicket = await ticketStore.recordReport(callerId, {
            status: args.status || 'progress',
            message: args.message,
          });
        }
        if (isAssigningDown) {
          const nextPatch = {
            status: 'active',
            closedReason: '',
            ...(targetTicket.taskSummary ? {} : { taskSummary: truncateText(args.message, 240) }),
          };
          if (Array.isArray(args.allowedPaths) && args.allowedPaths.length > 0) {
            nextPatch.allowedPaths = args.allowedPaths.map((p) => String(p).trim()).filter(Boolean);
          }
          await ticketStore.update(targetId, nextPatch);
        }
      }

      const targetLive = ctx.agents?.get?.(targetId);
      const avoidDeadlock = isReportingUp && args.wait === true && targetLive?.status === 'running';
      const sendResult = await sendToManagedSession(ctx, ticketStore, exec, {
        sessionId: targetId,
        message: args.message,
        wait: avoidDeadlock ? false : args.wait,
        timeoutMs: args.timeoutMs,
        autoApprove: true,
        autoEnableCommunication: true,
      });

      const failMeta = updatedCallerTicket
        ? {
            failCount: updatedCallerTicket.failCount,
            needsOracle: updatedCallerTicket.failCount >= 2,
          }
        : {};

      if (avoidDeadlock) {
        return {
          ...sendResult,
          ...failMeta,
          attributionNote: '上级当前正在运行中（可能正在 role_wait / session_wait 等待本会话）；消息已直接投递且跳过阻塞等待以防互锁，请立即结束本轮以接收上级回复。',
        };
      }
      return {
        ...sendResult,
        ...failMeta,
      };
    },
  }));

  // 5. role_subagent (Multi-tier subagent routed via dynamic multi-provider tiered pools; Planner, Manager & Group Leader)
  ctx.tools.register(defineTool({
    name: 'role_subagent',
    description: '（思考主管、执行主管与小组长可用）按「动态多供应商三级模型池」自动路由子智能体（未配置时自动跟随当前会话模型并按层级钳制思考强度）：explore（极速查搜/CLI）、librarian（文档/Web调研）、oracle（高阶架构会诊/Plan预检/连续失败根因诊断）。',
    parameters: {
      description: { type: 'string', required: true, description: '简短任务标题（3–6 词）。' },
      prompt: { type: 'string', required: true, description: '自包含的精确执行指令（所需上下文、路径与期望汇报格式）。' },
      tier: { type: 'string', enum: ['explore', 'librarian', 'oracle'], description: '专业层级：explore（默认，极速查搜）、librarian（文档调研）、oracle（架构会诊/Plan复核/故障诊断）。' },
      name: { type: 'string', description: '可选子智能体短名（小写字母/数字/连字符）。' },
      cwd: { type: 'string', description: '可选工作目录。' },
      provider: { type: 'string', description: '可选单次点名供应商 ID（不写则按设置页动态供应商模型池或跟随当前会话模型）。' },
      category: { type: 'string', description: '旧版别名（兼容保留）：可选单次点名大类；优先使用 provider。' },
      model: { type: 'string', description: '可选单次点名模型 ID。' },
      reasoning_effort: { type: 'string', description: '可选单次点名思考强度（默认取对应层级池设置）。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          kind: { type: 'string', required: true, const: 'activation' },
          name: { type: 'string', required: true },
          tier: { type: 'string', required: true },
          provider: { type: 'string', required: true },
          model: { type: 'string', required: true },
          reasoningEffort: { type: 'string' },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: `已派发 [${value.tier}] 子智能体 ${value.name} (${value.provider}/${value.model}${value.reasoningEffort ? ` · ${value.reasoningEffort}` : ''})`,
      }],
      presentationMeta: (_args, value) => ({
        kind: value.kind,
        name: value.name,
        tier: value.tier,
      }),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const callerRole = assertCallerRole(
        ctx,
        ticketStore,
        exec,
        [ROLE_IDS.PLANNER, ROLE_IDS.MANAGER, ROLE_IDS.LEADER],
        'role_subagent',
      );
      const subagents = ctx.get('subagents');
      if (!subagents) {
        throw new Error('宿主 `subagents` 服务不可用，无法启动子智能体。');
      }
      const settings = readSettingsSnapshot(config);
      const roleKey = callerRole === ROLE_IDS.PLANNER
        ? 'plannerSubagent'
        : callerRole === ROLE_IDS.MANAGER
          ? 'managerSubagent'
          : 'leaderSubagent';
      const subagentTier = normalizeSubagentTier(args.tier, 'explore') || 'explore';
      const route = resolveTargetRoute(settings, {
        roleKey,
        subagentTier,
        callerSelection: currentAgentSelection(ctx, exec.agent),
        defaultSelection: readDefaultSelection(ctx),
        override: parseOverrideArgs(args),
      });
      const agentOptions = await preflightRoute(ctx, route, exec.signal);
      exec.signal?.throwIfAborted();

      // 子智能体统一**继承父预设**：不传 agentPreset，dsh-subagent 会走
      // composeFrom(childCtx, parent.ctx)（见 dsh-subagent/lib/index.js:294,328）。
      // 原 `orch-subagent` 轻量预设已删除——它只作用于本插件的 role_subagent，
      // 而继承已能让子会话跟随父角色的瘦预设，多一份预设反而制造分叉。

      const tierNoteMap = {
        explore: '你是极速检索子智能体（Explore），直接返回精确路径、行号与命令实测证据，不赘述。',
        librarian: '你是文档与规范调研子智能体（Librarian），返回带出处路径或链接的结构化摘要。',
        oracle: '你是只读架构会诊顾问（Oracle）：聚焦根因定位、边界漏洞、路径冲突或最小修复策略，严禁直接改动业务文件。',
      };
      const plannerReadOnlyNote = callerRole === ROLE_IDS.PLANNER
        ? '\n[只读调研约束] 上级为思考主管，你处于严格只读调研/会诊阶段：严禁创建、修改、删除任何工作区文件或运行写操作命令，仅执行只读查询、文件读取与状态核查并返回精确路径与证据。'
        : '';

      const activation = await subagents.startActivation({
        provider: 'spawn',
        label: args.description,
        ...(args.name === undefined ? {} : { name: args.name }),
        ...(args.cwd === undefined ? {} : { cwd: args.cwd }),
        prompt: [{
          type: 'text',
          text: `${args.prompt}\n\n[执行要求] ${tierNoteMap[subagentTier]} 严禁调用任何子智能体/团队工具或向用户提问。${plannerReadOnlyNote}`,
        }],
        parent: exec.agent,
        agentOptions,
        maxDepth: 1,
        signal: exec.signal,
        delivery: 'parent',
      });

      return {
        kind: 'activation',
        name: activation.name,
        tier: subagentTier,
        provider: agentOptions.provider,
        model: agentOptions.model,
        ...(agentOptions.reasoningEffort ? { reasoningEffort: agentOptions.reasoningEffort } : {}),
      };
    },
  }));

  // 6. role_wait (Multi-child concurrent wait with immediate wakeup on role_send/turn_end)
  ctx.tools.register(defineTool({
    name: 'role_wait',
    description: '（执行主管与小组长可用）并发聚合等待多个直属下级会话：mode="any" 时任一下级结束轮次、汇报或发来 grill-me 提问即立刻唤醒，彻底避免逐个 session_wait 阻塞漏接消息。',
    parameters: {
      sessionIds: { type: 'array', items: { type: 'string' }, description: '要监听的直属下级会话 ID 列表（省略时自动监听当前全部活跃直属下级）。' },
      mode: { type: 'string', enum: ['any', 'all'], description: 'any（默认：任一就绪立即返回）或 all（全部就绪或终态返回）。' },
      timeoutMs: { type: 'number', description: '等待超时毫秒（默认 120000，上限 300000）。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          waitStatus: { type: 'string', enum: ['completed', 'timedOut', 'callerCancelled'], required: true },
          mode: { type: 'string', enum: ['any', 'all'], required: true },
          elapsedMs: { type: 'number', required: true },
          readySessionIds: { type: 'array', items: { type: 'string' }, required: true },
          pendingSessionIds: { type: 'array', items: { type: 'string' }, required: true },
          events: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                sessionId: { type: 'string', required: true },
                title: { type: 'string', required: true },
                role: { type: 'string', required: true },
                ticketStatus: { type: 'string', required: true },
                liveState: { type: 'string', required: true },
                reason: { type: 'string', required: true },
                failCount: { type: 'number', required: true },
                needsOracle: { type: 'boolean', required: true },
                lastReport: { type: 'string', required: true },
              },
            },
          },
        },
      },
      presentationMeta: (_args, value) => ({
        waitStatus: value.waitStatus,
        mode: value.mode,
        readyCount: value.readySessionIds.length,
        pendingCount: value.pendingSessionIds.length,
      }),
      render: (_args, value) => [{
        type: 'text',
        text: [
          `role_wait(${value.mode}) -> ${value.waitStatus} (${value.elapsedMs}ms) · 就绪 ${value.readySessionIds.length} / 待完成 ${value.pendingSessionIds.length}`,
          ...value.events.map((ev) => `- ${ev.title || ev.sessionId} [${ev.role}] ${ev.ticketStatus}/${ev.liveState} (${ev.reason})${ev.needsOracle ? ' [需Oracle会诊]' : ''}${ev.lastReport ? `：${ev.lastReport}` : ''}`),
        ].join('\n'),
      }],
    },
    async execute(args, exec) {
      assertCallerRole(ctx, ticketStore, exec, [ROLE_IDS.MANAGER, ROLE_IDS.LEADER], 'role_wait');
      const callerId = String(exec.agent.session.header.id);
      const mode = args.mode === 'all' ? 'all' : 'any';
      const budgetMs = waitBudgetMs(args.timeoutMs, 120_000);
      const startedAt = Date.now();

      await ticketStore.reconcile();

      let watchIds = Array.isArray(args.sessionIds)
        ? [...new Set(args.sessionIds.map((s) => String(s || '').trim()).filter(Boolean))]
        : [];
      if (watchIds.length === 0) {
        watchIds = ticketStore.listSync()
          .filter((t) => t.parentSessionId === callerId && t.status === 'active')
          .map((t) => t.sessionId);
      }

      if (watchIds.length === 0) {
        return {
          waitStatus: 'completed',
          mode,
          elapsedMs: 0,
          readySessionIds: [],
          pendingSessionIds: [],
          events: [],
        };
      }

      for (const sid of watchIds) {
        const tk = ticketStore.getSync(sid);
        if (tk && tk.parentSessionId !== callerId) {
          throw new Error(`[Iamtheboss 层级拦截] 会话 ${sid} 不是当前会话 ${callerId} 的直属下级，无法通过 role_wait 等待。`);
        }
      }

      const watchSet = new Set(watchIds);
      const readyReasons = new Map();

      const buildEventFor = (sid, reason) => {
        const tk = ticketStore.getSync(sid);
        return {
          sessionId: sid,
          title: tk?.title || '',
          role: tk?.role || 'unknown',
          ticketStatus: tk?.status || 'unknown',
          liveState: sessionState(ctx, sid),
          reason,
          failCount: tk?.failCount || 0,
          needsOracle: (tk?.failCount || 0) >= 2,
          lastReport: tk?.lastReport || '',
        };
      };

      // Pre-check already completed/failed/archived targets
      for (const sid of watchIds) {
        const tk = ticketStore.getSync(sid);
        const state = sessionState(ctx, sid);
        if (tk && tk.status !== 'active') {
          readyReasons.set(sid, `ticket_${tk.status}`);
        } else if (state === 'archived') {
          readyReasons.set(sid, 'archived');
        }
      }

      const isSatisfied = () => {
        if (mode === 'any') return readyReasons.size > 0;
        return watchIds.every((id) => readyReasons.has(id));
      };

      let waitStatus = 'completed';
      if (!isSatisfied()) {
        waitStatus = await new Promise((resolve) => {
          let settled = false;
          let timer;
          let unsub = () => {};

          const finish = (st) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            unsub();
            exec.signal?.removeEventListener('abort', onAbort);
            resolve(st);
          };

          const onAbort = () => finish('callerCancelled');
          if (exec.signal?.aborted) {
            onAbort();
            return;
          }
          exec.signal?.addEventListener('abort', onAbort, { once: true });
          timer = setTimeout(() => finish('timedOut'), budgetMs);

          unsub = ticketStore.onSignal((sig) => {
            if (!sig || !watchSet.has(sig.sessionId)) return;
            readyReasons.set(sig.sessionId, sig.reportStatus ? `${sig.kind}:${sig.reportStatus}` : sig.kind);
            if (isSatisfied()) {
              finish('completed');
            }
          });
        });
      }

      const readySessionIds = [...readyReasons.keys()];
      const pendingSessionIds = watchIds.filter((id) => !readyReasons.has(id));
      const events = readySessionIds.map((id) => buildEventFor(id, readyReasons.get(id)));

      return {
        waitStatus,
        mode,
        elapsedMs: Date.now() - startedAt,
        readySessionIds,
        pendingSessionIds,
        events,
      };
    },
  }));

  // 7. role_board (Live orchestration tree snapshot, reconcile, and manual close_ticket)
  ctx.tools.register(defineTool({
    name: 'role_board',
    description: '（思考主管、执行主管与小组长可用）查看当前四级协同树状态、FileMutex 文件锁与失败计数；或执行 reconcile 清理归档/失联僵死槽位，或 close_ticket 手动收口卡死下级。',
    parameters: {
      action: { type: 'string', enum: ['snapshot', 'reconcile', 'close_ticket'], description: '操作类型：snapshot（默认查看看板）、reconcile（对账清理僵死票据与锁）、close_ticket（手动收口指定下级）。' },
      targetSessionId: { type: 'string', description: 'action="close_ticket" 时必填：目标下级会话 ID。' },
      status: { type: 'string', enum: ['completed', 'failed'], description: 'action="close_ticket" 时的目标状态（默认 failed）。' },
      reason: { type: 'string', description: '关闭原因或备注。' },
      includeClosed: { type: 'boolean', description: '是否包含已完结票据（默认 true）。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', required: true },
          rootSessionId: { type: 'string', required: true },
          total: { type: 'number', required: true },
          activeCount: { type: 'number', required: true },
          needsOracleCount: { type: 'number', required: true },
          reconciledCount: { type: 'number' },
          closedSessionId: { type: 'string' },
          nodes: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                sessionId: { type: 'string', required: true },
                role: { type: 'string', required: true },
                parentSessionId: { type: 'string', required: true },
                rootSessionId: { type: 'string', required: true },
                title: { type: 'string', required: true },
                taskSummary: { type: 'string', required: true },
                lastReport: { type: 'string', required: true },
                status: { type: 'string', required: true },
                liveState: { type: 'string', required: true },
                provider: { type: 'string', required: true },
                model: { type: 'string', required: true },
                reasoningEffort: { type: 'string', required: true },
                allowedPaths: { type: 'array', items: { type: 'string' }, required: true },
                failCount: { type: 'number', required: true },
                needsOracle: { type: 'boolean', required: true },
                closedReason: { type: 'string', required: true },
                updatedAt: { type: 'number', required: true },
              },
            },
          },
          fileLocks: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                file: { type: 'string', required: true },
                holder: { type: 'string', required: true },
              },
            },
          },
        },
      },
      presentationMeta: (_args, value) => ({
        action: value.action,
        total: value.total,
        activeCount: value.activeCount,
        needsOracleCount: value.needsOracleCount,
      }),
      render: (_args, value) => [{
        type: 'text',
        text: [
          `role_board(${value.action}) · 节点 ${value.total}（活跃 ${value.activeCount} / 需Oracle会诊 ${value.needsOracleCount} / 文件锁 ${value.fileLocks.length}）`,
          ...value.nodes.map((n) => `- [${n.role}] ${n.title || n.sessionId} · ${n.status}/${n.liveState} (${n.provider}/${n.model}${n.reasoningEffort ? `·${n.reasoningEffort}` : ''})${n.needsOracle ? ` [失败${n.failCount}次·需Oracle]` : ''}`),
        ].join('\n'),
      }],
    },
    async execute(args, exec) {
      const callerRole = assertCallerRole(
        ctx,
        ticketStore,
        exec,
        [ROLE_IDS.PLANNER, ROLE_IDS.MANAGER, ROLE_IDS.LEADER],
        'role_board',
      );
      const callerId = String(exec.agent.session.header.id);
      const action = args.action || 'snapshot';
      const includeClosed = args.includeClosed !== false;

      if (action === 'reconcile') {
        let knownSessionIds;
        const query = ctx.get('sessionQuery');
        if (query && typeof query.listSessions === 'function') {
          try {
            const list = await query.listSessions(exec.signal);
            knownSessionIds = new Set(list.map((row) => String(row.header.id)));
          } catch {}
        }
        const closed = await ticketStore.reconcile({ knownSessionIds });
        const snap = formatBoardNodes(ctx, ticketStore, callerId, callerRole, includeClosed);
        return {
          action,
          reconciledCount: closed.length,
          ...snap,
        };
      }

      if (action === 'close_ticket') {
        const targetId = String(args.targetSessionId || '').trim();
        if (!targetId) throw new Error('close_ticket 必须提供 targetSessionId');
        const target = ticketStore.getSync(targetId);
        if (!target) throw new Error(`未找到目标会话票据: ${targetId}`);
        const callerTicket = ticketStore.getSync(callerId);
        const callerRoot = callerTicket?.rootSessionId || callerId;
        const allowed = target.parentSessionId === callerId
          || ((callerRole === ROLE_IDS.PLANNER || callerRole === ROLE_IDS.MANAGER) && target.rootSessionId === callerRoot);
        if (!allowed) {
          throw new Error(`[Iamtheboss 越权拦截] 无权手动关闭非所属分支的任务单 ${targetId}。`);
        }
        const status = args.status === 'completed' ? 'completed' : 'failed';
        await ticketStore.closeTicket(targetId, status, 'manual', args.reason || 'closed via role_board');
        const snap = formatBoardNodes(ctx, ticketStore, callerId, callerRole, includeClosed);
        return {
          action,
          closedSessionId: targetId,
          ...snap,
        };
      }

      await ticketStore.reconcile();
      const snap = formatBoardNodes(ctx, ticketStore, callerId, callerRole, includeClosed);
      return {
        action: 'snapshot',
        ...snap,
      };
    },
  }));
}
