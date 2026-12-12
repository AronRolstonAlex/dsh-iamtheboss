# Third-Party Notices and Acknowledgements

**今天当老板 (Iamtheboss)** (`iamtheboss`) incorporates, adapts, or builds upon the following open-source software and projects. We gratefully acknowledge the authors and contributors of each project below.

---

## 1. `@ryuu-64/dsh-session-tools`

- **Author**: Ryuu-64
- **License**: MIT License
- **Repository**: <https://github.com/Ryuu-64/dsh-session-tools>
- **Homepage**: <https://www.ryuu64.top/dsh/en/dsh-session-tools/>
- **Scope in Iamtheboss**:
  - The `lib/session/` module (`session-core.js`, `communication-permissions.js`, `communication-remote.js`, `message-receipts.js`, `session-activity.js`, `session-discovery.js`) and associated client UI components (session communication dialog, relations sidebar tab, and message/receipt toolview cards in `lib/client.js`) are ported from and extended upon `@ryuu-64/dsh-session-tools` so that multi-session orchestration works seamlessly out of the box.

---

## 2. `dsh-grill-me` (Recommended Companion Skill)

- **Author**: satan9394
- **License**: MIT License
- **Repository**: <https://github.com/satan9394/dsh-grill-me>
- **Upstream Inspiration**: `RobMitt/grill-me-skill`
- **Scope in Iamtheboss**:
  - Recommended companion requirement-clarification skill plugin for the Planning Manager (`orch-planner`). When `grill-me` is installed in the host environment, Iamtheboss invokes `skill(name="grill-me")` first; when absent, it gracefully falls back to a built-in Socratic requirement-clarification protocol.

---

## 3. DeepSeek Harness Platform & SDKs

- **Packages**: `@deepseek-ai/dsh`, `@deepseek-ai/cordis`, `@deepseek-ai/schemastery`, `@deepseek-ai/dsh-agent`, `@deepseek-ai/dsh-agent-default-model`, `@deepseek-ai/dsh-brand`, `@deepseek-ai/dsh-llm`, `@deepseek-ai/dsh-session-title`, `@deepseek-ai/dsh-storage-domain`, `@deepseek-ai/dsh-tools`, `@deepseek-ai/dsh-typert-protocol`, and `@deepseek-ai/dsh-client-*`
- **Author**: DeepSeek AI
- **License**: MIT License
- **Repository**: <https://github.com/deepseek-ai/deepseek-harness>
- **Scope in Iamtheboss**:
  - Host plugin runtime, Cordis IoC/patch lifecycle, tool registration, preset composition, storage domain, and Web UI slot/locale infrastructure.

---

## 4. Runtime Peer Dependencies

- **Zod** (`zod`)
  - **Author**: Colin McDonnell
  - **License**: MIT License
  - **Repository**: <https://github.com/colinhacks/zod>
- **React** (`react`)
  - **Author**: Meta Platforms, Inc. and affiliates
  - **License**: MIT License
  - **Repository**: <https://github.com/facebook/react>

---

## 5. Consolidated First-Party Modules

- **`dsh-tool-role-scope`** & **`dsh-dot-preset`**
  - **Author**: AronRolstonAlex
  - **License**: MIT License
  - **Scope in Iamtheboss**:
    - Previously standalone role-based global tool scoping (`lib/role-scope.js`) and `.dot/` ledger presets (`cordis.patch.yml`), now unified and integrated directly into `iamtheboss` v1.0.0.
