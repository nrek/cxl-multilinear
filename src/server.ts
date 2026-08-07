import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { TokenStore } from "./auth/token-store.js";
import { getWorkspaceByAlias, loadEnvironment, loadRuntimeConfig, resolveOAuthForWorkspace } from "./config/workspaces.js";
import { LinearWorkspaceClient } from "./linear/client.js";
import { registerLinearTools } from "./linear/tools/index.js";

export type ServerOptions = {
  workspaceAlias: string;
  configPath?: string;
  dotenvPath?: string;
};

const VERSION = "0.1.2";

export async function startServer(options: ServerOptions): Promise<void> {
  loadEnvironment(options.dotenvPath);
  const runtime = await loadRuntimeConfig(options.configPath);
  const workspace = getWorkspaceByAlias(runtime.workspaces, options.workspaceAlias);

  const server = new McpServer(
    {
      name: `cxl-multilinear-${workspace.alias}`,
      version: VERSION,
    },
    {
      capabilities: {
        logging: {},
      },
    },
  );

  const client = new LinearWorkspaceClient(workspace, resolveOAuthForWorkspace(workspace, runtime.oauth), new TokenStore(runtime.tokenPath));
  registerLinearTools(server, client);

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

function getArgValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

if (process.argv[1]?.endsWith("server.js")) {
  const workspaceAlias = getArgValue("--workspace");
  if (!workspaceAlias) {
    throw new Error("Missing required --workspace argument.");
  }

  const configPath = getArgValue("--config");
  const dotenvPath = getArgValue("--dotenv");
  await startServer({
    workspaceAlias,
    ...(configPath ? { configPath } : {}),
    ...(dotenvPath ? { dotenvPath } : {}),
  });
}
