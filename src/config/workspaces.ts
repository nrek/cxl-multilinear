import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import dotenv from "dotenv";

import { appConfigSchema, defaultScopes, normalizeWorkspaceProfile, type AppConfig, type OAuthConfig, type WorkspaceProfile } from "./schema.js";

export const APP_NAME = "cxl-multilinear";

export type RuntimeConfig = {
  appDir: string;
  configPath: string;
  tokenPath: string;
  oauth: OAuthConfig;
  workspaces: WorkspaceProfile[];
};

export function getAppDir(): string {
  if (process.platform === "win32") {
    return path.join(process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming"), APP_NAME);
  }

  return path.join(process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config"), APP_NAME);
}

export function getDefaultConfigPath(): string {
  return path.join(getAppDir(), "config.json");
}

export function getDefaultTokenPath(): string {
  return path.join(getAppDir(), "tokens.json");
}

export async function ensureAppDir(appDir = getAppDir()): Promise<void> {
  await mkdir(appDir, { recursive: true });
}

export function loadEnvironment(dotenvPath?: string): void {
  if (dotenvPath) {
    dotenv.config({ path: dotenvPath, quiet: true });
    return;
  }

  dotenv.config({ quiet: true });
}

export async function readConfigFile(configPath = getDefaultConfigPath()): Promise<AppConfig> {
  try {
    const file = await readFile(configPath, "utf8");
    return appConfigSchema.parse(JSON.parse(file));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return appConfigSchema.parse({});
    }

    throw error;
  }
}

export async function writeConfigFile(config: AppConfig, configPath = getDefaultConfigPath()): Promise<void> {
  await ensureAppDir(path.dirname(configPath));
  await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
}

export async function loadRuntimeConfig(configPath = getDefaultConfigPath()): Promise<RuntimeConfig> {
  const appDir = path.dirname(configPath);
  const config = await readConfigFile(configPath);

  const oauth: OAuthConfig = {
    clientId: config.oauth.clientId,
    clientSecret: config.oauth.clientSecret,
    redirectUri: process.env.CXL_MULTILINEAR_REDIRECT_URI ?? config.oauth.redirectUri,
    scopes: process.env.CXL_MULTILINEAR_SCOPES?.split(",").map((value) => value.trim()).filter(Boolean) ?? config.oauth.scopes ?? [...defaultScopes],
  };

  return {
    appDir,
    configPath,
    tokenPath: path.join(appDir, "tokens.json"),
    oauth,
    workspaces: config.workspaces.map((workspace) => normalizeWorkspaceProfile(workspace, oauth)),
  };
}

export function getWorkspaceByAlias(workspaces: WorkspaceProfile[], alias: string): WorkspaceProfile {
  const workspace = workspaces.find(
    (entry) =>
      entry.alias === alias ||
      entry.expectedOrganizationUrlKey === alias ||
      entry.alias === `linear-${alias}`,
  );
  if (!workspace) {
    throw new Error(`Workspace "${alias}" was not found in config.`);
  }

  return workspace;
}

export function createExampleConfig(workspaces: WorkspaceProfile[]): AppConfig {
  return {
    oauth: {
      redirectUri: "http://127.0.0.1:45891/oauth/callback",
      scopes: [...defaultScopes],
    },
    workspaces,
  };
}

export function resolveOAuthForWorkspace(workspace: WorkspaceProfile, oauth: OAuthConfig): OAuthConfig {
  return {
    clientId: workspace.clientId ?? oauth.clientId,
    clientSecret: workspace.clientSecret ?? oauth.clientSecret,
    redirectUri: oauth.redirectUri,
    scopes: workspace.scopes?.length ? workspace.scopes : oauth.scopes,
  };
}
