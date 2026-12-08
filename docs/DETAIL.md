# 我就是老板 (Iamtheboss) — Codex DOT 模式 × AGY Orch 编排模式深度说明

**我就是老板（Iamtheboss，npm 包名 `iamtheboss`）** 是面向 DeepSeek Harness 的零侵入旁挂协同编排插件，在单包内融合 **Codex 的 DOT 模式**（`.dot/` 落盘台账与全局调度）与 **AGY（Antigravity）的 Orch 编排模式**（纵向四级角色分工 + 横向三级专业子智能体），并整合内置 `Role-Scope` 工具裁剪、全供应商动态发现、模式选择器下级隐藏、会话通信 UI 与全链路硬守卫。

---

## 一、DOT 模式 × Orch 模式职责对照表

| 协同机制 | Codex DOT 模式（`.dot/` 落盘台账） | AGY Orch 模式（四级纵向 × 三级横向） | Iamtheboss 整合行为 |
| :--- | :--- | :--- | :--- |
| **全局状态台账** | 工作区根目录 `.dot/state.json`、`state.md`、`journal.md`、`asks.md`、`decisions.md`、`escalations.md` | 票据树（`iamtheboss_tickets`）追踪 `orch-planner` → `orch-manager` → `orch-leader` → `orch-worker` | 思考主管与执行主管统筹 `.dot/` 全局结构；小组长开工先读 `state.json`，仅更新所属模块状态并追加实测证据 |
| **需求澄清与升级** | 待确认决策记入 `.dot/asks.md`，定稿决策沉淀到 `.dot/decisions.md` | 思考主管调用条件式 `grill-me`；小组长通过 `role_send(status="progress")` 向执行主管提问 | 未安装 `dsh-grill-me` 时自动回退内置苏格拉底逐问澄清；小组长禁止向人类弹窗提问 |
| **写范围与互斥控制** | 各模块独立 `owner_session` 与明确交付边界 | `ScopeLock`（`allowedPaths`）、`FileMutex` 文件锁与 `Role-Scope` 全局工具隐藏 | 跨组写路径切片互不重叠；员工上报 `completed`/`failed` 时立即释放锁与并发槽位 |
| **单次验收与故障诊断** | 实测命令与退出码写入 `.dot/journal.md`，阻塞写 `.dot/escalations.md` | 严格采信上游基线与下级实测回执（所有核验只做一次），连续失败 2 次标红 `needsOracle` | 杜绝跨层重复复验；连续失败 2 次自动提醒调用 `role_subagent(tier="oracle")` 做根因诊断 |

---

## 二、纵向四级角色与横向三级子智能体

### 纵向四级角色

1. **思考主管（`orch-planner`）**：默认在模式选择器唯一暴露的入口。自动进入内置 `plan` 模式，调研阶段并行调用只读 `role_subagent(tier="explore" | "librarian")`，优先加载 `grill-me` 技能（未安装则回退内置苏格拉底追问），提交前执行 Pre-Plan 只读预检，调用 `exit_plan_mode` 呈交评审，批准后自动调用 `handoff_execution_manager` 交接给执行主管。
2. **执行主管（`orch-manager`）**：统筹 `.dot/` 台账与内置 `create_goal` / `update_goal`（默认上限 24 轮）。单步工程任务可直接 `spawn_worker` 快道直派；多模块并行任务派发 `orch-leader`（默认并发上限 3），并通过 `role_wait(mode="any")` 聚合监听多路下级以即时响应小组长的 `grill-me` 提问；支持通过 `role_board` 检查全树状态或清理僵死票据。
3. **小组长（`orch-leader`，默认 `high`）**：开工先读 `.dot/state.json`，信任上游已查实基线，缺事实或运行只读命令调 `role_subagent(tier="explore")` 一次查清；核心方案与关键内容由小组长本体思考定稿，再建组内 Goal（默认上限 16 轮）并异步分派 `orch-worker`（每组默认并发上限 4）；员工汇报完整实测退出码后直接收口。
4. **员工（`orch-worker`，默认 `low`/`off`）**：继承上级工作区与 `ScopeLock` 白名单，严格按已定稿指令施工，完成后立即调用 `role_send` 上报改动路径、命令与退出码并自动释放 `FileMutex` 与并发名额。

### 横向三级专业子智能体池（`role_subagent`）

- **`Explore`（极速检索）**：代码搜索、文件读取与轻量只读 CLI 检查。
- **`Librarian`（文档调研）**：外部文档、网页检索与多文档规范摘要。
- **`Oracle`（高阶会诊）**：Pre-Plan 预检、架构评估与连续 2 次失败根因诊断。

> **权限说明**：`role_subagent` 仅开放给思考主管（全层级强制只读）、执行主管与小组长；子会话继承父角色轻量上下文而非独立重型预设。

---

## 三、动态供应商目录、零配置与防静默换模

- **全供应商自动发现**：`listProviderCatalog` 动态枚举宿主所有就绪与可配置供应商，区分 `sourceType`（`api` / `plugin` / `missing`），检测各模型真实的 `supportsReasoning` 与 `efforts` 列表（不支持推理的模型不展示虚假选项），采用单家 5 秒超时 + `Promise.allSettled` 隔离，并在 `llm/adapters-updated`、`llm/models-updated` 事件后自动失效 15 秒缓存。
- **开箱零配置**：所有角色默认 `followDefault`、供应商池默认留空，自动跟随当前会话或宿主默认模型；当且仅当该精确模型不支持目标思考强度时向下钳制 `reasoningEffort`，绝不擅自更换模型。
- **严格禁止静默换模（`strictNoSilentFallback: true`）**：显式配置或单次点名的模型/思考强度若不可用，`preflightRoute` 直接报错阻断。
- **旧配置无损迁移**：自动将旧版 `subagentPools`、`fastPool` 与 `category` 无损迁移为 `providerPools` 与供应商原生 `roles`。

---

## 四、内置 Tool Role Scope、预设显隐与 Web 控制台

- **模式选择器默认隐藏下级（`hideInternalPresets: true`）**：通过 `installInternalPresetRosterFilter` 默认仅在模式选择器展示 `orch-planner`，隐藏 `orch-manager` / `orch-leader` / `orch-worker`；若误将下级设为默认预设仍兜底保留（`isDefault: true`），且不影响后台创建与恢复。
- **内置 Tool Role Scope（`lib/role-scope.js`）**：按角色组隐藏无关全局工具（非编排预设隐藏 7 个编排工具；小组长与员工隐藏记忆/会话/调度等无关管理面），不监听 `tools/change`，设置页关闭即刻 `dispose()` 恢复。
- **智能体团队硬门控**：规范化匹配原生工具名与 `mcp_dsh_*` 前缀，默认锁定原生团队、`subagent`/`subagent_fork` 与 `workflow`，仅允许用户在当前根对话手动打开原生开关后放行，与 `Iamtheboss` 四级工具链互不干扰。
- **三栏设置与实时调度看板（`lib/client.js`）**：
  1. **动态供应商与三级子智能体池**：按供应商配置三层级模型，内置「大思考」「小思考」「快速执行」三档一键填充草稿；
  2. **四级角色与细分槽位**：配置四级主体角色与各上级子智能体覆写；
  3. **模式显隐、Role-Scope 与调度看板**：热开关显隐与 Role-Scope、调整并发与 Goal 上限，并实时执行票据对账（`reconcile`）、手动收口（`closeTicket`）与解锁（`releaseLock`）。
