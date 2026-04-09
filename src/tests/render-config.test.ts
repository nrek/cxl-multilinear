import test from "node:test";
import assert from "node:assert/strict";

import { renderCursorMcpConfig } from "../mcp/render-config.js";

test("renderCursorMcpConfig builds one server entry per alias", () => {
  const result = renderCursorMcpConfig({
    aliases: ["linear-a", "linear-b"],
    configPath: "C:/Users/example/AppData/Roaming/cxl-multilinear/config.json",
    cliEntrypoint: "C:/tools/cxl-multilinear/dist/cli/index.js",
  });

  assert.deepEqual(Object.keys(result.mcpServers), ["linear-a", "linear-b"]);
  assert.equal(result.mcpServers["linear-a"]?.command, "node");
  assert.deepEqual(result.mcpServers["linear-a"]?.args, [
    "C:/tools/cxl-multilinear/dist/cli/index.js",
    "serve",
    "--workspace",
    "linear-a",
    "--config",
    "C:/Users/example/AppData/Roaming/cxl-multilinear/config.json",
  ]);
});
