#!/usr/bin/env bun
/**
 * Node-runtime smoke: run the bundled CLI and MCP server with `node` (no Bun).
 * Used by CI (`node:check`) and release gates; also runnable locally:
 *   bun run node:check
 */

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = resolve(import.meta.dirname, "..");
const cli = join(root, "dist", "grace.mjs");
const mcp = join(root, "dist", "grace-mcp.mjs");
const demo = join(root, "examples", "demo-store");

if (!existsSync(cli) || !existsSync(mcp)) {
  console.error("dist bundles are missing; run `bun run build:node` first");
  process.exit(1);
}

function runNode(args: string[], env: NodeJS.ProcessEnv = process.env): string {
  const result = spawnSync("node", args, { cwd: root, encoding: "utf-8", env });
  if (result.status !== 0) {
    console.error(`node ${args.join(" ")} failed (exit ${result.status ?? "signal"})`);
    if (result.stderr) console.error(result.stderr);
    if (result.stdout) console.error(result.stdout);
    process.exit(result.status ?? 1);
  }
  return result.stdout;
}

const version = runNode([cli, "--version"]).trim();
if (!/^\d+\.\d+\.\d+$/u.test(version)) {
  console.error(`unexpected Node CLI version output: ${JSON.stringify(version)}`);
  process.exit(1);
}
const statusRaw = runNode([cli, "status", "--path", demo, "--format", "json"]);
const status = JSON.parse(statusRaw) as { ok?: boolean; data?: { modules?: { total?: number } } };
if (status.ok !== true || typeof status.data?.modules?.total !== "number") {
  console.error("node CLI status JSON did not contain the expected envelope");
  process.exit(1);
}

const cleanEnv = Object.fromEntries(
  Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)
);
const transport = new StdioClientTransport({
  command: "node",
  args: [mcp],
  cwd: demo,
  env: cleanEnv,
});
const client = new Client({ name: "mygrace-node-smoke", version: "1.0.0" });
try {
  await client.connect(transport);
  const result = await client.callTool({ name: "mygrace_status", arguments: { path: demo } });
  const content = (result as { content?: Array<{ type: string; text?: string }> }).content ?? [];
  const text = content.filter((item) => item.type === "text").map((item) => item.text ?? "").join("\n");
  const envelope = JSON.parse(text) as { ok?: boolean };
  if (result.isError === true || envelope.ok !== true) {
    console.error("node MCP mygrace_status failed");
    process.exit(1);
  }
} finally {
  await client.close();
}

console.log(`node-runtime smoke OK (CLI ${version}, MCP mygrace_status, modules=${status.data.modules.total})`);
