# Changelog

All notable changes to `cxl-multilinear` will be documented in this file.

## 0.1.2

- Optional personal API key auth per workspace (`apiKey` in config) as an alternative to OAuth client credentials
- `npm run auth` validates the key against Linear's viewer/organization and stores an `apiKey` session (no browser flow)
- MCP client auto-bootstraps an API-key session from config when no stored session exists yet
- Interactive `start-config` can choose OAuth or personal API key per workspace
- Authorization header: personal API keys (`lin_api_…`) are sent **without** the `Bearer` prefix (Linear rejects Bearer for API keys)

## 0.1.1

- Added write MCP tools for issue workflow parity with the hosted Linear plugin:
  - `save_issue`
  - `list_issue_statuses`
  - `delete_comment`

## 0.1.0

- Initial public project structure
- Multi-workspace Linear MCP wrapper for Cursor and similar MCP clients
- Config-driven workspace aliases and OAuth setup
- Cursor `mcp.json` generation helpers
- Core Linear tool support for users, teams, projects, issues, and comments
