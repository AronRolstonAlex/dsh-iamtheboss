import z from '@deepseek-ai/schemastery';

export const ROLE_IDS = Object.freeze({
  PLANNER: 'orch-planner',
  MANAGER: 'orch-manager',
  LEADER: 'orch-leader',
  WORKER: 'orch-worker',
});

export const AUTHORIZED_SUBAGENT_ROLES = new Set([ROLE_IDS.PLANNER, ROLE_IDS.MANAGER, ROLE_IDS.LEADER]);
const SUBAGENT_ROLE_KEYS = new Set(['plannerSubagent', 'managerSubagent', 'leaderSubagent']);

export const SUBAGENT_TIERS = Object.freeze(['explore', 'librarian', 'oracle']);
export const SUBAGENT_TIER_SET = new Set(SUBAGENT_TIERS);

export const SUBAGENT_TIER_SPECS = Object.freeze([
  {
    id: 'explore',
    label: '极速检索 (Explore)',
    labelEn: 'Explore (Fast)',
    desc: '代码搜索、文件读取与轻量只读 CLI 检查',
  },
  {
    id: 'librarian',
    label: '文档调研 (Librarian)',
    labelEn: 'Librarian (Docs)',
    desc: '外部文档、网页检索与多文档规范摘要',
  },
  {
    id: 'oracle',
    label: '高阶会诊 (Oracle)',
    labelEn: 'Oracle (Consultant)',
    desc: 'Plan 间隙复核、架构咨询与连续失败根因诊断',
  },
]);

export const DEFAULT_TIER_EFFORTS = Object.freeze({
  explore: 'low',
  librarian: 'medium',
  oracle: 'high',
});

export const DEFAULT_ROLE_EFFORTS = Object.freeze({
  planner: 'max',
  manager: 'max',
  leader: 'high',
  worker: 'low',
});

// Legacy 5-family mappings retained for lossless migration & M2/M3 transition compatibility.
export const CATEGORY_SPECS = Object.freeze([
  { id: 'deepseek', label: 'DeepSeek', labelEn: 'DeepSeek', provider: 'deepseek-official' },
  { id: 'gemini', label: 'Gemini', labelEn: 'Gemini', provider: 'gemini-app' },
  { id: 'antigravity', label: '反重力', labelEn: 'Antigravity', provider: 'agy-acp' },
  { id: 'free', label: 'free', labelEn: 'Free', provider: 'free' },
  { id: 'gpt', label: 'gpt', labelEn: 'GPT', provider: 'openai-codex' },
]);

export const CATEGORY_BY_ID = new Map(CATEGORY_SPECS.map((c) => [c.id, c]));
export const CATEGORY_BY_PROVIDER = new Map([
  ...CATEGORY_SPECS.map((c) => [c.provider, c]),
  ['deepseek-account', CATEGORY_BY_ID.get('deepseek')],
  ['free-aggregate', CATEGORY_BY_ID.get('free')],
]);

const CATEGORY_ALIASES = new Map([
  ['deepseek', 'deepseek'],
  ['deepseek-official', 'deepseek'],
  ['deepseek-account', 'deepseek'],
  ['deepseek-api-key', 'deepseek'],
  ['gemini', 'gemini'],
  ['gemini-app', 'gemini'],
  ['反重力', 'antigravity'],
  ['antigravity', 'antigravity'],
  ['agy', 'antigravity'],
  ['agy-acp', 'antigravity'],
  ['free', 'free'],
  ['free-aggregate', 'free'],
  ['gpt', 'gpt'],
  ['openai-codex', 'gpt'],
  ['codex', 'gpt'],
]);

const TIER_ALIASES = new Map([
  ['explore', 'explore'],
  ['fast', 'explore'],
  ['search', 'explore'],
  ['librarian', 'librarian'],
  ['docs', 'librarian'],
  ['research', 'librarian'],
  ['oracle', 'oracle'],
  ['consultant', 'oracle'],
  ['review', 'oracle'],
]);

// Legacy reference defaults (no longer forcibly injected into empty providerPools).
export const DEFAULT_SUBAGENT_POOLS = Object.freeze({
  deepseek: Object.freeze({
    explore: Object.freeze({ model: 'deepseek-flash', reasoningEffort: 'off' }),
    librarian: Object.freeze({ model: 'deepseek-flash', reasoningEffort: 'low' }),
    oracle: Object.freeze({ model: 'deepseek-flash', reasoningEffort: 'high' }),
  }),
  gemini: Object.freeze({
    explore: Object.freeze({ model: 'gemini-hydrogen', reasoningEffort: 'low' }),
    librarian: Object.freeze({ model: 'gemini-hydrogen', reasoningEffort: 'medium' }),
    oracle: Object.freeze({ model: 'gemini-carbon', reasoningEffort: 'high' }),
  }),
  antigravity: Object.freeze({
    explore: Object.freeze({ model: 'gemini-4-hydrogen', reasoningEffort: 'low' }),
    librarian: Object.freeze({ model: 'gemini-4-hydrogen', reasoningEffort: 'medium' }),
    oracle: Object.freeze({ model: 'gemini-4-hydrogen', reasoningEffort: 'high' }),
  }),
  free: Object.freeze({
    explore: Object.freeze({ model: 'aggregate/auto', reasoningEffort: '' }),
    librarian: Object.freeze({ model: 'aggregate/auto', reasoningEffort: '' }),
    oracle: Object.freeze({ model: 'aggregate/auto', reasoningEffort: '' }),
  }),
  gpt: Object.freeze({
    explore: Object.freeze({ model: 'gpt-6.2-sol', reasoningEffort: 'low' }),
    librarian: Object.freeze({ model: 'gpt-6.2-sol', reasoningEffort: 'medium' }),
    oracle: Object.freeze({ model: 'gpt-6.2-sol', reasoningEffort: 'high' }),
  }),
});

export const DEFAULT_FAST_POOL = Object.freeze(
  Object.fromEntries(CATEGORY_SPECS.map((c) => [c.id, DEFAULT_SUBAGENT_POOLS[c.id].explore])),
);

const defaultSubagentTierSlot = (effort) => Object.freeze({
  mode: 'follow',
  provider: '',
  model: '',
  reasoningEffort: effort,
});

const defaultSubagentGroup = () => ({
  explore: { ...defaultSubagentTierSlot(DEFAULT_TIER_EFFORTS.explore) },
  librarian: { ...defaultSubagentTierSlot(DEFAULT_TIER_EFFORTS.librarian) },
  oracle: { ...defaultSubagentTierSlot(DEFAULT_TIER_EFFORTS.oracle) },
});

export const DEFAULT_ROLES = Object.freeze({
  planner: Object.freeze({ mode: 'followDefault', provider: '', model: '', reasoningEffort: DEFAULT_ROLE_EFFORTS.planner }),
  manager: Object.freeze({ followPlanner: true, mode: 'followDefault', provider: '', model: '', reasoningEffort: DEFAULT_ROLE_EFFORTS.manager }),
  leader: Object.freeze({ mode: 'followDefault', provider: '', model: '', reasoningEffort: DEFAULT_ROLE_EFFORTS.leader }),
  worker: Object.freeze({ mode: 'followDefault', provider: '', model: '', reasoningEffort: DEFAULT_ROLE_EFFORTS.worker }),
  plannerSubagent: Object.freeze(defaultSubagentGroup()),
  managerSubagent: Object.freeze(defaultSubagentGroup()),
  leaderSubagent: Object.freeze(defaultSubagentGroup()),
});

export const DEFAULT_LIMITS = Object.freeze({
  maxLeaders: 3,
  maxWorkersPerLeader: 4,
  managerMaxGoalRounds: 24,
  leaderMaxGoalRounds: 16,
});

export const DEFAULT_ROLE_SCOPE_CONFIG = Object.freeze({
  enabled: true,
  diagnostics: false,
  groups: Object.freeze({}),
  roles: Object.freeze({}),
});

// Schemastery schemas: strictly keep .volatile() ONLY on top-level Config properties.
const PoolEntrySchema = z.object({
  model: z.string().default(''),
  reasoningEffort: z.string().default(''),
});

const ProviderPoolSchema = z.object({
  explore: PoolEntrySchema.default({ model: '', reasoningEffort: DEFAULT_TIER_EFFORTS.explore }),
  librarian: PoolEntrySchema.default({ model: '', reasoningEffort: DEFAULT_TIER_EFFORTS.librarian }),
  oracle: PoolEntrySchema.default({ model: '', reasoningEffort: DEFAULT_TIER_EFFORTS.oracle }),
});

const RoleEntrySchema = z.object({
  mode: z.union([z.const('followDefault'), z.const('explicit')]),
  provider: z.string().default(''),
  model: z.string().default(''),
  reasoningEffort: z.string().default(''),
  category: z.string(),
});

const ManagerEntrySchema = z.object({
  followPlanner: z.boolean().default(true),
  mode: z.union([z.const('followDefault'), z.const('explicit')]),
  provider: z.string().default(''),
  model: z.string().default(''),
  reasoningEffort: z.string().default('max'),
  category: z.string(),
});

const SubagentTierSchema = z.object({
  mode: z.union([z.const('follow'), z.const('override')]).default('follow'),
  provider: z.string().default(''),
  model: z.string().default(''),
  reasoningEffort: z.string().default(''),
  category: z.string(),
});

const SubagentGroupSchema = z.object({
  explore: SubagentTierSchema.default({ ...defaultSubagentTierSlot(DEFAULT_TIER_EFFORTS.explore) }),
  librarian: SubagentTierSchema.default({ ...defaultSubagentTierSlot(DEFAULT_TIER_EFFORTS.librarian) }),
  oracle: SubagentTierSchema.default({ ...defaultSubagentTierSlot(DEFAULT_TIER_EFFORTS.oracle) }),
});

export const Config = z.object({
  providerPools: z.dict(ProviderPoolSchema).default({}).volatile(),
  roles: z.object({
    planner: RoleEntrySchema.default({ ...DEFAULT_ROLES.planner }),
    manager: ManagerEntrySchema.default({ ...DEFAULT_ROLES.manager }),
    leader: RoleEntrySchema.default({ ...DEFAULT_ROLES.leader }),
    worker: RoleEntrySchema.default({ ...DEFAULT_ROLES.worker }),
    plannerSubagent: z.any().default(defaultSubagentGroup()),
    managerSubagent: z.any().default(defaultSubagentGroup()),
    leaderSubagent: z.any().default(defaultSubagentGroup()),
  }).default({
    planner: { ...DEFAULT_ROLES.planner },
    manager: { ...DEFAULT_ROLES.manager },
    leader: { ...DEFAULT_ROLES.leader },
    worker: { ...DEFAULT_ROLES.worker },
    plannerSubagent: defaultSubagentGroup(),
    managerSubagent: defaultSubagentGroup(),
    leaderSubagent: defaultSubagentGroup(),
  }).volatile(),
  roleScope: z.object({
    enabled: z.boolean().default(true),
    diagnostics: z.boolean().default(false),
    groups: z.dict(z.any()).default({}),
    roles: z.dict(z.any()).default({}),
  }).default({
    enabled: true,
    diagnostics: false,
    groups: {},
    roles: {},
  }).volatile(),
  hideInternalPresets: z.boolean().default(true).volatile(),
  limits: z.object({
    maxLeaders: z.number().step(1).min(1).max(6).default(DEFAULT_LIMITS.maxLeaders),
    maxWorkersPerLeader: z.number().step(1).min(1).max(6).default(DEFAULT_LIMITS.maxWorkersPerLeader),
    managerMaxGoalRounds: z.number().step(1).min(1).max(128).default(DEFAULT_LIMITS.managerMaxGoalRounds),
    leaderMaxGoalRounds: z.number().step(1).min(1).max(128).default(DEFAULT_LIMITS.leaderMaxGoalRounds),
  }).default({ ...DEFAULT_LIMITS }).volatile(),
  strictNoSilentFallback: z.boolean().default(true).volatile(),
  // Legacy read-only migration entries (kept volatile at top level only).
  subagentPools: z.any().volatile(),
  fastPool: z.any().volatile(),
});

function readVolatile(configOrField, fallback) {
  if (configOrField && typeof configOrField.get === 'function') {
    const val = configOrField.get();
    return val === undefined ? fallback : val;
  }
  return configOrField === undefined ? fallback : configOrField;
}

function cleanStr(v, fallback = '') {
  return typeof v === 'string' ? v.trim() : fallback;
}

function clampInt(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

function isPlainObject(val) {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

export function normalizeCategoryId(raw) {
  if (typeof raw !== 'string') return undefined;
  return CATEGORY_ALIASES.get(raw.trim().toLowerCase()) ?? CATEGORY_ALIASES.get(raw.trim());
}

export function normalizeSubagentTier(raw, fallback = 'explore') {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  return TIER_ALIASES.get(raw.trim().toLowerCase()) ?? undefined;
}

export function providerForCategory(categoryId) {
  const norm = normalizeCategoryId(categoryId);
  const spec = norm ? CATEGORY_BY_ID.get(norm) : undefined;
  return spec?.provider;
}

export function categoryForProvider(providerId) {
  return CATEGORY_BY_PROVIDER.get(cleanStr(providerId))?.id;
}

function resolveProviderId(rawProvider, rawCategory) {
  const direct = cleanStr(rawProvider);
  if (direct) return direct === 'free-aggregate' ? 'free' : direct;
  const cat = cleanStr(rawCategory);
  if (!cat) return '';
  return providerForCategory(cat) ?? cat;
}

function migrateLegacyFreeModel(rawModel, fromLegacyFree) {
  const model = cleanStr(rawModel);
  if (!model || !fromLegacyFree || model.includes('/')) return model;
  return `aggregate/${model}`;
}

function normPoolTierEntry(src, defaultEffort, fromLegacyFree = false) {
  return {
    model: migrateLegacyFreeModel(src?.model, fromLegacyFree),
    reasoningEffort: src?.reasoningEffort !== undefined ? cleanStr(src.reasoningEffort) : defaultEffort,
  };
}

function normProviderPoolEntry(src, legacyFastEntry, fromLegacyFree = false) {
  const exploreSrc = isPlainObject(src?.explore)
    ? src.explore
    : (isPlainObject(legacyFastEntry) ? legacyFastEntry : undefined);
  return {
    explore: normPoolTierEntry(exploreSrc, DEFAULT_TIER_EFFORTS.explore, fromLegacyFree),
    librarian: normPoolTierEntry(src?.librarian, DEFAULT_TIER_EFFORTS.librarian, fromLegacyFree),
    oracle: normPoolTierEntry(src?.oracle, DEFAULT_TIER_EFFORTS.oracle, fromLegacyFree),
  };
}

function normRoleEntry(src, defaultEffort) {
  const rawDirectProvider = cleanStr(src?.provider);
  const rawCategory = cleanStr(src?.category);
  const fromLegacyFree = rawDirectProvider === 'free-aggregate'
    || (!rawDirectProvider && normalizeCategoryId(rawCategory) === 'free');
  const provider = resolveProviderId(rawDirectProvider, rawCategory);
  const model = migrateLegacyFreeModel(src?.model, fromLegacyFree);
  const rawMode = src?.mode;
  let mode;
  if (rawMode === 'explicit' || rawMode === 'followDefault') {
    mode = rawMode;
  } else {
    // Migration: legacy configs without `mode` become explicit when provider+model are both set.
    mode = provider && model ? 'explicit' : 'followDefault';
  }
  const reasoningEffort = src?.reasoningEffort !== undefined
    ? cleanStr(src.reasoningEffort)
    : defaultEffort;
  return {
    mode,
    provider,
    model,
    reasoningEffort,
  };
}

function normSubSlot(src, tier) {
  const defEffort = DEFAULT_TIER_EFFORTS[tier] ?? '';
  const rawDirectProvider = cleanStr(src?.provider);
  const rawCategory = cleanStr(src?.category);
  const fromLegacyFree = rawDirectProvider === 'free-aggregate'
    || (!rawDirectProvider && normalizeCategoryId(rawCategory) === 'free');
  return {
    mode: src?.mode === 'override' ? 'override' : 'follow',
    provider: resolveProviderId(rawDirectProvider, rawCategory),
    model: migrateLegacyFreeModel(src?.model, fromLegacyFree),
    reasoningEffort: src?.reasoningEffort !== undefined ? cleanStr(src.reasoningEffort) : defEffort,
  };
}

function normSubGroup(src) {
  // Backward compatibility: migrate legacy single-tier { mode, category/provider, model, reasoningEffort } into explore tier.
  if (src && typeof src === 'object' && ('mode' in src || 'model' in src) && !('explore' in src)) {
    return {
      explore: normSubSlot(src, 'explore'),
      librarian: normSubSlot(undefined, 'librarian'),
      oracle: normSubSlot(undefined, 'oracle'),
    };
  }
  return {
    explore: normSubSlot(src?.explore, 'explore'),
    librarian: normSubSlot(src?.librarian, 'librarian'),
    oracle: normSubSlot(src?.oracle, 'oracle'),
  };
}

function normRoleScope(raw) {
  const src = isPlainObject(raw) ? raw : {};
  const groups = {};
  if (isPlainObject(src.groups)) {
    for (const [key, val] of Object.entries(src.groups)) {
      const k = cleanStr(key);
      if (!k) continue;
      const list = Array.isArray(val) ? val : (Array.isArray(val?.tools) ? val.tools : []);
      groups[k] = list.map((item) => cleanStr(item)).filter(Boolean);
    }
  }
  const roles = {};
  if (isPlainObject(src.roles)) {
    for (const [key, val] of Object.entries(src.roles)) {
      const k = cleanStr(key);
      if (!k) continue;
      const list = Array.isArray(val) ? val : (Array.isArray(val?.groups) ? val.groups : []);
      roles[k] = { groups: list.map((item) => cleanStr(item)).filter(Boolean) };
    }
  }
  return {
    enabled: src.enabled !== false,
    diagnostics: src.diagnostics === true,
    groups,
    roles,
  };
}

/**
 * Read and normalize settings from Cordis config (supports both live volatile getters and plain objects).
 * Losslessly migrates legacy 5-family `subagentPools` / `fastPool` / `category` fields into `providerPools`
 * and provider-native `roles`.
 */
export function readSettingsSnapshot(config) {
  const rawProviderPools = readVolatile(config?.providerPools, undefined);
  const rawLegacyPools = readVolatile(config?.subagentPools, undefined);
  const rawLegacyFast = readVolatile(config?.fastPool, undefined);
  const rawRoles = readVolatile(config?.roles, {}) || {};
  const rawRoleScope = readVolatile(config?.roleScope, undefined);
  const rawHideInternalPresets = readVolatile(config?.hideInternalPresets, true);
  const rawLimits = readVolatile(config?.limits, {}) || {};
  const rawStrict = readVolatile(config?.strictNoSilentFallback, true);

  const providerPools = {};

  // 1. Migrate legacy fastPool & subagentPools (oldest -> newer -> explicit providerPools).
  const legacyKeys = new Set([
    ...(isPlainObject(rawLegacyFast) ? Object.keys(rawLegacyFast) : []),
    ...(isPlainObject(rawLegacyPools) ? Object.keys(rawLegacyPools) : []),
  ]);
  for (const rawKey of legacyKeys) {
    const providerId = resolveProviderId('', rawKey);
    if (!providerId) continue;
    const poolSrc = isPlainObject(rawLegacyPools?.[rawKey]) ? rawLegacyPools[rawKey] : {};
    const fastSrc = isPlainObject(rawLegacyFast?.[rawKey]) ? rawLegacyFast[rawKey] : undefined;
    const normalized = normProviderPoolEntry(poolSrc, fastSrc, providerId === 'free');
    if (
      normalized.explore.model
      || normalized.librarian.model
      || normalized.oracle.model
    ) {
      providerPools[providerId] = normalized;
    }
  }

  // 2. Overlay explicit providerPools (authoritative).
  if (isPlainObject(rawProviderPools)) {
    for (const [rawPid, poolEntry] of Object.entries(rawProviderPools)) {
      const pid = cleanStr(rawPid);
      if (!pid || !isPlainObject(poolEntry)) continue;
      if (pid === 'free-aggregate') {
        if (!isPlainObject(rawProviderPools.free)) {
          providerPools.free = normProviderPoolEntry(poolEntry, undefined, true);
        }
        continue;
      }
      providerPools[pid] = normProviderPoolEntry(poolEntry, undefined);
    }
  }

  // 3. Normalize roles (provider-native + lossless migration from legacy category).
  const roles = {
    planner: normRoleEntry(rawRoles.planner, DEFAULT_ROLE_EFFORTS.planner),
    manager: {
      followPlanner: rawRoles.manager?.followPlanner !== false,
      ...normRoleEntry(rawRoles.manager, DEFAULT_ROLE_EFFORTS.manager),
    },
    leader: normRoleEntry(rawRoles.leader, DEFAULT_ROLE_EFFORTS.leader),
    worker: normRoleEntry(rawRoles.worker, DEFAULT_ROLE_EFFORTS.worker),
    plannerSubagent: normSubGroup(rawRoles.plannerSubagent),
    managerSubagent: normSubGroup(rawRoles.managerSubagent),
    leaderSubagent: normSubGroup(rawRoles.leaderSubagent),
  };

  // 4. Normalize roleScope, hideInternalPresets, limits, strictNoSilentFallback.
  const roleScope = normRoleScope(rawRoleScope);
  const hideInternalPresets = rawHideInternalPresets !== false;
  const limits = {
    maxLeaders: clampInt(rawLimits.maxLeaders, 1, 6, DEFAULT_LIMITS.maxLeaders),
    maxWorkersPerLeader: clampInt(rawLimits.maxWorkersPerLeader, 1, 6, DEFAULT_LIMITS.maxWorkersPerLeader),
    managerMaxGoalRounds: clampInt(rawLimits.managerMaxGoalRounds, 1, 128, DEFAULT_LIMITS.managerMaxGoalRounds),
    leaderMaxGoalRounds: clampInt(rawLimits.leaderMaxGoalRounds, 1, 128, DEFAULT_LIMITS.leaderMaxGoalRounds),
  };
  const strictNoSilentFallback = rawStrict !== false;

  // 5. Synthesize legacy subagentPools / fastPool read projections for M2/M3 transition callers.
  const subagentPools = {};
  const fastPool = {};
  for (const spec of CATEGORY_SPECS) {
    const pPool = providerPools[spec.provider];
    if (pPool) {
      subagentPools[spec.id] = {
        explore: { ...pPool.explore },
        librarian: { ...pPool.librarian },
        oracle: { ...pPool.oracle },
      };
      fastPool[spec.id] = { ...pPool.explore };
    } else {
      subagentPools[spec.id] = {
        explore: { model: '', reasoningEffort: DEFAULT_TIER_EFFORTS.explore },
        librarian: { model: '', reasoningEffort: DEFAULT_TIER_EFFORTS.librarian },
        oracle: { model: '', reasoningEffort: DEFAULT_TIER_EFFORTS.oracle },
      };
      fastPool[spec.id] = { model: '', reasoningEffort: DEFAULT_TIER_EFFORTS.explore };
    }
  }

  return {
    providerPools,
    roles,
    roleScope,
    hideInternalPresets,
    limits,
    strictNoSilentFallback,
    // Legacy compatibility projections:
    subagentPools,
    fastPool,
  };
}

/**
 * Validate settings payload prior to saving.
 * Allows dormant/unconfigured providers and `followDefault` role slots to remain empty,
 * while strictly validating slots configured as `explicit`, `override`, or partially populated.
 */
export function validateSettingsPayload(input) {
  if (!isPlainObject(input)) {
    throw new Error('设置数据必须为对象');
  }

  if (input.providerPools !== undefined) {
    if (!isPlainObject(input.providerPools)) {
      throw new Error('providerPools 必须为对象映射');
    }
    for (const [pid, val] of Object.entries(input.providerPools)) {
      if (!cleanStr(pid)) {
        throw new Error('providerPools 存在空供应商键名');
      }
      if (!isPlainObject(val)) {
        throw new Error(`providerPools.${pid} 必须为对象`);
      }
    }
  }

  const normalized = readSettingsSnapshot({
    providerPools: input.providerPools,
    subagentPools: input.subagentPools,
    fastPool: input.fastPool,
    roles: input.roles,
    roleScope: input.roleScope,
    hideInternalPresets: input.hideInternalPresets,
    limits: input.limits,
    strictNoSilentFallback: input.strictNoSilentFallback,
  });

  for (const roleKey of ['planner', 'manager', 'leader', 'worker']) {
    const slot = normalized.roles[roleKey];
    if (slot.mode === 'explicit') {
      if (!slot.provider || !slot.model) {
        throw new Error(`角色槽位「${roleKey}」处于显式指定模式时必须完整选择供应商与模型`);
      }
    } else if ((slot.provider && !slot.model) || (!slot.provider && slot.model)) {
      throw new Error(`角色槽位「${roleKey}」若填写了供应商或模型，必须完整选择 provider 与 model`);
    }
  }

  for (const subKey of SUBAGENT_ROLE_KEYS) {
    const group = normalized.roles[subKey];
    for (const tier of SUBAGENT_TIERS) {
      const slot = group[tier];
      if (slot.mode === 'override') {
        if (!slot.provider || !slot.model) {
          throw new Error(`子智能体槽位「${subKey}.${tier}」处于固定指定模式时必须完整选择供应商与模型`);
        }
      } else if ((slot.provider && !slot.model) || (!slot.provider && slot.model)) {
        throw new Error(`子智能体槽位「${subKey}.${tier}」若填写了供应商或模型，必须完整选择 provider 与 model`);
      }
    }
  }

  return normalized;
}

/**
 * Resolve exact { provider, model, reasoningEffort, category, ... } for a target role or subagent tier.
 * - Explicit configurations, migrated legacy routes, and ephemeral overrides resolve exact models without fallback.
 * - Unconfigured (`followDefault` / empty pool) slots follow the current session or host default model
 *   and only permit downward reasoningEffort clamping on that exact model (`allowEffortClamp: true`).
 */
export function resolveTargetRoute(settings, options) {
  const {
    roleKey,
    subagentTier = 'explore',
    callerSelection,
    defaultSelection,
    override,
  } = options;

  const tier = normalizeSubagentTier(subagentTier, undefined);
  if (!tier) {
    throw new Error(`未知子智能体专业层级: ${subagentTier}（可选：explore / librarian / oracle）`);
  }

  const ovCategory = normalizeCategoryId(override?.category);
  const ovProvider = cleanStr(override?.provider);
  const ovModel = cleanStr(override?.model);
  const ovEffort = override?.reasoningEffort !== undefined ? cleanStr(override.reasoningEffort) : undefined;

  const hasValidCaller = Boolean(cleanStr(callerSelection?.provider) && cleanStr(callerSelection?.model));
  const hasValidDefault = Boolean(cleanStr(defaultSelection?.provider) && cleanStr(defaultSelection?.model));
  const activeSelection = hasValidCaller ? callerSelection : (hasValidDefault ? defaultSelection : undefined);

  // 1. Ephemeral per-call override
  if (ovCategory || ovProvider || ovModel) {
    const provider = ovProvider
      || (ovCategory ? providerForCategory(ovCategory) : undefined)
      || cleanStr(activeSelection?.provider);
    if (!provider) {
      throw new Error(`临时点名的大类或供应商无法识别: ${override?.category || override?.provider}`);
    }
    const poolEntry = settings.providerPools?.[provider]?.[tier];
    const roleSlot = settings.roles?.[roleKey];
    let model = ovModel;
    let fromUnconfiguredFollow = false;
    if (!model) {
      if (SUBAGENT_ROLE_KEYS.has(roleKey) || roleKey === 'worker') {
        if (poolEntry?.model) {
          model = poolEntry.model;
        } else if (roleKey === 'worker' && roleSlot?.provider === provider && roleSlot?.model) {
          model = roleSlot.model;
        } else if (provider === cleanStr(activeSelection?.provider) && cleanStr(activeSelection?.model)) {
          model = cleanStr(activeSelection.model);
          fromUnconfiguredFollow = true;
        }
      } else if (roleSlot?.provider === provider && roleSlot?.model) {
        model = roleSlot.model;
      } else if (provider === cleanStr(activeSelection?.provider) && cleanStr(activeSelection?.model)) {
        model = cleanStr(activeSelection.model);
        fromUnconfiguredFollow = true;
      }
    }
    if (!model) {
      throw new Error(`无法确定临时点名目标模型（provider=${provider}）`);
    }
    const defaultEffort = SUBAGENT_ROLE_KEYS.has(roleKey)
      ? (poolEntry?.model ? poolEntry.reasoningEffort : (roleSlot?.[tier]?.reasoningEffort ?? DEFAULT_TIER_EFFORTS[tier]))
      : (roleSlot?.reasoningEffort ?? DEFAULT_ROLE_EFFORTS[roleKey] ?? '');
    return {
      category: ovCategory ?? categoryForProvider(provider) ?? 'custom',
      provider,
      model,
      reasoningEffort: ovEffort !== undefined ? ovEffort : defaultEffort,
      ...(ovEffort === undefined && fromUnconfiguredFollow ? { allowEffortClamp: true } : {}),
      tier,
      overridden: true,
    };
  }

  // 2. Execution Manager following Planning Manager
  if (roleKey === 'manager' && settings.roles?.manager?.followPlanner) {
    const base = hasValidCaller ? callerSelection : (hasValidDefault ? defaultSelection : undefined);
    if (base?.provider && base?.model) {
      return {
        category: categoryForProvider(base.provider) ?? 'custom',
        provider: cleanStr(base.provider),
        model: cleanStr(base.model),
        reasoningEffort: ovEffort ?? settings.roles.manager.reasoningEffort ?? 'max',
        allowEffortClamp: ovEffort === undefined,
        overridden: false,
      };
    }
    // If manager also has an explicit fallback configured when no caller/default exists, continue to explicit check;
    // otherwise throw clearly.
    if (settings.roles.manager.mode !== 'explicit' || !settings.roles.manager.provider || !settings.roles.manager.model) {
      throw new Error('执行主管启用了跟随思考主管，但未能读取当前或默认模型选择');
    }
  }

  // 3. Subagent tiers (plannerSubagent / managerSubagent / leaderSubagent)
  if (SUBAGENT_ROLE_KEYS.has(roleKey)) {
    const slot = settings.roles?.[roleKey]?.[tier];
    if (slot?.mode === 'override') {
      if (!slot.provider || !slot.model) {
        throw new Error(`子智能体槽位「${roleKey}.${tier}」配置不完整`);
      }
      return {
        category: categoryForProvider(slot.provider) ?? 'custom',
        provider: slot.provider,
        model: slot.model,
        reasoningEffort: ovEffort ?? slot.reasoningEffort,
        tier,
        overridden: false,
      };
    }

    const baseProvider = cleanStr(activeSelection?.provider);
    if (!baseProvider) {
      throw new Error(`当前会话未配置供应商且无默认模型，无法解析子智能体「${roleKey}.${tier}」路由`);
    }
    const pool = settings.providerPools?.[baseProvider]?.[tier];
    if (pool?.model) {
      return {
        category: categoryForProvider(baseProvider) ?? 'custom',
        provider: baseProvider,
        model: pool.model,
        reasoningEffort: ovEffort ?? pool.reasoningEffort,
        tier,
        overridden: false,
      };
    }

    // Zero-config out-of-the-box: follow exact current session (or default) model, clamp effort only.
    const baseModel = cleanStr(activeSelection?.model);
    if (!baseModel) {
      throw new Error(`当前供应商「${baseProvider}」未配置 ${tier} 模型池，且无可用当前会话模型`);
    }
    return {
      category: categoryForProvider(baseProvider) ?? 'custom',
      provider: baseProvider,
      model: baseModel,
      reasoningEffort: ovEffort ?? slot?.reasoningEffort ?? DEFAULT_TIER_EFFORTS[tier],
      allowEffortClamp: ovEffort === undefined,
      tier,
      overridden: false,
    };
  }

  // 4. Main orchestration roles (planner / manager[followPlanner=false] / leader / worker)
  const roleSlot = settings.roles?.[roleKey];
  if (!roleSlot) {
    throw new Error(`未知编排角色槽位: ${roleKey}`);
  }

  if (roleSlot.mode === 'explicit' || (roleSlot.provider && roleSlot.model)) {
    if (!roleSlot.provider || !roleSlot.model) {
      throw new Error(`角色「${roleKey}」模型配置不完整`);
    }
    return {
      category: categoryForProvider(roleSlot.provider) ?? 'custom',
      provider: roleSlot.provider,
      model: roleSlot.model,
      reasoningEffort: ovEffort ?? roleSlot.reasoningEffort,
      overridden: false,
    };
  }

  // Zero-config followDefault: planner follows host default (fallback caller), others follow caller (fallback host default).
  const base = roleKey === 'planner'
    ? (hasValidDefault ? defaultSelection : (hasValidCaller ? callerSelection : undefined))
    : (hasValidCaller ? callerSelection : (hasValidDefault ? defaultSelection : undefined));
  if (!base?.provider || !base?.model) {
    throw new Error(`角色「${roleKey}」未显式配置模型，且无法获取当前会话或宿主默认模型`);
  }
  return {
    category: categoryForProvider(base.provider) ?? 'custom',
    provider: cleanStr(base.provider),
    model: cleanStr(base.model),
    reasoningEffort: ovEffort ?? roleSlot.reasoningEffort ?? DEFAULT_ROLE_EFFORTS[roleKey] ?? '',
    allowEffortClamp: ovEffort === undefined,
    overridden: false,
  };
}

const EFFORT_DESC_ORDER = ['max', 'xhigh', 'high', 'medium', 'low', 'minimal', 'none', 'off'];

async function resolveClampedEffort(llm, route, requestedEffort, signal) {
  if (typeof llm.resolveModelInfo !== 'function') return undefined;
  let info;
  try {
    info = await llm.resolveModelInfo(route.provider, route.model, signal);
  } catch {
    return undefined;
  }
  const supported = Array.isArray(info?.reasoning?.efforts)
    ? info.reasoning.efforts.map((e) => cleanStr(e?.id)).filter(Boolean)
    : [];
  if (supported.length === 0) return '';
  const supportedSet = new Set(supported);
  const startIdx = EFFORT_DESC_ORDER.indexOf(requestedEffort);
  const candidates = startIdx >= 0 ? EFFORT_DESC_ORDER.slice(startIdx + 1) : EFFORT_DESC_ORDER;
  for (const cand of candidates) {
    if (supportedSet.has(cand)) return cand;
  }
  const def = cleanStr(info?.reasoning?.defaultEffort);
  return def && supportedSet.has(def) ? def : supported[0];
}

/**
 * Strict preflight check: verify provider/model availability and reasoningEffort support
 * via ctx.llm.resolveCallConfig(). Never silently substitutes another model.
 * When `allowEffortClamp` is enabled (zero-config followDefault / followPlanner),
 * clamps only `reasoningEffort` downward on that exact model.
 */
export async function preflightRoute(ctx, route, signal) {
  const llm = ctx.get('llm');
  if (!llm) {
    throw new Error('宿主 `llm` 服务不可用，无法执行模型预检');
  }
  const effort = cleanStr(route.reasoningEffort);
  const query = {
    provider: route.provider,
    model: route.model,
    ...(effort && effort !== 'default' ? { reasoningEffort: effort } : {}),
  };
  try {
    await llm.resolveCallConfig(query, signal);
    return {
      provider: route.provider,
      model: route.model,
      ...(query.reasoningEffort ? { reasoningEffort: query.reasoningEffort } : {}),
    };
  } catch (err) {
    if (route.allowEffortClamp === true && query.reasoningEffort) {
      const clamped = await resolveClampedEffort(llm, route, query.reasoningEffort, signal);
      if (clamped !== undefined) {
        const retryQuery = {
          provider: route.provider,
          model: route.model,
          ...(clamped && clamped !== 'default' ? { reasoningEffort: clamped } : {}),
        };
        try {
          await llm.resolveCallConfig(retryQuery, signal);
          return {
            provider: route.provider,
            model: route.model,
            ...(retryQuery.reasoningEffort ? { reasoningEffort: retryQuery.reasoningEffort } : {}),
          };
        } catch {}
      }
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`[Iamtheboss 模型预检失败 · 禁止静默替换] 目标 ${route.provider}/${route.model}${query.reasoningEffort ? ` (reasoningEffort=${query.reasoningEffort})` : ''} 不可用：${msg}`);
  }
}

// ---------------------------------------------------------------------------
// Dynamic Provider & Model Catalog Discovery + Short Cache
// ---------------------------------------------------------------------------

const PROVIDER_FETCH_TIMEOUT_MS = 12_000;
const FREE_PROVIDER_FETCH_TIMEOUT_MS = 25_000;
const MODEL_RESOLVE_TIMEOUT_MS = 10_000;
const CATALOG_CACHE_TTL_MS = 15_000;
const MODEL_RESOLVE_CONCURRENCY = 20;

const catalogCacheByLlm = new WeakMap();
let globalCacheEpoch = 0;

function getCacheSlot(llm) {
  let slot = catalogCacheByLlm.get(llm);
  if (!slot) {
    slot = { epoch: globalCacheEpoch, expiresAt: 0, value: null, inflight: null };
    catalogCacheByLlm.set(llm, slot);
  }
  if (slot.epoch !== globalCacheEpoch) {
    slot.epoch = globalCacheEpoch;
    slot.expiresAt = 0;
    slot.value = null;
    slot.inflight = null;
  }
  return slot;
}

/**
 * Invalidate cached provider/model catalog. Call on `llm/adapters-updated` and `llm/models-updated`.
 */
export function invalidateProviderCatalogCache(ctxOrLlm) {
  if (!ctxOrLlm) {
    globalCacheEpoch += 1;
    return;
  }
  const llm = typeof ctxOrLlm.get === 'function' ? ctxOrLlm.get('llm') : ctxOrLlm;
  if (llm && typeof llm === 'object') {
    const slot = catalogCacheByLlm.get(llm);
    if (slot) {
      slot.epoch += 1;
      slot.expiresAt = 0;
      slot.value = null;
      slot.inflight = null;
    }
    return;
  }
  globalCacheEpoch += 1;
}

function buildProviderAbortSignal(parentSignal, timeoutMs) {
  const timeoutSignal = typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(timeoutMs)
    : undefined;
  if (parentSignal && timeoutSignal && typeof AbortSignal.any === 'function') {
    return AbortSignal.any([parentSignal, timeoutSignal]);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`provider catalog fetch timed out after ${timeoutMs}ms`));
  }, timeoutMs);
  if (typeof timer.unref === 'function') timer.unref();
  const onParentAbort = () => controller.abort(parentSignal.reason);
  if (parentSignal) {
    if (parentSignal.aborted) {
      controller.abort(parentSignal.reason);
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
  }
  return Object.assign(controller.signal, {
    _cleanup() {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onParentAbort);
    },
  });
}

function raceWithSignal(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(signal.reason instanceof Error ? signal.reason : new Error(String(signal.reason || 'aborted')));
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      reject(signal.reason instanceof Error ? signal.reason : new Error(String(signal.reason || 'aborted')));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(promise).then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

async function mapWithConcurrency(items, concurrency, fn) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const results = new Array(items.length);
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

function classifyProviderSourceType(cfg) {
  if (!cfg) return 'plugin';
  if (cfg.nativeAuth?.oauth === true) return 'plugin';
  if (
    cfg.declared !== undefined
    || cfg.defaultBaseURL !== undefined
    || (Array.isArray(cfg.baseURLEnv) && cfg.baseURLEnv.length > 0)
    || Boolean(cfg.settingsNs)
  ) {
    return 'api';
  }
  return 'plugin';
}

function formatConfigurableMeta(cfg) {
  if (!cfg) return undefined;
  return {
    settingsNs: cleanStr(cfg.settingsNs),
    settingsPath: Array.isArray(cfg.settingsPath) ? cfg.settingsPath.map(String) : [],
    ...(cfg.declared !== undefined ? { declared: Boolean(cfg.declared) } : {}),
    ...(cfg.defaultBaseURL ? { defaultBaseURL: String(cfg.defaultBaseURL) } : {}),
    ...(Array.isArray(cfg.baseURLEnv) ? { baseURLEnv: cfg.baseURLEnv.map(String) } : {}),
    ...(cfg.nativeAuth ? {
      nativeAuth: {
        env: Array.isArray(cfg.nativeAuth.env) ? cfg.nativeAuth.env.map(String) : [],
        oauth: Boolean(cfg.nativeAuth.oauth),
      },
    } : {}),
  };
}

function normalizeResolvedModel(rawModel, resolvedInfo) {
  const id = cleanStr(rawModel?.id || resolvedInfo?.id);
  const name = cleanStr(rawModel?.name || resolvedInfo?.name) || id;
  const description = cleanStr(rawModel?.description || resolvedInfo?.description);
  const reasoning = resolvedInfo?.reasoning;
  if (reasoning === undefined || reasoning === null) {
    return {
      id,
      name,
      description,
      supportsReasoning: false,
      efforts: [],
      defaultEffort: '',
    };
  }
  const efforts = Array.isArray(reasoning.efforts)
    ? reasoning.efforts
      .map((e) => {
        const eid = cleanStr(e?.id);
        if (!eid) return null;
        return {
          id: eid,
          name: cleanStr(e?.name) || eid,
          ...(e?.description ? { description: cleanStr(e.description) } : {}),
        };
      })
      .filter(Boolean)
    : [];
  return {
    id,
    name,
    description,
    supportsReasoning: efforts.length > 0,
    efforts,
    defaultEffort: cleanStr(reasoning.defaultEffort),
  };
}

async function fetchLiveProviderEntry(llm, providerId, live, cfg, parentSignal) {
  const sourceType = classifyProviderSourceType(cfg);
  const configurable = formatConfigurableMeta(cfg);
  const displayName = cleanStr(live?.name) || cleanStr(cfg?.displayName) || providerId;
  const listTimeoutMs = providerId === 'free' ? FREE_PROVIDER_FETCH_TIMEOUT_MS : PROVIDER_FETCH_TIMEOUT_MS;
  const listSignal = buildProviderAbortSignal(parentSignal, listTimeoutMs);

  let list;
  try {
    const rawModels = await raceWithSignal(llm.listModels(providerId), listSignal);
    list = (Array.isArray(rawModels) ? rawModels : []).filter((m) => cleanStr(m?.id));
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    return {
      id: providerId,
      name: displayName,
      sourceType,
      status: 'error',
      errorMessage: errMsg,
      ...(configurable ? { configurable } : {}),
      models: [],
    };
  } finally {
    listSignal._cleanup?.();
  }

  const resolveSignal = buildProviderAbortSignal(parentSignal, MODEL_RESOLVE_TIMEOUT_MS);
  try {
    const models = await mapWithConcurrency(list, MODEL_RESOLVE_CONCURRENCY, async (m) => {
      if (typeof llm.resolveModelInfo !== 'function') {
        return normalizeResolvedModel(m, undefined);
      }
      try {
        const info = await raceWithSignal(llm.resolveModelInfo(providerId, m.id, resolveSignal), resolveSignal);
        return normalizeResolvedModel(m, info);
      } catch {
        return normalizeResolvedModel(m, undefined);
      }
    });

    return {
      id: providerId,
      name: displayName,
      sourceType,
      status: 'ready',
      errorMessage: cfg?.error ? String(cfg.error) : '',
      ...(configurable ? { configurable } : {}),
      models,
    };
  } finally {
    resolveSignal._cleanup?.();
  }
}

async function discoverBaseProviderCatalog(llm, signal) {
  const liveList = typeof llm.listProviders === 'function' ? llm.listProviders() : [];
  const cfgList = typeof llm.listConfigurableProviders === 'function' ? llm.listConfigurableProviders() : [];

  const liveMap = new Map();
  for (const p of liveList) {
    const id = cleanStr(p?.id);
    if (id && !liveMap.has(id)) liveMap.set(id, p);
  }

  const cfgMap = new Map();
  for (const c of cfgList) {
    const id = cleanStr(c?.provider);
    if (id && !cfgMap.has(id)) cfgMap.set(id, c);
  }

  const orderedIds = [];
  const seen = new Set();
  for (const id of liveMap.keys()) {
    seen.add(id);
    orderedIds.push(id);
  }
  for (const id of cfgMap.keys()) {
    if (!seen.has(id)) {
      seen.add(id);
      orderedIds.push(id);
    }
  }

  const settled = await Promise.allSettled(
    orderedIds.map(async (providerId) => {
      const live = liveMap.get(providerId);
      const cfg = cfgMap.get(providerId);
      if (!live) {
        const sourceType = classifyProviderSourceType(cfg);
        const configurable = formatConfigurableMeta(cfg);
        const hasError = Boolean(cfg?.error);
        return {
          id: providerId,
          name: cleanStr(cfg?.displayName) || providerId,
          sourceType,
          status: hasError ? 'error' : 'unconfigured',
          errorMessage: hasError ? String(cfg.error) : '',
          ...(configurable ? { configurable } : {}),
          models: [],
        };
      }
      return await fetchLiveProviderEntry(llm, providerId, live, cfg, signal);
    }),
  );

  return settled.map((res, idx) => {
    if (res.status === 'fulfilled') return res.value;
    const providerId = orderedIds[idx];
    const cfg = cfgMap.get(providerId);
    const live = liveMap.get(providerId);
    const configurable = formatConfigurableMeta(cfg);
    return {
      id: providerId,
      name: cleanStr(live?.name) || cleanStr(cfg?.displayName) || providerId,
      sourceType: classifyProviderSourceType(cfg),
      status: 'error',
      errorMessage: res.reason instanceof Error ? res.reason.message : String(res.reason),
      ...(configurable ? { configurable } : {}),
      models: [],
    };
  });
}

function collectReferencedProviders(settings) {
  const refs = new Set();
  if (!settings || typeof settings !== 'object') return refs;
  if (isPlainObject(settings.providerPools)) {
    for (const pid of Object.keys(settings.providerPools)) {
      const clean = cleanStr(pid);
      if (clean) refs.add(clean);
    }
  }
  const roles = settings.roles;
  if (isPlainObject(roles)) {
    for (const key of ['planner', 'manager', 'leader', 'worker']) {
      const pid = cleanStr(roles[key]?.provider);
      if (pid) refs.add(pid);
    }
    for (const subKey of SUBAGENT_ROLE_KEYS) {
      const group = roles[subKey];
      if (!isPlainObject(group)) continue;
      for (const tier of SUBAGENT_TIERS) {
        const pid = cleanStr(group[tier]?.provider);
        if (pid) refs.add(pid);
      }
    }
  }
  return refs;
}

function cloneCatalogEntries(entries) {
  return entries.map((p) => ({
    ...p,
    ...(p.configurable ? {
      configurable: {
        ...p.configurable,
        settingsPath: [...p.configurable.settingsPath],
        ...(p.configurable.baseURLEnv ? { baseURLEnv: [...p.configurable.baseURLEnv] } : {}),
        ...(p.configurable.nativeAuth ? {
          nativeAuth: { ...p.configurable.nativeAuth, env: [...p.configurable.nativeAuth.env] },
        } : {}),
      },
    } : {}),
    models: p.models.map((m) => ({
      ...m,
      efforts: m.efforts.map((e) => ({ ...e })),
    })),
  }));
}

/**
 * Dynamically collect live + configurable + missing providers and their models/reasoning efforts.
 * Uses per-provider 5s timeout, Promise.allSettled, bounded resolveModelInfo concurrency, and short TTL cache.
 */
export async function listProviderCatalog(ctx, options = {}) {
  const { forceRefresh = false, signal, settings, config, includeUnconfigured = false } = options;
  const resolvedSettings = settings ?? (config ? readSettingsSnapshot(config) : undefined);

  const llm = ctx?.get?.('llm');
  let baseEntries = [];
  if (llm) {
    const slot = getCacheSlot(llm);
    const now = Date.now();
    if (!forceRefresh && slot.value !== null && now < slot.expiresAt) {
      baseEntries = cloneCatalogEntries(slot.value);
    } else if (!forceRefresh && slot.inflight && !signal) {
      baseEntries = cloneCatalogEntries(await slot.inflight);
    } else {
      const fetchEpoch = slot.epoch;
      const run = discoverBaseProviderCatalog(llm, signal);
      if (!signal) slot.inflight = run;
      try {
        const fresh = await run;
        if (slot.epoch === fetchEpoch && !signal?.aborted) {
          slot.value = cloneCatalogEntries(fresh);
          slot.expiresAt = Date.now() + CATALOG_CACHE_TTL_MS;
        }
        baseEntries = fresh;
      } finally {
        if (slot.inflight === run) slot.inflight = null;
      }
    }
  }

  if (!includeUnconfigured) {
    baseEntries = baseEntries.filter((p) => p.status !== 'unconfigured');
  }

  if (resolvedSettings) {
    const known = new Set(baseEntries.map((p) => p.id));
    for (const pid of collectReferencedProviders(resolvedSettings)) {
      if (known.has(pid)) continue;
      known.add(pid);
      baseEntries.push({
        id: pid,
        name: pid,
        sourceType: 'missing',
        status: 'missing',
        errorMessage: '旧配置引用的供应商当前未安装或未连接，已保留占位以防配置丢失',
        models: [],
      });
    }
  }

  return baseEntries;
}

/**
 * Derive legacy 5-family category catalog from already-fetched provider catalog.
 */
export function deriveCategoryCatalogFromProviders(providers) {
  const byId = new Map((Array.isArray(providers) ? providers : []).map((p) => [p.id, p]));
  return CATEGORY_SPECS.map((spec) => {
    const entry = byId.get(spec.provider);
    if (!entry || entry.status !== 'ready') {
      return {
        ...spec,
        available: false,
        models: [],
      };
    }
    return {
      ...spec,
      available: true,
      providerName: entry.name || spec.provider,
      models: entry.models.map((m) => ({
        id: m.id,
        name: m.name || m.id,
        description: m.description || '',
        efforts: m.efforts.map((e) => ({ id: e.id, name: e.name || e.id })),
        defaultEffort: m.defaultEffort || '',
      })),
    };
  });
}

/**
 * Legacy compatibility export: collect models grouped by the 5 legacy categories.
 */
export async function listCategoryCatalog(ctx, signalOrOptions) {
  const opts = signalOrOptions && typeof signalOrOptions === 'object' && 'signal' in signalOrOptions
    ? signalOrOptions
    : { signal: signalOrOptions };
  const providers = await listProviderCatalog(ctx, opts);
  return deriveCategoryCatalogFromProviders(providers);
}
