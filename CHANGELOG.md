# Changelog

All notable changes to **我就是老板 (Iamtheboss)** (`iamtheboss`) will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
