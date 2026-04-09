export type CursorMcpConfigOptions = {
  aliases: string[];
  configPath: string;
  nodeExecutable?: string;
  cliEntrypoint: string;
};

export function renderCursorMcpConfig(options: CursorMcpConfigOptions): { mcpServers: Record<string, { command: string; args: string[] }> } {
  const command = options.nodeExecutable ?? "node";

  return {
    mcpServers: Object.fromEntries(
      options.aliases.map((alias) => [
        alias,
        {
          command,
          args: [options.cliEntrypoint, "serve", "--workspace", alias, "--config", options.configPath],
        },
      ]),
    ),
  };
}
