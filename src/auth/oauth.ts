import { createServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";

import open from "open";

import type { OAuthConfig, WorkspaceProfile } from "../config/schema.js";
import type { TokenStore, WorkspaceSession } from "./token-store.js";

const LINEAR_AUTHORIZE_URL = "https://linear.app/oauth/authorize";
const LINEAR_TOKEN_URL = "https://api.linear.app/oauth/token";
const CALLBACK_TIMEOUT_MS = 180_000;

type OAuthCallbackResult = {
  code: string;
  state: string;
};

type TokenResponse = {
  access_token: string;
  token_type: string;
  expires_in: number;
  scope: string | string[];
  refresh_token: string;
};

type ViewerPayload = {
  viewer: {
    id: string;
    name: string;
    email?: string;
    organization: {
      id: string;
      name: string;
      urlKey?: string;
    };
  };
};

/** Personal API keys do not expire via Linear OAuth refresh; treat as long-lived. */
const API_KEY_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 365 * 10;

export async function authorizeWorkspace(
  workspace: WorkspaceProfile,
  oauth: OAuthConfig,
  tokenStore: TokenStore,
  shouldOpenBrowser = true,
): Promise<WorkspaceSession> {
  if (workspace.apiKey?.trim()) {
    return authorizeWorkspaceWithApiKey(workspace, tokenStore);
  }

  if (!oauth.clientId || !oauth.clientSecret) {
    throw new Error(
      `OAuth credentials are missing for workspace "${workspace.alias}". Add clientId and clientSecret, or set apiKey for personal API key auth.`,
    );
  }

  const redirectUrl = new URL(oauth.redirectUri);
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url");
  const state = randomBytes(16).toString("hex");

  const authUrl = new URL(LINEAR_AUTHORIZE_URL);
  authUrl.searchParams.set("client_id", oauth.clientId);
  authUrl.searchParams.set("redirect_uri", oauth.redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", (workspace.scopes ?? oauth.scopes).join(","));
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("prompt", "consent");
  authUrl.searchParams.set("code_challenge", codeChallenge);
  authUrl.searchParams.set("code_challenge_method", "S256");

  const callback = await waitForOAuthCallback(redirectUrl, shouldOpenBrowser ? authUrl.toString() : undefined);
  if (callback.state !== state) {
    throw new Error("OAuth state mismatch. Refusing to exchange the authorization code.");
  }

  const token = await exchangeAuthorizationCode({
    code: callback.code,
    clientId: oauth.clientId,
    clientSecret: oauth.clientSecret,
    redirectUri: oauth.redirectUri,
    codeVerifier,
  });

  const viewer = await fetchViewer(token.access_token);
  validateWorkspace(viewer, workspace);

  const session: WorkspaceSession = {
    workspaceAlias: workspace.alias,
    organizationId: viewer.viewer.organization.id,
    organizationName: viewer.viewer.organization.name,
    accessToken: token.access_token,
    refreshToken: token.refresh_token,
    tokenType: token.token_type,
    scope: Array.isArray(token.scope) ? token.scope.join(" ") : token.scope,
    expiresAt: new Date(Date.now() + token.expires_in * 1000).toISOString(),
    accountId: viewer.viewer.id,
    accountName: viewer.viewer.name,
    authenticatedAt: new Date().toISOString(),
    authMethod: "oauth",
    ...(viewer.viewer.organization.urlKey ? { organizationUrlKey: viewer.viewer.organization.urlKey } : {}),
    ...(viewer.viewer.email ? { accountEmail: viewer.viewer.email } : {}),
  };

  await tokenStore.set(session);
  return session;
}

export async function authorizeWorkspaceWithApiKey(
  workspace: WorkspaceProfile,
  tokenStore: TokenStore,
): Promise<WorkspaceSession> {
  const apiKey = workspace.apiKey?.trim();
  if (!apiKey) {
    throw new Error(`Personal API key is missing for workspace "${workspace.alias}". Add apiKey to its config entry.`);
  }

  const viewer = await fetchViewer(apiKey);
  validateWorkspace(viewer, workspace);

  const session: WorkspaceSession = {
    workspaceAlias: workspace.alias,
    organizationId: viewer.viewer.organization.id,
    organizationName: viewer.viewer.organization.name,
    accessToken: apiKey,
    tokenType: "Bearer",
    scope: (workspace.scopes ?? []).join(" "),
    expiresAt: new Date(Date.now() + API_KEY_SESSION_TTL_MS).toISOString(),
    accountId: viewer.viewer.id,
    accountName: viewer.viewer.name,
    authenticatedAt: new Date().toISOString(),
    authMethod: "apiKey",
    ...(viewer.viewer.organization.urlKey ? { organizationUrlKey: viewer.viewer.organization.urlKey } : {}),
    ...(viewer.viewer.email ? { accountEmail: viewer.viewer.email } : {}),
  };

  await tokenStore.set(session);
  return session;
}

export async function ensureFreshAccessToken(session: WorkspaceSession, oauth: OAuthConfig, tokenStore: TokenStore): Promise<WorkspaceSession> {
  if (session.authMethod === "apiKey" || !session.refreshToken) {
    return session;
  }

  const expiresAt = new Date(session.expiresAt).getTime();
  if (Number.isNaN(expiresAt) || expiresAt - Date.now() > 5 * 60 * 1000) {
    return session;
  }

  if (!oauth.clientId || !oauth.clientSecret) {
    throw new Error("OAuth credentials are required to refresh expired tokens.");
  }

  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: session.refreshToken,
    client_id: oauth.clientId,
    client_secret: oauth.clientSecret,
  });

  const response = await fetch(LINEAR_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Unable to refresh Linear OAuth token: ${response.status} ${text}`);
  }

  const token = (await response.json()) as TokenResponse;
  const updated: WorkspaceSession = {
    ...session,
    accessToken: token.access_token,
    refreshToken: token.refresh_token,
    tokenType: token.token_type,
    scope: Array.isArray(token.scope) ? token.scope.join(" ") : token.scope,
    expiresAt: new Date(Date.now() + token.expires_in * 1000).toISOString(),
    authMethod: "oauth",
  };

  await tokenStore.set(updated);
  return updated;
}

async function exchangeAuthorizationCode(params: {
  code: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<TokenResponse> {
  const body = new URLSearchParams({
    code: params.code,
    client_id: params.clientId,
    client_secret: params.clientSecret,
    redirect_uri: params.redirectUri,
    grant_type: "authorization_code",
    code_verifier: params.codeVerifier,
  });

  const response = await fetch(LINEAR_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Unable to exchange Linear OAuth code: ${response.status} ${text}`);
  }

  return (await response.json()) as TokenResponse;
}

async function waitForOAuthCallback(redirectUrl: URL, authUrl?: string): Promise<OAuthCallbackResult> {
  if (!["127.0.0.1", "localhost"].includes(redirectUrl.hostname)) {
    throw new Error(`Redirect URI host must be localhost or 127.0.0.1. Received ${redirectUrl.hostname}.`);
  }

  const port = redirectUrl.port ? Number(redirectUrl.port) : 80;
  const pathname = redirectUrl.pathname;

  return await new Promise<OAuthCallbackResult>((resolve, reject) => {
    const timeout = setTimeout(() => {
      server.close();
      reject(new Error("Timed out waiting for the Linear OAuth callback."));
    }, CALLBACK_TIMEOUT_MS);

    const server = createServer((request, response) => {
      const requestUrl = new URL(request.url ?? "/", redirectUrl.origin);
      if (requestUrl.pathname !== pathname) {
        response.writeHead(404).end("Not found");
        clearTimeout(timeout);
        server.close();
        reject(new Error(`Unexpected OAuth callback path: ${requestUrl.pathname}`));
        return;
      }

      const code = requestUrl.searchParams.get("code");
      const state = requestUrl.searchParams.get("state");
      if (!code || !state) {
        response.writeHead(400).end("Missing code or state query parameter.");
        clearTimeout(timeout);
        server.close();
        reject(new Error("Linear OAuth callback did not include both code and state query parameters."));
        return;
      }

      response.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Linear authentication complete. You can close this browser window.");
      clearTimeout(timeout);
      server.close();
      resolve({ code, state });
    });

    server.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });

    server.listen(port, redirectUrl.hostname, async () => {
      if (authUrl) {
        await open(authUrl);
      }
    });
  });
}

async function fetchViewer(accessToken: string): Promise<ViewerPayload> {
  const response = await fetch("https://api.linear.app/graphql", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: authorizationHeader(accessToken),
    },
    body: JSON.stringify({
      query: `
        query Viewer {
          viewer {
            id
            name
            email
            organization {
              id
              name
              urlKey
            }
          }
        }
      `,
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Unable to validate Linear viewer identity: ${response.status} ${text}`);
  }

  const data = (await response.json()) as { data?: ViewerPayload; errors?: Array<{ message: string }> };
  if (data.errors?.length) {
    throw new Error(`Linear viewer query failed: ${data.errors.map((error) => error.message).join("; ")}`);
  }

  if (!data.data) {
    throw new Error("Linear viewer query returned no data.");
  }

  return data.data;
}

/** Personal API keys use raw Authorization; OAuth tokens use Bearer. */
export function authorizationHeader(token: string): string {
  const value = token.trim();
  if (value.startsWith("lin_api_")) {
    return value;
  }

  return `Bearer ${value}`;
}

function validateWorkspace(viewer: ViewerPayload, workspace: WorkspaceProfile): void {
  const organization = viewer.viewer.organization;

  if (workspace.expectedOrganizationName && workspace.expectedOrganizationName !== organization.name) {
    throw new Error(
      `Authenticated workspace mismatch for ${workspace.alias}. Expected organization "${workspace.expectedOrganizationName}" but received "${organization.name}".`,
    );
  }

  if (workspace.expectedOrganizationUrlKey && workspace.expectedOrganizationUrlKey !== organization.urlKey) {
    throw new Error(
      `Authenticated workspace mismatch for ${workspace.alias}. Expected urlKey "${workspace.expectedOrganizationUrlKey}" but received "${organization.urlKey ?? "unknown"}".`,
    );
  }
}
