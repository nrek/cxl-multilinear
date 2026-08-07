import { authorizeWorkspaceWithApiKey, authorizationHeader, ensureFreshAccessToken } from "../auth/oauth.js";
import type { TokenStore, WorkspaceSession } from "../auth/token-store.js";
import type { OAuthConfig, WorkspaceProfile } from "../config/schema.js";

type PageInfo = {
  hasNextPage: boolean;
  endCursor?: string | null;
};

type GraphQLResponse<T> = {
  data?: T;
  errors?: Array<{ message: string }>;
};

type Connection<T> = {
  nodes: T[];
  pageInfo: PageInfo;
};

type Viewer = {
  id: string;
  name: string;
  displayName?: string;
  email?: string;
  avatarUrl?: string;
  active?: boolean;
  admin?: boolean;
  createdAt?: string;
  updatedAt?: string;
  organization: {
    id: string;
    name: string;
    urlKey?: string;
  };
};

type Team = {
  id: string;
  name: string;
  key?: string;
  icon?: string;
  createdAt?: string;
  updatedAt?: string;
};

type User = {
  id: string;
  name: string;
  displayName?: string;
  email?: string;
  avatarUrl?: string;
  active?: boolean;
  admin?: boolean;
  createdAt?: string;
  updatedAt?: string;
  teams?: Connection<Team>;
};

type Project = {
  id: string;
  name: string;
  slug?: string;
  icon?: string;
  color?: string;
  description?: string;
  url?: string;
  startDate?: string;
  targetDate?: string;
  createdAt?: string;
  updatedAt?: string;
  state?: { id: string; name: string; type?: string };
  lead?: Pick<User, "id" | "name" | "email">;
  teams?: Connection<Team>;
  members?: Connection<Pick<User, "id" | "name" | "email">>;
};

type IssueSummary = {
  id: string;
  identifier: string;
  title: string;
  description?: string;
  priority?: number;
  url?: string;
  branchName?: string;
  createdAt?: string;
  updatedAt?: string;
  completedAt?: string;
  dueDate?: string;
  state?: { id: string; name: string; type?: string };
  team?: Team;
  project?: Pick<Project, "id" | "name" | "slug">;
  assignee?: Pick<User, "id" | "name" | "email">;
  creator?: Pick<User, "id" | "name" | "email">;
  cycle?: { id: string; name?: string; number?: number };
  parent?: { id: string; identifier: string; title: string };
  labels?: Connection<{ id: string; name: string }>;
  delegate?: { id: string; name: string };
};

type IssueDetails = IssueSummary & {
  attachments?: Connection<{
    id: string;
    title?: string;
    url?: string;
    subtitle?: string;
    sourceType?: string;
    createdAt?: string;
    updatedAt?: string;
  }>;
  relations?: Connection<{
    id: string;
    type?: string;
    relatedIssue?: { id: string; identifier: string; title: string };
  }>;
};

type Comment = {
  id: string;
  body: string;
  createdAt?: string;
  updatedAt?: string;
  parent?: { id: string } | null;
  user?: Pick<User, "id" | "name" | "displayName" | "email"> | null;
};

type WorkflowState = {
  id: string;
  name: string;
  type?: string;
};

type IssueLabel = {
  id: string;
  name: string;
};

type IssueMutationResult = {
  id: string;
  identifier: string;
  title: string;
  description?: string;
  priority?: number;
  url?: string;
  branchName?: string;
  dueDate?: string;
  estimate?: number;
  state?: WorkflowState;
  team?: Team;
  project?: Pick<Project, "id" | "name" | "slug">;
  assignee?: Pick<User, "id" | "name" | "email">;
  cycle?: { id: string; name?: string; number?: number };
  parent?: { id: string; identifier: string; title: string };
  labels?: Connection<IssueLabel>;
};

const issueMutationFields = `
  id
  identifier
  title
  description
  priority
  url
  branchName
  dueDate
  estimate
  state {
    id
    name
    type
  }
  team {
    id
    name
    key
  }
  project {
    id
    name
    slug: slugId
  }
  assignee {
    id
    name
    email
  }
  cycle {
    id
    name
    number
  }
  parent {
    id
    identifier
    title
  }
  labels(first: 20) {
    nodes {
      id
      name
    }
  }
`;

export class LinearWorkspaceClient {
  private viewerCache?: Viewer;

  constructor(
    private readonly workspace: WorkspaceProfile,
    private readonly oauth: OAuthConfig,
    private readonly tokenStore: TokenStore,
  ) {}

  async getViewer(): Promise<Viewer> {
    if (this.viewerCache) {
      return this.viewerCache;
    }

    const data = await this.request<{ viewer: Viewer }>(`
      query Viewer {
        viewer {
          id
          name
          displayName
          email
          avatarUrl
          active
          admin
          createdAt
          updatedAt
          organization {
            id
            name
            urlKey
          }
        }
      }
    `);

    this.viewerCache = data.viewer;
    return data.viewer;
  }

  async getUser(query: string): Promise<unknown> {
    if (query === "me") {
      return this.getViewer();
    }

    const users = (await this.listUsers({ query, limit: 25 })) as { users: User[] };
    const exact = users.users.find((user) => matchesUserRef(user, query));
    if (!exact) {
      throw new Error(`No user matched "${query}".`);
    }

    return exact;
  }

  async listTeams(args: Record<string, unknown>): Promise<unknown> {
    const first = clampLimit(args.limit);
    const data = await this.request<{ teams: Connection<Team> }>(
      `
        query Teams($after: String, $first: Int, $includeArchived: Boolean, $orderBy: PaginationOrderBy) {
          teams(after: $after, first: $first, includeArchived: $includeArchived, orderBy: $orderBy) {
            nodes {
              id
              name
              key
              icon
              createdAt
              updatedAt
            }
            pageInfo {
              hasNextPage
              endCursor
            }
          }
        }
      `,
      {
        after: stringOrUndefined(args.cursor),
        first,
        includeArchived: booleanOrDefault(args.includeArchived, false),
        orderBy: normalizeOrderBy(args.orderBy),
      },
    );

    const filtered = data.teams.nodes
      .filter((team) => !args.query || [team.name, team.key, team.id].some((value) => containsIgnoreCase(value, String(args.query))))
      .filter((team) => !args.updatedAt || dateIsOnOrAfter(team.updatedAt, String(args.updatedAt)))
      .filter((team) => !args.createdAt || dateIsOnOrAfter(team.createdAt, String(args.createdAt)))
      .slice(0, first);

    return paginate("teams", filtered, data.teams.pageInfo, Boolean(args.query || args.updatedAt || args.createdAt));
  }

  async listUsers(args: Record<string, unknown>): Promise<unknown> {
    const first = clampLimit(args.limit);
    const data = await this.request<{ users: Connection<User> }>(
      `
        query Users($after: String, $first: Int, $includeArchived: Boolean, $includeDisabled: Boolean, $orderBy: PaginationOrderBy) {
          users(after: $after, first: $first, includeArchived: $includeArchived, includeDisabled: $includeDisabled, orderBy: $orderBy) {
            nodes {
              id
              name
              displayName
              email
              avatarUrl
              active
              admin
              createdAt
              updatedAt
              teams(first: 25) {
                nodes {
                  id
                  name
                  key
                }
              }
            }
            pageInfo {
              hasNextPage
              endCursor
            }
          }
        }
      `,
      {
        after: stringOrUndefined(args.cursor),
        first,
        includeArchived: false,
        includeDisabled: true,
        orderBy: normalizeOrderBy(args.orderBy),
      },
    );

    const teamRef = stringOrUndefined(args.team);
    const filtered = data.users.nodes
      .filter((user) => !args.query || [user.name, user.displayName, user.email, user.id].some((value) => containsIgnoreCase(value, String(args.query))))
      .filter((user) => !teamRef || user.teams?.nodes.some((team) => matchesTeamRef(team, teamRef)))
      .slice(0, first);

    return paginate("users", filtered, data.users.pageInfo, Boolean(args.query || args.team));
  }

  async listProjects(args: Record<string, unknown>): Promise<unknown> {
    const first = clampLimit(args.limit);
    const data = await this.request<{ projects: Connection<Project> }>(
      `
        query Projects($after: String, $first: Int, $includeArchived: Boolean, $orderBy: PaginationOrderBy) {
          projects(after: $after, first: $first, includeArchived: $includeArchived, orderBy: $orderBy) {
            nodes {
              id
              name
              slug: slugId
              icon
              color
              description
              url
              startDate
              targetDate
              createdAt
              updatedAt
              state {
                id
                name
                type
              }
              lead {
                id
                name
                email
              }
              teams(first: 10) {
                nodes {
                  id
                  name
                  key
                }
              }
              members(first: 25) {
                nodes {
                  id
                  name
                  email
                }
              }
            }
            pageInfo {
              hasNextPage
              endCursor
            }
          }
        }
      `,
      {
        after: stringOrUndefined(args.cursor),
        first,
        includeArchived: booleanOrDefault(args.includeArchived, false),
        orderBy: normalizeOrderBy(args.orderBy),
      },
    );

    const filtered = data.projects.nodes
      .filter((project) => !args.query || [project.name, project.slug, project.description, project.id].some((value) => containsIgnoreCase(value, String(args.query))))
      .filter((project) => !args.team || project.teams?.nodes.some((team) => matchesTeamRef(team, String(args.team))))
      .filter((project) => !args.member || project.members?.nodes.some((member) => matchesUserRef(member, String(args.member))))
      .filter((project) => !args.state || [project.state?.name, project.state?.type, project.state?.id].some((value) => matchesExact(value, String(args.state))))
      .filter((project) => !args.updatedAt || dateIsOnOrAfter(project.updatedAt, String(args.updatedAt)))
      .filter((project) => !args.createdAt || dateIsOnOrAfter(project.createdAt, String(args.createdAt)))
      .slice(0, first);

    return paginate(
      "projects",
      filtered,
      data.projects.pageInfo,
      Boolean(args.query || args.team || args.member || args.state || args.createdAt || args.updatedAt || args.label || args.initiative),
    );
  }

  async listIssues(args: Record<string, unknown>): Promise<unknown> {
    const first = clampLimit(args.limit);
    const prefetch = Math.min(Math.max(first * 5, 100), 250);
    const viewer = await this.getViewer();
    const data = await this.request<{ issues: Connection<IssueSummary> }>(
      `
        query Issues($after: String, $first: Int, $includeArchived: Boolean, $orderBy: PaginationOrderBy) {
          issues(after: $after, first: $first, includeArchived: $includeArchived, orderBy: $orderBy) {
            nodes {
              id
              identifier
              title
              description
              priority
              url
              branchName
              createdAt
              updatedAt
              completedAt
              dueDate
              state {
                id
                name
                type
              }
              team {
                id
                name
                key
              }
              project {
                id
                name
                slug: slugId
              }
              assignee {
                id
                name
                email
              }
              creator {
                id
                name
                email
              }
              cycle {
                id
                name
                number
              }
              parent {
                id
                identifier
                title
              }
              labels(first: 20) {
                nodes {
                  id
                  name
                }
              }
              delegate {
                id
                name
              }
            }
            pageInfo {
              hasNextPage
              endCursor
            }
          }
        }
      `,
      {
        after: stringOrUndefined(args.cursor),
        first: prefetch,
        includeArchived: booleanOrDefault(args.includeArchived, true),
        orderBy: normalizeOrderBy(args.orderBy),
      },
    );

    const assigneeRef = stringOrUndefined(args.assignee);
    const normalizedAssignee = assigneeRef === "me" ? viewer.id : assigneeRef;

    const filtered = data.issues.nodes
      .filter((issue) => !args.query || [issue.title, issue.description].some((value) => containsIgnoreCase(value, String(args.query))))
      .filter((issue) => !args.project || [issue.project?.id, issue.project?.name, issue.project?.slug].some((value) => matchesExact(value, String(args.project))))
      .filter((issue) => !args.team || matchesTeamRef(issue.team, String(args.team)))
      .filter((issue) => !normalizedAssignee || matchesUserRef(issue.assignee, normalizedAssignee))
      .filter((issue) => !args.state || [issue.state?.id, issue.state?.name, issue.state?.type].some((value) => matchesExact(value, String(args.state))))
      .filter((issue) => !args.parentId || [issue.parent?.id, issue.parent?.identifier].some((value) => matchesExact(value, String(args.parentId))))
      .filter((issue) => !args.priority || issue.priority === Number(args.priority))
      .filter((issue) => !args.label || issue.labels?.nodes.some((label) => matchesExact(label.id, String(args.label)) || matchesExact(label.name, String(args.label))))
      .filter((issue) => !args.delegate || [issue.delegate?.id, issue.delegate?.name].some((value) => matchesExact(value, String(args.delegate))))
      .filter((issue) => !args.cycle || [issue.cycle?.id, issue.cycle?.name, issue.cycle?.number?.toString()].some((value) => matchesExact(value, String(args.cycle))))
      .filter((issue) => !args.updatedAt || dateIsOnOrAfter(issue.updatedAt, String(args.updatedAt)))
      .filter((issue) => !args.createdAt || dateIsOnOrAfter(issue.createdAt, String(args.createdAt)))
      .slice(0, first)
      .map((issue) => ({
        ...issue,
        gitBranchName: issue.branchName,
      }));

    return paginate(
      "issues",
      filtered,
      data.issues.pageInfo,
      Boolean(
        args.query ||
          args.project ||
          args.team ||
          args.assignee !== undefined ||
          args.state ||
          args.parentId ||
          args.priority !== undefined ||
          args.label ||
          args.delegate ||
          args.cycle ||
          args.updatedAt ||
          args.createdAt,
      ),
    );
  }

  async getIssue(args: Record<string, unknown>): Promise<unknown> {
    const id = stringOrUndefined(args.id);
    if (!id) {
      throw new Error("get_issue requires an id.");
    }

    const data = await this.request<{ issue: IssueDetails | null }>(
      `
        query Issue($id: String!, $includeRelations: Boolean!) {
          issue(id: $id) {
            id
            identifier
            title
            description
            priority
            url
            branchName
            createdAt
            updatedAt
            completedAt
            dueDate
            state {
              id
              name
              type
            }
            team {
              id
              name
              key
            }
            project {
              id
              name
              slug: slugId
            }
            assignee {
              id
              name
              email
            }
            creator {
              id
              name
              email
            }
            cycle {
              id
              name
              number
            }
            parent {
              id
              identifier
              title
            }
            labels(first: 20) {
              nodes {
                id
                name
              }
            }
            delegate {
              id
              name
            }
            attachments(first: 50) {
              nodes {
                id
                title
                url
                subtitle
                sourceType
                createdAt
                updatedAt
              }
            }
            relations(first: 50) @include(if: $includeRelations) {
              nodes {
                id
                type
                relatedIssue {
                  id
                  identifier
                  title
                }
              }
            }
          }
        }
      `,
      {
        id,
        includeRelations: booleanOrDefault(args.includeRelations, false),
      },
    );

    if (!data.issue) {
      throw new Error(`Issue "${id}" was not found.`);
    }

    return {
      ...data.issue,
      gitBranchName: data.issue.branchName,
      customerNeeds: booleanOrDefault(args.includeCustomerNeeds, false)
        ? { supported: false, reason: "Customer needs are not implemented in the initial open-source surface yet." }
        : undefined,
    };
  }

  async listComments(args: Record<string, unknown>): Promise<unknown> {
    const issueId = stringOrUndefined(args.issueId);
    if (!issueId) {
      throw new Error("list_comments requires issueId.");
    }

    const first = clampLimit(args.limit);
    const data = await this.request<{ issue: { comments: Connection<Comment> } | null }>(
      `
        query IssueComments($id: String!, $after: String, $first: Int, $orderBy: PaginationOrderBy) {
          issue(id: $id) {
            comments(after: $after, first: $first, orderBy: $orderBy) {
              nodes {
                id
                body
                createdAt
                updatedAt
                parent {
                  id
                }
                user {
                  id
                  name
                  displayName
                  email
                }
              }
              pageInfo {
                hasNextPage
                endCursor
              }
            }
          }
        }
      `,
      {
        id: issueId,
        after: stringOrUndefined(args.cursor),
        first,
        orderBy: normalizeOrderBy(args.orderBy),
      },
    );

    if (!data.issue) {
      throw new Error(`Issue "${issueId}" was not found.`);
    }

    return paginate("comments", data.issue.comments.nodes, data.issue.comments.pageInfo);
  }

  async saveComment(args: Record<string, unknown>): Promise<unknown> {
    const body = stringOrUndefined(args.body);
    if (!body) {
      throw new Error("save_comment requires body.");
    }

    const id = stringOrUndefined(args.id);
    if (id) {
      return this.request<{ commentUpdate: { success: boolean; comment: Comment } }>(
        `
          mutation UpdateComment($id: String!, $input: CommentUpdateInput!) {
            commentUpdate(id: $id, input: $input) {
              success
              comment {
                id
                body
                createdAt
                updatedAt
              }
            }
          }
        `,
        {
          id,
          input: { body },
        },
      );
    }

    const issueId = stringOrUndefined(args.issueId);
    if (!issueId) {
      throw new Error("save_comment requires issueId when creating a new comment.");
    }

    return this.request<{ commentCreate: { success: boolean; comment: Comment } }>(
      `
        mutation CreateComment($input: CommentCreateInput!) {
          commentCreate(input: $input) {
            success
            comment {
              id
              body
              createdAt
              updatedAt
            }
          }
        }
      `,
      {
        input: {
          issueId,
          parentId: stringOrUndefined(args.parentId),
          body,
        },
      },
    );
  }

  async deleteComment(args: Record<string, unknown>): Promise<unknown> {
    const id = stringOrUndefined(args.id);
    if (!id) {
      throw new Error("delete_comment requires id.");
    }

    return this.request<{ commentDelete: { success: boolean } }>(
      `
        mutation DeleteComment($id: String!) {
          commentDelete(id: $id) {
            success
          }
        }
      `,
      { id },
    );
  }

  async listIssueStatuses(args: Record<string, unknown>): Promise<unknown> {
    const teamRef = stringOrUndefined(args.team);
    if (!teamRef) {
      throw new Error("list_issue_statuses requires team.");
    }

    const teamId = await this.resolveTeamId(teamRef);
    const data = await this.request<{ team: { id: string; name: string; key?: string; states: Connection<WorkflowState> } | null }>(
      `
        query TeamIssueStatuses($id: String!) {
          team(id: $id) {
            id
            name
            key
            states {
              nodes {
                id
                name
                type
              }
            }
          }
        }
      `,
      { id: teamId },
    );

    if (!data.team) {
      throw new Error(`Team "${teamRef}" was not found.`);
    }

    return {
      team: {
        id: data.team.id,
        name: data.team.name,
        key: data.team.key,
      },
      statuses: data.team.states.nodes,
    };
  }

  async saveIssue(args: Record<string, unknown>): Promise<unknown> {
    const id = stringOrUndefined(args.id);
    if (id) {
      const input = await this.buildIssueUpdateInput(id, args);
      const data = await this.request<{ issueUpdate: { success: boolean; issue: IssueMutationResult } }>(
        `
          mutation UpdateIssue($id: String!, $input: IssueUpdateInput!) {
            issueUpdate(id: $id, input: $input) {
              success
              issue {
                ${issueMutationFields}
              }
            }
          }
        `,
        { id, input },
      );

      return {
        ...data.issueUpdate,
        issue: this.formatIssueMutationResult(data.issueUpdate.issue),
      };
    }

    const title = stringOrUndefined(args.title);
    const teamRef = stringOrUndefined(args.team);
    if (!title) {
      throw new Error("save_issue requires title when creating a new issue.");
    }
    if (!teamRef) {
      throw new Error("save_issue requires team when creating a new issue.");
    }

    const input = await this.buildIssueCreateInput(args, teamRef);
    const data = await this.request<{ issueCreate: { success: boolean; issue: IssueMutationResult } }>(
      `
        mutation CreateIssue($input: IssueCreateInput!) {
          issueCreate(input: $input) {
            success
            issue {
              ${issueMutationFields}
            }
          }
        }
      `,
      { input },
    );

    return {
      ...data.issueCreate,
      issue: this.formatIssueMutationResult(data.issueCreate.issue),
    };
  }

  private formatIssueMutationResult(issue: IssueMutationResult): Record<string, unknown> {
    return {
      ...issue,
      gitBranchName: issue.branchName,
    };
  }

  private async buildIssueCreateInput(args: Record<string, unknown>, teamRef: string): Promise<Record<string, unknown>> {
    const teamId = await this.resolveTeamId(teamRef);
    const input: Record<string, unknown> = {
      teamId,
      title: stringOrUndefined(args.title),
    };

    const description = stringOrUndefined(args.description);
    if (description) {
      input.description = description;
    }

    if (args.priority !== undefined && args.priority !== null) {
      input.priority = Number(args.priority);
    }

    if (args.estimate !== undefined && args.estimate !== null) {
      input.estimate = Number(args.estimate);
    }

    const dueDate = stringOrUndefined(args.dueDate);
    if (dueDate) {
      input.dueDate = dueDate;
    }

    if (args.state !== undefined && args.state !== null) {
      input.stateId = await this.resolveStateId(String(args.state), teamId);
    }

    if (args.assignee !== undefined) {
      input.assigneeId = args.assignee === null ? null : await this.resolveUserId(String(args.assignee));
    }

    if (args.project !== undefined && args.project !== null) {
      input.projectId = await this.resolveProjectId(String(args.project));
    }

    if (args.cycle !== undefined) {
      input.cycleId = args.cycle === null ? null : await this.resolveCycleId(String(args.cycle), teamId);
    }

    if (args.parentId !== undefined && args.parentId !== null) {
      input.parentId = await this.resolveIssueId(String(args.parentId));
    }

    if (Array.isArray(args.labels) && args.labels.length) {
      input.labelIds = await this.resolveLabelIds(args.labels.map(String));
    }

    return input;
  }

  private async buildIssueUpdateInput(issueRef: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const input: Record<string, unknown> = {};
    const issueTeamId = await this.getIssueTeamId(issueRef);

    const title = stringOrUndefined(args.title);
    if (title) {
      input.title = title;
    }

    const description = stringOrUndefined(args.description);
    if ("description" in args) {
      input.description = description ?? "";
    }

    if (args.priority !== undefined && args.priority !== null) {
      input.priority = Number(args.priority);
    }

    if (args.estimate !== undefined && args.estimate !== null) {
      input.estimate = Number(args.estimate);
    }

    if (args.dueDate !== undefined) {
      input.dueDate = args.dueDate === null ? null : stringOrUndefined(args.dueDate);
    }

    if (args.state !== undefined && args.state !== null) {
      input.stateId = await this.resolveStateId(String(args.state), issueTeamId);
    }

    if (args.assignee !== undefined) {
      input.assigneeId = args.assignee === null ? null : await this.resolveUserId(String(args.assignee));
    }

    if (args.project !== undefined) {
      input.projectId = args.project === null ? null : await this.resolveProjectId(String(args.project));
    }

    if (args.cycle !== undefined) {
      input.cycleId = args.cycle === null ? null : await this.resolveCycleId(String(args.cycle), issueTeamId);
    }

    if (args.parentId !== undefined) {
      input.parentId = args.parentId === null ? null : await this.resolveIssueId(String(args.parentId));
    }

    if (Array.isArray(args.labels)) {
      input.labelIds = args.labels.length ? await this.resolveLabelIds(args.labels.map(String)) : [];
    }

    return input;
  }

  private async resolveTeamId(ref: string): Promise<string> {
    const teams = await this.fetchTeams();
    const team = teams.find((candidate) => matchesTeamRef(candidate, ref));
    if (!team) {
      throw new Error(`No team matched "${ref}".`);
    }

    return team.id;
  }

  private async resolveUserId(ref: string): Promise<string> {
    if (ref === "me") {
      return (await this.getViewer()).id;
    }

    const user = (await this.getUser(ref)) as User;
    return user.id;
  }

  private async resolveProjectId(ref: string): Promise<string> {
    const data = await this.request<{ projects: Connection<Project> }>(
      `
        query ProjectsForResolve($first: Int!) {
          projects(first: $first) {
            nodes {
              id
              name
              slug: slugId
            }
          }
        }
      `,
      { first: 250 },
    );

    const project = data.projects.nodes.find(
      (candidate) =>
        matchesExact(candidate.id, ref) ||
        matchesExact(candidate.name, ref) ||
        matchesExact(candidate.slug, ref),
    );
    if (!project) {
      throw new Error(`No project matched "${ref}".`);
    }

    return project.id;
  }

  private async resolveStateId(ref: string, teamId: string): Promise<string> {
    const data = await this.request<{ team: { states: Connection<WorkflowState> } | null }>(
      `
        query TeamStatesForResolve($id: String!) {
          team(id: $id) {
            states {
              nodes {
                id
                name
                type
              }
            }
          }
        }
      `,
      { id: teamId },
    );

    const states = data.team?.states.nodes ?? [];
    const state = states.find(
      (candidate) =>
        matchesExact(candidate.id, ref) ||
        matchesExact(candidate.name, ref) ||
        matchesExact(candidate.type, ref),
    );
    if (!state) {
      throw new Error(`No workflow state matched "${ref}" for team ${teamId}.`);
    }

    return state.id;
  }

  private async resolveCycleId(ref: string, teamId: string): Promise<string> {
    const data = await this.request<{ cycles: Connection<{ id: string; name?: string; number?: number; team?: Team }> }>(
      `
        query CyclesForResolve($first: Int!) {
          cycles(first: $first) {
            nodes {
              id
              name
              number
              team {
                id
                key
              }
            }
          }
        }
      `,
      { first: 250 },
    );

    const cycle = data.cycles.nodes.find(
      (candidate) =>
        candidate.team?.id === teamId &&
        [candidate.id, candidate.name, candidate.number?.toString()].some((value) => matchesExact(value, ref)),
    );
    if (!cycle) {
      throw new Error(`No cycle matched "${ref}" for team ${teamId}.`);
    }

    return cycle.id;
  }

  private async resolveIssueId(ref: string): Promise<string> {
    const data = await this.request<{ issue: { id: string } | null }>(
      `
        query IssueIdForResolve($id: String!) {
          issue(id: $id) {
            id
          }
        }
      `,
      { id: ref },
    );

    if (!data.issue) {
      throw new Error(`Issue "${ref}" was not found.`);
    }

    return data.issue.id;
  }

  private async resolveLabelIds(refs: string[]): Promise<string[]> {
    const data = await this.request<{ issueLabels: Connection<IssueLabel> }>(
      `
        query IssueLabelsForResolve($first: Int!) {
          issueLabels(first: $first) {
            nodes {
              id
              name
            }
          }
        }
      `,
      { first: 250 },
    );

    return refs.map((ref) => {
      const label = data.issueLabels.nodes.find(
        (candidate) => matchesExact(candidate.id, ref) || matchesExact(candidate.name, ref),
      );
      if (!label) {
        throw new Error(`No label matched "${ref}".`);
      }

      return label.id;
    });
  }

  private async getIssueTeamId(issueRef: string): Promise<string> {
    const data = await this.request<{ issue: { team: { id: string } } | null }>(
      `
        query IssueTeamForResolve($id: String!) {
          issue(id: $id) {
            team {
              id
            }
          }
        }
      `,
      { id: issueRef },
    );

    if (!data.issue?.team?.id) {
      throw new Error(`Issue "${issueRef}" was not found or has no team.`);
    }

    return data.issue.team.id;
  }

  private async fetchTeams(): Promise<Team[]> {
    const data = await this.request<{ teams: Connection<Team> }>(
      `
        query TeamsForResolve($first: Int!) {
          teams(first: $first) {
            nodes {
              id
              name
              key
            }
          }
        }
      `,
      { first: 250 },
    );

    return data.teams.nodes;
  }

  private async request<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
    let session = await this.tokenStore.get(this.workspace.alias);
    if (!session) {
      if (this.workspace.apiKey?.trim()) {
        session = await authorizeWorkspaceWithApiKey(this.workspace, this.tokenStore);
      } else {
        throw new Error(`Workspace "${this.workspace.alias}" has not been authenticated yet. Run the auth command first.`);
      }
    }

    session = await ensureFreshAccessToken(session, this.oauth, this.tokenStore);
    const response = await fetch("https://api.linear.app/graphql", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: authorizationHeader(session.accessToken),
      },
      body: JSON.stringify({ query, variables }),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Linear GraphQL request failed: ${response.status} ${text}`);
    }

    const payload = (await response.json()) as GraphQLResponse<T>;
    if (payload.errors?.length) {
      throw new Error(payload.errors.map((error) => error.message).join("; "));
    }

    if (!payload.data) {
      throw new Error("Linear GraphQL request returned no data.");
    }

    return payload.data;
  }
}

function paginate<T>(key: string, items: T[], pageInfo: PageInfo, clientFiltered = false): Record<string, unknown> {
  return {
    [key]: items,
    hasNextPage: clientFiltered ? false : pageInfo.hasNextPage,
    cursor: clientFiltered ? null : (pageInfo.endCursor ?? null),
  };
}

function clampLimit(limit: unknown): number {
  const value = typeof limit === "number" ? limit : Number(limit ?? 50);
  if (!Number.isFinite(value)) {
    return 50;
  }

  return Math.min(Math.max(Math.trunc(value), 1), 250);
}

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length ? value.trim() : undefined;
}

function booleanOrDefault(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function normalizeOrderBy(value: unknown): "createdAt" | "updatedAt" {
  return value === "createdAt" ? "createdAt" : "updatedAt";
}

function containsIgnoreCase(value: string | undefined, query: string): boolean {
  return value?.toLowerCase().includes(query.toLowerCase()) ?? false;
}

function matchesExact(value: string | undefined, query: string): boolean {
  return value?.toLowerCase() === query.toLowerCase();
}

function matchesTeamRef(team: Team | undefined | null, ref: string): boolean {
  return Boolean(team && [team.id, team.name, team.key].some((value) => matchesExact(value, ref)));
}

function matchesUserRef(user: Pick<User, "id" | "name" | "displayName" | "email"> | undefined | null, ref: string): boolean {
  return Boolean(user && [user.id, user.name, user.displayName, user.email].some((value) => matchesExact(value, ref)));
}

function dateIsOnOrAfter(value: string | undefined, filterInput: string): boolean {
  if (!value) {
    return false;
  }

  const subject = new Date(value).getTime();
  const comparison = parseDateInput(filterInput)?.getTime();
  if (!comparison || Number.isNaN(subject)) {
    return true;
  }

  return subject >= comparison;
}

function parseDateInput(input: string): Date | null {
  if (input.startsWith("-P")) {
    const duration = /^-P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(input);
    if (!duration) {
      return null;
    }

    const [, days = "0", hours = "0", minutes = "0", seconds = "0"] = duration;
    const totalMs =
      Number(days) * 24 * 60 * 60 * 1000 +
      Number(hours) * 60 * 60 * 1000 +
      Number(minutes) * 60 * 1000 +
      Number(seconds) * 1000;
    return new Date(Date.now() - totalMs);
  }

  const parsed = new Date(input);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export type { WorkspaceSession };
