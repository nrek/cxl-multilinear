import test from "node:test";
import assert from "node:assert/strict";

import { appConfigSchema, defaultScopes, normalizeWorkspaceProfile } from "../config/schema.js";
import { getWorkspaceByAlias, resolveOAuthForWorkspace } from "../config/workspaces.js";

test("appConfigSchema applies default oauth values", () => {
  const parsed = appConfigSchema.parse({});

  assert.equal(parsed.oauth.redirectUri, "http://127.0.0.1:45891/oauth/callback");
  assert.deepEqual(parsed.oauth.scopes, [...defaultScopes]);
  assert.deepEqual(parsed.workspaces, []);
});

test("normalizeWorkspaceProfile inherits default scopes when missing", () => {
  const normalized = normalizeWorkspaceProfile(
    {
      alias: "linear-example",
      expectedOrganizationUrlKey: "example",
    },
    {
      redirectUri: "http://127.0.0.1:45891/oauth/callback",
      scopes: [...defaultScopes],
    },
  );

  assert.deepEqual(normalized.scopes, [...defaultScopes]);
});

test("appConfigSchema allows workspace validation by url key only", () => {
  const parsed = appConfigSchema.parse({
    workspaces: [
      {
        alias: "linear-example",
        expectedOrganizationUrlKey: "example",
      },
    ],
  });

  assert.equal(parsed.workspaces[0]?.expectedOrganizationName, undefined);
  assert.equal(parsed.workspaces[0]?.expectedOrganizationUrlKey, "example");
});

test("resolveOAuthForWorkspace prefers workspace credentials over shared defaults", () => {
  const resolved = resolveOAuthForWorkspace(
    {
      alias: "linear-example",
      clientId: "workspace-client-id",
      clientSecret: "workspace-client-secret",
      scopes: ["read"],
    },
    {
      clientId: "shared-client-id",
      clientSecret: "shared-client-secret",
      redirectUri: "http://127.0.0.1:45891/oauth/callback",
      scopes: [...defaultScopes],
    },
  );

  assert.equal(resolved.clientId, "workspace-client-id");
  assert.equal(resolved.clientSecret, "workspace-client-secret");
  assert.deepEqual(resolved.scopes, ["read"]);
});

test("resolveOAuthForWorkspace falls back to shared oauth defaults", () => {
  const resolved = resolveOAuthForWorkspace(
    {
      alias: "linear-example",
    },
    {
      clientId: "shared-client-id",
      clientSecret: "shared-client-secret",
      redirectUri: "http://127.0.0.1:45891/oauth/callback",
      scopes: [...defaultScopes],
    },
  );

  assert.equal(resolved.clientId, "shared-client-id");
  assert.equal(resolved.clientSecret, "shared-client-secret");
  assert.deepEqual(resolved.scopes, [...defaultScopes]);
});

test("getWorkspaceByAlias accepts a workspace slug as shorthand", () => {
  const workspace = getWorkspaceByAlias(
    [
      {
        alias: "linear-workspace-one",
        expectedOrganizationUrlKey: "workspace-one",
      },
    ],
    "workspace-one",
  );

  assert.equal(workspace.alias, "linear-workspace-one");
});
