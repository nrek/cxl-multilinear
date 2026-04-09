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
} as const;
