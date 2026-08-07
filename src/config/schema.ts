import { z } from "zod";

export const defaultScopes = ["read", "write", "issues:create", "comments:create"] as const;

export const workspaceProfileSchema = z.object({
  alias: z
    .string()
    .min(1)
    .regex(/^[a-z0-9-]+$/, "Workspace aliases must be lowercase kebab-case."),
  displayName: z.string().min(1).optional(),
  clientId: z.string().min(1).optional(),
  clientSecret: z.string().min(1).optional(),
  /** Linear personal API key (`lin_api_…`). When set, OAuth client credentials are not required for this workspace. */
  apiKey: z.string().min(1).optional(),
  expectedOrganizationName: z.string().min(1).optional(),
  expectedOrganizationUrlKey: z.string().min(1).optional(),
  scopes: z.array(z.string().min(1)).min(1).optional(),
});

export const oauthConfigSchema = z.object({
  clientId: z.string().min(1).optional(),
  clientSecret: z.string().min(1).optional(),
  redirectUri: z.string().url().default("http://127.0.0.1:45891/oauth/callback"),
  scopes: z.array(z.string().min(1)).min(1).default([...defaultScopes]),
});

export const appConfigSchema = z.object({
  oauth: oauthConfigSchema.default(() => ({
    redirectUri: "http://127.0.0.1:45891/oauth/callback",
    scopes: [...defaultScopes],
  })),
  workspaces: z
    .array(workspaceProfileSchema)
    .default([])
    .refine((workspaces) => new Set(workspaces.map((workspace) => workspace.alias)).size === workspaces.length, {
      message: "Workspace aliases must be unique.",
    }),
});

export type WorkspaceProfile = z.infer<typeof workspaceProfileSchema>;
export type OAuthConfig = z.infer<typeof oauthConfigSchema>;
export type AppConfig = z.infer<typeof appConfigSchema>;
export type WorkspaceAuthMethod = "oauth" | "apiKey";

export function usesApiKeyAuth(workspace: WorkspaceProfile): boolean {
  return Boolean(workspace.apiKey?.trim());
}

export function normalizeWorkspaceProfile(workspace: WorkspaceProfile, oauth: OAuthConfig): WorkspaceProfile {
  return {
    ...workspace,
    scopes: workspace.scopes?.length ? workspace.scopes : oauth.scopes,
  };
}
