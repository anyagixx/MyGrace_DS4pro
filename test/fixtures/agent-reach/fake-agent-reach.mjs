#!/usr/bin/env node
/**
 * Deterministic fake Agent-Reach CLI for tests (no network, no accounts).
 * Fixed flags precede `--`; the remaining argv models Agent-Reach's CLI surface.
 */
import { appendFileSync } from "node:fs";

const raw = process.argv.slice(2);
const fixed = {};
let index = 0;
while (index < raw.length && raw[index] !== "--") {
  const key = raw[index];
  if (key.startsWith("--fake-") && index + 1 < raw.length) {
    fixed[key.slice("--fake-".length)] = raw[index + 1];
    index += 2;
  } else {
    index += 1;
  }
}
if (raw[index] === "--") index += 1;
const argv = raw.slice(index);
const mode = fixed.mode || "ok";
const version = fixed.version || "1.6.2";
const log = fixed.log;
if (log) appendFileSync(log, `${JSON.stringify(argv)}\n`);

function emit(payload, exitCode = 0) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
  process.exit(exitCode);
}

if (argv[0] === "version") {
  emit(
    { schema_version: 1, ok: true, action: "version", result: { version, install_method: "fake" }, error: null },
    0,
  );
}

const isRead = argv[0] === "read";
const channel = isRead ? "web" : (argv[0] ?? "web");
const action = isRead ? "read" : (argv[1] ?? "search");
if (mode === "slow") {
  await new Promise((resolve) => setTimeout(resolve, 5000));
  emit({ schema_version: 1, ok: true, channel, action, backend: "fake", items: [], meta: {} }, 0);
}
if (mode === "nonjson") {
  process.stdout.write("not-json\n");
  process.exit(0);
}
if (mode === "empty") process.exit(0);
if (mode === "oversize") {
  process.stdout.write("x".repeat(1024 * 1024 + 2048));
  process.exit(0);
}
if (mode === "tool-error") {
  emit(
    {
      schema_version: 1,
      ok: false,
      channel,
      action,
      error: { code: "NEED_LOGIN", message: "login required", hint: "fake login hint" },
    },
    1,
  );
}
if (mode === "ok-nonzero") {
  emit({ schema_version: 1, ok: true, channel, action, items: [], meta: {} }, 2);
}
if (mode === "bad-items") {
  emit({ schema_version: 1, ok: true, channel, action, items: "not-an-array", meta: {} }, 0);
}
if (mode === "bad-meta") {
  emit({ schema_version: 1, ok: true, channel, action, items: [], meta: "not-an-object" }, 0);
}
emit(
  {
    schema_version: 1,
    ok: true,
    channel,
    action,
    backend: "fake",
    items: [{ title: "fake item", url: "https://example.com/fake", text: "hello" }],
    meta: { elapsed_ms: 1, argv },
  },
  0,
);
