window.__ModuleLoader__.load({
  id: 'iamtheboss',
  factory(require) {
    const module = { exports: {} };
    const exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

    const React = require('react');
    const { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } = React;
    const h = React.createElement;

    const NS = 'iamtheboss';
    const RPC_PATH = '/iamtheboss/rpc';
    const RELATIONS_TAB = 'iamtheboss/relations';
    const RELATIONS_KIND = 'iamtheboss.relations';

    const TIER_META = [
      { id: 'explore', badge: 'Explore', label: '极速检索 (Explore)', labelEn: 'Explore (Fast)', desc: '代码检索、读文件与只读 CLI 检查' },
      { id: 'librarian', badge: 'Librarian', label: '文档调研 (Librarian)', labelEn: 'Librarian (Docs)', desc: '外部文档、网页检索与规范摘要' },
      { id: 'oracle', badge: 'Oracle', label: '高阶会诊 (Oracle)', labelEn: 'Oracle (Consultant)', desc: 'Plan 预检、架构咨询与 2 次失败根因诊断' },
    ];

    const ROLE_BADGE_MAP = {
      'orch-planner': { label: '主理人', labelEn: 'Planner', color: 'var(--dsw-alias-state-done-primary, #7c5cff)' },
      'orch-manager': { label: '总监', labelEn: 'Manager', color: 'var(--dsw-alias-state-business-primary, #3b82f6)' },
      'orch-leader': { label: '组长', labelEn: 'Leader', color: 'var(--itb-tone-ok, #15803d)' },
      'orch-worker': { label: '员工', labelEn: 'Worker', color: 'var(--itb-tone-warn, #b45309)' },
    };

    const ITB_THEME_STYLE_ID = 'iamtheboss-theme-tokens';
    const ITB_THEME_CSS = [
      ':root { --itb-tone-ok: #15803d; --itb-tone-warn: #b45309; }',
      'body[data-ds-dark-theme] { --itb-tone-ok: var(--dsw-alias-state-success-secondary, #4ed17e); --itb-tone-warn: var(--dsw-alias-state-warn-secondary, #f7ad31); }',
    ].join('\n');

    function mountThemeStyle() {
      if (typeof document === 'undefined' || !document.head) return () => {};
      let el = document.getElementById(ITB_THEME_STYLE_ID);
      const created = !el;
      if (!el) {
        el = document.createElement('style');
        el.id = ITB_THEME_STYLE_ID;
        el.textContent = ITB_THEME_CSS;
        document.head.appendChild(el);
      }
      return () => {
        if (created && el.parentNode) el.parentNode.removeChild(el);
      };
    }

    const zh = {
      section: '今天当老板',
      title: '今天当老板 · Codex 的 DOT 与 Antigravity 的 Orchestrator',
      subtitle: '在 DeepSeek Harness 中结合 Codex 的 DOT（.dot/ 落盘台账与总任务调度）与 Antigravity 的 Orchestrator（纵向四级角色分工 + 横向三级专业子智能体），自动发现全量 API / 插件供应商与模型。严禁静默换模。',
      loading: '正在读取运行配置与实时供应商目录…',
      loadFailed: '读取配置失败',
      save: '保存配置',
      saving: '保存中…',
      saved: '已保存并实时生效',
      reset: '重置未保存改动',
      tabPools: '动态供应商与三级子智能体池',
      tabRoles: '四级角色与细分槽位',
      tabBoard: '模式显隐、Role-Scope 与调度看板',
      refreshCatalog: '刷新供应商与模型目录',
      refreshingCatalog: '刷新中…',
      poolTitle: '动态供应商 × 三级专业子智能体池（Explore / Librarian / Oracle）',
      poolDesc: '自动发现当前宿主已就绪的 API 与插件供应商，按 Explore（极速检索）、Librarian（文档调研）与 Oracle（高阶会诊）分别配置默认模型与思考强度。',
      rolesTitle: '四级本体角色与角色级子智能体覆写',
      rolesDesc: '每个角色可选择「跟随宿主/当前会话默认」或「显式指定模型」；各上级可按 Explore / Librarian / Oracle 单独覆写或跟随调用方供应商池。',
      visibilityTitle: '模式选择器显隐与 Role-Scope 工具作用域',
      limitsTitle: '并发限流、Goal 轮数与硬守卫状态',
      boardTitle: '实时四级编排树与 FileMutex 文件锁控制台',
      boardDesc: '支持对账清理归档/失联僵死票据、查看连续失败 Oracle 会诊预警以及手动强制收口或解锁。',
      expandBoardBtn: '展开',
      collapseBoardBtn: '收起',
      boardNodesCount: '节点',
      boardLocksCount: '文件锁',
      provider: '供应商',
      model: '具体模型',
      effort: '思考强度',
      effortDefault: '模型默认',
      effortUnsupported: '不支持思考强度',
      followPlanner: '总监跟随主理人本轮模型（仅钳制思考强度）',
      roleModeFollowDefault: '跟随宿主/当前会话默认 (followDefault)',
      roleModeExplicit: '显式指定模型 (explicit)',
      subModeFollow: '跟随调用方供应商池 (follow)',
      subModeOverride: '固定指定供应商与模型 (override)',
      maxLeaders: '总监最多并行组长数',
      maxWorkers: '每组长最多并行员工数',
      managerGoal: '总监 Goal 轮数上限',
      leaderGoal: '组长 Goal 轮数上限',
      strictNoSilentFallback: '严格禁止静默换模（strictNoSilentFallback）：模型不可用或未就绪时直接报错中止，绝不静默降级',
      hideInternalPresets: '在模式选择器中隐藏下级预设（总监 / 组长 / 员工），仅暴露「主理人」入口（不影响后台自动派发）',
      roleScopeEnabled: '按角色隐藏冗余全局工具（Tool Role Scope）：自动收敛各层级可见工具集，减少上下文干扰',
      roleScopeDiagnostics: '输出 Role-Scope 工具过滤诊断日志（diagnostics）',
      guardSummary: '硬守卫激活状态：已统一规范化原生与 mcp_dsh_* 工具名；全模式默认禁用智能体团队、原生子智能体与工作流，仅当前根对话由用户手动打开「启用智能体团队协作」后放行（独立于 Iamtheboss 四级编排工具）；主理人及所派全部层级子智能体强制只读；组长禁止直问用户（grill-me 经 role_send 由总监解答）；员工强制 ScopeLock + FileMutex 且上报 completed/failed 即时解锁。',
      unavailableProvider: '未就绪或无可用模型',
      activeTickets: '编排任务树快照',
      noTickets: '暂无编排任务单记录',
      reconcileBtn: '对账清理僵死槽位',
      refreshBtn: '刷新',
      openSession: '打开会话',
      closeFailed: '强行收口',
      releaseLock: '解锁',
    };

    const en = {
      section: 'Iamtheboss',
      title: 'Iamtheboss · Codex DOT & Antigravity Orchestrator',
      subtitle: 'Combine Codex DOT (.dot/ ledger & global task scheduling) and Antigravity Orchestrator (4-tier role delegation + 3-tier specialist subagents) in DeepSeek Harness with automatic discovery of all API & plugin providers and models. No silent fallback.',
      loading: 'Loading live settings and provider catalog…',
      loadFailed: 'Failed to load settings',
      save: 'Save settings',
      saving: 'Saving…',
      saved: 'Saved and active',
      reset: 'Discard changes',
      tabPools: 'Dynamic Providers & 3-Tier Pools',
      tabRoles: '4-Tier Roles & Overrides',
      tabBoard: 'Presets, Role-Scope & Live Board',
      refreshCatalog: 'Refresh provider & model catalog',
      refreshingCatalog: 'Refreshing…',
      poolTitle: 'Dynamic Providers × 3-Tier Specialist Subagent Pools (Explore / Librarian / Oracle)',
      poolDesc: 'Automatically discovered API and plugin providers. Configure Explore (fast read/CLI), Librarian (docs/web), and Oracle (architecture & diagnosis) per provider.',
      rolesTitle: '4-Tier Roles & Per-Role Subagent Overrides',
      rolesDesc: 'Each role can follow the host/session default or explicitly pin a provider & model; upper tiers can follow caller pools or override per subagent tier.',
      visibilityTitle: 'Preset Visibility & Tool Role-Scope',
      limitsTitle: 'Concurrency Limits, Goal Budgets & Hard Guards',
      boardTitle: 'Live Four-Tier Orchestration Tree & FileMutex Monitor',
      boardDesc: 'Reconcile stale archived tickets, inspect failCount>=2 Oracle alerts, and manually close tickets or release file locks.',
      expandBoardBtn: 'Expand',
      collapseBoardBtn: 'Collapse',
      boardNodesCount: 'Nodes',
      boardLocksCount: 'Locks',
      provider: 'Provider',
      model: 'Model',
      effort: 'Reasoning effort',
      effortDefault: 'Model default',
      effortUnsupported: 'Reasoning not supported',
      followPlanner: 'Execution Manager follows Planning Manager model (clamps effort only)',
      roleModeFollowDefault: 'Follow host/session default (followDefault)',
      roleModeExplicit: 'Explicit provider & model (explicit)',
      subModeFollow: 'Follow caller provider pool (follow)',
      subModeOverride: 'Fixed provider & model (override)',
      maxLeaders: 'Max parallel Group Leaders',
      maxWorkers: 'Max parallel Workers per Leader',
      managerGoal: 'Execution Manager Goal rounds cap',
      leaderGoal: 'Group Leader Goal rounds cap',
      strictNoSilentFallback: 'Strict no silent fallback: abort with error if pinned model/provider is unavailable',
      hideInternalPresets: 'Hide internal presets (Manager / Leader / Worker) in mode selector, exposing only Planner (background dispatch unaffected)',
      roleScopeEnabled: 'Hide redundant global tools by role (Tool Role Scope)',
      roleScopeDiagnostics: 'Enable Role-Scope diagnostics logging',
      guardSummary: 'Hard guards active: normalized native & mcp_dsh_* tool gates; native Teams/subagents/workflows locked across all presets unless manually enabled by the user on the current root session (independent of Iamtheboss 4-tier tools); Planning Manager & all its subagent tiers forced read-only; Worker ScopeLock & FileMutex with immediate release on role_send completion.',
      unavailableProvider: 'Unavailable',
      activeTickets: 'Orchestration Ticket Tree',
      noTickets: 'No orchestration tickets recorded',
      reconcileBtn: 'Reconcile stale slots',
      refreshBtn: 'Refresh',
      openSession: 'Open',
      closeFailed: 'Force close',
      releaseLock: 'Unlock',
    };

    const styles = {
      page: {
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
        padding: '4px 0 24px',
        color: 'var(--dsw-alias-label-primary, #1f2329)',
        fontSize: '13px',
      },
      header: {
        display: 'flex',
        flexDirection: 'column',
        gap: '4px',
      },
      title: {
        margin: 0,
        fontSize: '16px',
        fontWeight: 600,
        lineHeight: '24px',
      },
      subtitle: {
        margin: 0,
        fontSize: '12px',
        lineHeight: '18px',
        color: 'var(--dsw-alias-label-secondary, #646a73)',
      },
      tabBar: {
        display: 'flex',
        flexWrap: 'wrap',
        gap: '6px',
        borderBottom: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,0.2))',
        paddingBottom: '8px',
      },
      tabBtn: (active) => ({
        height: '30px',
        padding: '0 12px',
        borderRadius: '8px',
        border: active
          ? '1px solid var(--dsw-alias-brand-primary, #4f6ef7)'
          : '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,0.25))',
        background: active
          ? 'color-mix(in srgb, var(--dsw-alias-brand-primary, #4f6ef7) 14%, transparent)'
          : 'transparent',
        color: active ? 'var(--dsw-alias-brand-primary, #4f6ef7)' : 'inherit',
        fontSize: '12px',
        fontWeight: active ? 600 : 500,
        cursor: 'pointer',
      }),
      card: {
        border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.22))',
        borderRadius: '10px',
        padding: '14px',
        background: 'var(--dsw-alias-bg-layer-2, transparent)',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
      },
      subCard: {
        border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.18))',
        borderRadius: '8px',
        padding: '10px 12px',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
      },
      cardTitle: {
        margin: 0,
        fontSize: '13px',
        fontWeight: 600,
      },
      cardDesc: {
        margin: 0,
        fontSize: '12px',
        color: 'var(--dsw-alias-label-secondary, #646a73)',
      },
      rowGrid: {
        display: 'grid',
        gridTemplateColumns: '165px minmax(0, 1fr) 96px',
        gap: '8px',
        alignItems: 'center',
      },
      roleGrid: {
        display: 'grid',
        gridTemplateColumns: '116px minmax(0, 1fr) 96px',
        gap: '8px',
        alignItems: 'center',
      },
      limitsGrid: {
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
        gap: '10px',
      },
      fieldLabel: {
        fontSize: '12px',
        fontWeight: 500,
        color: 'var(--dsw-alias-label-primary, inherit)',
      },
      hintLabel: {
        fontSize: '11px',
        color: 'var(--dsw-alias-label-tertiary, #8f959e)',
      },
      select: {
        width: '100%',
        minWidth: 0,
        height: '32px',
        borderRadius: '6px',
        border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.3))',
        background: 'var(--dsw-alias-bg-layer-1, transparent)',
        color: 'var(--dsw-alias-label-primary, inherit)',
        padding: '0 8px',
        fontSize: '12px',
      },
      input: {
        width: '100%',
        boxSizing: 'border-box',
        height: '32px',
        borderRadius: '6px',
        border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.3))',
        background: 'var(--dsw-alias-bg-layer-1, transparent)',
        color: 'var(--dsw-alias-label-primary, inherit)',
        padding: '0 8px',
        fontSize: '12px',
      },
      actions: {
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '10px',
        paddingTop: '4px',
      },
      primaryBtn: {
        height: '32px',
        padding: '0 14px',
        borderRadius: '6px',
        border: 'none',
        background: 'var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #4f6ef7))',
        color: 'var(--dsw-alias-label-primary-foreground, #ffffff)',
        fontSize: '12px',
        fontWeight: 500,
        cursor: 'pointer',
      },
      ghostBtn: {
        height: '30px',
        padding: '0 10px',
        borderRadius: '6px',
        border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.3))',
        background: 'transparent',
        color: 'inherit',
        fontSize: '12px',
        cursor: 'pointer',
      },
      miniBtn: {
        height: '24px',
        padding: '0 8px',
        borderRadius: '5px',
        border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.3))',
        background: 'transparent',
        color: 'inherit',
        fontSize: '11px',
        cursor: 'pointer',
      },
      badge: (bg) => ({
        display: 'inline-flex',
        alignItems: 'center',
        padding: '1px 7px',
        borderRadius: '999px',
        fontSize: '10px',
        fontWeight: 600,
        background: `color-mix(in srgb, ${bg} 18%, transparent)`,
        color: bg,
      }),
      bannerOk: {
        fontSize: '12px',
        color: 'var(--itb-tone-ok, #15803d)',
      },
      bannerDraft: {
        padding: '8px 10px',
        borderRadius: '6px',
        border: '1px solid color-mix(in srgb, var(--itb-tone-warn, #b45309) 45%, transparent)',
        background: 'color-mix(in srgb, var(--itb-tone-warn, #b45309) 10%, transparent)',
        color: 'var(--itb-tone-warn, #b45309)',
        fontSize: '12px',
        fontWeight: 500,
      },
      bannerErr: {
        padding: '8px 10px',
        borderRadius: '6px',
        background: 'color-mix(in srgb, var(--dsw-alias-state-error-primary, #d93025) 10%, transparent)',
        color: 'var(--dsw-alias-state-error-primary, #d93025)',
        fontSize: '12px',
      },
      guardBox: {
        padding: '8px 10px',
        borderRadius: '6px',
        background: 'color-mix(in srgb, var(--dsw-alias-brand-primary, #4f6ef7) 8%, transparent)',
        fontSize: '12px',
        lineHeight: '18px',
        color: 'var(--dsw-alias-label-secondary, inherit)',
      },
    };

    async function callRpc(endpoint, payload = {}) {
      const res = await fetch(RPC_PATH, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ endpoint, ...payload }),
      });
      const text = await res.text();
      let json = null;
      if (text) {
        try {
          json = JSON.parse(text);
        } catch {
          throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
        }
      }
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error?.message || `HTTP ${res.status}${text ? `: ${text.slice(0, 120)}` : ' (empty response)'}`);
      }
      return json.value;
    }

    function normalizeClientSettings(raw) {
      const s = raw && typeof raw === 'object' ? raw : {};
      return {
        providerPools: s.providerPools && typeof s.providerPools === 'object' ? s.providerPools : {},
        roles: s.roles && typeof s.roles === 'object' ? s.roles : {},
        roleScope: {
          enabled: s.roleScope?.enabled !== false,
          diagnostics: s.roleScope?.diagnostics === true,
          groups: s.roleScope?.groups && typeof s.roleScope.groups === 'object' ? s.roleScope.groups : {},
          roles: s.roleScope?.roles && typeof s.roleScope.roles === 'object' ? s.roleScope.roles : {},
        },
        hideInternalPresets: s.hideInternalPresets !== false,
        limits: s.limits && typeof s.limits === 'object' ? s.limits : {
          maxLeaders: 3,
          maxWorkersPerLeader: 4,
          managerMaxGoalRounds: 24,
          leaderMaxGoalRounds: 20,
        },
        strictNoSilentFallback: s.strictNoSilentFallback !== false,
      };
    }

    function findProvider(providers, providerId) {
      return (providers || []).find((p) => p.id === providerId) || null;
    }

    function findModel(providers, providerId, modelId) {
      const p = findProvider(providers, providerId);
      return p?.models?.find((m) => m.id === modelId) || null;
    }

    function getModelEffortState(providers, providerId, modelId) {
      const model = findModel(providers, providerId, modelId);
      if (!model) return { supported: false, efforts: [], defaultEffort: '' };
      const efforts = Array.isArray(model.efforts) ? model.efforts : [];
      const supported = model.supportsReasoning === true && efforts.length > 0;
      return {
        supported,
        efforts: supported ? efforts : [],
        defaultEffort: supported ? (model.defaultEffort || '') : '',
      };
    }

    function pickEffortForPreset(model, preset) {
      const efforts = Array.isArray(model?.efforts) ? model.efforts : [];
      if (!model || model.supportsReasoning !== true || efforts.length === 0) return '';
      const ids = efforts.map((e) => e.id);
      const prefer = preset === 'high'
        ? ['max', 'xhigh', 'high', 'medium', 'low']
        : preset === 'low'
          ? ['low', 'medium', 'off', 'high']
          : ['off', 'low', 'medium'];
      for (const candidate of prefer) {
        if (ids.includes(candidate)) return candidate;
      }
      return model.defaultEffort && ids.includes(model.defaultEffort) ? model.defaultEffort : ids[0] || '';
    }

    function pickModelForPreset(models, preset) {
      if (!Array.isArray(models) || models.length === 0) return null;
      if (preset === 'fast') {
        const fastMatch = models.find((m) => /flash|lite|mini|fast|nano|haiku|hydrogen/i.test(`${m.id} ${m.name || ''}`));
        if (fastMatch) return fastMatch;
      }
      if (preset === 'high') {
        const strongMatch = models.find((m) => /pro|max|opus|sonnet|reasoner|r1|carbon|codex|5\.|4\./i.test(`${m.id} ${m.name || ''}`));
        if (strongMatch) return strongMatch;
      }
      return models[0];
    }

    function sourceBadgeInfo(provider) {
      if (provider.status === 'missing' || provider.sourceType === 'missing') {
        return { text: '离线占位', color: '#8f959e' };
      }
      if (provider.sourceType === 'plugin') {
        return { text: '插件·账号', color: 'var(--dsw-alias-state-business-primary, #3b82f6)' };
      }
      return { text: 'API', color: 'var(--itb-tone-ok, #15803d)' };
    }

    function ProviderSelect({ providers, value, disabled, onChange }) {
      const list = Array.isArray(providers) ? providers : [];
      const hasCurrent = !value || list.some((p) => p.id === value);
      return h('select', {
        style: styles.select,
        value: value || '',
        disabled,
        onChange: (e) => onChange(e.target.value),
      },
      !value ? h('option', { value: '' }, '请选择供应商…') : null,
      !hasCurrent && value ? h('option', { value }, `${value} (离线占位)`) : null,
      list.map((p) => h('option', { key: p.id, value: p.id }, `${p.name || p.id} (${p.id})`)));
    }

    function formatFreeModelOption(model) {
      const id = String(model?.id || '');
      const slash = id.indexOf('/');
      const subId = slash > 0 ? id.slice(0, slash) : '';
      const rawId = slash > 0 ? id.slice(slash + 1) : id;
      const rawName = typeof model?.name === 'string' ? model.name : '';
      const nameSep = rawName.indexOf(' / ');
      const subLabel = nameSep > 0
        ? rawName.slice(0, nameSep)
        : (subId === 'aggregate' ? 'free聚合' : (subId || 'free'));
      const displayName = nameSep > 0 ? rawName.slice(nameSep + 3) : (rawName || rawId);
      return `${displayName} (${subLabel})`;
    }

    function ModelSelect({ providers, providerId, value, disabled, onChange, t }) {
      const provider = findProvider(providers, providerId);
      const models = provider?.models || [];
      const hasCurrent = models.some((m) => m.id === value);
      const isFree = providerId === 'free';
      return h('select', {
        style: styles.select,
        value: value || '',
        disabled,
        onChange: (e) => onChange(e.target.value),
      },
      !value ? h('option', { value: '' }, '请选择模型…') : null,
      !hasCurrent && value ? h('option', { value }, `${value} (当前配置)`) : null,
      models.map((m) => h('option', { key: m.id, value: m.id }, isFree ? formatFreeModelOption(m) : `${m.name || m.id} (${m.id})`)),
      models.length === 0 ? h('option', { value: value || '', disabled: true }, t('unavailableProvider')) : null);
    }

    function EffortSelect({ providers, providerId, modelId, value, disabled, onChange, t }) {
      const { supported, efforts } = getModelEffortState(providers, providerId, modelId);
      if (!supported) {
        return h('select', {
          style: { ...styles.select, opacity: 0.65 },
          value: '',
          disabled: true,
        }, h('option', { value: '' }, t('effortUnsupported')));
      }
      const hasCurrent = !value || efforts.some((o) => o.id === value);
      return h('select', {
        style: styles.select,
        value: value || '',
        disabled,
        onChange: (e) => onChange(e.target.value),
      },
      h('option', { value: '' }, t('effortDefault')),
      !hasCurrent && value ? h('option', { value }, `${value} (当前配置)`) : null,
      efforts.map((opt) => h('option', { key: opt.id, value: opt.id }, `${opt.name || opt.id}`)));
    }

    function buildTreeRows(tickets) {
      if (!Array.isArray(tickets) || tickets.length === 0) return [];
      const byId = new Map(tickets.map((t) => [t.sessionId, t]));
      const childrenOf = new Map();
      const roots = [];
      for (const t of tickets) {
        if (t.parentSessionId && byId.has(t.parentSessionId)) {
          if (!childrenOf.has(t.parentSessionId)) childrenOf.set(t.parentSessionId, []);
          childrenOf.get(t.parentSessionId).push(t);
        } else {
          roots.push(t);
        }
      }
      roots.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      const ordered = [];
      const visited = new Set();
      const visit = (node, depth) => {
        if (visited.has(node.sessionId)) return;
        visited.add(node.sessionId);
        ordered.push({ node, depth });
        const kids = (childrenOf.get(node.sessionId) || []).slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
        for (const k of kids) visit(k, depth + 1);
      };
      for (const r of roots) visit(r, 0);
      return ordered;
    }

    function statusColor(status, liveState) {
      if (status === 'failed' || liveState === 'archived') return 'var(--dsw-alias-state-error-primary, #d93025)';
      if (status === 'completed') return 'var(--itb-tone-ok, #15803d)';
      if (liveState === 'running') return 'var(--dsw-alias-state-business-primary, #4f6ef7)';
      return 'var(--itb-tone-warn, #b45309)';
    }

    function TicketTreeList({ tickets, fileLocks, onOpenSession, onCloseTicket, onReleaseLock, busyId, t }) {
      const rows = useMemo(() => buildTreeRows(tickets), [tickets]);
      const lockCountByHolder = useMemo(() => {
        const m = new Map();
        for (const l of fileLocks || []) {
          m.set(l.holder, (m.get(l.holder) || 0) + 1);
        }
        return m;
      }, [fileLocks]);

      if (rows.length === 0) {
        return h('p', { style: styles.cardDesc }, t('noTickets'));
      }

      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
        rows.map(({ node, depth }) => {
          const badge = ROLE_BADGE_MAP[node.role] || { label: node.role, color: 'var(--dsw-alias-label-secondary, #64748b)' };
          const locks = lockCountByHolder.get(node.sessionId) || 0;
          const stColor = statusColor(node.status, node.liveState);
          return h('div', {
            key: node.sessionId,
            style: {
              marginLeft: `${Math.min(depth, 4) * 16}px`,
              padding: '8px 10px',
              borderRadius: '8px',
              border: node.needsOracle
                ? '1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary, #d93025) 55%, transparent)'
                : '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.2))',
              background: 'var(--dsw-alias-bg-layer-1, transparent)',
              display: 'flex',
              flexDirection: 'column',
              gap: '5px',
            },
          },
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
              h('span', { style: styles.badge(badge.color) }, badge.label),
              h('strong', { style: { fontSize: '12px' } }, node.title || node.sessionId.slice(0, 18)),
              h('span', { style: styles.badge(stColor) }, `${node.status} · ${node.liveState || 'idle'}`),
              node.needsOracle ? h('span', { style: styles.badge('var(--dsw-alias-state-error-primary, #d93025)') }, `失败 ${node.failCount} 次 · 需 Oracle`) : null,
              locks > 0 ? h('span', { style: styles.badge('var(--itb-tone-warn, #b45309)') }, `文件锁 ${locks}`) : null),
            h('div', { style: { display: 'flex', gap: '6px' } },
              typeof onOpenSession === 'function' ? h('button', {
                type: 'button',
                style: styles.miniBtn,
                onClick: () => onOpenSession(node.sessionId),
              }, t('openSession')) : null,
              node.status === 'active' && typeof onCloseTicket === 'function' ? h('button', {
                type: 'button',
                style: styles.miniBtn,
                disabled: busyId === node.sessionId,
                onClick: () => onCloseTicket(node.sessionId),
              }, t('closeFailed')) : null)),
          h('div', { style: styles.hintLabel },
            `${node.provider}/${node.model}${node.reasoningEffort ? ` (${node.reasoningEffort})` : ''}`
            + (Array.isArray(node.allowedPaths) && node.allowedPaths.length > 0 ? ` · 路径: ${node.allowedPaths.join(', ')}` : '')),
          node.taskSummary ? h('div', { style: { fontSize: '11px', color: 'var(--dsw-alias-label-secondary)' } }, `任务: ${node.taskSummary}`) : null,
          node.lastReport ? h('div', { style: { fontSize: '11px', color: 'var(--dsw-alias-label-primary)' } }, `回报: ${node.lastReport}`) : null);
        }),
        Array.isArray(fileLocks) && fileLocks.length > 0
          ? h('div', { style: { ...styles.subCard, marginTop: '4px' } },
            h('div', { style: styles.fieldLabel }, `活跃 FileMutex 文件锁 (${fileLocks.length})`),
            fileLocks.map((lk) => h('div', {
              key: `${lk.holder}:${lk.file}`,
              style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', fontSize: '11px' },
            },
            h('span', { style: { overflowWrap: 'anywhere' } }, `${lk.file} ← ${lk.holder}`),
            typeof onReleaseLock === 'function' ? h('button', {
              type: 'button',
              style: styles.miniBtn,
              onClick: () => onReleaseLock(lk.file),
            }, t('releaseLock')) : null)))
          : null);
    }

    function IamthebossSettings({ t, openSession }) {
      const [tab, setTab] = useState('pools');
      const [loading, setLoading] = useState(true);
      const [refreshingCatalog, setRefreshingCatalog] = useState(false);
      const [refreshedAt, setRefreshedAt] = useState(null);
      const [saving, setSaving] = useState(false);
      const [busyAction, setBusyAction] = useState('');
      const [error, setError] = useState('');
      const [savedMsg, setSavedMsg] = useState('');
      const [draftBanner, setDraftBanner] = useState('');
      const [providers, setProviders] = useState([]);
      const [roleScopeDefaults, setRoleScopeDefaults] = useState({ groups: {}, roles: {} });
      const [savedSettings, setSavedSettings] = useState(null);
      const [form, setForm] = useState(null);
      const [tickets, setTickets] = useState([]);
      const [fileLocks, setFileLocks] = useState([]);
      const [writable, setWritable] = useState(true);
      const [expandedRoleSub, setExpandedRoleSub] = useState('plannerSubagent');
      const [boardExpanded, setBoardExpanded] = useState(false);

      const load = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
          const data = await callRpc('get');
          const norm = normalizeClientSettings(data.settings);
          setProviders(Array.isArray(data.providers) ? data.providers : []);
          setRoleScopeDefaults(data.roleScopeDefaults || { groups: {}, roles: {} });
          setSavedSettings(norm);
          setForm(structuredClone(norm));
          setTickets(data.tickets || []);
          setFileLocks(data.fileLocks || []);
          setWritable(data.writable !== false);
          setDraftBanner('');
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        } finally {
          setLoading(false);
        }
      }, []);

      useEffect(() => { void load(); }, [load]);

      const dirty = useMemo(() => {
        if (!form || !savedSettings) return false;
        return JSON.stringify(form) !== JSON.stringify(savedSettings);
      }, [form, savedSettings]);

      const providerStats = useMemo(() => {
        const stats = { ready: 0, empty: 0, unconfigured: 0, error: 0, missing: 0 };
        for (const p of providers) {
          if (p.status === 'ready') {
            if (Array.isArray(p.models) && p.models.length > 0) stats.ready += 1;
            else stats.empty += 1;
          } else if (p.status === 'unconfigured') stats.unconfigured += 1;
          else if (p.status === 'error') stats.error += 1;
          else if (p.status === 'missing') stats.missing += 1;
        }
        return stats;
      }, [providers]);

      const activePoolProviders = useMemo(
        () => providers.filter((p) => p.status === 'missing' || (p.status === 'ready' && Array.isArray(p.models) && p.models.length > 0)),
        [providers],
      );

      const errorProviders = useMemo(
        () => providers.filter((p) => p.status === 'error'),
        [providers],
      );

      const unconfiguredProviders = useMemo(
        () => providers.filter((p) => p.status === 'unconfigured'),
        [providers],
      );

      const firstReadyProvider = useMemo(
        () => providers.find((p) => p.status === 'ready' && Array.isArray(p.models) && p.models.length > 0) || null,
        [providers],
      );

      const selectableProviders = useMemo(
        () => providers.filter((p) => p.status === 'missing' || (p.status === 'ready' && Array.isArray(p.models) && p.models.length > 0)),
        [providers],
      );

      const onRefreshCatalog = async () => {
        if (refreshingCatalog) return;
        setRefreshingCatalog(true);
        setError('');
        try {
          const res = await callRpc('refreshCatalog');
          setProviders(Array.isArray(res.providers) ? res.providers : []);
          if (res.refreshedAt) setRefreshedAt(res.refreshedAt);
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        } finally {
          setRefreshingCatalog(false);
        }
      };

      const applyQuickPreset = (presetKey, presetLabel) => {
        const readyList = providers.filter((p) => p.status === 'ready' && Array.isArray(p.models) && p.models.length > 0);
        if (readyList.length === 0) {
          setError('当前没有 status === "ready" 且包含可用模型的供应商，无法一键套用。');
          return;
        }
        setError('');
        setSavedMsg('');
        const primary = readyList[0];
        const roleModel = pickModelForPreset(primary.models, presetKey === 'high' ? 'high' : presetKey === 'fast' ? 'fast' : 'low');
        const effortTier = presetKey === 'high' ? 'high' : presetKey === 'low' ? 'low' : 'fast';

        setForm((prev) => {
          const nextPools = { ...(prev.providerPools || {}) };
          for (const p of readyList) {
            const mExplore = pickModelForPreset(p.models, 'fast') || p.models[0];
            const mLib = pickModelForPreset(p.models, presetKey === 'high' ? 'low' : 'fast') || p.models[0];
            const mOracle = pickModelForPreset(p.models, presetKey === 'fast' ? 'low' : 'high') || p.models[0];
            nextPools[p.id] = {
              explore: { model: mExplore.id, reasoningEffort: pickEffortForPreset(mExplore, 'fast') },
              librarian: { model: mLib.id, reasoningEffort: pickEffortForPreset(mLib, presetKey === 'high' ? 'low' : 'fast') },
              oracle: { model: mOracle.id, reasoningEffort: pickEffortForPreset(mOracle, presetKey === 'fast' ? 'low' : 'high') },
            };
          }

          const roleEffort = pickEffortForPreset(roleModel, effortTier);
          const workerModel = pickModelForPreset(primary.models, 'fast') || roleModel;
          const workerEffort = pickEffortForPreset(workerModel, 'fast');

          const nextRoles = {
            ...prev.roles,
            planner: { ...prev.roles.planner, mode: 'explicit', provider: primary.id, model: roleModel.id, reasoningEffort: roleEffort },
            manager: { ...prev.roles.manager, mode: 'explicit', followPlanner: false, provider: primary.id, model: roleModel.id, reasoningEffort: roleEffort },
            leader: { ...prev.roles.leader, mode: 'explicit', provider: primary.id, model: roleModel.id, reasoningEffort: pickEffortForPreset(roleModel, presetKey === 'high' ? 'high' : 'low') },
            worker: { ...prev.roles.worker, mode: 'explicit', provider: primary.id, model: workerModel.id, reasoningEffort: workerEffort },
          };

          return {
            ...prev,
            providerPools: nextPools,
            roles: nextRoles,
          };
        });
        setDraftBanner(`已将「${presetLabel}」方案填充至前端草稿（含四级角色与 ${readyList.length} 个就绪供应商池），点击「${t('save')}」后生效。`);
      };

      const updatePoolTier = (providerId, tierId, patch) => {
        setSavedMsg('');
        setForm((prev) => {
          const curPool = prev.providerPools?.[providerId] || {
            explore: { model: '', reasoningEffort: '' },
            librarian: { model: '', reasoningEffort: '' },
            oracle: { model: '', reasoningEffort: '' },
          };
          const curTier = curPool[tierId] || { model: '', reasoningEffort: '' };
          const nextTier = { ...curTier, ...patch };
          if (patch.model !== undefined && patch.reasoningEffort === undefined) {
            const eff = getModelEffortState(providers, providerId, patch.model);
            nextTier.reasoningEffort = eff.supported ? eff.defaultEffort : '';
          }
          return {
            ...prev,
            providerPools: {
              ...prev.providerPools,
              [providerId]: { ...curPool, [tierId]: nextTier },
            },
          };
        });
      };

      const updateRole = (roleKey, patch) => {
        setSavedMsg('');
        setForm((prev) => {
          const current = prev.roles?.[roleKey] || {};
          const next = { ...current, ...patch };
          if (patch.mode === 'followDefault') {
            next.provider = '';
            next.model = '';
            next.reasoningEffort = '';
          } else if (patch.mode === 'explicit' && (!next.provider || !next.model) && firstReadyProvider) {
            next.provider = firstReadyProvider.id;
            next.model = firstReadyProvider.models[0].id;
            const eff = getModelEffortState(providers, next.provider, next.model);
            next.reasoningEffort = eff.supported ? eff.defaultEffort : '';
          } else if (patch.provider && patch.provider !== current.provider && !patch.model) {
            const p = findProvider(providers, patch.provider);
            const firstModel = p?.models?.[0]?.id || '';
            next.model = firstModel;
            const eff = getModelEffortState(providers, patch.provider, firstModel);
            next.reasoningEffort = eff.supported ? eff.defaultEffort : '';
          } else if (patch.model !== undefined && patch.reasoningEffort === undefined) {
            const eff = getModelEffortState(providers, next.provider, patch.model);
            next.reasoningEffort = eff.supported ? eff.defaultEffort : '';
          }
          return {
            ...prev,
            roles: { ...prev.roles, [roleKey]: next },
          };
        });
      };

      const updateRoleSubagentTier = (roleSubKey, tierId, patch) => {
        setSavedMsg('');
        setForm((prev) => {
          const group = prev.roles?.[roleSubKey] || {};
          const curSlot = group[tierId] || { mode: 'follow', provider: '', model: '', reasoningEffort: '' };
          const nextSlot = { ...curSlot, ...patch };
          if (patch.mode === 'follow') {
            nextSlot.provider = '';
            nextSlot.model = '';
            nextSlot.reasoningEffort = '';
          } else if (patch.mode === 'override' && (!nextSlot.provider || !nextSlot.model) && firstReadyProvider) {
            nextSlot.provider = firstReadyProvider.id;
            nextSlot.model = firstReadyProvider.models[0].id;
            const eff = getModelEffortState(providers, nextSlot.provider, nextSlot.model);
            nextSlot.reasoningEffort = eff.supported ? eff.defaultEffort : '';
          } else if (patch.provider && patch.provider !== curSlot.provider && !patch.model) {
            const p = findProvider(providers, patch.provider);
            const firstModel = p?.models?.[0]?.id || '';
            nextSlot.model = firstModel;
            const eff = getModelEffortState(providers, patch.provider, firstModel);
            nextSlot.reasoningEffort = eff.supported ? eff.defaultEffort : '';
          } else if (patch.model !== undefined && patch.reasoningEffort === undefined) {
            const eff = getModelEffortState(providers, nextSlot.provider, patch.model);
            nextSlot.reasoningEffort = eff.supported ? eff.defaultEffort : '';
          }
          return {
            ...prev,
            roles: {
              ...prev.roles,
              [roleSubKey]: { ...group, [tierId]: nextSlot },
            },
          };
        });
      };

      const updateLimit = (key, raw) => {
        setSavedMsg('');
        const num = Number(raw);
        setForm((prev) => ({
          ...prev,
          limits: { ...prev.limits, [key]: Number.isFinite(num) ? Math.trunc(num) : prev.limits[key] },
        }));
      };

      const onSave = async () => {
        if (!form || saving) return;
        setSaving(true);
        setError('');
        setSavedMsg('');
        try {
          const res = await callRpc('save', { settings: normalizeClientSettings(form) });
          const norm = normalizeClientSettings(res.settings);
          setSavedSettings(norm);
          setForm(structuredClone(norm));
          setSavedMsg(t('saved'));
          setDraftBanner('');
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        } finally {
          setSaving(false);
        }
      };

      const onReconcile = async () => {
        setBusyAction('reconcile');
        setError('');
        try {
          const res = await callRpc('reconcile');
          setTickets(res.tickets || []);
          setFileLocks(res.fileLocks || []);
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        } finally {
          setBusyAction('');
        }
      };

      const onCloseTicket = async (sessionId) => {
        setBusyAction(sessionId);
        setError('');
        try {
          const res = await callRpc('closeTicket', { sessionId, status: 'failed', reason: 'closed from settings board' });
          setTickets(res.tickets || []);
          setFileLocks(res.fileLocks || []);
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        } finally {
          setBusyAction('');
        }
      };

      const onReleaseLock = async (file) => {
        setBusyAction(file);
        setError('');
        try {
          const res = await callRpc('releaseLock', { file });
          setFileLocks(res.fileLocks || []);
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        } finally {
          setBusyAction('');
        }
      };

      if (loading && !form) {
        return h('div', { style: styles.page }, h('p', { style: styles.subtitle }, t('loading')));
      }
      if (!form) {
        return h('div', { style: styles.page },
          h('div', { style: styles.bannerErr }, `${t('loadFailed')}: ${error}`),
          h('button', { type: 'button', style: styles.ghostBtn, onClick: load }, '重试'));
      }

      const roleRows = [
        { key: 'planner', label: '主理人（默认入口）', subKey: 'plannerSubagent' },
        { key: 'manager', label: '总监', subKey: 'managerSubagent' },
        { key: 'leader', label: '组长', subKey: 'leaderSubagent' },
        { key: 'worker', label: '员工（快速执行）', subKey: null },
      ];

      return h('div', { style: styles.page },
        h('div', { style: styles.header },
          h('h2', { style: styles.title }, t('title')),
          h('p', { style: styles.subtitle }, t('subtitle'))),

        h('div', { style: styles.tabBar },
          h('button', { type: 'button', style: styles.tabBtn(tab === 'pools'), onClick: () => setTab('pools') }, t('tabPools')),
          h('button', { type: 'button', style: styles.tabBtn(tab === 'roles'), onClick: () => setTab('roles') }, t('tabRoles')),
          h('button', { type: 'button', style: styles.tabBtn(tab === 'board'), onClick: () => setTab('board') }, `${t('tabBoard')} (${tickets.filter((x) => x.status === 'active').length})`)),

        error ? h('div', { style: styles.bannerErr }, error) : null,
        draftBanner ? h('div', { style: styles.bannerDraft }, draftBanner) : null,

        // Tab 1: Dynamic Providers & 3-Tier Subagent Pools
        tab === 'pools' ? h('div', { style: styles.card },
          h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' } },
            h('div', null,
              h('h3', { style: styles.cardTitle }, t('poolTitle')),
              h('p', { style: styles.cardDesc }, t('poolDesc'))),
            h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
              h('button', {
                type: 'button',
                style: styles.ghostBtn,
                disabled: refreshingCatalog || saving,
                onClick: onRefreshCatalog,
              }, refreshingCatalog ? t('refreshingCatalog') : t('refreshCatalog')),
              refreshedAt ? h('span', { style: styles.hintLabel }, `已刷新: ${new Date(refreshedAt).toLocaleTimeString()}`) : null)),

          // Provider discovery stats
          h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', fontSize: '11px' } },
            h('span', { style: styles.badge('var(--itb-tone-ok, #15803d)') }, `就绪 ${providerStats.ready}`),
            providerStats.empty > 0 ? h('span', { style: styles.badge('#8f959e') }, `无模型 ${providerStats.empty}`) : null,
            providerStats.unconfigured > 0 ? h('span', { style: styles.badge('#8f959e') }, `未配置 ${providerStats.unconfigured}`) : null,
            providerStats.error > 0 ? h('span', { style: styles.badge('var(--dsw-alias-state-error-primary, #d93025)') }, `异常 ${providerStats.error}`) : null,
            providerStats.missing > 0 ? h('span', { style: styles.badge('var(--itb-tone-warn, #b45309)') }, `离线占位 ${providerStats.missing}`) : null),

          // Quick-apply 3 presets bar
          h('div', { style: { ...styles.subCard, background: 'color-mix(in srgb, var(--dsw-alias-brand-primary, #4f6ef7) 5%, transparent)' } },
            h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' } },
              h('div', null,
                h('div', { style: styles.fieldLabel }, '三档快捷一键套用（仅填充前端草稿，保存后生效）'),
                h('div', { style: styles.hintLabel }, '仅从 status === "ready" 且有可用模型的供应商中选择，不支持思考强度的模型自动留空。')),
              h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
                h('button', { type: 'button', style: styles.ghostBtn, disabled: saving, onClick: () => applyQuickPreset('high', '大思考') }, '一键套用：大思考'),
                h('button', { type: 'button', style: styles.ghostBtn, disabled: saving, onClick: () => applyQuickPreset('low', '小思考') }, '一键套用：小思考'),
                h('button', { type: 'button', style: styles.ghostBtn, disabled: saving, onClick: () => applyQuickPreset('fast', '快速执行') }, '一键套用：快速执行')))),

          activePoolProviders.length === 0
            ? h('p', { style: styles.cardDesc }, '暂未发现就绪供应商，请先在宿主配置 API 或插件账号后点击上方刷新。')
            : activePoolProviders.map((provider) => {
              const pPool = form.providerPools?.[provider.id] || {};
              const sBadge = sourceBadgeInfo(provider);
              return h('div', { key: provider.id, style: styles.subCard },
                h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
                  h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
                    h('strong', { style: { fontSize: '12px' } }, `${provider.name || provider.id}`),
                    h('span', { style: styles.hintLabel }, `(${provider.id})`),
                    h('span', { style: styles.badge(sBadge.color) }, sBadge.text),
                    provider.status === 'ready'
                      ? h('span', { style: styles.badge('#10a37f') }, '就绪')
                      : null),
                  h('span', { style: styles.hintLabel }, `${provider.models?.length || 0} 个模型`)),
                provider.status === 'missing' && provider.errorMessage
                  ? h('div', { style: { fontSize: '11px', color: 'var(--itb-tone-warn, #b45309)' } }, provider.errorMessage)
                  : null,
                TIER_META.map((tier) => {
                  const entry = pPool[tier.id] || { model: '', reasoningEffort: '' };
                  return h('div', { key: tier.id, style: styles.rowGrid },
                    h('div', null,
                      h('div', { style: styles.fieldLabel }, tier.label),
                      h('div', { style: styles.hintLabel }, tier.desc)),
                    h(ModelSelect, {
                      providers,
                      providerId: provider.id,
                      value: entry.model,
                      disabled: saving,
                      onChange: (model) => updatePoolTier(provider.id, tier.id, { model }),
                      t,
                    }),
                    h(EffortSelect, {
                      providers,
                      providerId: provider.id,
                      modelId: entry.model,
                      value: entry.reasoningEffort,
                      disabled: saving,
                      onChange: (reasoningEffort) => updatePoolTier(provider.id, tier.id, { reasoningEffort }),
                      t,
                    }));
                }));
            }),

          errorProviders.length > 0 ? h('div', {
            style: {
              ...styles.subCard,
              border: '1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary, #d93025) 45%, transparent)',
            },
          },
          h('div', { style: { fontSize: '12px', fontWeight: 600, color: 'var(--dsw-alias-state-error-primary, #d93025)' } },
            `异常供应商 (${errorProviders.length}) — 目录拉取失败或超时`),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
            errorProviders.map((p) => {
              const sBadge = sourceBadgeInfo(p);
              return h('div', { key: p.id, style: { display: 'flex', flexDirection: 'column', gap: '2px', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.15))' } },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
                  h('strong', { style: { fontSize: '12px' } }, `${p.name || p.id} (${p.id})`),
                  h('span', { style: styles.badge(sBadge.color) }, sBadge.text),
                  h('span', { style: styles.badge('var(--dsw-alias-state-error-primary, #d93025)') }, p.status)),
                p.errorMessage ? h('div', { style: { fontSize: '11px', color: 'var(--dsw-alias-state-error-primary, #d93025)' } }, p.errorMessage) : null);
            }))) : null,

          unconfiguredProviders.length > 0 ? h('details', { style: styles.subCard },
            h('summary', { style: { cursor: 'pointer', fontSize: '12px', fontWeight: 500 } },
              `未配置的宿主内置供应商 (${unconfiguredProviders.length}) — 点击展开（需先在宿主「设置 → 模型」配置凭据）`),
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '8px' } },
              unconfiguredProviders.map((p) => {
                const sBadge = sourceBadgeInfo(p);
                return h('div', { key: p.id, style: { display: 'flex', flexDirection: 'column', gap: '2px', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.15))' } },
                  h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
                    h('strong', { style: { fontSize: '12px' } }, `${p.name || p.id} (${p.id})`),
                    h('span', { style: styles.badge(sBadge.color) }, sBadge.text),
                    h('span', { style: styles.badge('#8f959e') }, p.status),
                    p.configurable ? h('span', { style: styles.hintLabel }, '可在宿主设置中配置') : null),
                  p.errorMessage ? h('div', { style: { fontSize: '11px', color: 'var(--dsw-alias-state-error-primary, #d93025)' } }, p.errorMessage) : null);
              }))) : null) : null,

        // Tab 2: 4 Roles & Per-Role 3-Tier Subagent Overrides
        tab === 'roles' ? h('div', { style: styles.card },
          h('h3', { style: styles.cardTitle }, t('rolesTitle')),
          h('p', { style: styles.cardDesc }, t('rolesDesc')),
          roleRows.map(({ key, label, subKey }) => {
            const slot = form.roles?.[key] || { mode: 'followDefault', provider: '', model: '', reasoningEffort: '' };
            const isFollowDefault = slot.mode !== 'explicit';
            const subGroup = subKey ? form.roles?.[subKey] : null;
            const isExpanded = subKey && expandedRoleSub === subKey;
            return h('div', { key, style: styles.subCard },
              h('div', { style: { display: 'grid', gridTemplateColumns: '150px 1fr', gap: '8px', alignItems: 'center' } },
                h('div', { style: styles.fieldLabel }, label),
                h('select', {
                  style: styles.select,
                  value: isFollowDefault ? 'followDefault' : 'explicit',
                  disabled: saving,
                  onChange: (e) => updateRole(key, { mode: e.target.value }),
                },
                h('option', { value: 'followDefault' }, t('roleModeFollowDefault')),
                h('option', { value: 'explicit' }, t('roleModeExplicit')))),
              !isFollowDefault ? h('div', { style: styles.roleGrid },
                h(ProviderSelect, {
                  providers: selectableProviders,
                  value: slot.provider,
                  disabled: saving,
                  onChange: (provider) => updateRole(key, { provider }),
                }),
                h(ModelSelect, {
                  providers,
                  providerId: slot.provider,
                  value: slot.model,
                  disabled: saving,
                  onChange: (model) => updateRole(key, { model }),
                  t,
                }),
                h(EffortSelect, {
                  providers,
                  providerId: slot.provider,
                  modelId: slot.model,
                  value: slot.reasoningEffort,
                  disabled: saving,
                  onChange: (reasoningEffort) => updateRole(key, { reasoningEffort }),
                  t,
                })) : null,
              key === 'manager'
                ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
                  h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' } },
                    h('input', {
                      type: 'checkbox',
                      checked: slot.followPlanner !== false,
                      disabled: saving,
                      onChange: (e) => updateRole('manager', { followPlanner: e.target.checked }),
                    }),
                    t('followPlanner')),
                  slot.followPlanner !== false && isFollowDefault
                    ? (form.roles?.planner?.model
                      ? h('div', { style: { display: 'grid', gridTemplateColumns: '130px 96px', gap: '8px', alignItems: 'center' } },
                        h('span', { style: styles.hintLabel }, '总监强度钳制'),
                        h(EffortSelect, {
                          providers,
                          providerId: form.roles?.planner?.provider || '',
                          modelId: form.roles?.planner?.model || '',
                          value: slot.reasoningEffort,
                          disabled: saving,
                          onChange: (reasoningEffort) => updateRole('manager', { reasoningEffort }),
                          t,
                        }))
                      : h('div', { style: styles.hintLabel }, '运行时将继承主理人当前模型，并自动按支持档位向下钳制强度'))
                    : null)
                : null,
              subKey && subGroup ? h('div', { style: { borderTop: '1px dashed var(--dsw-alias-border-l1, rgba(128,128,128,0.2))', paddingTop: '6px', display: 'flex', flexDirection: 'column', gap: '8px' } },
                h('button', {
                  type: 'button',
                  style: { ...styles.miniBtn, alignSelf: 'flex-start' },
                  onClick: () => setExpandedRoleSub(isExpanded ? '' : subKey),
                }, `${isExpanded ? '▾' : '▸'} 细分配置本角色的三级子智能体（Explore / Librarian / Oracle）`),
                isExpanded ? TIER_META.map((tier) => {
                  const tierSlot = subGroup[tier.id] || { mode: 'follow', provider: '', model: '', reasoningEffort: '' };
                  const isFollow = tierSlot.mode !== 'override';
                  return h('div', { key: tier.id, style: { display: 'flex', flexDirection: 'column', gap: '6px', paddingLeft: '8px' } },
                    h('div', { style: { display: 'grid', gridTemplateColumns: '150px 1fr', gap: '8px', alignItems: 'center' } },
                      h('span', { style: styles.fieldLabel }, `${tier.badge} 策略`),
                      h('select', {
                        style: styles.select,
                        value: isFollow ? 'follow' : 'override',
                        disabled: saving,
                        onChange: (e) => updateRoleSubagentTier(subKey, tier.id, { mode: e.target.value }),
                      },
                      h('option', { value: 'follow' }, t('subModeFollow')),
                      h('option', { value: 'override' }, t('subModeOverride')))),
                    !isFollow ? h('div', { style: styles.roleGrid },
                      h(ProviderSelect, {
                        providers: selectableProviders,
                        value: tierSlot.provider,
                        disabled: saving,
                        onChange: (provider) => updateRoleSubagentTier(subKey, tier.id, { provider }),
                      }),
                      h(ModelSelect, {
                        providers,
                        providerId: tierSlot.provider,
                        value: tierSlot.model,
                        disabled: saving,
                        onChange: (model) => updateRoleSubagentTier(subKey, tier.id, { model }),
                        t,
                      }),
                      h(EffortSelect, {
                        providers,
                        providerId: tierSlot.provider,
                        modelId: tierSlot.model,
                        value: tierSlot.reasoningEffort,
                        disabled: saving,
                        onChange: (reasoningEffort) => updateRoleSubagentTier(subKey, tier.id, { reasoningEffort }),
                        t,
                      })) : null);
                }) : null) : null);
          })) : null,

        // Tab 3: Preset Visibility, Role-Scope, Limits, Guards & Live Board
        tab === 'board' ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
          h('div', { style: styles.card },
            h('h3', { style: styles.cardTitle }, t('visibilityTitle')),
            h('label', { style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' } },
              h('input', {
                type: 'checkbox',
                checked: form.hideInternalPresets !== false,
                disabled: saving,
                onChange: (e) => { setSavedMsg(''); setForm((prev) => ({ ...prev, hideInternalPresets: e.target.checked })); },
              }),
              t('hideInternalPresets')),
            h('label', { style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' } },
              h('input', {
                type: 'checkbox',
                checked: form.roleScope?.enabled !== false,
                disabled: saving,
                onChange: (e) => {
                  setSavedMsg('');
                  setForm((prev) => ({ ...prev, roleScope: { ...prev.roleScope, enabled: e.target.checked } }));
                },
              }),
              t('roleScopeEnabled')),
            h('label', { style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' } },
              h('input', {
                type: 'checkbox',
                checked: form.roleScope?.diagnostics === true,
                disabled: saving,
                onChange: (e) => {
                  setSavedMsg('');
                  setForm((prev) => ({ ...prev, roleScope: { ...prev.roleScope, diagnostics: e.target.checked } }));
                },
              }),
              t('roleScopeDiagnostics')),
            h('details', { style: styles.subCard },
              h('summary', { style: { cursor: 'pointer', fontSize: '12px', fontWeight: 500 } },
                'Role-Scope 默认工具分组与角色隐藏规则（只读概览）'),
              h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '8px', fontSize: '11px' } },
                h('div', { style: styles.fieldLabel }, '默认隐藏分组 (groups):'),
                Object.entries(roleScopeDefaults.groups || {}).map(([gName, tools]) =>
                  h('div', { key: gName, style: styles.hintLabel }, `${gName}: ${Array.isArray(tools) ? tools.join(', ') : ''}`)),
                h('div', { style: { ...styles.fieldLabel, marginTop: '4px' } }, '各角色默认屏蔽分组 (roles):'),
                Object.entries(roleScopeDefaults.roles || {}).map(([rName, cfg]) =>
                  h('div', { key: rName, style: styles.hintLabel }, `${rName}: ${(cfg?.groups || []).join(', ')}`))))),

          h('div', { style: styles.card },
            h('h3', { style: styles.cardTitle }, t('limitsTitle')),
            h('div', { style: styles.limitsGrid },
              h('label', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
                h('span', { style: styles.fieldLabel }, t('maxLeaders')),
                h('input', {
                  type: 'number', min: 1, max: 6, style: styles.input,
                  value: form.limits.maxLeaders, disabled: saving,
                  onChange: (e) => updateLimit('maxLeaders', e.target.value),
                })),
              h('label', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
                h('span', { style: styles.fieldLabel }, t('maxWorkers')),
                h('input', {
                  type: 'number', min: 1, max: 6, style: styles.input,
                  value: form.limits.maxWorkersPerLeader, disabled: saving,
                  onChange: (e) => updateLimit('maxWorkersPerLeader', e.target.value),
                })),
              h('label', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
                h('span', { style: styles.fieldLabel }, t('managerGoal')),
                h('input', {
                  type: 'number', min: 1, max: 128, style: styles.input,
                  value: form.limits.managerMaxGoalRounds, disabled: saving,
                  onChange: (e) => updateLimit('managerMaxGoalRounds', e.target.value),
                })),
              h('label', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
                h('span', { style: styles.fieldLabel }, t('leaderGoal')),
                h('input', {
                  type: 'number', min: 1, max: 128, style: styles.input,
                  value: form.limits.leaderMaxGoalRounds, disabled: saving,
                  onChange: (e) => updateLimit('leaderMaxGoalRounds', e.target.value),
                }))),
            h('label', { style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' } },
              h('input', {
                type: 'checkbox',
                checked: form.strictNoSilentFallback !== false,
                disabled: saving,
                onChange: (e) => { setSavedMsg(''); setForm((prev) => ({ ...prev, strictNoSilentFallback: e.target.checked })); },
              }),
              t('strictNoSilentFallback')),
            h('div', { style: styles.guardBox }, t('guardSummary'))),

          h('div', { style: styles.card },
            h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' } },
              h('button', {
                type: 'button',
                'aria-expanded': boardExpanded,
                onClick: () => setBoardExpanded((prev) => !prev),
                style: {
                  border: 'none',
                  background: 'transparent',
                  color: 'inherit',
                  padding: 0,
                  margin: 0,
                  textAlign: 'left',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '2px',
                  flex: '1 1 260px',
                },
              },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
                h('span', { style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary, #646a73)' } }, boardExpanded ? '▾' : '▸'),
                h('h3', { style: styles.cardTitle }, t('boardTitle')),
                h('span', { style: styles.badge('var(--dsw-alias-state-business-primary, #4f6ef7)') }, `${t('boardNodesCount')} ${tickets.length}`),
                fileLocks.length > 0
                  ? h('span', { style: styles.badge('var(--itb-tone-warn, #b45309)') }, `${t('boardLocksCount')} ${fileLocks.length}`)
                  : null),
              h('p', { style: styles.cardDesc }, t('boardDesc'))),
              h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
                h('button', {
                  type: 'button',
                  style: styles.ghostBtn,
                  'aria-expanded': boardExpanded,
                  onClick: () => setBoardExpanded((prev) => !prev),
                }, boardExpanded ? t('collapseBoardBtn') : t('expandBoardBtn')),
                h('button', { type: 'button', style: styles.ghostBtn, disabled: Boolean(busyAction), onClick: load }, t('refreshBtn')),
                h('button', { type: 'button', style: styles.ghostBtn, disabled: busyAction === 'reconcile', onClick: onReconcile }, t('reconcileBtn')))),
            boardExpanded ? h(TicketTreeList, {
              tickets,
              fileLocks,
              onOpenSession: openSession,
              onCloseTicket: onCloseTicket,
              onReleaseLock: onReleaseLock,
              busyId: busyAction,
              t,
            }) : null)) : null,

        // Save bar
        h('div', { style: styles.actions },
          h('button', {
            type: 'button',
            style: { ...styles.primaryBtn, opacity: (!dirty || saving || !writable) ? 0.55 : 1 },
            disabled: !dirty || saving || !writable,
            onClick: onSave,
          }, saving ? t('saving') : t('save')),
          dirty ? h('button', {
            type: 'button',
            style: styles.ghostBtn,
            disabled: saving,
            onClick: () => { setForm(structuredClone(savedSettings)); setSavedMsg(''); setError(''); setDraftBanner(''); },
          }, t('reset')) : null,
          savedMsg ? h('span', { style: styles.bannerOk }, savedMsg) : null,
          !writable ? h('span', { style: styles.hintLabel }, '当前配置只读') : null));
    }

    // -----------------------------------------------------------------------
    // Built-in session-tools UI replacements (tool cards + communication modal + relations tree)
    // -----------------------------------------------------------------------

    function resultText(node) {
      if (node === null || typeof node !== 'object' || !Array.isArray(node.content)) return '';
      return node.content
        .map((part) => (part !== null && typeof part === 'object' && part.type === 'text' && typeof part.text === 'string'
          ? part.text
          : JSON.stringify(part)))
        .join('\n');
    }

    function readCreatedSession(block) {
      if (block === null || typeof block !== 'object' || block.kind !== 'tool-result' || block.isError !== false) return undefined;
      const meta = block.meta;
      if (meta === null || typeof meta !== 'object' || Array.isArray(meta)) return undefined;
      if (typeof meta.sessionId !== 'string' || !/^session-[0-9a-f-]{36}$/u.test(meta.sessionId)) return undefined;
      return { sessionId: meta.sessionId, title: typeof meta.title === 'string' ? meta.title : undefined };
    }

    const statusLabels = {
      queued: '已排队',
      delivered: '已交给目标',
      turnCompleted: '目标本轮结束（不等于任务成功）',
      discarded: '取消',
      cancelled: '取消',
      interrupted: '中断',
      failed: '失败',
      incomplete: '未完整结束',
      blocked: '未完整结束',
      unknown: '暂无法确认',
    };

    function MessageStateRow({ block }) {
      const text = resultText(block);
      if (block?.kind !== 'tool-result') return h('span', { role: 'status' }, '正在处理…');
      const meta = block.meta;
      if (block.isError || meta?.scope === 'sessionOverview' || typeof meta?.messageId !== 'string') {
        return h('div', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, text || '暂无法确认');
      }
      return h('div', { style: { display: 'grid', gap: 6 } },
        h('strong', null, statusLabels[meta.messageStatus] ?? '暂无法确认'),
        meta.waitStatus === 'timedOut' ? h('div', null, '等待超时。没有重发，也没有取消；请用同一消息编号继续查询。') : null,
        meta.waitStatus === 'callerCancelled' ? h('div', null, '已停止等待，目标会话继续处理。') : null,
        h('details', null,
          h('summary', null, '消息编号与结果详情'),
          h('div', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: 'var(--dsw-alias-label-secondary)' } }, text)));
    }

    function RoleBoardOrWaitRow({ block }) {
      const text = resultText(block);
      if (block?.kind !== 'tool-result') return h('span', { role: 'status' }, '正在同步编排状态…');
      const meta = block.meta || {};
      if (block.isError) {
        return h('div', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: 'var(--dsw-alias-state-error-primary, #d93025)' } }, text || '执行失败');
      }
      const summary = meta.waitStatus
        ? `并发等待 (${meta.mode || 'any'}) · 就绪 ${meta.readyCount ?? 0} / 待完成 ${meta.pendingCount ?? 0}`
        : `编排看板 (${meta.action || 'snapshot'}) · 节点 ${meta.total ?? 0} · 活跃 ${meta.activeCount ?? 0}${meta.needsOracleCount ? ` · 需Oracle ${meta.needsOracleCount}` : ''}`;
      return h('div', { style: { display: 'grid', gap: 6 } },
        h('strong', { style: { fontSize: '12px' } }, summary),
        h('details', null,
          h('summary', null, '展开节点明细'),
          h('div', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' } }, text)));
    }

    function SessionCreateRow(props) {
      const openSession = props.openSession ?? props.slot?.injected?.openSession;
      const created = readCreatedSession(props.block);
      if (created === undefined) {
        const text = resultText(props.block);
        const fallback = props.block?.kind === 'tool-result' ? '没有可用的会话创建结果' : '正在创建会话…';
        return h('div', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, text || fallback);
      }
      const title = created.title ? created.title : '会话';
      const canOpen = typeof openSession === 'function';
      return h('div', {
        style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '13px' },
      },
      h('span', null, '已创建会话'),
      h('button', {
        type: 'button',
        onClick: () => { if (canOpen) try { openSession(created.sessionId); } catch {} },
        disabled: !canOpen,
        title: created.sessionId,
        style: {
          border: '1px solid var(--dsw-alias-border-l1, #3a4150)',
          background: 'transparent',
          color: 'inherit',
          borderRadius: '999px',
          padding: '1px 10px',
          cursor: canOpen ? 'pointer' : 'default',
          font: 'inherit',
          opacity: canOpen ? '1' : '0.55',
        },
      }, title),
      h('span', { style: { opacity: 0.55, fontFamily: 'ui-monospace, monospace', fontSize: '11px' } }, created.sessionId),
      h('div', { style: { flexBasis: '100%' } }, h(MessageStateRow, { block: props.block })));
    }

    const remoteContribution = (() => {
      const scalar = (check) => (value) => {
        if (!check(value)) throw new TypeError('Invalid session communication field');
        return value;
      };
      const object = (fields) => ({
        parse(value) {
          if (!value || typeof value !== 'object' || Array.isArray(value)
            || Object.keys(value).some((key) => !Object.hasOwn(fields, key))
            || Object.keys(fields).some((key) => !Object.hasOwn(value, key))) {
            throw new TypeError('Invalid session communication object');
          }
          return Object.fromEntries(Object.entries(fields).map(([key, parse]) => [key, parse(value[key])]));
        },
      });
      const sessionId = scalar((value) => typeof value === 'string' && value.length >= 1 && value.length <= 1024);
      const boolean = scalar((value) => typeof value === 'boolean');
      const revision = scalar((value) => Number.isSafeInteger(value) && value >= 0);
      const getSchema = object({ sessionId });
      const setSchema = object({ sessionId, send: boolean, receive: boolean, expectedRevision: revision });
      const recordSchema = object({ send: boolean, receive: boolean, revision });
      const setResultSchema = object({
        status: scalar((value) => value === 'saved' || value === 'conflict'),
        current: (value) => recordSchema.parse(value),
      });
      return {
        package: 'iamtheboss',
        descriptors: ['get', 'set'].map((method) => ({
          id: `iamtheboss:sessionCommunication.${method}`,
          service: 'sessionCommunication',
          namespace: 'sessionCommunication',
          method,
          invocation: { kind: 'direct' },
          parameters: [{
            name: 'request',
            wire: 'request',
            source: 'json',
            codec: {
              mode: 'strict',
              typeSymbol: `iamtheboss:sessionCommunication.${method}:request`,
              create: () => (method === 'get' ? getSchema : setSchema),
            },
          }],
          result: {
            mode: 'strict',
            typeSymbol: `iamtheboss:sessionCommunication.${method}:result`,
            create: () => (method === 'get' ? recordSchema : setResultSchema),
          },
        })),
      };
    })();

    function createCommunicationStore() {
      let remote = null;
      const entries = new Map();
      const listeners = new Set();
      const notify = () => { for (const fn of listeners) fn(); };
      const getEntry = (sessionId) => entries.get(sessionId) || { status: 'idle', record: null, saving: false, error: '' };

      const load = async (sessionId) => {
        if (!remote) return;
        const prev = getEntry(sessionId);
        entries.set(sessionId, { ...prev, status: 'loading', error: '' });
        notify();
        try {
          const record = await remote.get({ sessionId });
          entries.set(sessionId, { status: 'ready', record, saving: false, error: '' });
        } catch (err) {
          entries.set(sessionId, { ...getEntry(sessionId), status: 'error', error: err instanceof Error ? err.message : String(err) });
        }
        notify();
      };

      const save = async (sessionId, patch) => {
        if (!remote) return;
        const prev = getEntry(sessionId);
        if (!prev.record) return;
        entries.set(sessionId, { ...prev, saving: true, error: '' });
        notify();
        try {
          const res = await remote.set({
            sessionId,
            send: patch.send,
            receive: patch.receive,
            expectedRevision: prev.record.revision,
          });
          entries.set(sessionId, {
            status: 'ready',
            record: res.current,
            saving: false,
            error: res.status === 'conflict' ? '状态已变更，请重新确认。' : '',
          });
        } catch (err) {
          entries.set(sessionId, { ...getEntry(sessionId), saving: false, error: err instanceof Error ? err.message : String(err) });
        }
        notify();
      };

      return {
        connect(svc) {
          remote = svc;
          return () => { if (remote === svc) remote = null; };
        },
        subscribe(fn) {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
        snapshot(sessionId) {
          return getEntry(sessionId);
        },
        load,
        save,
      };
    }

    function CommunicationControls({ sessionId, store, compact, visible }) {
      const entry = useSyncExternalStore(store.subscribe, () => store.snapshot(sessionId));
      useEffect(() => {
        if (visible !== false && entry.status === 'idle') void store.load(sessionId);
      }, [sessionId, visible, entry.status, store]);

      if (entry.status === 'loading' && !entry.record) {
        return h('div', { style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' } }, '正在读取通信权限…');
      }
      if (!entry.record) {
        return h('div', { style: { fontSize: '12px', color: 'var(--dsw-alias-state-error-primary, #d93025)' } },
          entry.error || '无法读取通信权限',
          ' ',
          h('button', { type: 'button', style: styles.ghostBtn, onClick: () => store.load(sessionId) }, '重试'));
      }
      return h('div', {
        style: {
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          padding: compact ? '6px 0 10px' : '8px 0',
          borderBottom: compact ? '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,0.2))' : 'none',
        },
      },
      h('label', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px', cursor: 'pointer' } },
        h('span', null, '允许本会话向其他会话发送消息'),
        h('input', {
          type: 'checkbox',
          checked: entry.record.send,
          disabled: entry.saving,
          onChange: (e) => store.save(sessionId, { send: e.target.checked, receive: entry.record.receive }),
        })),
      h('label', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px', cursor: 'pointer' } },
        h('span', null, '允许其他会话向本会话投递消息'),
        h('input', {
          type: 'checkbox',
          checked: entry.record.receive,
          disabled: entry.saving,
          onChange: (e) => store.save(sessionId, { send: entry.record.send, receive: e.target.checked }),
        })),
      entry.error ? h('div', { style: styles.bannerErr }, entry.error) : null);
    }

    function CommunicationForm({ request, store, close }) {
      useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') close(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      }, [close]);

      return h('div', {
        role: 'dialog',
        'aria-modal': 'true',
        onClick: (e) => { if (e.target === e.currentTarget) close(); },
        style: {
          position: 'fixed',
          inset: 0,
          zIndex: 1100,
          background: 'rgba(0,0,0,0.45)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px',
        },
      },
      h('div', {
        style: {
          width: 'min(420px, 100%)',
          borderRadius: '12px',
          border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.28))',
          background: 'var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base, #ffffff))',
          color: 'var(--dsw-alias-label-primary, inherit)',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        },
      },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
        h('strong', { style: { fontSize: '14px' } }, `会话通信设置 · ${request.title || request.sessionId}`),
        h('button', { type: 'button', style: styles.ghostBtn, onClick: close }, '关闭')),
      h(CommunicationControls, { sessionId: request.sessionId, store, compact: false, visible: true })));
    }

    function RelatedConversationRows({ sessionId, useSessions, useWorkspaces, openSession, visible }) {
      const catalog = useSessions((s) => s);
      const workspaces = useWorkspaces((s) => s);
      const [boardData, setBoardData] = useState({ tickets: [], fileLocks: [], loading: false, error: '' });
      const [busyId, setBusyId] = useState('');

      const fetchBoard = useCallback(async () => {
        setBoardData((prev) => ({ ...prev, loading: true, error: '' }));
        try {
          const val = await callRpc('get');
          setBoardData({ tickets: val.tickets || [], fileLocks: val.fileLocks || [], loading: false, error: '' });
        } catch (err) {
          setBoardData((prev) => ({ ...prev, loading: false, error: err instanceof Error ? err.message : String(err) }));
        }
      }, []);

      useEffect(() => {
        if (visible !== false) void fetchBoard();
      }, [visible, sessionId, fetchBoard]);

      const currentTicket = boardData.tickets.find((t) => t.sessionId === sessionId);
      const rootId = currentTicket?.rootSessionId || sessionId;
      const treeTickets = useMemo(() => {
        const related = boardData.tickets.filter(
          (t) => t.rootSessionId === rootId || t.parentSessionId === sessionId || t.sessionId === sessionId || t.sessionId === currentTicket?.parentSessionId,
        );
        return related.map((t) => {
          const liveRow = catalog.byId[t.sessionId];
          return {
            ...t,
            title: t.title || liveRow?.title || '',
            liveState: liveRow?.running === true ? 'running' : (t.liveState || 'idle'),
          };
        });
      }, [boardData.tickets, catalog.byId, currentTicket?.parentSessionId, rootId, sessionId]);

      const current = catalog.byId[sessionId];
      const archived = new Set(workspaces.archivedSessionIds || []);
      const parent = current?.parentId && catalog.byId[current.parentId] && !archived.has(current.parentId)
        ? catalog.byId[current.parentId]
        : null;
      const children = (catalog.ids || [])
        .map((id) => catalog.byId[id])
        .filter((row) => row && row.id !== sessionId && row.parentId === sessionId && row.origin !== 'subagent' && !archived.has(row.id));

      const onCloseTicket = async (sid) => {
        setBusyId(sid);
        try {
          const res = await callRpc('closeTicket', { sessionId: sid, status: 'failed', reason: 'closed from sidebar tree' });
          setBoardData((prev) => ({ ...prev, tickets: res.tickets || [], fileLocks: res.fileLocks || [] }));
        } catch {} finally {
          setBusyId('');
        }
      };

      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '8px', fontSize: '12px' } },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
          h('span', { style: styles.fieldLabel }, '四级编排拓扑树'),
          h('button', { type: 'button', style: styles.miniBtn, disabled: boardData.loading, onClick: fetchBoard }, boardData.loading ? '同步中…' : '刷新')),
        treeTickets.length > 0
          ? h(TicketTreeList, {
            tickets: treeTickets,
            fileLocks: boardData.fileLocks.filter((l) => treeTickets.some((t) => t.sessionId === l.holder)),
            onOpenSession: openSession,
            onCloseTicket,
            busyId,
            t: (k) => zh[k] || k,
          })
          : h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
            parent ? h('div', null,
              h('div', { style: styles.hintLabel }, '上级会话'),
              h('button', {
                type: 'button',
                style: { ...styles.ghostBtn, width: '100%', textAlign: 'left', marginTop: '4px' },
                onClick: () => openSession(parent.id),
              }, parent.title || parent.id)) : null,
            h('div', null,
              h('div', { style: styles.hintLabel }, `直属下级会话 (${children.length})`),
              children.length === 0
                ? h('div', { style: { color: 'var(--dsw-alias-label-tertiary)', marginTop: '4px' } }, '暂无关联下级会话')
                : children.map((child) => h('button', {
                  key: child.id,
                  type: 'button',
                  style: { ...styles.ghostBtn, width: '100%', textAlign: 'left', marginTop: '4px', display: 'flex', justifyContent: 'space-between' },
                  onClick: () => openSession(child.id),
                },
                h('span', null, child.title || child.id),
                h('span', { style: styles.hintLabel }, child.running === true ? '运行中' : '空闲'))))));
    }

    function hasRelations(sessionId, catalog, workspaces) {
      const archived = workspaces.archivedSessionIds || [];
      const parentId = catalog.byId[sessionId]?.parentId;
      return (!!parentId && parentId !== sessionId && !!catalog.byId[parentId] && !archived.includes(parentId))
        || (catalog.ids || []).some((id) => {
          const row = catalog.byId[id];
          return row && id !== sessionId && row.parentId === sessionId && row.origin !== 'subagent' && !archived.includes(id);
        });
    }

    function RelationsTab(props) {
      const { tab } = props.useTabInfo();
      React.useLayoutEffect(() => {
        props.visibility.set(tab.id, tab.visible);
        return () => props.visibility.delete(tab.id);
      }, [props.visibility, tab.id, tab.visible]);
      return h('div', {
        style: { height: '100%', minHeight: 0, overflow: 'auto', padding: 8, boxSizing: 'border-box' },
      },
      h(CommunicationControls, { key: props.sessionId, sessionId: props.sessionId, store: props.communication, compact: true, visible: tab.visible }),
      h(RelatedConversationRows, { ...props, key: tab.id, visible: tab.visible }));
    }

    function RelationsEntry(props) {
      const catalog = props.useSessions((s) => s);
      const workspaces = props.useWorkspaces((s) => s);
      const mounted = useSyncExternalStore(
        props.sidebar?.mounted.subscribe ?? (() => () => {}),
        props.sidebar?.mounted.getSnapshot ?? (() => undefined),
      );
      const available = workspaces.phase === 'ready' && hasRelations(props.sessionId, catalog, workspaces);
      useEffect(() => {
        if (!props.sidebar || !available || mounted !== props.sessionId || props.wasShown(props.sessionId)) return;
        props.reveal(props.sessionId, true);
      }, [available, mounted, props.sessionId, props.reveal, props.wasShown]);
      if (!props.sessionId) return null;
      return h('button', {
        type: 'button',
        title: props.sidebar ? '会话通信与四级编排树' : '会话工具不可用',
        disabled: !props.sidebar,
        onClick: () => props.reveal(props.sessionId, false),
        style: {
          border: 'none',
          background: 'transparent',
          color: 'var(--dsw-alias-label-secondary)',
          width: 28,
          height: 28,
          cursor: props.sidebar ? 'pointer' : 'default',
          borderRadius: '6px',
          fontSize: '12px',
        },
      }, '⇄');
    }

    function registerCommunicationUI(ctx, store) {
      let request = null;
      const listeners = new Set();
      const publish = (value) => { request = value; for (const fn of listeners) fn(); };
      const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
      function Overlay() {
        const current = useSyncExternalStore(subscribe, () => request);
        return current ? h(CommunicationForm, { key: current.sessionId, request: current, store, close: () => publish(null) }) : null;
      }
      ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'iamtheboss.communication' }, Overlay));
      ctx.slots.inject('sidebar.workspaces.session.menu.item', () => ctx.slots.register({
        name: 'sidebar.workspaces.session.menu.item',
        id: 'iamtheboss.communication',
        order: 350,
      }, ({ sessionId, displayTitle, useMenuOpenState }) => {
        const [, setMenuOpen] = useMenuOpenState();
        return h('button', {
          type: 'button',
          role: 'menuitem',
          onClick: () => {
            setMenuOpen(false);
            publish({ sessionId, title: displayTitle });
          },
          style: {
            width: '100%',
            textAlign: 'left',
            padding: '6px 10px',
            border: 'none',
            borderRadius: '6px',
            background: 'transparent',
            color: 'inherit',
            font: 'inherit',
            cursor: 'pointer',
          },
        }, '会话通信…');
      }));
    }

    function SectionIcon() {
      return h('svg', { viewBox: '0 0 18 18', width: 16, height: 16, fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M9 5V9M9 9H4.5V12.5M9 9H13.5V12.5', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }),
        h('rect', { x: 6.5, y: 2, width: 5, height: 3, rx: 1, fill: 'currentColor' }),
        h('rect', { x: 2.5, y: 12.5, width: 4, height: 3, rx: 1, fill: 'currentColor' }),
        h('rect', { x: 11.5, y: 12.5, width: 4, height: 3, rx: 1, fill: 'currentColor' }));
    }

    return {
      inject: ['slots', 'sessions', 'locale'],
      apply(ctx) {
        const translate = ctx.locale.bind(NS);
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'iamtheboss: locale');

        let openSessionRef;
        const openSessionProxy = (sid) => {
          if (typeof openSessionRef === 'function') openSessionRef(sid);
        };

        // 1. Settings section
        ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'iamtheboss',
          order: 11,
          label: () => translate('section'),
          inject: () => ({ t: translate, openSession: openSessionProxy }),
        }, IamthebossSettings)), 'iamtheboss: settings section');

        ctx.effect(() => mountThemeStyle(), 'iamtheboss: theme tokens');

        ctx.effect(() => ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon',
          id: 'iamtheboss',
          order: 11,
        }, SectionIcon)), 'iamtheboss: settings icon');

        // 2. Built-in session communication & orchestration toolview cards
        const communication = createCommunicationStore();
        ctx.inject(['remote'], async (scope) => {
          try {
            await scope.remote.$mount(remoteContribution);
            scope.inject(['remote.sessionCommunication'], (ui) => {
              ui.effect(() => communication.connect(ui.remote.sessionCommunication));
              registerCommunicationUI(ui, communication);
            });
          } catch (err) {
            console.error('[iamtheboss] communication UI initialization failed', err);
          }
        });

        ctx.slots.inject('tool.call.toolview', function* () {
          for (const key of ['session_send', 'role_send', 'session_wait']) {
            yield ctx.slots.register({ name: 'tool.call.toolview', key }, MessageStateRow);
          }
          for (const key of ['role_wait', 'role_board']) {
            yield ctx.slots.register({ name: 'tool.call.toolview', key }, RoleBoardOrWaitRow);
          }
        });

        const registerOpeners = (scope, openSession) => {
          openSessionRef = openSession;
          let capabilities = {};
          const listeners = new Set();
          const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
          const snapshot = () => capabilities;

          scope.slots.inject('conversation.session.header.utilities', () => scope.slots.register({
            name: 'conversation.session.header.utilities',
            id: 'iamtheboss.relations',
          }, (props) => h(RelationsEntry, { ...props, ...useSyncExternalStore(subscribe, snapshot) })));

          scope.inject(['sidebarRight', 'sidebarRightTabs'], (ui) => {
            const sidebar = ui.sidebarRight;
            if (
              !['openTab', 'tabsIn', 'focus'].every((k) => typeof sidebar[k] === 'function')
              || typeof sidebar.mounted?.getSnapshot !== 'function'
              || typeof sidebar.mounted?.subscribe !== 'function'
              || typeof sidebar.tabDomain?.occurrence !== 'function'
              || typeof ui.sidebarRightTabs.register !== 'function'
            ) return;

            const shown = new Set();
            const visibility = new Map();
            const storageKey = (id) => `iamtheboss:relations-shown:${id}`;
            const wasShown = (id) => {
              if (shown.has(id)) return true;
              try { return localStorage.getItem(storageKey(id)) === '1'; } catch { return false; }
            };
            const markShown = (id) => {
              shown.add(id);
              try { localStorage.setItem(storageKey(id), '1'); } catch {}
            };
            const reveal = (id, automatic) => {
              if (ui.sidebarRight.mounted.getSnapshot() !== id) return;
              const existing = ui.sidebarRight.tabsIn(id).find((tab) => tab.kind === RELATIONS_KIND);
              if (existing) {
                if (!automatic) {
                  const occ = sidebar.tabDomain.occurrence(id, { id: existing.id });
                  if (typeof sidebar.revealOccurrence === 'function') sidebar.revealOccurrence(occ);
                  else if (visibility.get(existing.id)) sidebar.focus(existing.id);
                  else occ.tabActions.openTab(RELATIONS_KIND);
                }
              } else {
                ui.sidebarRight.openTab(RELATIONS_KIND);
              }
              if (ui.sidebarRight.tabsIn(id).some((tab) => tab.kind === RELATIONS_KIND)) markShown(id);
            };
            ui.effect(() => ui.sidebarRightTabs.register({
              id: RELATIONS_TAB,
              kind: RELATIONS_KIND,
              keepMounted: true,
              title: () => '会话',
            }));
            ui.slots.inject('sidebar.right.pane.tab', () => ui.slots.register({
              name: 'sidebar.right.pane.tab',
              key: RELATIONS_TAB,
              inject: () => ({ openSession, visibility, communication }),
            }, RelationsTab));
            ui.effect(() => {
              capabilities = { sidebar, reveal, wasShown };
              listeners.forEach((fn) => fn());
              return () => { capabilities = {}; listeners.forEach((fn) => fn()); };
            });
          });

          return scope.slots.inject('tool.call.toolview', function* () {
            for (const key of ['session_create', 'handoff_execution_manager', 'spawn_group_leader', 'spawn_worker']) {
              yield scope.slots.register({
                name: 'tool.call.toolview',
                key,
                inject: () => ({ openSession }),
              }, SessionCreateRow);
            }
          });
        };

        if (typeof ctx.sessions.open === 'function') {
          registerOpeners(ctx, (sessionId) => ctx.sessions.open(sessionId));
        } else {
          ctx.inject(['uiWorkspace'], (scope) => registerOpeners(scope, (sessionId) => scope.uiWorkspace.openSession(sessionId)));
        }
      },
    };
  },
});
