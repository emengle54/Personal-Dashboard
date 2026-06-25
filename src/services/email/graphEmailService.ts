export interface GraphRuntimeStatus {
  configured: boolean;
  clientId?: string;
  tenantId: string;
  scopes: string[];
  label: string;
}

const READ_SCOPES = ["User.Read", "Mail.Read"];
const LENZ_GRAPH_CLIENT_ID = "c5d64e4b-6ba4-4485-89de-bbf9cda43eb8";
const LENZ_GRAPH_TENANT_ID = "Lenztx.onmicrosoft.com";

export function getGraphRuntimeStatus(): GraphRuntimeStatus {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env ?? {};
  const clientId = env.VITE_MS_GRAPH_CLIENT_ID?.trim() || LENZ_GRAPH_CLIENT_ID;
  const tenantId = env.VITE_MS_GRAPH_TENANT_ID?.trim() || LENZ_GRAPH_TENANT_ID;

  if (!clientId) {
    return {
      configured: false,
      tenantId,
      scopes: READ_SCOPES,
      label: "Graph not configured; using Outlook desktop/Web fallback."
    };
  }

  return {
    configured: true,
    clientId,
    tenantId,
    scopes: READ_SCOPES,
    label: "Graph delegated mail read is configured."
  };
}
