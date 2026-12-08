import path from 'node:path';
import { symbols } from '@deepseek-ai/cordis';
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain';
import { z } from 'zod';

const ticketSchema = z.object({
  sessionId: z.string().min(1),
  role: z.enum(['orch-planner', 'orch-manager', 'orch-leader', 'orch-worker']),
  parentSessionId: z.string().default(''),
  rootSessionId: z.string().default(''),
  workspace: z.string().min(1),
  title: z.string().default(''),
  taskSummary: z.string().default(''),
  lastReport: z.string().default(''),
  category: z.string().default(''),
  provider: z.string().min(1),
  model: z.string().min(1),
  reasoningEffort: z.string().default(''),
  allowedPaths: z.array(z.string()).default([]),
  goalBudget: z.number().int().nonnegative().default(0),
  failCount: z.number().int().nonnegative().default(0),
  closedReason: z.string().default(''),
  status: z.enum(['active', 'completed', 'failed']).default('active'),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
});

const ticketDomainSpec = defineDomain({
  name: 'iamtheboss_tickets',
  version: 1,
  tables: {
    tickets: domainTable(ticketSchema),
  },
});

const storeByService = new WeakMap();

export function truncateText(raw, maxLen = 240) {
  const s = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  if (s.length <= maxLen) return s;
  return `${s.slice(0, Math.max(0, maxLen - 1))}…`;
}

function splitShellWords(segment) {
  const tokens = [];
  const re = /'([^']*)'|"([^"]*)"|([^\s]+)/g;
  let m;
  while ((m = re.exec(segment)) !== null) {
    tokens.push(m[1] ?? m[2] ?? m[3]);
  }
  return tokens;
}

function isIgnorableTarget(raw) {
  if (!raw) return true;
  if (raw.startsWith('-') || raw.startsWith('&') || raw.startsWith('$') || raw === '/dev/null') return true;
  return false;
}

/**
 * Extract likely write destination paths from a bash command
 * (>, >>, tee, cp/mv targets, rm/touch/mkdir, sed -i).
 * Conservative best-effort check for ScopeLock & FileMutex.
 */
export function extractBashWriteTargets(command, workspace) {
  if (typeof command !== 'string' || !command.trim()) return [];
  const targets = [];

  // 1. Match >, >>, 1>, 1>>, &> followed by a path token
  const redirRe = /(?:^|[\s;|&])(?:\d|&)?>>?\s*(['"]?)([^\s;|&'"<>]+)\1/g;
  let m;
  while ((m = redirRe.exec(command)) !== null) {
    const raw = m[2];
    if (isIgnorableTarget(raw)) continue;
    targets.push(path.resolve(workspace, raw));
  }

  // 2. Match `tee [-a] <path>`
  const teeRe = /(?:^|[|;&\s])tee(?:\s+-[a-zA-Z]+)*\s+(['"]?)([^\s;|&'"<>-]+)\1/g;
  while ((m = teeRe.exec(command)) !== null) {
    const raw = m[2];
    if (isIgnorableTarget(raw)) continue;
    targets.push(path.resolve(workspace, raw));
  }

  // 3. Per-segment inspection for common file-mutating verbs (cp, mv, rm, touch, mkdir, sed -i)
  const segments = command.split(/&&|\|\||[;\n|]/);
  for (const seg of segments) {
    const words = splitShellWords(seg.trim());
    if (words.length === 0) continue;
    // Skip leading env assignments (KEY=VAL)
    let idx = 0;
    while (idx < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[idx])) idx += 1;
    if (idx >= words.length) continue;
    const cmd = path.basename(words[idx]);
    const rest = words.slice(idx + 1);

    if (cmd === 'rm' || cmd === 'touch' || cmd === 'mkdir') {
      for (const arg of rest) {
        if (isIgnorableTarget(arg)) continue;
        targets.push(path.resolve(workspace, arg));
      }
    } else if (cmd === 'cp' || cmd === 'mv') {
      const nonFlags = rest.filter((a) => !a.startsWith('-'));
      if (nonFlags.length >= 2) {
        const dest = nonFlags[nonFlags.length - 1];
        if (!isIgnorableTarget(dest)) targets.push(path.resolve(workspace, dest));
        if (cmd === 'mv') {
          for (const src of nonFlags.slice(0, -1)) {
            if (!isIgnorableTarget(src)) targets.push(path.resolve(workspace, src));
          }
        }
      }
    } else if (cmd === 'sed') {
      const hasInPlace = rest.some((a) => a === '-i' || a.startsWith('-i'));
      if (hasInPlace) {
        // Last non-flag argument after script expression is the target file
        const nonFlags = rest.filter((a) => !a.startsWith('-'));
        if (nonFlags.length >= 2) {
          const targetFile = nonFlags[nonFlags.length - 1];
          if (!isIgnorableTarget(targetFile)) targets.push(path.resolve(workspace, targetFile));
        }
      }
    }
  }

  return [...new Set(targets)];
}

export function extractApplyPatchTargets(patchText, workspace) {
  if (typeof patchText !== 'string' || !patchText.trim()) return [];
  const targets = [];
  const re = /^\*\*\*\s+(?:Update File|Add File|Delete File|Move to):\s*(.+)$/gm;
  let m;
  while ((m = re.exec(patchText)) !== null) {
    const raw = m[1].trim();
    if (!raw) continue;
    targets.push(path.resolve(workspace, raw));
  }
  return [...new Set(targets)];
}

export function isPathInAllowedScope(absTarget, workspace, allowedPaths) {
  if (!Array.isArray(allowedPaths) || allowedPaths.length === 0) return false;
  const normalizedTarget = path.resolve(workspace, absTarget);
  return allowedPaths.some((entry) => {
    const trimmed = String(entry || '').trim();
    if (!trimmed) return false;
    const allowAbs = path.resolve(workspace, trimmed);
    return normalizedTarget === allowAbs || normalizedTarget.startsWith(allowAbs + path.sep);
  });
}

function normalizeTicketRecord(raw) {
  const parsed = ticketSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  if (!raw || typeof raw !== 'object') return undefined;
  const fallback = ticketSchema.safeParse({
    sessionId: raw.sessionId,
    role: raw.role,
    parentSessionId: raw.parentSessionId ?? '',
    rootSessionId: raw.rootSessionId ?? '',
    workspace: raw.workspace || '/tmp',
    title: raw.title ?? '',
    taskSummary: raw.taskSummary ?? '',
    lastReport: raw.lastReport ?? '',
    category: raw.category ?? '',
    provider: raw.provider || 'unknown',
    model: raw.model || 'unknown',
    reasoningEffort: raw.reasoningEffort ?? '',
    allowedPaths: Array.isArray(raw.allowedPaths) ? raw.allowedPaths : [],
    goalBudget: Number.isFinite(raw.goalBudget) ? raw.goalBudget : 0,
    failCount: Number.isFinite(raw.failCount) ? raw.failCount : 0,
    closedReason: raw.closedReason ?? '',
    status: raw.status ?? 'active',
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : Date.now(),
  });
  return fallback.success ? fallback.data : undefined;
}

export function createTicketStore(ctx) {
  const service = ctx.get('storageDomain');
  const identity = service ? (service[symbols.original] ?? service) : Symbol('memory');
  const existing = storeByService.get(identity);
  if (existing) return existing;

  const memoryTickets = new Map();
  const fileLocks = new Map(); // absPath -> holderSessionId
  const signalListeners = new Set();
  let loaded = false;

  const ready = service && typeof service.open === 'function'
    ? service.open(ticketDomainSpec).catch((err) => {
      ctx.logger?.warn?.(`[iamtheboss] storageDomain open failed, falling back to memory: ${String(err)}`);
      return undefined;
    })
    : Promise.resolve(undefined);

  let tail = Promise.resolve();
  const serial = (fn) => {
    const next = tail.then(async () => {
      const db = await ready;
      const table = db ? db.table('tickets') : undefined;
      if (table && !loaded) {
        loaded = true;
        if (typeof table.entries === 'function') {
          for (const [key, val] of table.entries()) {
            const norm = normalizeTicketRecord(val);
            if (norm) memoryTickets.set(key, norm);
          }
        } else if (typeof table.keys === 'function') {
          for (const key of table.keys()) {
            const norm = normalizeTicketRecord(table.get(key));
            if (norm) memoryTickets.set(key, norm);
          }
        }
      }
      return await fn(table);
    });
    tail = next.then(() => {}, () => {});
    return next;
  };

  const getArchivedSet = () => {
    const archived = new Set();
    try {
      const workspaces = ctx.get('workspaceRegistry')?.list?.() || [];
      for (const ws of workspaces) {
        for (const id of ws?.archivedSessionIds || []) {
          archived.add(String(id));
        }
      }
    } catch {}
    return archived;
  };

  const releaseLocksForSession = (sessionId) => {
    let released = 0;
    for (const [file, holder] of fileLocks.entries()) {
      if (holder === sessionId) {
        fileLocks.delete(file);
        released += 1;
      }
    }
    return released;
  };

  const emitSignal = (payload) => {
    for (const listener of signalListeners) {
      try {
        listener(payload);
      } catch {}
    }
  };

  const store = {
    async init() {
      await serial(() => {});
    },

    getSync(sessionId) {
      return memoryTickets.get(String(sessionId || ''));
    },

    listSync() {
      return [...memoryTickets.values()];
    },

    onSignal(listener) {
      signalListeners.add(listener);
      return () => signalListeners.delete(listener);
    },

    emitSignal,

    async put(record) {
      const parsed = ticketSchema.parse(record);
      return serial(async (table) => {
        memoryTickets.set(parsed.sessionId, parsed);
        if (table) await table.put(parsed.sessionId, parsed);
        return parsed;
      });
    },

    async update(sessionId, patch) {
      return serial(async (table) => {
        const cur = memoryTickets.get(sessionId);
        if (!cur) return undefined;
        const next = ticketSchema.parse({
          ...cur,
          ...patch,
          updatedAt: Date.now(),
        });
        memoryTickets.set(sessionId, next);
        if (table) await table.put(sessionId, next);
        return next;
      });
    },

    async closeTicket(sessionId, status = 'failed', closedReason = 'manual', lastReport) {
      const sid = String(sessionId || '');
      const updated = await store.update(sid, {
        status,
        closedReason,
        ...(lastReport !== undefined ? { lastReport: truncateText(lastReport, 500) } : {}),
      });
      releaseLocksForSession(sid);
      if (updated) {
        emitSignal({
          kind: 'ticket_closed',
          sessionId: sid,
          parentSessionId: updated.parentSessionId,
          status: updated.status,
          closedReason,
        });
      }
      return updated;
    },

    async recordReport(sessionId, { status, message }) {
      const sid = String(sessionId || '');
      const cur = memoryTickets.get(sid);
      const summary = truncateText(message, 500);
      if (!cur) return undefined;

      const patch = {
        ...(summary ? { lastReport: summary } : {}),
      };
      if (status === 'completed') {
        patch.status = 'completed';
        patch.closedReason = 'reported';
        releaseLocksForSession(sid);
      } else if (status === 'failed') {
        patch.status = 'failed';
        patch.closedReason = 'reported';
        patch.failCount = (cur.failCount || 0) + 1;
        releaseLocksForSession(sid);
      }
      const next = await store.update(sid, patch);
      emitSignal({
        kind: 'role_report',
        sessionId: sid,
        parentSessionId: cur.parentSessionId,
        status: next?.status ?? cur.status,
        reportStatus: status || 'progress',
        failCount: next?.failCount ?? cur.failCount ?? 0,
        needsOracle: (next?.failCount ?? cur.failCount ?? 0) >= 2,
        message: summary,
      });
      return next;
    },

    async reconcile({ knownSessionIds } = {}) {
      const archived = getArchivedSet();
      const targets = [];
      for (const ticket of memoryTickets.values()) {
        if (ticket.status !== 'active') continue;
        if (archived.has(ticket.sessionId)) {
          targets.push({ sessionId: ticket.sessionId, reason: 'archived' });
          continue;
        }
        const live = ctx.agents?.get?.(ticket.sessionId);
        if (!live && knownSessionIds instanceof Set && !knownSessionIds.has(ticket.sessionId)) {
          targets.push({ sessionId: ticket.sessionId, reason: 'reconciled' });
        }
      }
      const closed = [];
      for (const item of targets) {
        const res = await store.closeTicket(item.sessionId, 'failed', item.reason);
        if (res) closed.push(res);
      }
      // Clean orphaned fileLocks whose holder is no longer active
      for (const [file, holder] of fileLocks.entries()) {
        const holderTicket = memoryTickets.get(holder);
        const live = ctx.agents?.get?.(holder);
        if (archived.has(holder) || (holderTicket && holderTicket.status !== 'active' && !live)) {
          fileLocks.delete(file);
        }
      }
      return closed;
    },

    countActiveChildren(parentSessionId, role) {
      const archived = getArchivedSet();
      const stale = [];
      let count = 0;
      for (const ticket of memoryTickets.values()) {
        if (ticket.parentSessionId !== parentSessionId) continue;
        if (role && ticket.role !== role) continue;
        if (ticket.status !== 'active') continue;
        if (archived.has(ticket.sessionId)) {
          stale.push(ticket.sessionId);
          continue;
        }
        count += 1;
      }
      if (stale.length > 0) {
        for (const sid of stale) {
          void store.closeTicket(sid, 'failed', 'archived');
        }
      }
      return count;
    },

    acquireFileLock(sessionId, absPath) {
      const key = path.resolve(absPath);
      const holder = fileLocks.get(key);
      if (holder && holder !== sessionId) {
        const holderTicket = memoryTickets.get(holder);
        const archived = getArchivedSet();
        if (archived.has(holder) || (holderTicket && holderTicket.status !== 'active')) {
          fileLocks.delete(key);
        } else {
          throw new Error(`[FileMutex] 文件正由另一活跃会话 ${holder} 占用写入: ${key}`);
        }
      }
      fileLocks.set(key, sessionId);
    },

    releaseLocksForSession,

    releaseLockByFile(absPath) {
      const key = path.resolve(absPath);
      return fileLocks.delete(key);
    },

    snapshotFileLocks() {
      return [...fileLocks.entries()].map(([file, holder]) => ({ file, holder }));
    },
  };

  storeByService.set(identity, store);
  return store;
}
