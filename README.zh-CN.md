[English](./README.md) | **简体中文**

# 今天当老板 (Iamtheboss)

[![Version](https://img.shields.io/badge/version-1.0.3-4f6ef7.svg)](./CHANGELOG.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-15803d.svg)](./LICENSE)
[![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-Plugin-3b82f6.svg)](https://github.com/deepseek-ai/deepseek-harness)

**Codex 的 DOT 与 Antigravity 的 Orchestrator — 面向 DeepSeek Harness 的一体化四级协同编排与动态多供应商路由插件。**

> **核心定位**：**今天当老板（Iamtheboss，npm 包名 `iamtheboss`）** 在 **DeepSeek Harness** 中结合 **Codex 的 DOT**（`.dot/` 落盘台账与总任务调度）与 **Antigravity 的 Orchestrator**（纵向四级角色分工 + 横向三级专业子智能体），并提供全供应商动态目录发现、内置 Tool Role Scope 权限裁剪、模式选择器下级隐藏、内置会话通信 UI 与全链路硬守卫。

---

## 架构总览：Codex DOT × Antigravity Orchestrator

```text
                        ┌─────────────────────────────────────────────┐
                        │  用户 ──▶ orch-planner（主理人）             │
                        │  • 全程只读 · Plan 模式 · 条件式 grill-me    │
                        │  • 横向调用 role_subagent（全层级强制只读）  │
                        │  • Pre-Plan 预检 ─▶ 批准后自动交接总监       │
                        └──────────────────────┬──────────────────────┘
                                               ▼
                        ┌─────────────────────────────────────────────┐
                        │  orch-manager（总监）                        │
                        │  • 统筹 .dot/ 台账与全局 Goal                │
                        │  • 单步直派 spawn_worker / 多模块派组长      │
                        │  • role_wait(mode="any") 聚合等待 & 看板管理 │
                        └──────────┬───────────────────────┬──────────┘
                                   │                       │
             （多模块并行）         ▼                       ▼ （单步/纯工程快道）
           ┌─────────────────────────────────┐   ┌───────────────────────────┐
           │  orch-leader（组长）            │   │  orch-worker（员工）       │
           │  • 思考定稿模块方案与关键内容     │   │  • low/off 低强度快速执行  │
           │  • 组内 Goal + 异步调度员工      │   │  • ScopeLock + FileMutex  │
           │  • 连续失败 2 次 -> Oracle 会诊  │   │  • role_send 上报即解锁    │
           └───────────────┬─────────────────┘   └───────────────────────────┘
                           │
                           ▼
           ┌─────────────────────────────────┐
           │  orch-worker（员工）             │
           └─────────────────────────────────┘

   横向三级专业子智能体池（主理人 / 总监 / 组长通过 role_subagent 调用）：
     [ Explore（极速检索/CLI） ]   [ Librarian（文档/网页调研） ]   [ Oracle（架构会诊/2次失败根因诊断） ]
```

### DOT 模式 × Orch 模式职责对照表

| 维度 | Codex DOT 模式（`.dot/` 落盘台账） | AGY Orch 模式（纵向四级 × 横向三级） | 今天当老板（Iamtheboss）融合落地 |
| :--- | :--- | :--- | :--- |
| **状态持久化** | `.dot/state.json`、`.dot/state.md`、`.dot/journal.md`、`.dot/asks.md`、`.dot/decisions.md`、`.dot/escalations.md` | 会话级 `orch-planner` → `orch-manager` → `orch-leader` → `orch-worker` 票据树（`iamtheboss_tickets` 存储域） | 长程进度外部化落盘至 `.dot/`，实时运行态、文件锁与失败计数由票据存储统一追踪 |
| **决策与澄清** | 待拍板项记入 `.dot/asks.md`，已定决策写入 `.dot/decisions.md` | 主理人执行条件式 `grill-me`（未安装时自动回退内置苏格拉底追问）；组长通过 `role_send` 向总监提问 | 歧义在执行前集中收口，避免下游反复返工或向用户越权弹窗 |
| **执行与隔离** | 按模块追踪 `owner_session` 与 `status` | `ScopeLock`（`allowedPaths` 白名单）、`FileMutex` 文件互斥锁与 `Role-Scope` 工具可见性裁剪 | 多小组并行互不踩踏，员工通过 `role_send` 汇报完成/失败后立即释放锁与并发名额 |
| **核验与升级** | 实测证据追加 `.dot/journal.md`，阻塞/故障记入 `.dot/escalations.md` | 所有核验只做一次 + Pre-Plan 预检 + 连续失败 2 次触发 `Oracle` 会诊（`needsOracle: true`） | 杜绝跨层重复复验，同一任务连续失败 2 次自动标红并提示上级介入会诊 |

---

## 核心特性

- **动态全供应商目录识别（API + 插件）**：`listProviderCatalog` 自动发现宿主全部已就绪及可配置的 API 与插件供应商（`sourceType: "api" | "plugin" | "missing"`），按模型读取推理档位能力（`supportsReasoning` / `efforts` / `defaultEffort`，不支持推理的模型绝不返回虚假档位），单供应商 5 秒超时与 `Promise.allSettled` 异常隔离，15 秒短缓存并在 `llm/adapters-updated` / `llm/models-updated` 时自动失效。
- **开箱零配置与严格无静默换模**：
  - 未显式配置时（`followDefault` / 空 `providerPools`），自动跟随当前会话或宿主默认模型，仅在同模型不支持该 `reasoningEffort` 时向下钳制档位，**绝不跨模型静默替换**。
  - 启用显式指定或 `strictNoSilentFallback: true` 时，`preflightRoute` 在目标模型或档位不可用时直接报错阻断。
  - 无损兼容迁移旧版 `subagentPools` / `fastPool` / `category` 配置至 `providerPools` 与供应商原生 `roles`。
- **模式选择器默认隐藏下级（仅露主理人）**：`installInternalPresetRosterFilter` 在 `hideInternalPresets: true`（默认）下仅在模式选择器暴露 `orch-planner`（`今天当老板 · 主理人`），隐藏 `orch-manager` / `orch-leader` / `orch-worker` 防止误选，同时保留 `isDefault: true` 兜底且不影响后台派发与恢复；支持设置页热开关。
- **内置 Tool Role Scope 权限隔离**：将 `lib/role-scope.js` 完整合入单包，按预设自动隐藏越权或冗余全局工具（非编排预设默认隐藏 7 个编排工具），不监听 `tools/change` 避免高频重算，关闭开关即刻 `dispose()` 释放。
- **三档快捷草稿模板与三栏 Web 设置/看板**：
  - **Tab 1（动态供应商与三级子智能体池）**：按就绪供应商配置 `Explore` / `Librarian` / `Oracle`，提供「大思考」「小思考」「快速执行」三档一键填充草稿按钮（保存后生效）；
  - **Tab 2（四级角色与细分槽位）**：配置 `orch-planner`、`orch-manager`（`followPlanner`）、`orch-leader`、`orch-worker` 及各上级子智能体覆写；
  - **Tab 3（模式显隐、Role-Scope 与调度看板）**：热开关 `hideInternalPresets`、`roleScope`、并发与 Goal 轮次上限，并查看实时编排树与 `FileMutex` 文件锁控制台（支持对账清理、手动关闭票据与解锁）。
- **内置 `grill-me` 优雅回退与会话通信 UI**：完整内置 `lib/session/` 会话交流与工具卡片模块（移植扩展自 `@ryuu-64/dsh-session-tools`），优先调用宿主 `grill-me` 技能，未安装时无缝回退至内置苏格拉底式逐问澄清规范。

---

## 安装方式

### 方式一：通过 DeepSeek Harness 插件市场 / GitHub URL 安装（推荐）

1. 打开 **DeepSeek Harness Web GUI** → **设置 → 插件**。
2. 通过 GitHub HTTPS 地址安装：
   ```text
   https://github.com/AronRolstonAlex/dsh-iamtheboss
   ```
3. 在 Profile 中启用 `iamtheboss`（提示：若此前曾单独挂载过 `dsh-tool-role-scope`、`dsh-dot-preset` 或 `@ryuu-64/dsh-session-tools`，请停用或移除旧插件以避免重复定义）。

### 方式二：通过 npm 安装

```bash
npm install iamtheboss
```

推荐配套安装需求追问技能 [`dsh-grill-me`](https://github.com/satan9394/dsh-grill-me)（可选；未安装时插件会自动启用内置苏格拉底追问回退）。

---

## 配置项说明

插件配置命名空间为 `iamtheboss`，可通过 Web UI（**设置 → 今天当老板**）或 RPC 接口（`/iamtheboss/rpc`）读取与保存：

| 配置键 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `providerPools` | `Record<providerId, { explore, librarian, oracle }>` | `{}` | 各供应商三级子智能体模型池（`model`、`reasoningEffort`），留空即零配置跟随当前会话/默认模型。 |
| `roles` | `{ planner, manager, leader, worker, plannerSubagent, managerSubagent, leaderSubagent }` | `followDefault` / `followPlanner: true` | 四级角色路由（`followDefault` / `explicit`）与角色级子智能体覆写（`follow` / `override`）。 |
| `roleScope` | `{ enabled, diagnostics, groups, roles }` | `{ enabled: true, diagnostics: false }` | 内置 Role-Scope 工具作用域规则，支持热开关。 |
| `hideInternalPresets` | `boolean` | `true` | 模式选择器隐藏下级预设，仅暴露主理人入口（保留 `isDefault: true`，不影响后台派发）。 |
| `limits` | `{ maxLeaders, maxWorkersPerLeader, managerMaxGoalRounds, leaderMaxGoalRounds }` | `{ 3, 4, 24, 16 }` | 并发上限与各级 Goal 默认最大轮次。 |
| `strictNoSilentFallback` | `boolean` | `true` | 显式指定的模型或档位不可用时直接报错阻断，严禁静默换模。 |

更多工具参数、工作流契约与硬守卫细节，请参阅 [docs/DETAIL.md](./docs/DETAIL.md)。

---

## 本地校验与测试

```bash
node --check lib/*.js
npm test
npm pack --dry-run
```

---

## 开源致谢

本项目在研发过程中借鉴并集成了 [`@ryuu-64/dsh-session-tools`](https://github.com/Ryuu-64/dsh-session-tools)（MIT，Ryuu-64）、[`dsh-grill-me`](https://github.com/satan9394/dsh-grill-me)（MIT，satan9394）与 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（MIT，DeepSeek AI）的开源代码与设计理念。完整第三方声明见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。

## 开源协议

[MIT](./LICENSE) © 2026 AronRolstonAlex
