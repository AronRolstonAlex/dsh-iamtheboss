# Changelog

All notable changes to **今天当老板 (Iamtheboss)** (`iamtheboss`) will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.3] - 2026-12-12

### Changed
- **Collapsible Live Board Console (`lib/client.js`)**:
  - Converted the Tab 3 "实时四级编排树与 FileMutex 文件锁控制台" card into a collapsible/expandable panel (collapsed by default) with header toggle button (`▸`/`▾`), explicit Expand/Collapse button, and live node/file-lock count badges while keeping Refresh and Reconcile actions independent.
- **Chinese Brand & Role Naming Refresh (`locale/zh.json`, `lib/client.js`, `cordis.patch.yml`, `lib/orchestrator-tools.js`, `lib/guards.js`, `lib/config.js`, docs & tests)**:
  - Renamed the Chinese plugin title from「我就是老板」to「今天当老板」.
  - Renamed Chinese role display names and prompt/tool/guard references:「思考主管」→「主理人」,「执行主管」→「总监」,「小组长」→「组长」(while keeping internal technical IDs `iamtheboss` and `orch-*` unchanged for config/ticket compatibility).

## [1.0.2] - 2026-12-11

### Fixed
- **Automatic Plan Mode Re-Entry After Handoff (`lib/guards.js`)**:
  - Replaced one-shot `events.some(ev => ev.type === 'plan/mode')` check with `shouldAutoEnterPlanMode(events)` in `installPlanAutoMode`, ensuring `orch-planner` automatically re-activates Plan mode after a handoff turn finishes (`turn/end`), on session resume (`agent/created`), or at the start of a new turn (`agent/pre-step`).
  - Preserved mid-turn exit state during the active approval-and-handoff turn and respected explicit user `/plan off` commands (`command/run` `plan off` with `command/done` success).
- **Follow-Up Planning Loop Rules (`cordis.patch.yml`)**:
  - Clarified in `orch-planner` persona and `plan-mode` guidance that follow-up revisions, supplemental requirements, or new tasks after an earlier handoff must still go through read-only investigation, clarification, Pre-Plan verification, and `exit_plan_mode` approval before dispatching via `handoff_execution_manager` or `role_send`.
- **Tests (`test/iamtheboss.test.mjs`)**:
  - Updated unit tests and added real `@deepseek-ai/dsh-plan-mode` runtime tests covering post-handoff `turn/end` Plan re-entry and explicit `/plan off` preservation.

## [1.0.1] - 2026-12-11

### Changed
- **Unified `free` Provider Adaptation (`lib/config.js`, `lib/client.js`)**:
  - Updated `free` category mapping and default subagent pools to `free` + `aggregate/auto`, with lossless migration from legacy `free-aggregate` configs and unqualified model names.
  - Raised live catalog discovery budgets for slow multi-account catalogs (`free` provider timeout `25s`, per-model resolve `10s`, concurrency `20`), and defaulted `listProviderCatalog` to `includeUnconfigured = false`.
  - Displayed `free` models as flat `模型名 (子供应商)` options (e.g. `Claude Plan A (可乐AI (1))`) and filtered unconfigured built-ins and 0-model providers out of active pool & selector lists while highlighting `error` providers cleanly.
- **Settings Grid Proportions (`lib/client.js`)**:
  - Widened model `<select>` columns (`minmax(0, 1fr)`) and compacted reasoning-effort `<select>` columns (`96px`) in both provider subagent pools and 4-tier role rows.

### Fixed
- **Planning Manager (`orch-planner`) Auto-Model Sync & Plan Mode Activation (`lib/guards.js`)**:
  - Fixed `installPlanAutoMode` throwing `session append cannot reenter while another append is being published` when switching into `orch-planner` via `session/event` / `agent-preset/selected` by deferring `planMode.set(live, true)` with `queueMicrotask`.
  - Fixed `installPlannerModelSync` skipping `roles.planner` auto-selection whenever prior `model/selection` events existed under earlier presets (`standard`, reused blank sessions); now only explicit `model/selection` recorded after entering `orch-planner` overrides auto-sync, while `agent/created` awaits sync and post-preflight checks verify the active preset hasn't changed.
  - Preferred `agentPresets.presetForSession` over deprecated `sessionProjections.stateOf(..., 'agentPreset')` in `resolveSessionPresetId`.
  - Added regression tests covering unified `free` adaptation, UI rendering, and real `@deepseek-ai/dsh-*` runtime preset-switching behavior (`test/iamtheboss.test.mjs`).

## [1.0.0] - 2026-12-08

### Added
- **Codex DOT × AGY Orch Unified Architecture**: Consolidated `dsh-dot-preset`, `dsh-tool-role-scope`, and four-tier orchestration into a single zero-intrusion DeepSeek Harness plugin package (`iamtheboss`).
- **Dynamic Multi-Provider & Model Discovery (`lib/config.js`)**: Implemented `listProviderCatalog` supporting live API and plugin providers (`sourceType: "api" | "plugin" | "missing"`), per-model reasoning capability detection (`supportsReasoning`, `efforts`, `defaultEffort`), 5s per-provider timeout isolation, 15s TTL caching, and automatic cache invalidation on `llm/adapters-updated` and `llm/models-updated`.
- **Zero-Config Out-of-the-Box & Strict No-Silent-Fallback**: Added `followDefault` routing that clamps `reasoningEffort` downward only on the exact active model, while preserving strict preflight failures (`strictNoSilentFallback: true`) for pinned routes.
- **Built-in Tool Role Scope (`lib/role-scope.js`)**: Integrated role-based global tool visibility restrictions (`orch-planner`, `orch-manager`, `orch-leader`, `orch-worker`, plus `standard`/`cordis`/`ptc`/`minimal`) with hot-toggle `dispose()` support and no `tools/change` listener overhead.
- **Mode Selector Internal Preset Hiding (`lib/guards.js`)**: Added `installInternalPresetRosterFilter` to hide `orch-manager`, `orch-leader`, and `orch-worker` from the mode selector by default (`hideInternalPresets: true`) while preserving `isDefault: true` and background orchestration calls.
- **Upgraded 3-Tab Web Settings & Live Board (`lib/client.js`, `lib/rpc.js`)**: Added dynamic provider pools UI, 3 one-click quick draft templates (High Reasoning / Low Reasoning / Fast Execution), per-role overrides, Role-Scope & preset visibility toggles, and live ticket / `FileMutex` controls.
- **Conditional `grill-me` Fallback**: `orch-planner` invokes `skill(name="grill-me")` when installed and falls back to a built-in Socratic clarification workflow when absent.
- **Repository & Legal Assets**: Added `README.md`, `README.zh-CN.md`, `LICENSE` (MIT), `THIRD_PARTY_NOTICES.md`, `CHANGELOG.md`, and `.gitignore`.

### Changed
- **Lossless Legacy Config Migration**: Automatically migrates legacy 5-category `subagentPools`, `fastPool`, and `category` fields into `providerPools` and provider-native `roles` without dropping user settings.
- **Domain-Neutral Open-Source Packaging**: Standardized `package.json` metadata for public npm & GitHub release (`https://github.com/AronRolstonAlex/dsh-iamtheboss`), updated `docs/DETAIL.md`, removed historical `.dshbak-*` backup files, and upgraded `test/iamtheboss.test.mjs`.
