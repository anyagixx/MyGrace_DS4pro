/**
 * MyGRACE — validate-docs negative fixtures (M-CODE-MEMORY / Phase-11).
 *
 * Permanent regression fixtures prove the documentation truth check still
 * catches old wrapped/blockquote CLI counts and Cyrillic/backticked
 * function-matrix count claims, while accepting the current 21 CLI / 23 MCP /
 * 17 skills forms with no false positives. Pure helper tests are backed by a
 * temp fixture repo run through validateDocumentation(); no network or
 * external tools are required.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  STALE_CLAIM_PATTERNS,
  findCountClaimErrors,
  findStaleClaims,
  normalizeClaimText,
  validateDocumentation,
} from "../scripts/validate-docs";

const EXPECTED = { skills: 17, mcpTools: 23 };
const tempRoots: string[] = [];

afterAll(() => {
  for (const root of tempRoots) {
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

function makeFixture(files: Record<string, string>, skillCount = EXPECTED.skills): string {
  const root = mkdtempSync(join(tmpdir(), "mygrace-validate-docs-"));
  tempRoots.push(root);
  for (let index = 0; index < skillCount; index++) {
    mkdirSync(join(root, "skills", "mygrace", `grace-fixture-${index}`), { recursive: true });
  }
  for (const [relativePath, content] of Object.entries(files)) {
    const absolute = join(root, relativePath);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, content, "utf-8");
  }
  return root;
}

const currentArchitectureSample = [
  "> **Snapshot:** **v4.31.0** source tree after the optional codebase-memory-mcp",
  "> read-only adapter. The CLI exposes **21",
  "> top-level commands**; the MCP server exposes **23 tools**. The repository has 42 modules,",
  "> 10 phases (9 done, 1 pending), 42 verifications, 1140 tests / 51 files, lint 0/0, and",
  "> the 17 bundled",
  "> agent skills are documented in the README.",
  "",
].join("\n");

const currentFunctionMatrixSample = [
  "Это практическая карта всех поверхностей MyGRACE: CLI (21 команда), MCP (23 инструмента),",
  "17 навыков (skills), git/DSH/CI guardrails, опциональные интеграции и служебные",
  "скрипты.",
  "",
  "- **Skills:** 17 навыков в `skills/mygrace/`; агент загружает подходящий через инструмент `skill`.",
  "- `ci` без `--tests` не запускает проектные команды; `verify` и `ci --tests` требуют trust.",
  "",
  "## 6. MCP-инструменты (23): что соответствует CLI и кому",
  "",
  "## 7. Навыки (17)",
  "",
  "| **`skills` (17)** | Готовые процессы для агента |",
  "",
].join("\n");

describe("validate-docs stale claim fixtures", () => {
  test("wrapped blockquote and Cyrillic CLI count claims fire", () => {
    expect(normalizeClaimText("The CLI exposes **20\n> top-level commands**")).toBe(
      "The CLI exposes 20 top-level commands"
    );

    const wrapped = "> **Snapshot:** The CLI exposes **20\n> top-level commands**; the MCP server exposes **23 tools**.\n";
    const wrappedClaims = findStaleClaims(wrapped);
    expect(wrappedClaims).toHaveLength(1);
    expect(wrappedClaims[0]?.hint).toContain("21 top-level commands");
    expect(wrappedClaims[0]?.normalized).toBe(true);
    expect(wrappedClaims[0]?.line).toBe(1);

    // Old function-matrix Cyrillic heading form: "CLI (20 команд)".
    const cyrillic = "Это практическая карта всех поверхностей MyGRACE: CLI (20 команд), MCP (23 инструмента).\n";
    const cyrillicClaims = findStaleClaims(cyrillic);
    expect(cyrillicClaims).toHaveLength(1);
    expect(cyrillicClaims[0]?.hint).toContain("CLI exposes 21 commands");
    expect(cyrillicClaims[0]?.normalized).toBe(false);
    expect(cyrillicClaims[0]?.line).toBe(1);

    // Old English skill description form.
    const english = "Reference for the mygrace CLI (20 commands) and MCP server (23 tools).\n";
    const englishClaims = findStaleClaims(english);
    expect(englishClaims).toHaveLength(1);
    expect(englishClaims[0]?.hint).toContain("CLI exposes 21 commands");

    expect(STALE_CLAIM_PATTERNS.length).toBeGreaterThan(0);
    for (const stale of STALE_CLAIM_PATTERNS) {
      expect(stale.pattern).toBeInstanceOf(RegExp);
      expect(stale.hint.length).toBeGreaterThan(0);
    }
  });
});

describe("validate-docs count claim fixtures", () => {
  test("normalized positive count checks catch old Cyrillic and backticked forms", () => {
    const old = [
      "## 6. MCP-инструменты (22): что соответствует CLI и кому",
      "## 7. Навыки (16)",
      "| **`skills` (16)** | Готовые процессы для агента |",
      "",
    ].join("\n");
    const errors = findCountClaimErrors(old, "docs/function-matrix.md", EXPECTED);
    const messages = errors.map((error) => error.message);
    expect(
      messages.some(
        (message) => message.includes("Claims 22 MCP tools") && message.includes("MCP-инструменты (22)")
      )
    ).toBe(true);
    expect(
      messages.some((message) => message.includes("Claims 16 skills") && message.includes("Навыки (16)"))
    ).toBe(true);
    expect(
      messages.some((message) => message.includes("Claims 16 skills") && message.includes("skills (16)"))
    ).toBe(true);
    expect(errors).toHaveLength(3);
    expect(errors.every((error) => error.file === "docs/function-matrix.md")).toBe(true);
    expect(errors.filter((error) => error.message.includes("MCP tools"))).toHaveLength(1);
    expect(errors.filter((error) => error.message.includes("skills"))).toHaveLength(2);

    // Wrapped/emphasis forms normalize too, so drift cannot hide behind wrapping.
    const wrappedOld = findCountClaimErrors("**MCP-инструменты**\n> (22)\n", "docs/wrapped.md", EXPECTED);
    expect(wrappedOld).toHaveLength(1);
    expect(wrappedOld[0]?.message).toContain("Claims 22 MCP tools");
  });

  test("current architecture and function-matrix samples produce no error", () => {
    for (const sample of [currentArchitectureSample, currentFunctionMatrixSample]) {
      expect(findStaleClaims(sample)).toEqual([]);
      expect(findCountClaimErrors(sample, "fixture.md", EXPECTED)).toEqual([]);
    }
  });
});

describe("validateDocumentation fixture repo", () => {
  test("negative fixtures report wrapped/Cyrillic stale and count errors per file", () => {
    const root = makeFixture({
      "docs/architecture.md":
        "> **Snapshot:** The CLI exposes **20\n> top-level commands**; the MCP server exposes **23 tools**.\n",
      "docs/function-matrix.md": [
        "Это практическая карта всех поверхностей MyGRACE: CLI (20 команд), MCP-инструменты (22).",
        "## 7. Навыки (16)",
        "| **`skills` (16)** | Готовые процессы для агента |",
        "",
      ].join("\n"),
    });
    const errors = validateDocumentation({ root, json: false, all: false });

    expect(errors).toHaveLength(5);
    expect(
      errors.some(
        (error) =>
          error.file === "docs/architecture.md" &&
          error.line === 1 &&
          error.message.includes("Stale documented claim (wrapped/normalized)") &&
          error.message.includes("21 top-level commands")
      )
    ).toBe(true);
    expect(
      errors.some(
        (error) =>
          error.file === "docs/function-matrix.md" &&
          error.message.includes('Stale documented claim "') &&
          error.message.includes("CLI (20 команд)") &&
          error.message.includes("21 commands")
      )
    ).toBe(true);
    expect(
      errors.some(
        (error) =>
          error.file === "docs/function-matrix.md" && error.message.includes("Claims 22 MCP tools")
      )
    ).toBe(true);
    expect(
      errors.filter((error) => error.message.includes("Claims 16 skills")).map((error) => error.file)
    ).toEqual(["docs/function-matrix.md", "docs/function-matrix.md"]);
  });

  test("current architecture/function-matrix samples produce no errors", () => {
    const root = makeFixture({
      "docs/architecture.md": currentArchitectureSample,
      "docs/function-matrix.md": currentFunctionMatrixSample,
    });
    expect(validateDocumentation({ root, json: false, all: false })).toEqual([]);
  });
});
