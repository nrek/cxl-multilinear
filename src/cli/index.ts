#!/usr/bin/env node

import { writeFile } from "node:fs/promises";
import path from "node:path";
import { stdin as input, stdout as output } from "node:process";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

import { Command } from "commander";

import { authorizeWorkspace } from "../auth/oauth.js";
import { TokenStore } from "../auth/token-store.js";
import { createExampleConfig, getDefaultConfigPath, getWorkspaceByAlias, loadEnvironment, loadRuntimeConfig, readConfigFile, resolveOAuthForWorkspace, writeConfigFile } from "../config/workspaces.js";
import type { WorkspaceProfile } from "../config/schema.js";
import { renderCursorMcpConfig } from "../mcp/render-config.js";
import { startServer } from "../server.js";

const DEFAULT_EXAMPLE_WORKSPACES: WorkspaceProfile[] = [
  {
    alias: "linear-workspace-one",
    displayName: "Workspace One",
    expectedOrganizationUrlKey: "workspace-one",
  },
  {
    alias: "linear-workspace-two",
    displayName: "Workspace Two",
    expectedOrganizationUrlKey: "workspace-two",
  },
  {
    alias: "linear-workspace-three",
    displayName: "Workspace Three",
    expectedOrganizationUrlKey: "workspace-three",
  },
];

const DEFAULT_REDIRECT_URI = "http://127.0.0.1:45891/oauth/callback";
const DEFAULT_SCOPES = ["read", "write", "issues:create", "comments:create"];
const LINEAR_API_SETTINGS_URL = "https://linear.app/settings/api";
const LINEAR_NEW_APP_URL = "https://linear.app/settings/api/applications/new";
const LINEAR_OAUTH_DOCS_URL = "https://linear.app/developers/oauth-2-0-authentication";

const program = new Command();

type GlobalOptions = {
  config: string;
  dotenv?: string;
};

program
  .name("cxl-multilinear")
  .description("Reusable multi-workspace Linear MCP wrapper for Cursor and other MCP clients.")
  .option("--config <path>", "Path to config.json", getDefaultConfigPath())
  .option("--dotenv <path>", "Optional path to a dotenv file");

program
  .command("init-config")
  .description("Create a starter config file for multiple Linear workspaces.")
  .option("--force", "Overwrite the config file if it exists.", false)
  .option("--alias <alias...>", "Optional alias names to scaffold instead of the example workspaces.")
  .action(async (options, command) => {
    const global = command.parent?.optsWithGlobals() as GlobalOptions | undefined;
    loadEnvironment(global?.dotenv);
    const existing = await readConfigFile(global?.config);
    const hasConfiguredWorkspaces = existing.workspaces.length > 0;

    if (hasConfiguredWorkspaces && !options.force) {
      throw new Error(`Config already contains ${existing.workspaces.length} workspace profile(s). Re-run with --force to overwrite.`);
    }

    const workspaces =
      options.alias?.length
        ? options.alias.map((alias: string) => ({
            alias,
          clientId: "replace-with-linear-client-id",
          clientSecret: "replace-with-linear-client-secret",
            expectedOrganizationUrlKey: deriveWorkspaceSlug(alias),
        }))
        : DEFAULT_EXAMPLE_WORKSPACES;

    const nextConfig = createExampleConfig(workspaces);
    await writeConfigFile(nextConfig, global?.config);

    console.log(`Wrote starter config to ${global?.config}`);
    console.log("Update expectedOrganizationName/urlKey values and add each workspace's clientId/clientSecret before running auth.");
  });

program
  .command("start-config")
  .description("Interactively create a config file for multiple Linear workspaces.")
  .action(async (_, command) => {
    if (!input.isTTY || !output.isTTY) {
      throw new Error("start-config requires an interactive terminal.");
    }

    const global = command.parent?.optsWithGlobals() as GlobalOptions | undefined;
    loadEnvironment(global?.dotenv);

    const configPath = global?.config ?? getDefaultConfigPath();
    const existing = await readConfigFile(configPath);
    const readline = createInterface({ input, output });

    try {
      const existingWorkspaceCount = existing.workspaces.length;

      console.log("Interactive CXL Multilinear setup");
      console.log(`Config path: ${configPath}`);
      console.log("");
      printLinearQuickAccess();

      if (existingWorkspaceCount > 0) {
        console.log("");
        console.log(`Existing config detected with ${existingWorkspaceCount} workspace profile(s).`);
        const overwrite = await promptYesNo(
          readline,
          "Overwrite the workspace list in this config?",
          false,
        );

        if (!overwrite) {
          console.log("Aborted without changing the config file.");
          return;
        }
      }

      console.log("");
      const workspaceCount = await promptWorkspaceCount(readline);
      const workspaces: WorkspaceProfile[] = [];

      for (let index = 0; index < workspaceCount; index += 1) {
        console.log("");
        console.log(`Workspace ${index + 1} of ${workspaceCount}`);

        const workspaceSlug = await promptWorkspaceSlug(readline, index);
        const alias = buildAliasFromSlug(workspaceSlug);
        const defaultDisplayName = buildDisplayNameFromSlug(workspaceSlug);

        console.log(`Derived MCP alias: ${alias}`);
        console.log(`Derived Linear workspace URL: https://linear.app/${workspaceSlug}`);

        const displayName = await promptText(readline, "Display name", {
          defaultValue: defaultDisplayName,
        });
        const useApiKey = await promptYesNo(
          readline,
          "Authenticate with a Linear personal API key instead of an OAuth app?",
          false,
        );

        let workspaceProfile: WorkspaceProfile;

        if (useApiKey) {
          const apiKey = await promptText(readline, "Linear personal API key (lin_api_…)");
          const expectedOrganizationName = await promptText(readline, "Expected Linear organization name (optional)", {
            required: false,
            helpText: "Leave blank to validate by workspace slug only.",
          });

          workspaceProfile = {
            alias,
            ...(displayName ? { displayName } : {}),
            apiKey,
            expectedOrganizationUrlKey: workspaceSlug,
            ...(expectedOrganizationName ? { expectedOrganizationName } : {}),
          };
        } else {
          const clientId = await promptText(readline, "OAuth client ID");
          const clientSecret = await promptText(readline, "OAuth client secret");
          const expectedOrganizationName = await promptText(readline, "Expected Linear organization name (optional)", {
            required: false,
            helpText: "Leave blank to validate by workspace slug only.",
          });

          workspaceProfile = {
            alias,
            ...(displayName ? { displayName } : {}),
            clientId,
            clientSecret,
            expectedOrganizationUrlKey: workspaceSlug,
            ...(expectedOrganizationName ? { expectedOrganizationName } : {}),
          };
        }

        workspaces.push(workspaceProfile);
      }

      console.log("");
      const redirectUri = existing.oauth.redirectUri ?? DEFAULT_REDIRECT_URI;
      const scopes = existing.oauth.scopes?.length ? existing.oauth.scopes : [...DEFAULT_SCOPES];
      const hasOAuthWorkspace = workspaces.some((workspace) => !workspace.apiKey);

      if (hasOAuthWorkspace) {
        console.log(`OAuth callback URL used by this tool: ${redirectUri}`);
        const proceedWithScopes = await promptYesNo(
          readline,
          `OAuth scopes required (${scopes.join(",")}), proceed?`,
          false,
        );

        if (!proceedWithScopes) {
          console.log("Aborted without changing the config file.");
          return;
        }
      } else {
        console.log("All workspaces use personal API keys; OAuth client credentials are not required.");
      }

      const nextConfig = {
        oauth: {
          ...existing.oauth,
          redirectUri,
          scopes,
        },
        workspaces,
      };

      await writeConfigFile(nextConfig, configPath);

      const runtime = await loadRuntimeConfig(configPath);

      console.log("");
      console.log(`Wrote config to ${runtime.configPath}`);
      console.log(`Config directory: ${runtime.appDir}`);
      console.log(`Token path: ${runtime.tokenPath}`);
      console.log("");
      console.log("Credential storage:");
      console.log("- Workspace OAuth client secrets and/or personal API keys were written into this config file.");
      console.log("");
      console.log("Next steps:");
      for (const workspace of workspaces) {
        console.log(`- npm run auth -- --workspace ${workspace.expectedOrganizationUrlKey ?? workspace.alias}`);
      }
      console.log("- npm run status");
      console.log("- npm run print-mcp-config");
      console.log("");
      printLinearQuickAccess();
    } finally {
      readline.close();
    }
  });

program
  .command("auth")
  .description("Authenticate one configured Linear workspace (OAuth browser flow or personal API key).")
  .requiredOption("--workspace <slug>", "Workspace slug to authenticate")
  .option("--no-open", "Print the auth URL instead of opening the browser (OAuth only)")
  .action(async (options, command) => {
    const global = command.parent?.optsWithGlobals() as GlobalOptions | undefined;
    loadEnvironment(global?.dotenv);
    const runtime = await loadRuntimeConfig(global?.config);
    const workspace = getWorkspaceByAlias(runtime.workspaces, options.workspace);
    const session = await authorizeWorkspace(workspace, resolveOAuthForWorkspace(workspace, runtime.oauth), new TokenStore(runtime.tokenPath), options.open);

    const method = session.authMethod === "apiKey" ? "personal API key" : "OAuth";
    console.log(`Authenticated ${workspace.alias} via ${method}`);
    console.log(`Organization: ${session.organizationName}${session.organizationUrlKey ? ` (${session.organizationUrlKey})` : ""}`);
    console.log(`Account: ${session.accountName}${session.accountEmail ? ` <${session.accountEmail}>` : ""}`);
  });

program
  .command("status")
  .description("Show configured workspaces and whether each one has an authenticated session.")
  .action(async (_, command) => {
    const global = command.parent?.optsWithGlobals() as GlobalOptions | undefined;
    loadEnvironment(global?.dotenv);
    const runtime = await loadRuntimeConfig(global?.config);
    const tokenStore = new TokenStore(runtime.tokenPath);

    for (const workspace of runtime.workspaces) {
      const session = await tokenStore.get(workspace.alias);
      const configuredAs = workspace.apiKey ? "apiKey" : "oauth";
      if (session) {
        const method = session.authMethod ?? "oauth";
        console.log(
          `${workspace.alias}: authenticated as ${session.accountName} for ${session.organizationName} (${method}; config=${configuredAs})`,
        );
      } else {
        console.log(`${workspace.alias}: not authenticated (config=${configuredAs})`);
      }
    }
  });

program
  .command("print-mcp-config")
  .description("Print a Cursor mcp.json snippet for the configured workspace aliases.")
  .action(async (_, command) => {
    const global = command.parent?.optsWithGlobals() as GlobalOptions | undefined;
    loadEnvironment(global?.dotenv);
    const runtime = await loadRuntimeConfig(global?.config);
    const cliEntrypoint = resolveCliEntrypoint();

    const config = renderCursorMcpConfig({
      aliases: runtime.workspaces.map((workspace) => workspace.alias),
      configPath: global?.config ?? getDefaultConfigPath(),
      cliEntrypoint,
    });

    console.log(JSON.stringify(config, null, 2));
  });

program
  .command("write-example-mcp")
  .description("Write an example Cursor mcp.json snippet into the project examples directory.")
  .action(async (_, command) => {
    const global = command.parent?.optsWithGlobals() as GlobalOptions | undefined;
    loadEnvironment(global?.dotenv);
    const runtime = await loadRuntimeConfig(global?.config);
    const outputPath = path.resolve(process.cwd(), "examples", "mcp.json");
    const config = renderCursorMcpConfig({
      aliases: runtime.workspaces.map((workspace) => workspace.alias),
      configPath: global?.config ?? getDefaultConfigPath(),
      cliEntrypoint: "./dist/cli/index.js",
    });

    await writeFile(outputPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
    console.log(`Wrote example MCP config to ${outputPath}`);
  });

program
  .command("serve")
  .description("Start the MCP server for a specific configured workspace alias.")
  .requiredOption("--workspace <alias>", "Workspace alias defined in config.json")
  .action(async (options, command) => {
    const global = command.parent?.optsWithGlobals() as GlobalOptions | undefined;
    await startServer({
      workspaceAlias: options.workspace,
      ...(global?.config ? { configPath: global.config } : {}),
      ...(global?.dotenv ? { dotenvPath: global.dotenv } : {}),
    });
  });

program.parseAsync(process.argv).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exitCode = 1;
});

function resolveCliEntrypoint(): string {
  const filePath = fileURLToPath(import.meta.url);
  const cliDir = path.dirname(filePath);
  const projectRoot = path.resolve(cliDir, "..", "..");
  return path.join(projectRoot, "dist", "cli", "index.js");
}

function printLinearQuickAccess(): void {
  console.log("Quick access:");
  console.log(`- Linear API settings (OAuth apps + personal API keys): ${LINEAR_API_SETTINGS_URL}`);
  console.log(`- Create OAuth app: ${LINEAR_NEW_APP_URL}`);
  console.log(`- Linear OAuth docs: ${LINEAR_OAUTH_DOCS_URL}`);
}

async function promptWorkspaceCount(readline: ReturnType<typeof createInterface>): Promise<number> {
  while (true) {
    const rawValue = (await readline.question("How many Linear Workspaces are you adding? ")).trim();
    const value = Number(rawValue);

    if (Number.isInteger(value) && value > 0) {
      return value;
    }

    console.log("Enter a whole number greater than 0.");
  }
}

async function promptWorkspaceSlug(readline: ReturnType<typeof createInterface>, index: number): Promise<string> {
  while (true) {
    const fallback = `workspace-${index + 1}`;
    const rawValue = await readline.question(`Workspace slug [${fallback}]: `);
    const value = (rawValue.trim() || fallback).toLowerCase();

    if (/^[a-z0-9-]+$/.test(value)) {
      return value;
    }

    console.log("Use lowercase letters, numbers, and hyphens only.");
  }
}

async function promptText(
  readline: ReturnType<typeof createInterface>,
  label: string,
  options?: {
    defaultValue?: string;
    required?: boolean;
    helpText?: string;
  },
): Promise<string> {
  const required = options?.required ?? true;

  while (true) {
    if (options?.helpText) {
      console.log(options.helpText);
    }

    const suffix = options?.defaultValue ? ` [${options.defaultValue}]` : "";
    const rawValue = await readline.question(`${label}${suffix}: `);
    const value = rawValue.trim();

    if (value) {
      return value;
    }

    if (options?.defaultValue) {
      return options.defaultValue;
    }

    if (!required) {
      return "";
    }

    console.log("This value is required.");
  }
}

async function promptYesNo(
  readline: ReturnType<typeof createInterface>,
  label: string,
  defaultValue: boolean,
): Promise<boolean> {
  const hint = defaultValue ? "Y/n" : "y/N";

  while (true) {
    const rawValue = (await readline.question(`${label} [${hint}]: `)).trim().toLowerCase();

    if (!rawValue) {
      return defaultValue;
    }

    if (["y", "yes"].includes(rawValue)) {
      return true;
    }

    if (["n", "no"].includes(rawValue)) {
      return false;
    }

    console.log("Enter yes or no.");
  }
}

function buildAliasFromSlug(slug: string): string {
  return `linear-${slug}`;
}

function deriveWorkspaceSlug(alias: string): string {
  return alias.startsWith("linear-") ? alias.slice("linear-".length) : alias;
}

function buildDisplayNameFromSlug(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
