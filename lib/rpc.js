import {
  deriveCategoryCatalogFromProviders,
  listProviderCatalog,
  readSettingsSnapshot,
  validateSettingsPayload,
} from './config.js';
import { DEFAULT_ROLE_SCOPE_GROUPS, DEFAULT_ROLE_SCOPE_ROLES } from './role-scope.js';
import { sessionState } from './session/session-core.js';

export const RPC_PATH = '/iamtheboss/rpc';
const MAX_BODY_BYTES = 256 * 1024;

function sendJson(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': String(Buffer.byteLength(body)),
  });
  response.end(body);
}

async function readBody(request) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > MAX_BODY_BYTES) throw new Error('request body too large');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  return JSON.parse(text);
}

function enrichTickets(ctx, ticketStore) {
  const list = typeof ticketStore?.listSync === 'function' ? ticketStore.listSync() : [];
  return list.slice(-80).map((t) => ({
    ...t,
    liveState: ctx.agents ? sessionState(ctx, t.sessionId) : 'idle',
    needsOracle: (t.failCount || 0) >= 2,
  }));
}

function safeFileLocks(ticketStore) {
  const raw = typeof ticketStore?.snapshotFileLocks === 'function' ? ticketStore.snapshotFileLocks() : [];
  return Array.isArray(raw) ? raw : [];
}

export function registerRpcRoute(ctx, config, ticketStore) {
  ctx.inject(['webServer', 'connection'], (scope) => {
    scope.effect(() => scope.webServer.register({
      kind: 'exact',
      path: RPC_PATH,
      async handler(request, response) {
        const connection = scope.connection;
        if (!connection) {
          sendJson(response, 503, { ok: false, error: { message: 'connection service unavailable' } });
          return;
        }
        const rejection = connection.requestRejection(request);
        if (rejection !== undefined) {
          sendJson(response, rejection, { ok: false, error: { message: 'not admitted' } });
          return;
        }
        if (request.method !== 'POST') {
          sendJson(response, 405, { ok: false, error: { message: 'POST only' } });
          return;
        }

        let body;
        try {
          body = await readBody(request);
        } catch (err) {
          sendJson(response, 400, { ok: false, error: { message: err instanceof Error ? err.message : String(err) } });
          return;
        }

        const endpoint = String(body.endpoint || '');
        try {
          if (endpoint === 'get') {
            const settings = readSettingsSnapshot(config);
            const providers = await listProviderCatalog(ctx, { settings });
            const categories = deriveCategoryCatalogFromProviders(providers);
            const entry = ctx.fiber?.entry;
            const editor = ctx.get('configEditor');
            sendJson(response, 200, {
              ok: true,
              value: {
                settings,
                providers,
                categories,
                roleScopeDefaults: {
                  groups: DEFAULT_ROLE_SCOPE_GROUPS,
                  roles: DEFAULT_ROLE_SCOPE_ROLES,
                },
                writable: Boolean(entry && editor),
                tickets: enrichTickets(ctx, ticketStore),
                fileLocks: safeFileLocks(ticketStore),
              },
            });
            return;
          }

          if (endpoint === 'refreshCatalog') {
            const settings = readSettingsSnapshot(config);
            const providers = await listProviderCatalog(ctx, { forceRefresh: true, settings });
            const categories = deriveCategoryCatalogFromProviders(providers);
            sendJson(response, 200, {
              ok: true,
              value: {
                providers,
                categories,
                refreshedAt: Date.now(),
              },
            });
            return;
          }

          if (endpoint === 'save') {
            const validated = validateSettingsPayload(body.settings);
            const entry = ctx.fiber?.entry;
            const editor = ctx.get('configEditor');
            if (!entry || !editor) {
              throw new Error('当前运行环境不支持在线修改配置（缺少 configEditor 或 entry）');
            }
            await editor.edit(entry, (current) => {
              const next = {
                ...(current && typeof current === 'object' ? current : {}),
                providerPools: validated.providerPools,
                roles: validated.roles,
                roleScope: validated.roleScope,
                hideInternalPresets: validated.hideInternalPresets,
                limits: validated.limits,
                strictNoSilentFallback: validated.strictNoSilentFallback,
              };
              delete next.subagentPools;
              delete next.fastPool;
              return next;
            });
            sendJson(response, 200, {
              ok: true,
              value: {
                saved: true,
                settings: readSettingsSnapshot(config),
              },
            });
            return;
          }

          if (endpoint === 'reconcile') {
            let knownSessionIds;
            const query = ctx.get('sessionQuery');
            if (query && typeof query.listSessions === 'function') {
              try {
                const list = await query.listSessions();
                knownSessionIds = new Set(list.map((row) => String(row.header.id)));
              } catch {}
            }
            const closed = typeof ticketStore?.reconcile === 'function'
              ? await ticketStore.reconcile({ knownSessionIds })
              : [];
            sendJson(response, 200, {
              ok: true,
              value: {
                reconciledCount: closed.length,
                tickets: enrichTickets(ctx, ticketStore),
                fileLocks: safeFileLocks(ticketStore),
              },
            });
            return;
          }

          if (endpoint === 'closeTicket') {
            const sessionId = String(body.sessionId || '').trim();
            if (!sessionId) throw new Error('closeTicket 必须提供 sessionId');
            const status = body.status === 'completed' ? 'completed' : 'failed';
            const reason = String(body.reason || 'closed from UI').trim();
            const updated = await ticketStore.closeTicket(sessionId, status, 'manual', reason);
            if (!updated) throw new Error(`未找到票据: ${sessionId}`);
            sendJson(response, 200, {
              ok: true,
              value: {
                closedSessionId: sessionId,
                tickets: enrichTickets(ctx, ticketStore),
                fileLocks: safeFileLocks(ticketStore),
              },
            });
            return;
          }

          if (endpoint === 'releaseLock') {
            const file = String(body.file || '').trim();
            const sessionId = String(body.sessionId || '').trim();
            if (!file && !sessionId) {
              throw new Error('releaseLock 必须提供 file 或 sessionId');
            }
            let released = 0;
            if (file && typeof ticketStore?.releaseLockByFile === 'function') {
              released += ticketStore.releaseLockByFile(file) ? 1 : 0;
            }
            if (sessionId && typeof ticketStore?.releaseLocksForSession === 'function') {
              released += ticketStore.releaseLocksForSession(sessionId);
            }
            sendJson(response, 200, {
              ok: true,
              value: {
                released,
                fileLocks: safeFileLocks(ticketStore),
              },
            });
            return;
          }

          sendJson(response, 400, { ok: false, error: { message: `unknown endpoint "${endpoint}"` } });
        } catch (err) {
          sendJson(response, 400, {
            ok: false,
            error: { message: err instanceof Error ? err.message : String(err) },
          });
        }
      },
    }), 'iamtheboss: rpc');
  });
}
