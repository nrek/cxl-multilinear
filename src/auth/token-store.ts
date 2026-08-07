import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { WorkspaceAuthMethod } from "../config/schema.js";

export type WorkspaceSession = {
  workspaceAlias: string;
  organizationId: string;
  organizationName: string;
  organizationUrlKey?: string;
  accessToken: string;
  /** Present for OAuth sessions; omitted for personal API key sessions. */
  refreshToken?: string;
  tokenType: string;
  scope: string;
  expiresAt: string;
  accountId: string;
  accountName: string;
  accountEmail?: string;
  authenticatedAt: string;
  /** Defaults to oauth when missing (legacy sessions). */
  authMethod?: WorkspaceAuthMethod;
};

type TokenStrategy = "auto" | "file" | "keytar";

const KEYTAR_SERVICE = "cxl-multilinear";
type KeytarModule = {
  getPassword(service: string, account: string): Promise<string | null>;
  setPassword(service: string, account: string, password: string): Promise<void>;
  deletePassword(service: string, account: string): Promise<boolean>;
  findCredentials(service: string): Promise<Array<{ account: string; password: string }>>;
};

export class TokenStore {
  private keytarModulePromise?: Promise<KeytarModule | null>;

  constructor(
    private readonly tokenPath: string,
    private readonly strategy: TokenStrategy = (process.env.CXL_MULTILINEAR_TOKEN_STRATEGY as TokenStrategy | undefined) ?? "auto",
  ) {}

  async get(alias: string): Promise<WorkspaceSession | null> {
    if (await this.shouldUseKeytar()) {
      const keytar = await this.getKeytar();
      const value = keytar ? await keytar.getPassword(KEYTAR_SERVICE, alias) : null;
      return value ? (JSON.parse(value) as WorkspaceSession) : null;
    }

    const store = await this.readFileStore();
    return store[alias] ?? null;
  }

  async set(session: WorkspaceSession): Promise<void> {
    if (await this.shouldUseKeytar()) {
      const keytar = await this.getKeytar();
      if (keytar) {
        await keytar.setPassword(KEYTAR_SERVICE, session.workspaceAlias, JSON.stringify(session));
        return;
      }
    }

    const store = await this.readFileStore();
    store[session.workspaceAlias] = session;
    await this.writeFileStore(store);
  }

  async delete(alias: string): Promise<void> {
    if (await this.shouldUseKeytar()) {
      const keytar = await this.getKeytar();
      if (keytar) {
        await keytar.deletePassword(KEYTAR_SERVICE, alias);
        return;
      }
    }

    const store = await this.readFileStore();
    delete store[alias];
    await this.writeFileStore(store);
  }

  async listAliases(): Promise<string[]> {
    if (await this.shouldUseKeytar()) {
      const keytar = await this.getKeytar();
      if (keytar) {
        const credentials = await keytar.findCredentials(KEYTAR_SERVICE);
        return credentials.map((entry) => entry.account).sort();
      }
    }

    return Object.keys(await this.readFileStore()).sort();
  }

  private async shouldUseKeytar(): Promise<boolean> {
    if (this.strategy === "file") {
      return false;
    }

    if (this.strategy === "keytar") {
      return Boolean(await this.getKeytar());
    }

    try {
      return Boolean(await this.getKeytar());
    } catch {
      return false;
    }
  }

  private async getKeytar(): Promise<KeytarModule | null> {
    if (!this.keytarModulePromise) {
      this.keytarModulePromise = import("keytar")
        .then((module) => module.default ?? module)
        .catch(() => null);
    }

    return this.keytarModulePromise;
  }

  private async readFileStore(): Promise<Record<string, WorkspaceSession>> {
    try {
      const data = await readFile(this.tokenPath, "utf8");
      return JSON.parse(data) as Record<string, WorkspaceSession>;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return {};
      }

      throw error;
    }
  }

  private async writeFileStore(store: Record<string, WorkspaceSession>): Promise<void> {
    await mkdir(path.dirname(this.tokenPath), { recursive: true });
    await writeFile(this.tokenPath, `${JSON.stringify(store, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  }
}
