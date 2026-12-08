import { Config, invalidateProviderCatalogCache } from './config.js';
import {
  installGoalAuthorityBridge,
  installInternalPresetRosterFilter,
  installPlanAutoMode,
  installPlannerModelSync,
  installTeamLock,
  installToolGuards,
} from './guards.js';
import { registerOrchestratorTools } from './orchestrator-tools.js';
import { installRoleScope } from './role-scope.js';
import { registerRpcRoute } from './rpc.js';
import { registerSessionCore } from './session/session-core.js';
import { createTicketStore } from './tickets.js';

export const inject = [
  'tools',
  'agents',
  'sessionTitle',
  'workspaceRegistry',
  'agentDefaultModel',
  'storageDomain',
];

export { Config };

export async function apply(ctx, config) {
  const ticketStore = createTicketStore(ctx);
  await ticketStore.init();

  ctx.on('llm/adapters-updated', () => {
    invalidateProviderCatalogCache(ctx);
  });
  ctx.on('llm/models-updated', () => {
    invalidateProviderCatalogCache(ctx);
  });

  installTeamLock(ctx, ticketStore);
  installToolGuards(ctx, ticketStore);
  installRoleScope(ctx, config);
  installInternalPresetRosterFilter(ctx, config);
  installPlanAutoMode(ctx, ticketStore);
  installPlannerModelSync(ctx, config, ticketStore);
  installGoalAuthorityBridge(ctx, ticketStore);
  registerSessionCore(ctx, ticketStore);
  registerOrchestratorTools(ctx, config, ticketStore);
  registerRpcRoute(ctx, config, ticketStore);
}
