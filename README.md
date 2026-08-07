# cxl-multilinear

`cxl-multilinear` is a multi-workspace Linear MCP wrapper for Cursor and other MCP clients.

It solves a simple problem: the standard Linear MCP experience works well when you only use one Linear workspace, but it becomes awkward when you need to switch between multiple organizations. This project lets you expose each Linear workspace as its own stable MCP server, so Cursor can talk to all of them without making you reconnect and re-authenticate every time you change orgs.

Created by Enrique Gutierrez (`nrek`)

## What Problem This Solves

If you work in more than one Linear workspace, you usually run into one or more of these problems:
- you can only stay connected to one workspace at a time
- switching workspaces means re-authenticating or reconfiguring your MCP client
- prompts become ambiguous because "Linear" is connected, but not clearly to the org you meant

`cxl-multilinear` fixes that by:
- keeping one OAuth session per configured workspace alias
- exposing one MCP server process per workspace alias
- generating stable Cursor `mcp.json` entries such as `linear-workspace-one` and `linear-workspace-two`

The result is explicit, predictable workspace targeting inside Cursor.

## Current Scope

Version `0.1.0` intentionally mirrors a focused subset of the Linear MCP surface that is useful for planning, triage, and issue workflow:
- `get_user`
- `list_users`
- `list_teams`
- `list_projects`
- `list_issues`
- `get_issue`
- `list_comments`
- `save_comment`
- `delete_comment`
- `list_issue_statuses`
- `save_issue`

The tool names stay close to the hosted Linear MCP plugin so existing workflows feel familiar.

Current limitation:
- when a list endpoint applies local post-fetch filtering, pagination is intentionally flattened to a single returned page for correctness in `0.1.0`

## Requirements

- Node `20+`
- For each workspace: either a Linear OAuth application **or** a Linear personal API key (`lin_api_…`)
- Cursor or another MCP client that can launch local stdio MCP servers

## Quick Start

1. Clone the repo and install dependencies:

```bash
npm install
npm run build
```

2. Create Linear credentials for each workspace you want to connect:
   - OAuth: one OAuth app per workspace (see below), **or**
   - Personal API key: create a key in [Linear API settings](https://linear.app/settings/api) while signed into that workspace

3. Run the interactive setup:

```bash
npm run start-config
```

4. Authenticate each configured workspace:

```bash
npm run auth -- --workspace linear-workspace-one
npm run auth -- --workspace linear-workspace-two
```

For personal API key workspaces, `auth` validates the key against Linear (no browser) and stores a session.
5. Generate the Cursor MCP snippet:

```bash
npm run print-mcp-config
```

6. Add that snippet to your Cursor `mcp.json`, then reload Cursor or reload MCP servers.

## Setup Flow

The setup is intentionally split into three parts:

1. Create OAuth apps and/or personal API keys in Linear
2. Save local workspace config
3. Authenticate each workspace and connect Cursor

This separation is important because `cxl-multilinear` should never create or store your secrets in the repo for you.

## Personal API Key Auth (optional)

Use a personal API key when you cannot create or access an OAuth app for a workspace (for example Blind Insight).

In `config.json`, set `apiKey` on that workspace and omit `clientId` / `clientSecret`:

```json
{
  "alias": "linear-blind-insight",
  "apiKey": "lin_api_…",
  "displayName": "Blind Insight",
  "expectedOrganizationUrlKey": "blind-insight"
}
```

Then run:

```bash
npm run auth -- --workspace blind-insight
```

Notes:
- The key acts as the GraphQL Bearer token (same header as OAuth access tokens)
- `auth` validates `viewer` + `expectedOrganizationUrlKey` / name before storing the session
- If MCP starts with `apiKey` in config but no stored session yet, the server bootstraps a session automatically
- Prefer OAuth for long-lived shared/team setups; API keys are tied to the user who created them
- Never commit real `apiKey` values

## Required Linear OAuth App Settings

Create a separate OAuth application for each Linear workspace you want to expose through MCP.

Create a new app here:
- [Linear API settings](https://linear.app/settings/api)
- [Create OAuth app](https://linear.app/settings/api/applications/new)
- [Linear OAuth docs](https://linear.app/developers/oauth-2-0-authentication)

Recommended app settings:
- `Application name`: `CXL Multi-MCP` or any name you prefer
- `Developer name`: your name or team name
- `Developer URL`: your website, GitHub profile, or project URL
- `Description`: `Multi-workspace Linear MCP wrapper for Cursor and other MCP clients.`
- `Callback URLs`: `http://127.0.0.1:45891/oauth/callback`
- `GitHub username`: optional
- `Public`: off while testing locally
- `Client credentials`: off
- `Webhooks`: off unless you add webhook-driven features later

Recommended scopes:
- `read`
- `write`
- `issues:create`
- `comments:create`

After creating each app:
- copy the generated `client_id`
- copy the generated `client_secret`
- keep both local and private

Why this is manual:
- `npm run auth` can launch the user authorization flow, but it cannot create your Linear OAuth apps for you
- the `client_id` and `client_secret` belong to the app owner
- hardcoding shared secrets in an open-source repo would be a security problem

## Installation And Configuration

### 1. Install dependencies

```bash
npm install
npm run build
```

### 2. Optional: review environment overrides

Normal setup does not require environment variables, but `.env.example` documents optional overrides.

If you want a local `.env` for advanced configuration:

```bash
cp .env.example .env
```

### 3. Run the interactive configurator

```bash
npm run start-config
```

The interactive setup asks for:
- how many Linear workspaces you want to add
- the Linear workspace slug for each org
- auth mode per workspace: OAuth app **or** personal API key
- for OAuth: `clientId` and `clientSecret`
- for API key: the `lin_api_…` personal API key
- an optional display name
- an optional stricter organization-name validation
- confirmation of the OAuth scopes when any OAuth workspace is present

Typical aliases look like:
- `linear-workspace-one`
- `linear-workspace-two`
- `linear-workspace-three`

If you prefer to scaffold configuration non-interactively, you can also run:

```bash
npm run init-config
```

See [`examples/config.example.json`](examples/config.example.json) for the expected config shape.

### 4. Authenticate each workspace

Once config exists, authenticate each workspace alias you want to use:

```bash
npm run auth -- --workspace linear-workspace-one
npm run auth -- --workspace linear-workspace-two
npm run auth -- --workspace linear-workspace-three
```

This opens the Linear OAuth flow in your browser (OAuth workspaces) or validates a personal API key (API key workspaces), then stores a session for that workspace alias.

### 5. Confirm status

```bash
npm run status
```

This prints whether each configured workspace has an authenticated session.

## How To Generate The Cursor `mcp.json` Snippet

To generate the exact Cursor MCP config for your local machine:

```bash
npm run print-mcp-config
```

That command prints a JSON snippet you can merge into your Cursor `mcp.json`.

There is also a starter example at [`examples/mcp.json`](examples/mcp.json), but in practice you should prefer the generated output because it uses your real local paths.

After updating `mcp.json`, reload Cursor or reload MCP servers so the new entries are picked up.

## Where Runtime Config Is Stored

The live runtime config is stored outside the repo by default.

Default config locations:
- Windows: `%APPDATA%\cxl-multilinear\config.json`
- Linux and macOS-style environments: `$XDG_CONFIG_HOME/cxl-multilinear/config.json`
- Fallback when `XDG_CONFIG_HOME` is not set: `~/.config/cxl-multilinear/config.json`

This file contains:
- shared OAuth settings such as redirect URI and default scopes
- the configured workspace list
- each workspace alias
- each workspace's `clientId` / `clientSecret` (OAuth) and/or `apiKey` (personal API key)

It is intentionally not stored in the repo.

## Where Tokens Are Stored

By default, the wrapper prefers the OS keychain through `keytar`.

If `keytar` is unavailable, it falls back to a local token file in the same app config directory.

Default file-based token location:
- Windows: `%APPDATA%\cxl-multilinear\tokens.json`
- Linux and macOS-style environments: `$XDG_CONFIG_HOME/cxl-multilinear/tokens.json`
- Fallback when `XDG_CONFIG_HOME` is not set: `~/.config/cxl-multilinear/tokens.json`

To force file-based token storage instead of OS keychain integration:

```bash
set CXL_MULTILINEAR_TOKEN_STRATEGY=file
```

On PowerShell:

```powershell
$env:CXL_MULTILINEAR_TOKEN_STRATEGY = "file"
```

Because `keytar` is an optional native dependency, some environments may skip it during install. That is expected.

## How To Reset Auth

If you want to fully reset local auth, remove the runtime config and token storage, then re-run setup.

On Windows PowerShell:

```powershell
Remove-Item "$env:APPDATA\cxl-multilinear\config.json" -ErrorAction SilentlyContinue
Remove-Item "$env:APPDATA\cxl-multilinear\tokens.json" -ErrorAction SilentlyContinue
```

Then run:

```bash
npm run start-config
npm run auth -- --workspace linear-workspace-one
```

Important:
- if tokens are stored in the OS keychain, deleting `tokens.json` may not be enough
- in that case you may also need to remove the saved keychain entry for `cxl-multilinear`
- after resetting, re-run `npm run print-mcp-config` and reload Cursor if needed

If you only changed source code and just want Cursor to pick up the latest server build, you usually do not need a full auth reset. Often this is enough:

```bash
npm run build
```

Then reload Cursor or reload MCP servers.

## Configuration Model

The runtime config has two top-level sections:
- `oauth`: shared OAuth settings such as redirect URI and default scopes
- `workspaces`: the configured workspace profiles

Each workspace profile includes:
- `alias`: the MCP server name Cursor will use, usually `linear-<workspace-slug>`
- `clientId`: the OAuth client ID for that Linear workspace (OAuth mode)
- `clientSecret`: the OAuth client secret for that Linear workspace (OAuth mode)
- `apiKey`: optional Linear personal API key (`lin_api_…`); when set, OAuth client credentials are not required for that workspace
- `displayName`: optional friendly label
- `expectedOrganizationName`: optional stricter validation against Linear's human-readable org name
- `expectedOrganizationUrlKey`: the Linear workspace slug, typically the main validation target
- `scopes`: optional per-workspace OAuth scopes

See [`examples/config.example.json`](examples/config.example.json) for a concrete example.

## Local Commands

```bash
npm run build
npm run start-config
npm run init-config
npm run auth -- --workspace linear-workspace-one
npm run status
npm run print-mcp-config
npm run write-example-mcp
npm run test
```

To launch a single MCP server manually:

```bash
npm run serve -- --workspace linear-workspace-one
```

## Security Notes

This project is designed so your live secrets and tokens stay local.

Rules to follow:
- never commit `.env`
- never commit your live `config.json`
- never commit `tokens.json`
- never paste real `clientSecret` or `apiKey` values into examples, docs, issues, or screenshots
- review generated `mcp.json` entries before adding them to Cursor
- use localhost callback URLs unless you intentionally build a remote auth flow

Safe-to-commit files in this repo include:
- `.env.example`
- `examples/config.example.json`
- `examples/mcp.json`

Your real secrets never belong in the repo.

## Development Notes

The current implementation uses:
- TypeScript
- `@modelcontextprotocol/sdk`
- direct Linear GraphQL plus OAuth integration
- config-driven per-workspace stdio server processes

The `serve` command starts one workspace-bound MCP server at a time. Cursor then treats each workspace alias as a separate server entry.

## Roadmap

Likely next improvements:
- broader Linear tool coverage
- helper command to patch Cursor `mcp.json` automatically
- richer pagination and filter parity with the hosted Linear MCP plugin
- packaged install flow for npm users
