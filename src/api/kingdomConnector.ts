export const CONNECTOR_PATH = '/integrations/mcp/contract';
export interface ConnectorContract {
  contract: 'kingdom-mcp-local-v1';
  transport: 'stdio';
  protocol: '2025-11-25';
  readTools: string[];
  optionalTaskTools: string[];
  clientConnection: 'unknown';
  remoteHttp: false;
  browserControl: false;
  desktopControl: false;
  receivedAt: number;
}
export function projectConnector(raw: unknown): ConnectorContract | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const v = raw as Record<string, unknown>;
  if (v.contract !== 'kingdom-mcp-local-v1' || v.transport !== 'stdio' || v.protocol !== '2025-11-25'
      || v.client_connection !== 'unknown' || v.remote_http !== false || v.browser_control !== false || v.desktop_control !== false
      || !Array.isArray(v.read_tools) || !Array.isArray(v.optional_task_tools) || v.optional_task_tools.length !== 0) return null;
  const reads = ['kingdom_status','kingdom_task_status'].filter(name => (v.read_tools as unknown[]).includes(name));
  const optional: string[] = [];
  return {contract:'kingdom-mcp-local-v1',transport:'stdio',protocol:'2025-11-25',
    readTools:reads,optionalTaskTools:optional,clientConnection:'unknown',
    remoteHttp:false,browserControl:false,desktopControl:false,receivedAt:Date.now()};
}
