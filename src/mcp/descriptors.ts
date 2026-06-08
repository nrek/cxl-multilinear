import * as z from "zod";

export const toolDescriptors = {
  get_user: {
    description: "Retrieve details of a specific Linear user",
    inputSchema: {
      query: z.string().describe('User ID, name, email, or "me"'),
    },
  },
  list_users: {
    description: "Retrieve users in the Linear workspace",
    inputSchema: {
      limit: z.number().max(250).optional().default(50),
      cursor: z.string().optional(),
      orderBy: z.enum(["createdAt", "updatedAt"]).optional().default("updatedAt"),
      query: z.string().optional(),
      team: z.string().optional(),
    },
  },
  list_teams: {
    description: "List teams in the user's Linear workspace",
    inputSchema: {
      limit: z.number().max(250).optional().default(50),
      cursor: z.string().optional(),
      orderBy: z.enum(["createdAt", "updatedAt"]).optional().default("updatedAt"),
      query: z.string().optional(),
      includeArchived: z.boolean().optional().default(false),
      createdAt: z.string().optional(),
      updatedAt: z.string().optional(),
    },
  },
  list_projects: {
    description: "List projects in the user's Linear workspace",
    inputSchema: {
      limit: z.number().max(250).optional().default(50),
      cursor: z.string().optional(),
      orderBy: z.enum(["createdAt", "updatedAt"]).optional().default("updatedAt"),
      query: z.string().optional(),
      state: z.string().optional(),
      initiative: z.string().optional(),
      team: z.string().optional(),
      member: z.string().optional(),
      label: z.string().optional(),
      createdAt: z.string().optional(),
      updatedAt: z.string().optional(),
      includeMilestones: z.boolean().optional().default(false),
      includeMembers: z.boolean().optional().default(false),
      includeArchived: z.boolean().optional().default(false),
    },
  },
  list_issues: {
    description: 'List issues in the user\'s Linear workspace. For my issues, use "me" as the assignee.',
    inputSchema: {
      limit: z.number().max(250).optional().default(50),
      cursor: z.string().optional(),
      orderBy: z.enum(["createdAt", "updatedAt"]).optional().default("updatedAt"),
      query: z.string().optional(),
      team: z.string().optional(),
      state: z.string().optional(),
      cycle: z.string().optional(),
      label: z.string().optional(),
      assignee: z.union([z.string(), z.null()]).optional(),
      delegate: z.string().optional(),
      project: z.string().optional(),
      priority: z.number().optional(),
      parentId: z.string().optional(),
      createdAt: z.string().optional(),
      updatedAt: z.string().optional(),
      includeArchived: z.boolean().optional().default(true),
    },
  },
  get_issue: {
    description: "Retrieve detailed information about an issue by ID, including attachments and git branch name",
    inputSchema: {
      id: z.string().describe("Issue ID or identifier"),
      includeRelations: z.boolean().optional().default(false),
      includeCustomerNeeds: z.boolean().optional().default(false),
    },
  },
  list_comments: {
    description: "List comments for a specific Linear issue",
    inputSchema: {
      issueId: z.string().describe("Issue ID or identifier"),
      limit: z.number().max(250).optional().default(50),
      cursor: z.string().optional(),
      orderBy: z.enum(["createdAt", "updatedAt"]).optional().default("updatedAt"),
    },
  },
  save_comment: {
    description: "Create or update a comment on a Linear issue",
    inputSchema: {
      id: z.string().optional(),
      issueId: z.string().optional(),
      parentId: z.string().optional(),
      body: z.string().describe("Markdown body"),
    },
  },
  delete_comment: {
    description: "Delete a Linear comment by ID",
    inputSchema: {
      id: z.string().describe("Comment ID"),
    },
  },
  list_issue_statuses: {
    description: "List available issue statuses in a Linear team",
    inputSchema: {
      team: z.string().describe("Team name or ID"),
    },
  },
  save_issue: {
    description:
      'Create or update a Linear issue. If `id` is provided, updates the existing issue; otherwise creates a new one. When creating, `title` and `team` are required. Use `assignee` (not assigneeId) — it accepts a user ID, name, email, or "me".',
    inputSchema: {
      id: z.string().optional().describe("Issue ID or identifier (e.g. DEV-123). Omit when creating."),
      title: z.string().optional().describe("Issue title (required when creating)"),
      description: z.string().optional().describe("Markdown description"),
      team: z.string().optional().describe("Team name or ID (required when creating)"),
      cycle: z.union([z.string(), z.null()]).optional(),
      milestone: z.string().optional(),
      priority: z.number().optional().describe("0=None, 1=Urgent, 2=High, 3=Medium, 4=Low"),
      project: z.string().optional(),
      state: z.string().optional().describe("State type, name, or ID"),
      assignee: z.union([z.string(), z.null()]).optional().describe('User ID, name, email, or "me". Null to remove'),
      delegate: z.union([z.string(), z.null()]).optional(),
      labels: z.array(z.string()).optional(),
      dueDate: z.string().optional(),
      parentId: z.union([z.string(), z.null()]).optional(),
      estimate: z.number().optional(),
    },
  },
} as const;
