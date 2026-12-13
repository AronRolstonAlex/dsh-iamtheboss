**English** | [简体中文](./README.zh-CN.md)

# Iamtheboss (今天当老板)

[![Version](https://img.shields.io/badge/version-1.0.3-4f6ef7.svg)](./CHANGELOG.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-15803d.svg)](./LICENSE)
[![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-Plugin-3b82f6.svg)](https://github.com/deepseek-ai/deepseek-harness)

**Codex DOT & Antigravity Orchestrator — All-in-one four-tier orchestration & dynamic multi-provider routing plugin for DeepSeek Harness.**

> **Core Positioning**: **Iamtheboss** (`iamtheboss`) combines **Codex's DOT** (`.dot/` persisted workspace ledgers and global task scheduling) and **Antigravity's Orchestrator** (four-tier vertical role hierarchy + three-tier horizontal specialist subagents) inside **DeepSeek Harness**, complete with dynamic multi-provider discovery, built-in Tool Role Scope, internal preset hiding, session communication UI, and full-chain hard guards.

---

## Architecture: Codex DOT × Antigravity Orchestrator

```text
                        ┌─────────────────────────────────────────────┐
                        │  User ──▶ orch-planner (Planning Manager)   │
                        │  • Read-only, Plan mode, conditional grill  │
                        │  • Horizontal role_subagent (read-only)     │
                        │  • Pre-Plan check ─▶ auto handoff on approve│
                        └──────────────────────┬──────────────────────┘
                                               ▼
                        ┌─────────────────────────────────────────────┐
                        │  orch-manager (Execution Manager)           │
                        │  • Owns .dot/ ledgers & global Goal         │
                        │  • Fast-path spawn_worker or spawn_leader   │
                        │  • role_wait(mode="any") & role_board       │
                        └──────────┬───────────────────────┬──────────┘
                                   │                       │
             (multi-module)        ▼                       ▼  (single-step)
           ┌─────────────────────────────────┐   ┌───────────────────────────┐
           │  orch-leader (Group Leader)     │   │  orch-worker (Worker)     │
           │  • Finalizes module specs       │   │  • low/off fast execution │
           │  • Group Goal + async workers   │   │  • ScopeLock + FileMutex  │
           │  • 2-failure -> Oracle consult  │   │  • role_send auto-unlock  │
           └───────────────┬─────────────────┘   └───────────────────────────┘
                           │
                           ▼
           ┌─────────────────────────────────┐
           │  orch-worker (Worker)           │
           └─────────────────────────────────┘

   Horizontal Specialist Pool (available to Planner / Manager / Leader via role_subagent):
     [ Explore (fast search/CLI) ]  [ Librarian (docs/web) ]  [ Oracle (architecture/2-fail RCA) ]
```

### DOT Mode × Orch Mode Responsibility Matrix

| Dimension | Codex DOT Mode (`.dot/` Ledgers) | AGY Orch Mode (4-Tier Vertical × 3-Tier Horizontal) | Combined Behavior in Iamtheboss |
| :--- | :--- | :--- | :--- |
| **State Persistence** | `.dot/state.json`, `.dot/state.md`, `.dot/journal.md`, `.dot/asks.md`, `.dot/decisions.md`, `.dot/escalations.md` | Session-scoped `orch-planner` → `orch-manager` → `orch-leader` → `orch-worker` ticket tree (`iamtheboss_tickets` storage domain) | Externalizes long-horizon progress to `.dot/` files while tracking live execution, locks, and fail counts in the ticket store |
| **Decision & Clarification** | Records open questions in `.dot/asks.md` and settled choices in `.dot/decisions.md` | `orch-planner` runs conditional `grill-me` (with built-in Socratic fallback); `orch-leader` escalates questions to `orch-manager` via `role_send` | Ambiguities are resolved before execution without stalling workers or popping unauthorized user prompts |
| **Execution & Isolation** | Module ownership (`owner_session`, `status`) tracked per round | `ScopeLock` (`allowedPaths`), `FileMutex`, and `Role-Scope` global tool hiding | Parallel groups operate on disjoint write slices with automatic lock release on `role_send` completion |
| **Verification & Recovery** | Logs test evidence in `.dot/journal.md` and blocks/failures in `.dot/escalations.md` | Single-pass verification (`verify once`), Pre-Plan check, and 2-failure `Oracle` escalation (`needsOracle: true`) | Zero redundant re-verification; two consecutive failures automatically surface `Oracle` consultation |

---

## Key Features

- **Dynamic Full-Provider Discovery (`API + Plugin`)**: `listProviderCatalog` automatically discovers all live and configurable providers from DeepSeek Harness (`sourceType: "api" | "plugin" | "missing"`), resolves per-model reasoning support (`supportsReasoning`, `efforts`, `defaultEffort` — models without reasoning never show fake effort options), isolates per-provider timeouts/errors (5s timeout + `Promise.allSettled`), and invalidates its 15s cache on `llm/adapters-updated` and `llm/models-updated`.
- **Zero-Config Out-of-the-Box & Strict No-Silent-Fallback**:
  - Unconfigured roles (`followDefault`) and empty `providerPools` follow the active session or host default model and only clamp `reasoningEffort` downward on that exact model when unsupported.
  - Once pinned (`explicit`, `override`, or `strictNoSilentFallback: true`), `preflightRoute` refuses silent model substitution and throws an explicit diagnostic error if the model or effort is unavailable.
  - Losslessly migrates legacy `subagentPools`, `fastPool`, and `category` configurations into `providerPools` and provider-native `roles`.
- **Clean Mode Selector (Internal Preset Hiding)**: `installInternalPresetRosterFilter` hides `orch-manager`, `orch-leader`, and `orch-worker` from the mode selector roster by default (`hideInternalPresets: true`), exposing only `orch-planner` (`今天当老板 · 主理人`) while keeping background dispatch (`resolve()` / `mount()` / `list()`) and any preset marked `isDefault: true` intact. Hot-toggleable in Settings.
- **Built-in Tool Role Scope**: Integrates `lib/role-scope.js` directly into the single plugin package to hide out-of-role global tools per preset (and hides the 7 orchestration tools in `standard` / `cordis` / `ptc` / `minimal` modes) without listening to `tools/change`, with instant `dispose()` on hot toggle.
- **3 Quick Draft Templates & 3-Tab Web Console**:
  - **Tab 1 — Dynamic Providers & 3-Tier Subagent Pools**: Configure `Explore`, `Librarian`, and `Oracle` per ready provider, plus 3 one-click quick draft templates (**High Reasoning**, **Low Reasoning**, **Fast Execution** — applied as frontend drafts until you click Save).
  - **Tab 2 — 4 Vertical Roles & Per-Role Subagent Overrides**: Configure `orch-planner`, `orch-manager` (`followPlanner`), `orch-leader`, `orch-worker`, and per-role subagent overrides.
  - **Tab 3 — Mode Visibility, Role-Scope, Guards & Live Board**: Hot-toggle `hideInternalPresets`, `roleScope.enabled`, `roleScope.diagnostics`, concurrency/goal round limits, inspect active tickets / `FileMutex` locks, reconcile stale slots, close tickets, or release locks.
- **Built-in Session Communication & `grill-me` Fallback**: Ships the complete `lib/session/` subsystem (ported from `@ryuu-64/dsh-session-tools`), right-sidebar Relations tab, toolview cards, and automatic fallback to a built-in Socratic clarification flow if `dsh-grill-me` is not installed.

---

## Installation

### Option 1: Install from GitHub URL in DeepSeek Harness (Recommended)

1. Open **DeepSeek Harness Web GUI** → **Settings → Plugins**.
2. Install from GitHub HTTPS URL:
   ```text
   https://github.com/AronRolstonAlex/dsh-iamtheboss
   ```
3. Enable `iamtheboss` in your profile (note: if you previously mounted standalone `dsh-tool-role-scope`, `dsh-dot-preset`, or `@ryuu-64/dsh-session-tools`, disable or remove them to avoid duplicate tool or preset definitions).

### Option 2: Install via npm

```bash
npm install iamtheboss
```

Recommended companion skill: [`dsh-grill-me`](https://github.com/satan9394/dsh-grill-me) (optional — Iamtheboss includes a built-in Socratic fallback when absent).

---

## Configuration Overview

All settings live under plugin config `iamtheboss` and can be managed through the Web UI (**Settings → Iamtheboss**) or RPC (`/iamtheboss/rpc`):

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `providerPools` | `Record<providerId, { explore, librarian, oracle }>` | `{}` | Per-provider 3-tier subagent pool (`model`, `reasoningEffort`). Empty defaults to zero-config session/host following. |
| `roles` | `{ planner, manager, leader, worker, plannerSubagent, managerSubagent, leaderSubagent }` | `followDefault` / `followPlanner: true` | Vertical role routing (`mode: "followDefault" \| "explicit"`) and per-role subagent overrides (`mode: "follow" \| "override"`). |
| `roleScope` | `{ enabled, diagnostics, groups, roles }` | `{ enabled: true, diagnostics: false }` | Built-in Tool Role Scope rules controlling global tool visibility per preset. |
| `hideInternalPresets` | `boolean` | `true` | Hides `orch-manager`, `orch-leader`, and `orch-worker` in the mode selector while keeping `isDefault: true` and background creation intact. |
| `limits` | `{ maxLeaders, maxWorkersPerLeader, managerMaxGoalRounds, leaderMaxGoalRounds }` | `{ 3, 4, 24, 16 }` | Concurrency caps and default DSH Goal round budgets. |
| `strictNoSilentFallback` | `boolean` | `true` | Rejects unavailable pinned models/efforts with an explicit error instead of falling back silently. |

For detailed workflow rules, tool references, and guard mechanics, see [docs/DETAIL.md](./docs/DETAIL.md).

---

## Development & Testing

```bash
node --check lib/*.js
npm test
npm pack --dry-run
```

---

## Open-Source Acknowledgements

Iamtheboss gratefully builds upon and integrates ideas and code from [`@ryuu-64/dsh-session-tools`](https://github.com/Ryuu-64/dsh-session-tools) (MIT, Ryuu-64), [`dsh-grill-me`](https://github.com/satan9394/dsh-grill-me) (MIT, satan9394), and [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (MIT, DeepSeek AI). Full notices and license attributions are listed in [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).

## License

[MIT](./LICENSE) © 2026 AronRolstonAlex
