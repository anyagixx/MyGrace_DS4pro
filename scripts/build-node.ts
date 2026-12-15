#!/usr/bin/env bun
/**
 * Build Node-compatible single-file bundles for the CLI and MCP server.
 *
 * Bun remains the primary runtime and the source package. These bundles let a
 * Node.js 22.6+ user run MyGRACE without Bun:
 *   node dist/grace.mjs --version
 *   node dist/grace-mcp.mjs        # MCP stdio server; launches dist/grace.mjs
 *
 * dist/ is gitignored and rebuilt by CI/release before packing.
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const root = resolve(import.meta.dirname, "..");
const targets: Array<{ entry: string; out: string }> = [
  { entry: "src/grace.ts", out: "dist/grace.mjs" },
  { entry: "src/grace-mcp.ts", out: "dist/grace-mcp.mjs" },
];

mkdirSync(join(root, "dist"), { recursive: true });
for (const target of targets) {
  const result = spawnSync(process.execPath, ["build", target.entry, "--target=node", "--minify", `--outfile=${target.out}`], {
    cwd: root,
    stdio: "inherit",
  });
  if (result.status !== 0) {
    console.error(`node bundle failed for ${target.entry} (exit ${result.status ?? "signal"})`);
    process.exit(result.status ?? 1);
  }
  const outPath = join(root, target.out);
  if (!existsSync(outPath)) {
    console.error(`node bundle missing: ${target.out}`);
    process.exit(1);
  }
  const content = readFileSync(outPath, "utf-8");
  if (!content.startsWith("#!/usr/bin/env node")) {
    writeFileSync(outPath, `#!/usr/bin/env node\n${content.replace(/^#![^\n]*\n/u, "")}`);
  }
}
console.log(`Built Node bundles: ${targets.map((target) => target.out).join(", ")}`);
