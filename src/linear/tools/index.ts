import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { toolDescriptors } from "../../mcp/descriptors.js";
import type { LinearWorkspaceClient } from "../client.js";

export function registerLinearTools(server: McpServer, client: LinearWorkspaceClient): void {
  server.registerTool("get_user", toolDescriptors.get_user, async (args) => toToolResult(await client.getUser(args.query)));
  server.registerTool("list_users", toolDescriptors.list_users, async (args) => toToolResult(await client.listUsers(args)));
  server.registerTool("list_teams", toolDescriptors.list_teams, async (args) => toToolResult(await client.listTeams(args)));
  server.registerTool("list_projects", toolDescriptors.list_projects, async (args) => toToolResult(await client.listProjects(args)));
  server.registerTool("list_issues", toolDescriptors.list_issues, async (args) => toToolResult(await client.listIssues(args)));
  server.registerTool("get_issue", toolDescriptors.get_issue, async (args) => toToolResult(await client.getIssue(args)));
  server.registerTool("list_comments", toolDescriptors.list_comments, async (args) => toToolResult(await client.listComments(args)));
  server.registerTool("save_comment", toolDescriptors.save_comment, async (args) => toToolResult(await client.saveComment(args)));
  server.registerTool("delete_comment", toolDescriptors.delete_comment, async (args) => toToolResult(await client.deleteComment(args)));
  server.registerTool("list_issue_statuses", toolDescriptors.list_issue_statuses, async (args) =>
    toToolResult(await client.listIssueStatuses(args)),
  );
  server.registerTool("save_issue", toolDescriptors.save_issue, async (args) => toToolResult(await client.saveIssue(args)));
}

function toToolResult(payload: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}
