/**
 * MyGRACE — optional integrations registry tests (W5, ADR-9).
 *
 * Pure version/range/path helpers, detection through config → env → PATH,
 * kill switch and required/optional finding severities, plus the
 * `mygrace integrations status` command contract (JSON envelope, exit 0).
 * Exec-based cases use the fake Octocode wrapper and are POSIX-only.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cloneDefault } from "../src/grace-config";
import type { MyGraceConfig } from "../src/grace-config";
import { EXIT } from "../src/grace-errors";
import {
  INTEGRATION_ENV,
  buildIntegrationsStatus,
  findExecutableOnPath,
  integrationChildEnv,
  integrationFindings,
  integrationsCommand,
  parseVersionRange,
  parseVersionText,
  resolveIntegration,
  resolveTrendRadarIntegration,
  versionSatisfies,
} from "../src/grace-integrations";
import { makeFakeArchify } from "./fixtures/archify/fake-archify";
import { makeFakeOctocode } from "./fixtures/octocode/fake-octocode";

const POSIX_ONLY = process.platform !== "win32";
const posixTest = test.skipIf(!POSIX_ONLY);

const INTEGRATIONS_DISABLED_BY_ENV = ["off", "0", "false", "disabled"].includes(
  (process.env.MYGRACE_INTEGRATIONS ?? "").trim().toLowerCase()
);
const runtimeTest = test.skipIf(INTEGRATIONS_DISABLED_BY_ENV);

function makeDir(): string {
  return mkdtempSync(join(tmpdir(), "mygrace-integrations-"));
}

function emptyEnv(overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    PATH: "",
    HOME: tmpdir(),
    TMPDIR: tmpdir(),
    // Keep detection deterministic: tests that want the pack fallback set this.
    DSH_HOME: join(tmpdir(), "mygrace-integrations-no-dsh"),
    ...overrides,
  };
}

function configWith(octocodeBin: string | null, versionRange = ">=0.29 <0.30"): MyGraceConfig {
  const config = cloneDefault();
  config.integrations.octocode.bin = octocodeBin;
  config.integrations.octocode.versionRange = versionRange;
  return config;
}

class ExitSignal extends Error {}

async function capture(fn: () => Promise<unknown>): Promise<{ stdout: string; exit: number }> {
  const chunks: string[] = [];
  const originalWrite = process.stdout.write.bind(process.stdout);
  const originalLog = console.log;
  const originalExit = process.exit;
  let exit: number | undefined;
  process.stdout.write = ((chunk: unknown) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof process.stdout.write;
  console.log = ((...values: unknown[]) => {
    chunks.push(`${values.map((value) => String(value)).join(" ")}\n`);
  }) as typeof console.log;
  process.exit = ((code?: number) => {
    exit = code ?? 0;
    throw new ExitSignal(`exit:${code ?? 0}`);
  }) as never;
  try {
    await fn();
  } catch (error) {
    if (!(error instanceof ExitSignal)) throw error;
  } finally {
    process.stdout.write = originalWrite;
    console.log = originalLog;
    process.exit = originalExit;
  }
  return { stdout: chunks.join(""), exit: exit ?? 0 };
}

// ─── Versions and ranges ───────────────────────────────────────────────

describe("version helpers", () => {
  test("parseVersionText reads the first semver in a banner", () => {
    expect(parseVersionText("octocode 0.29.2")).toEqual([0, 29, 2]);
    expect(parseVersionText("v3.4.0\n")).toEqual([3, 4, 0]);
    expect(parseVersionText("no version here")).toBeNull();
  });

  test("parseVersionRange supports two- and three-component bounds", () => {
    expect(parseVersionRange(">=0.29 <0.30")).toEqual([
      { op: ">=", version: [0, 29, 0] },
      { op: "<", version: [0, 30, 0] },
    ]);
    expect(parseVersionRange(">=3.4 <4")).toEqual([
      { op: ">=", version: [3, 4, 0] },
      { op: "<", version: [4, 0, 0] },
    ]);
    expect(parseVersionRange(">=4")).toEqual([{ op: ">=", version: [4, 0, 0] }]);
  });

  test("versionSatisfies respects every comparator and rejects unknown versions", () => {
    expect(versionSatisfies([0, 29, 2], ">=0.29 <0.30")).toBe(true);
    expect(versionSatisfies([0, 29, 0], ">=0.29 <0.30")).toBe(true);
    expect(versionSatisfies([0, 30, 0], ">=0.29 <0.30")).toBe(false);
    expect(versionSatisfies([0, 28, 9], ">=0.29 <0.30")).toBe(false);
    expect(versionSatisfies(null, ">=0.29 <0.30")).toBe(false);
    expect(versionSatisfies([3, 4, 0], ">=3.4 <4")).toBe(true);
    expect(versionSatisfies([3, 3, 5], ">=3.4 <4")).toBe(false);
    expect(versionSatisfies([4, 0, 0], ">=3.4 <4")).toBe(false);
  });
});

// ─── PATH / executable detection ───────────────────────────────────────

describe("findExecutableOnPath", () => {
  posixTest("finds an executable file in an explicit PATH", () => {
    const dir = makeDir();
    try {
      const bin = join(dir, "octocode");
      writeFileSync(bin, "#!/bin/sh\necho octocode 0.29.2\n", { mode: 0o755 });
      expect(findExecutableOnPath("octocode", { PATH: dir })).toBe(bin);
      expect(findExecutableOnPath("octocode", { PATH: join(dir, "missing") })).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// ─── Scrubbed child environment ────────────────────────────────────────

describe("integrationChildEnv", () => {
  test("forces telemetry opt-out and preserves required vars and extras", () => {
    const env = integrationChildEnv(
      {
        NO_COLOR: "1",
        CI: "1",
        npm_config_yes: "true",
        CUSTOM_FLAG: "kept",
        DISABLE_TELEMETRY: "0",
        DO_NOT_TRACK: "0",
      },
      {
        PATH: "/usr/bin",
        HOME: "/home/tester",
        TMPDIR: "/tmp/tester",
        LANG: "en_US.UTF-8",
        HTTPS_PROXY: "http://proxy.local:8080",
        MYGRACE_SECRET_TOKEN: "must-not-leak",
        DISABLE_TELEMETRY: "0",
        DO_NOT_TRACK: "0",
      }
    );
    expect(env.DISABLE_TELEMETRY).toBe("1");
    expect(env.DO_NOT_TRACK).toBe("1");
    expect(env.PATH).toBe("/usr/bin");
    expect(env.HOME).toBe("/home/tester");
    expect(env.TMPDIR).toBe("/tmp/tester");
    expect(env.LANG).toBe("en_US.UTF-8");
    expect(env.HTTPS_PROXY).toBe("http://proxy.local:8080");
    expect(env.CI).toBe("1");
    expect(env.NO_COLOR).toBe("1");
    expect(env.npm_config_yes).toBe("true");
    expect(env.CUSTOM_FLAG).toBe("kept");
    expect(env.ARCHIFY_UPDATE_CHECK_DISABLED).toBe("1");
    expect(env.RUST_LOG).toBe("error");
    expect(env.MYGRACE_SECRET_TOKEN).toBeUndefined();
  });

  test("extras cannot override or clear the telemetry/update-check opt-outs", () => {
    const env = integrationChildEnv(
      { DISABLE_TELEMETRY: "", DO_NOT_TRACK: "false", ARCHIFY_UPDATE_CHECK_DISABLED: "0" },
      { PATH: "", HOME: "", TMPDIR: "" }
    );
    expect(env.DISABLE_TELEMETRY).toBe("1");
    expect(env.DO_NOT_TRACK).toBe("1");
    expect(env.ARCHIFY_UPDATE_CHECK_DISABLED).toBe("1");
    expect(env.PATH).toBe("");
    expect(env.HOME).toBe("");
    expect(env.TMPDIR).toBe("");
  });
});

// ─── Detection: config → env → PATH ────────────────────────────────────

describe("resolveIntegration", () => {
  test("missing octocode is unavailable with an install hint (no finding when optional)", () => {
    const root = makeDir();
    try {
      const status = resolveIntegration("octocode", cloneDefault(), root, emptyEnv());
      expect(status.available).toBe(false);
      expect(status.source).toBeNull();
      expect(status.hint).toContain("Octocode");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("a supported binary is detected from the config bin", () => {
    const fake = makeFakeOctocode({ version: "0.29.2" });
    const root = makeDir();
    try {
      const status = resolveIntegration("octocode", configWith(fake.bin), root, emptyEnv());
      expect(status.available).toBe(true);
      expect(status.supported).toBe(true);
      expect(status.version).toBe("0.29.2");
      expect(status.source).toBe("config");
      const findings = integrationFindings({
        killSwitch: false,
        root,
        octocode: status,
        archify: resolveIntegration("archify", cloneDefault(), root, emptyEnv()),
        modernWebGuidance: resolveIntegration("modern-web-guidance", cloneDefault(), root, emptyEnv()),
        trendradar: resolveTrendRadarIntegration(cloneDefault(), root, emptyEnv()),
        agentReach: resolveIntegration("agentReach", cloneDefault(), root, emptyEnv()),
        codebaseMemory: resolveIntegration("codebaseMemory", cloneDefault(), root, emptyEnv()),
      });
      expect(findings.some((item) => item.message.includes("octocode"))).toBe(false);
      expect(findings.some((item) => item.message.includes("archify"))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });

  posixTest("an unsupported version degrades with a warning finding", () => {
    const fake = makeFakeOctocode({ version: "0.28.0" });
    const root = makeDir();
    try {
      const status = resolveIntegration("octocode", configWith(fake.bin), root, emptyEnv());
      expect(status.available).toBe(true);
      expect(status.supported).toBe(false);
      const findings = integrationFindings({
        killSwitch: false,
        root,
        octocode: status,
        archify: resolveIntegration("archify", cloneDefault(), root, emptyEnv()),
        modernWebGuidance: resolveIntegration("modern-web-guidance", cloneDefault(), root, emptyEnv()),
        trendradar: resolveTrendRadarIntegration(cloneDefault(), root, emptyEnv()),
        agentReach: resolveIntegration("agentReach", cloneDefault(), root, emptyEnv()),
        codebaseMemory: resolveIntegration("codebaseMemory", cloneDefault(), root, emptyEnv()),
      });
      expect(findings.map((item) => item.code)).toContain("INTEGRATION_UNSUPPORTED_VERSION");
      expect(findings.find((item) => item.code === "INTEGRATION_UNSUPPORTED_VERSION")?.severity).toBe("warning");
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });

  posixTest("the env override beats the configured bin", () => {
    const fake = makeFakeOctocode({ version: "0.29.2" });
    const root = makeDir();
    try {
      const status = resolveIntegration("octocode", cloneDefault(), root, emptyEnv({ [INTEGRATION_ENV.octocodeBin]: fake.bin }));
      expect(status.available).toBe(true);
      expect(status.source).toBe("env");
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });

  posixTest("repository-relative config bins are refused as unverified and never executed", () => {
    const root = makeDir();
    const tools = join(root, "tools");
    mkdirSync(tools, { recursive: true });
    const marker = join(root, "executed.txt");
    writeFileSync(
      join(tools, "octocode"),
      `#!/bin/sh\necho ran > '${marker}'\necho 'octocode 0.29.2'\n`,
      { encoding: "utf-8", mode: 0o755 }
    );
    try {
      const status = resolveIntegration("octocode", configWith("./tools/octocode"), root, emptyEnv());
      expect(status.available).toBe(false);
      expect(status.supported).toBe(false);
      expect(status.bin).toBeNull();
      expect(status.source).toBeNull();
      expect(status.version).toBeNull();
      expect(status.hint).toContain("relative");
      expect(status.hint).toContain("unverified");
      expect(status.hint).toContain(INTEGRATION_ENV.octocodeBin);
      expect(existsSync(marker)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("env override keeps resolving relative operator paths against the project root", () => {
    const root = makeDir();
    const tools = join(root, "tools");
    mkdirSync(tools, { recursive: true });
    writeFileSync(join(tools, "octocode"), "#!/bin/sh\necho 'octocode 0.29.2'\n", {
      encoding: "utf-8",
      mode: 0o755,
    });
    try {
      const status = resolveIntegration(
        "octocode",
        cloneDefault(),
        root,
        emptyEnv({ [INTEGRATION_ENV.octocodeBin]: "./tools/octocode" })
      );
      expect(status.available).toBe(true);
      expect(status.supported).toBe(true);
      expect(status.source).toBe("env");
      expect(status.version).toBe("0.29.2");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("a refused relative config bin falls back to an operator PATH executable", () => {
    const root = makeDir();
    const fake = makeFakeOctocode({ version: "0.29.2" });
    try {
      const status = resolveIntegration(
        "octocode",
        configWith("./tools/missing-octocode"),
        root,
        emptyEnv({ PATH: dirname(fake.bin) })
      );
      expect(status.available).toBe(true);
      expect(status.source).toBe("path");
      expect(status.version).toBe("0.29.2");
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });

  posixTest("enabled:true makes a missing tool a warning, not info", () => {
    const root = makeDir();
    try {
      const config = cloneDefault();
      config.integrations.octocode.enabled = true;
      const status = resolveIntegration("octocode", config, root, emptyEnv());
      expect(status.required).toBe(true);
      const findings = integrationFindings({
        killSwitch: false,
        root,
        octocode: status,
        archify: resolveIntegration("archify", cloneDefault(), root, emptyEnv()),
        modernWebGuidance: resolveIntegration("modern-web-guidance", cloneDefault(), root, emptyEnv()),
        trendradar: resolveTrendRadarIntegration(cloneDefault(), root, emptyEnv()),
        agentReach: resolveIntegration("agentReach", cloneDefault(), root, emptyEnv()),
        codebaseMemory: resolveIntegration("codebaseMemory", cloneDefault(), root, emptyEnv()),
      });
      expect(findings.find((item) => item.code === "INTEGRATION_UNAVAILABLE")?.severity).toBe("warning");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("the kill switch disables every integration without findings", () => {
    const root = makeDir();
    try {
      const status = resolveIntegration("octocode", cloneDefault(), root, emptyEnv({ [INTEGRATION_ENV.killSwitch]: "off" }));
      expect(status.enabled).toBe(false);
      expect(status.hint).toContain("MYGRACE_INTEGRATIONS");
      const findings = integrationFindings({
        killSwitch: true,
        root,
        octocode: status,
        archify: resolveIntegration("archify", cloneDefault(), root, emptyEnv({ [INTEGRATION_ENV.killSwitch]: "off" })),
        modernWebGuidance: resolveIntegration("modern-web-guidance", cloneDefault(), root, emptyEnv({ [INTEGRATION_ENV.killSwitch]: "off" })),
        trendradar: resolveTrendRadarIntegration(cloneDefault(), root, emptyEnv({ [INTEGRATION_ENV.killSwitch]: "off" })),
        agentReach: resolveIntegration("agentReach", cloneDefault(), root, emptyEnv({ [INTEGRATION_ENV.killSwitch]: "off" })),
        codebaseMemory: resolveIntegration("codebaseMemory", cloneDefault(), root, emptyEnv({ [INTEGRATION_ENV.killSwitch]: "off" })),
      });
      expect(findings).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("integrations.<id>.enabled=false is explicit and produces no hint noise", () => {
    const root = makeDir();
    try {
      const config = cloneDefault();
      config.integrations.archify.enabled = false;
      const status = resolveIntegration("archify", config, root, emptyEnv());
      expect(status.enabled).toBe(false);
      expect(status.hint).toContain("enabled=false");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

// ─── Archify pack detection (Phase-8, Archify 3.4) ─────────────────────

function writeArchifyPack(
  dshHome: string,
  version: string | null
): { bin: string; packageJson: string | null } {
  const binDir = join(dshHome, "skills", "archify", "bin");
  mkdirSync(binDir, { recursive: true });
  const bin = join(binDir, "archify.mjs");
  // Deliberately not executable: detection reads package.json and must not spawn it.
  writeFileSync(bin, "throw new Error('detection must not execute archify.mjs');\n", "utf-8");
  if (version === null) return { bin, packageJson: null };
  const packageJson = join(dshHome, "skills", "archify", "package.json");
  writeFileSync(packageJson, `${JSON.stringify({ name: "archify", version })}\n`, "utf-8");
  return { bin, packageJson };
}

describe("archify integration", () => {
  test("missing Archify is optional and hints at setup install --archify + bridge docs", () => {
    const root = makeDir();
    try {
      const status = resolveIntegration("archify", cloneDefault(), root, emptyEnv());
      expect(status.available).toBe(false);
      expect(status.supported).toBe(false);
      expect(status.expectedRange).toBe(">=3.4 <4");
      expect(status.hint).toContain("mygrace setup install --archify");
      expect(status.hint).toContain("docs/harness/archify-bridge.md");
      expect(status.hint).toContain(">=3.4 <4");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("detects the pack-installed Archify 3.4.0 under $DSH_HOME and reads package.json", () => {
    const dshHome = makeDir();
    const root = makeDir();
    try {
      const pack = writeArchifyPack(dshHome, "3.4.0");
      const status = resolveIntegration("archify", cloneDefault(), root, emptyEnv({ DSH_HOME: dshHome }));
      expect(status.id).toBe("archify");
      expect(status.available).toBe(true);
      expect(status.supported).toBe(true);
      expect(status.checked).toBe("version");
      expect(status.version).toBe("3.4.0");
      expect(status.expectedRange).toBe(">=3.4 <4");
      expect(status.bin).toBe(pack.bin);
      expect(status.source).toBe("path");
      expect(status.hint).toBeNull();
    } finally {
      rmSync(dshHome, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("falls back to HOME/.dsh (or USERPROFILE/.dsh) when DSH_HOME is unset", () => {
    const home = makeDir();
    const root = makeDir();
    try {
      writeArchifyPack(join(home, ".dsh"), "3.4.0");
      const fromHome = resolveIntegration("archify", cloneDefault(), root, emptyEnv({ DSH_HOME: "", HOME: home }));
      expect(fromHome.available).toBe(true);
      expect(fromHome.version).toBe("3.4.0");
      expect(fromHome.source).toBe("path");
      const fromProfile = resolveIntegration(
        "archify",
        cloneDefault(),
        root,
        emptyEnv({ DSH_HOME: "", HOME: "", USERPROFILE: home })
      );
      expect(fromProfile.available).toBe(true);
      expect(fromProfile.bin).toBe(fromHome.bin);
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("DSH_HOME takes precedence over HOME/.dsh", () => {
    const dshHome = makeDir();
    const home = makeDir();
    const root = makeDir();
    try {
      const pack = writeArchifyPack(dshHome, "3.4.0");
      writeArchifyPack(join(home, ".dsh"), "3.3.5");
      const status = resolveIntegration("archify", cloneDefault(), root, emptyEnv({ DSH_HOME: dshHome, HOME: home }));
      expect(status.bin).toBe(pack.bin);
      expect(status.version).toBe("3.4.0");
      expect(status.supported).toBe(true);
    } finally {
      rmSync(dshHome, { recursive: true, force: true });
      rmSync(home, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("rejects out-of-range package versions 3.3.5 and 4.0.0 with warnings", () => {
    for (const version of ["3.3.5", "4.0.0"]) {
      const dshHome = makeDir();
      const root = makeDir();
      try {
        writeArchifyPack(dshHome, version);
        const env = emptyEnv({ DSH_HOME: dshHome });
        const status = resolveIntegration("archify", cloneDefault(), root, env);
        expect(status.available).toBe(true);
        expect(status.supported).toBe(false);
        expect(status.checked).toBe("version");
        expect(status.version).toBe(version);
        expect(status.hint ?? "").toContain(">=3.4 <4");
        expect(status.hint ?? "").toContain("mygrace setup install --archify");
        expect(status.hint ?? "").toContain("docs/harness/archify-bridge.md");
        const data = buildIntegrationsStatus(root, cloneDefault(), env);
        const finding = integrationFindings(data).find(
          (item) => item.code === "INTEGRATION_UNSUPPORTED_VERSION" && item.message.includes("archify")
        );
        expect(finding?.severity).toBe("warning");
      } finally {
        rmSync(dshHome, { recursive: true, force: true });
        rmSync(root, { recursive: true, force: true });
      }
    }
  });

  test("config bin keeps precedence over the pack fallback", () => {
    const dshHome = makeDir();
    const root = makeDir();
    const fake = makeFakeArchify({ version: "3.4.0" });
    try {
      writeArchifyPack(dshHome, "3.3.5");
      const config = cloneDefault();
      config.integrations.archify.bin = fake.bin;
      const status = resolveIntegration("archify", config, root, emptyEnv({ DSH_HOME: dshHome }));
      expect(status.source).toBe("config");
      expect(status.bin).toBe(fake.bin);
      expect(status.version).toBe("3.4.0");
      expect(status.supported).toBe(true);
    } finally {
      rmSync(dshHome, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });

  test("a repository-relative archify config bin is refused as unverified", () => {
    const root = makeDir();
    try {
      const config = cloneDefault();
      config.integrations.archify.bin = "./skills/archify/bin/archify.mjs";
      const status = resolveIntegration("archify", config, root, emptyEnv());
      expect(status.available).toBe(false);
      expect(status.supported).toBe(false);
      expect(status.bin).toBeNull();
      expect(status.source).toBeNull();
      expect(status.hint).toContain("relative");
      expect(status.hint).toContain("unverified");
      expect(status.hint).toContain(INTEGRATION_ENV.archifyBin);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a fake Archify 3.4.0 fixture is accepted via env with checked=version", () => {
    const fake = makeFakeArchify({ version: "3.4.0" });
    const root = makeDir();
    try {
      const status = resolveIntegration(
        "archify",
        cloneDefault(),
        root,
        emptyEnv({ [INTEGRATION_ENV.archifyBin]: fake.bin })
      );
      expect(status.available).toBe(true);
      expect(status.supported).toBe(true);
      expect(status.checked).toBe("version");
      expect(status.version).toBe("3.4.0");
      expect(status.source).toBe("env");
      expect(status.bin).toBe(fake.bin);
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });

  test("an Archify script without package.json keeps the legacy checked=exists contract", () => {
    const fake = makeFakeArchify({ version: null });
    const root = makeDir();
    try {
      const config = cloneDefault();
      config.integrations.archify.bin = fake.bin;
      const status = resolveIntegration("archify", config, root, emptyEnv());
      expect(fake.packageJson).toBeNull();
      expect(status.available).toBe(true);
      expect(status.supported).toBe(true);
      expect(status.checked).toBe("exists");
      expect(status.version).toBeNull();
      expect(status.hint).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });

  test("a generic .mjs next to package.json is version-checked too", () => {
    const dir = makeDir();
    const root = makeDir();
    try {
      const bin = join(dir, "custom-archify.mjs");
      writeFileSync(bin, "throw new Error('must not execute');\n");
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "archify", version: "3.4.0" }));
      const config = cloneDefault();
      config.integrations.archify.bin = bin;
      const status = resolveIntegration("archify", config, root, emptyEnv());
      expect(status.available).toBe(true);
      expect(status.checked).toBe("version");
      expect(status.version).toBe("3.4.0");
      expect(status.supported).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });
});

// ─── Modern Web Guidance detection (v3.1) ─────────────────────────────

describe("modern-web-guidance integration", () => {
  posixTest("detects the CLI version and supports the tested range", () => {
    const dir = makeDir();
    const root = makeDir();
    try {
      const bin = join(dir, "modern-web-guidance");
      writeFileSync(bin, "#!/bin/sh\necho modern-web-guidance 1.0.2\n", { mode: 0o755 });
      const config = cloneDefault();
      config.integrations.modernWebGuidance.bin = bin;
      const status = resolveIntegration("modern-web-guidance", config, root, emptyEnv());
      expect(status.available).toBe(true);
      expect(status.supported).toBe(true);
      expect(status.version).toBe("1.0.2");
      expect(status.source).toBe("config");
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("accepts 1.0.5 within the >=1.0 <2 tested range", () => {
    const dir = makeDir();
    const root = makeDir();
    try {
      const bin = join(dir, "modern-web-guidance");
      writeFileSync(bin, "#!/bin/sh\necho modern-web-guidance 1.0.5\n", { mode: 0o755 });
      const config = cloneDefault();
      config.integrations.modernWebGuidance.bin = bin;
      const status = resolveIntegration("modern-web-guidance", config, root, emptyEnv());
      expect(status.available).toBe(true);
      expect(status.supported).toBe(true);
      expect(status.version).toBe("1.0.5");
      expect(status.expectedRange).toBe(">=1.0 <2");
      expect(status.source).toBe("config");
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("falls back to a cached npx package when no global binary exists", () => {
    const home = makeDir();
    const root = makeDir();
    try {
      const packageDir = join(home, ".npm", "_npx", "abc123", "node_modules", "modern-web-guidance");
      mkdirSync(packageDir, { recursive: true });
      writeFileSync(join(packageDir, "package.json"), JSON.stringify({ name: "modern-web-guidance", version: "1.0.2" }));
      const status = resolveIntegration("modern-web-guidance", cloneDefault(), root, { HOME: home, PATH: "", TMPDIR: tmpdir() });
      expect(status.available).toBe(true);
      expect(status.supported).toBe(true);
      expect(status.runner).toBe("npx");
      expect(status.version).toBe("1.0.2");
      expect(status.source).toBe("path");
      expect(status.bin).toBeNull();
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("env override supports a sandbox wrapper without npx/PATH install", () => {
    const dir = makeDir();
    const root = makeDir();
    try {
      const wrapper = join(dir, "mwq");
      writeFileSync(wrapper, "#!/bin/sh\necho modern-web-guidance 1.0.2\n", { mode: 0o755 });
      const status = resolveIntegration(
        "modern-web-guidance",
        cloneDefault(),
        root,
        emptyEnv({ PATH: "", [INTEGRATION_ENV.modernWebGuidanceBin]: wrapper })
      );
      expect(status.available).toBe(true);
      expect(status.source).toBe("env");
      expect(status.version).toBe("1.0.2");
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("missing MWG is optional and carries an install hint", () => {
    const root = makeDir();
    try {
      const status = resolveIntegration("modern-web-guidance", cloneDefault(), root, emptyEnv());
      expect(status.available).toBe(false);
      expect(status.hint).toContain("Modern Web Guidance");
      expect(status.hint).toContain("npx modern-web-guidance@1.0.5 install");
      expect(status.hint).not.toContain("@latest");
      const data = buildIntegrationsStatus(root, cloneDefault(), emptyEnv());
      expect(data.modernWebGuidance.id).toBe("modern-web-guidance");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

// ─── Agent-Reach detection (ADR-19) ────────────────────────────────────

function makeFakeAgentReach(version = "1.6.2"): { bin: string; dir: string; cleanup(): void } {
  const dir = mkdtempSync(join(tmpdir(), "mygrace-agent-reach-"));
  const bin = join(dir, "agent-reach");
  const output = JSON.stringify({
    schema_version: 1,
    ok: true,
    action: "version",
    result: { version, install_method: "uv" },
    error: null,
  });
  writeFileSync(
    bin,
    [
      "#!/bin/sh",
      'if [ "$1" = "version" ]; then',
      `  printf '%s\\n' '${output}'`,
      "  exit 0",
      "fi",
      "exit 1",
      "",
    ].join("\n"),
    { encoding: "utf-8", mode: 0o755 }
  );
  return { bin, dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

describe("agentReach integration", () => {
  test("missing Agent-Reach is optional with an install hint and the agentReach id", () => {
    const root = makeDir();
    try {
      const status = resolveIntegration("agentReach", cloneDefault(), root, emptyEnv());
      expect(status.id).toBe("agentReach");
      expect(status.available).toBe(false);
      expect(status.supported).toBe(false);
      expect(status.expectedRange).toBe(">=1.6 <1.7");
      expect(status.hint).toContain("Agent-Reach");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("a supported binary is detected from the config bin via `agent-reach version`", () => {
    const fake = makeFakeAgentReach("1.6.2");
    const root = makeDir();
    try {
      const config = cloneDefault();
      config.integrations.agentReach.bin = fake.bin;
      const status = resolveIntegration("agentReach", config, root, emptyEnv());
      expect(status.available).toBe(true);
      expect(status.supported).toBe(true);
      expect(status.version).toBe("1.6.2");
      expect(status.source).toBe("config");
      expect(status.checked).toBe("version");
      expect(status.id).toBe("agentReach");
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });

  posixTest("the env override beats the configured bin", () => {
    const fake = makeFakeAgentReach("1.6.2");
    const root = makeDir();
    try {
      const config = cloneDefault();
      config.integrations.agentReach.bin = join(root, "missing-agent-reach");
      const status = resolveIntegration(
        "agentReach",
        config,
        root,
        emptyEnv({ [INTEGRATION_ENV.agentReachBin]: fake.bin })
      );
      expect(status.available).toBe(true);
      expect(status.version).toBe("1.6.2");
      expect(status.source).toBe("env");
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });

  posixTest("PATH detection resolves the agent-reach executable name", () => {
    const fake = makeFakeAgentReach("1.6.2");
    const root = makeDir();
    try {
      const status = resolveIntegration("agentReach", cloneDefault(), root, emptyEnv({ PATH: fake.dir }));
      expect(status.available).toBe(true);
      expect(status.supported).toBe(true);
      expect(status.source).toBe("path");
      expect(status.bin).toBe(fake.bin);
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });

  posixTest("an out-of-range Agent-Reach version is unsupported and warns", () => {
    const fake = makeFakeAgentReach("1.7.0");
    const root = makeDir();
    try {
      const config = cloneDefault();
      config.integrations.agentReach.bin = fake.bin;
      const status = resolveIntegration("agentReach", config, root, emptyEnv());
      expect(status.available).toBe(true);
      expect(status.supported).toBe(false);
      expect(status.hint ?? "").toContain(">=1.6 <1.7");
      const findings = integrationFindings({
        killSwitch: false,
        root,
        octocode: resolveIntegration("octocode", cloneDefault(), root, emptyEnv()),
        archify: resolveIntegration("archify", cloneDefault(), root, emptyEnv()),
        modernWebGuidance: resolveIntegration("modern-web-guidance", cloneDefault(), root, emptyEnv()),
        trendradar: resolveTrendRadarIntegration(cloneDefault(), root, emptyEnv()),
        agentReach: status,
        codebaseMemory: resolveIntegration("codebaseMemory", cloneDefault(), root, emptyEnv()),
      });
      const finding = findings.find((item) => item.code === "INTEGRATION_UNSUPPORTED_VERSION" && item.message.includes("agentReach"));
      expect(finding?.severity).toBe("warning");
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });

  posixTest("the per-tool MYGRACE_AGENT_REACH=off kill switch disables only Agent-Reach", () => {
    const fake = makeFakeAgentReach("1.6.2");
    const root = makeDir();
    try {
      const config = cloneDefault();
      config.integrations.agentReach.bin = fake.bin;
      const env = emptyEnv({ [INTEGRATION_ENV.agentReachKillSwitch]: "off" });
      const status = resolveIntegration("agentReach", config, root, env);
      expect(status.enabled).toBe(false);
      expect(status.available).toBe(false);
      expect(status.hint ?? "").toContain("MYGRACE_AGENT_REACH");
      const octocode = resolveIntegration("octocode", cloneDefault(), root, env);
      expect(octocode.enabled).toBe(true);
      const findings = integrationFindings({
        killSwitch: false,
        root,
        octocode,
        archify: resolveIntegration("archify", cloneDefault(), root, env),
        modernWebGuidance: resolveIntegration("modern-web-guidance", cloneDefault(), root, env),
        trendradar: resolveTrendRadarIntegration(cloneDefault(), root, env),
        agentReach: status,
        codebaseMemory: resolveIntegration("codebaseMemory", cloneDefault(), root, env),
      });
      expect(findings.some((item) => item.message.includes("agentReach"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });

  posixTest("the global MYGRACE_INTEGRATIONS=off kill switch disables Agent-Reach", () => {
    const fake = makeFakeAgentReach("1.6.2");
    const root = makeDir();
    try {
      const config = cloneDefault();
      config.integrations.agentReach.bin = fake.bin;
      const status = resolveIntegration(
        "agentReach",
        config,
        root,
        emptyEnv({ [INTEGRATION_ENV.killSwitch]: "off" })
      );
      expect(status.enabled).toBe(false);
      expect(status.hint ?? "").toContain("MYGRACE_INTEGRATIONS");
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });

  test("integrations.agentReach.enabled=true makes a missing tool a warning", () => {
    const root = makeDir();
    try {
      const config = cloneDefault();
      config.integrations.agentReach.enabled = true;
      const status = resolveIntegration("agentReach", config, root, emptyEnv());
      expect(status.required).toBe(true);
      const findings = integrationFindings({
        killSwitch: false,
        root,
        octocode: resolveIntegration("octocode", cloneDefault(), root, emptyEnv()),
        archify: resolveIntegration("archify", cloneDefault(), root, emptyEnv()),
        modernWebGuidance: resolveIntegration("modern-web-guidance", cloneDefault(), root, emptyEnv()),
        trendradar: resolveTrendRadarIntegration(cloneDefault(), root, emptyEnv()),
        agentReach: status,
        codebaseMemory: resolveIntegration("codebaseMemory", cloneDefault(), root, emptyEnv()),
      });
      const finding = findings.find((item) => item.code === "INTEGRATION_UNAVAILABLE" && item.message.includes("agentReach"));
      expect(finding?.severity).toBe("warning");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

// ─── codebase-memory-mcp detection (Phase-10, v4.30.0) ────────────────

/**
 * Fake codebase-memory-mcp wrapper: a POSIX shell script (execute tests are
 * skipped on win32, matching the other ADR-9 fixtures) or a Windows `.cmd` on
 * win32, so fixture creation and PATH/config resolution stay Windows-safe. No
 * real CBM binary is ever required.
 */
function makeFakeCodebaseMemory(version: string): { bin: string; dir: string; cleanup(): void } {
  const dir = mkdtempSync(join(tmpdir(), "mygrace-fake-cbm-"));
  if (process.platform === "win32") {
    const bin = join(dir, "codebase-memory-mcp.cmd");
    writeFileSync(bin, `@echo off\r\necho codebase-memory-mcp ${version}\r\n`, "utf-8");
    return { bin, dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
  }
  const bin = join(dir, "codebase-memory-mcp");
  writeFileSync(bin, `#!/bin/sh\necho "codebase-memory-mcp ${version}"\n`, { encoding: "utf-8", mode: 0o755 });
  return { bin, dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function configWithCodebaseMemory(bin: string | null): MyGraceConfig {
  const config = cloneDefault();
  config.integrations.codebaseMemory.bin = bin;
  return config;
}

describe("codebaseMemory integration", () => {
  test("env knob is documented as MYGRACE_CODEBASE_MEMORY_BIN", () => {
    expect(INTEGRATION_ENV.codebaseMemoryBin).toBe("MYGRACE_CODEBASE_MEMORY_BIN");
  });

  test("missing codebase-memory-mcp is optional with a manual pinned v0.13.0 install hint", () => {
    const root = makeDir();
    try {
      const status = resolveIntegration("codebaseMemory", cloneDefault(), root, emptyEnv());
      expect(status.id).toBe("codebaseMemory");
      expect(status.available).toBe(false);
      expect(status.supported).toBe(false);
      expect(status.source).toBeNull();
      expect(status.checked).toBe("version");
      expect(status.expectedRange).toBe(">=0.13 <0.14");
      expect(status.timeoutMs).toBe(30_000);
      expect(status.hint).toContain("codebase-memory-mcp");
      expect(status.hint).toContain("v0.13.0");
      expect(status.hint).toContain("checksum");
      expect(status.hint).toContain("docs/harness/codebase-memory-bridge.md");
      expect(status.hint?.toLowerCase()).toContain("manually");
      // No pack fallback / auto-install: the hint never points at setup install.
      expect(status.hint).not.toContain("setup install");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("probes an executable through the config bin on every platform", () => {
    const root = makeDir();
    try {
      const major = Number((process.versions.bun ?? "1").split(".")[0] ?? "1");
      const config = cloneDefault();
      config.integrations.codebaseMemory.bin = process.execPath;
      config.integrations.codebaseMemory.versionRange = `>=${major}.0 <${major + 1}`;
      const status = resolveIntegration("codebaseMemory", config, root, emptyEnv());
      expect(status.available).toBe(true);
      expect(status.supported).toBe(true);
      expect(status.source).toBe("config");
      expect(status.checked).toBe("version");
      expect(status.version).toMatch(new RegExp(`^${major}\\.\\d+\\.\\d+$`));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("detection order is config → env → PATH via the codebase-memory-mcp executable name", () => {
    const root = makeDir();
    const fromConfig = makeFakeCodebaseMemory("0.13.0");
    const fromEnv = makeFakeCodebaseMemory("0.13.1");
    const fromPath = makeFakeCodebaseMemory("0.13.2");
    try {
      const envAll = emptyEnv({
        PATH: fromPath.dir,
        [INTEGRATION_ENV.codebaseMemoryBin]: fromEnv.bin,
      });
      const configured = resolveIntegration("codebaseMemory", configWithCodebaseMemory(fromConfig.bin), root, envAll);
      expect(configured.source).toBe("config");
      expect(configured.bin).toBe(fromConfig.bin);
      expect(configured.version).toBe("0.13.0");

      const fromEnvironment = resolveIntegration("codebaseMemory", cloneDefault(), root, envAll);
      expect(fromEnvironment.source).toBe("env");
      expect(fromEnvironment.bin).toBe(fromEnv.bin);
      expect(fromEnvironment.version).toBe("0.13.1");

      const fromPathStatus = resolveIntegration("codebaseMemory", cloneDefault(), root, emptyEnv({ PATH: fromPath.dir }));
      expect(fromPathStatus.source).toBe("path");
      expect(fromPathStatus.bin).toBe(fromPath.bin);
      expect(fromPathStatus.version).toBe("0.13.2");
      expect(fromPathStatus.available).toBe(true);
      expect(fromPathStatus.supported).toBe(true);
      expect(fromPathStatus.id).toBe("codebaseMemory");
    } finally {
      rmSync(root, { recursive: true, force: true });
      fromConfig.cleanup();
      fromEnv.cleanup();
      fromPath.cleanup();
    }
  });

  posixTest("version probe uses the supplied env (HOME) for codebaseMemory", () => {
    const root = makeDir();
    const fakeDir = makeDir();
    const bin = join(fakeDir, "codebase-memory-mcp");
    writeFileSync(
      bin,
      `#!/bin/sh\nif [ "$HOME" = ${JSON.stringify(fakeDir)} ]; then echo "codebase-memory-mcp 0.13.0"; else echo "codebase-memory-mcp 0.12.0"; fi\n`,
      { encoding: "utf-8", mode: 0o755 }
    );
    try {
      const status = resolveIntegration(
        "codebaseMemory",
        configWithCodebaseMemory(bin),
        root,
        emptyEnv({ HOME: fakeDir })
      );
      expect(status.version).toBe("0.13.0");
      expect(status.supported).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(fakeDir, { recursive: true, force: true });
    }
  });

  posixTest("a fake codebase-memory-mcp 0.13.0 is accepted via config and produces no finding", () => {
    const root = makeDir();
    const fake = makeFakeCodebaseMemory("0.13.0");
    try {
      const config = configWithCodebaseMemory(fake.bin);
      const status = resolveIntegration("codebaseMemory", config, root, emptyEnv());
      expect(status.available).toBe(true);
      expect(status.supported).toBe(true);
      expect(status.version).toBe("0.13.0");
      expect(status.source).toBe("config");
      expect(status.hint).toBeNull();
      expect(status.error).toBeNull();
      const findings = integrationFindings(buildIntegrationsStatus(root, config, emptyEnv()));
      expect(findings.some((item) => item.message.includes("codebaseMemory"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });

  posixTest("0.12.9 and 0.14.0 are unsupported and the hint names version and range", () => {
    for (const version of ["0.12.9", "0.14.0"]) {
      const root = makeDir();
      const fake = makeFakeCodebaseMemory(version);
      try {
        const config = configWithCodebaseMemory(fake.bin);
        const status = resolveIntegration("codebaseMemory", config, root, emptyEnv());
        expect(status.available).toBe(true);
        expect(status.supported).toBe(false);
        expect(status.version).toBe(version);
        expect(status.hint ?? "").toContain(version);
        expect(status.hint ?? "").toContain(">=0.13 <0.14");
        const findings = integrationFindings(buildIntegrationsStatus(root, config, emptyEnv()));
        const finding = findings.find(
          (item) => item.code === "INTEGRATION_UNSUPPORTED_VERSION" && item.message.includes("codebaseMemory")
        );
        expect(finding?.severity).toBe("warning");
        expect(finding?.message ?? "").toContain(version);
        expect(finding?.message ?? "").toContain(">=0.13 <0.14");
      } finally {
        rmSync(root, { recursive: true, force: true });
        fake.cleanup();
      }
    }
  });

  test("missing optional is info; enabled:true makes it a warning", () => {
    const root = makeDir();
    try {
      const optional = integrationFindings(buildIntegrationsStatus(root, cloneDefault(), emptyEnv())).find(
        (item) => item.code === "INTEGRATION_UNAVAILABLE" && item.message.includes("codebaseMemory")
      );
      expect(optional?.severity).toBe("info");
      expect(optional?.hint ?? "").toContain("v0.13.0");

      const requiredConfig = cloneDefault();
      requiredConfig.integrations.codebaseMemory.enabled = true;
      const requiredStatus = resolveIntegration("codebaseMemory", requiredConfig, root, emptyEnv());
      expect(requiredStatus.required).toBe(true);
      const warning = integrationFindings(buildIntegrationsStatus(root, requiredConfig, emptyEnv())).find(
        (item) => item.code === "INTEGRATION_UNAVAILABLE" && item.message.includes("codebaseMemory")
      );
      expect(warning?.severity).toBe("warning");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("enabled:false disables codebaseMemory without findings", () => {
    const root = makeDir();
    try {
      const config = cloneDefault();
      config.integrations.codebaseMemory.enabled = false;
      const status = resolveIntegration("codebaseMemory", config, root, emptyEnv());
      expect(status.enabled).toBe(false);
      expect(status.available).toBe(false);
      expect(status.hint ?? "").toContain("integrations.codebaseMemory.enabled=false");
      const findings = integrationFindings(buildIntegrationsStatus(root, config, emptyEnv()));
      expect(findings.some((item) => item.message.includes("codebaseMemory"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("MYGRACE_INTEGRATIONS=off disables codebaseMemory without findings", () => {
    const root = makeDir();
    try {
      const env = emptyEnv({ [INTEGRATION_ENV.killSwitch]: "off" });
      const status = resolveIntegration("codebaseMemory", cloneDefault(), root, env);
      expect(status.enabled).toBe(false);
      expect(status.hint ?? "").toContain("MYGRACE_INTEGRATIONS");
      const data = buildIntegrationsStatus(root, cloneDefault(), env);
      expect(data.killSwitch).toBe(true);
      expect(integrationFindings(data)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

// ─── Status payload + command ──────────────────────────────────────────

describe("integrations status", () => {
  test("buildIntegrationsStatus reports every tool and the kill switch", () => {
    const root = makeDir();
    try {
      const data = buildIntegrationsStatus(root, cloneDefault(), emptyEnv());
      expect(data.killSwitch).toBe(false);
      expect(data.octocode.id).toBe("octocode");
      expect(data.archify.id).toBe("archify");
      expect(data.agentReach.id).toBe("agentReach");
      expect(data.codebaseMemory.id).toBe("codebaseMemory");
      expect(data.codebaseMemory.expectedRange).toBe(">=0.13 <0.14");
      expect(data.codebaseMemory.timeoutMs).toBe(30_000);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  runtimeTest("JSON mode prints the ADR-8 envelope and exits 0 even with info findings", async () => {
    const root = makeDir();
    try {
      const result = await capture(() =>
        integrationsCommand.run!({ args: { path: root, format: "json" } } as never)
      );
      expect(result.exit).toBe(EXIT.OK);
      const envelope = JSON.parse(result.stdout) as {
        ok: boolean;
        exitCode: number;
        findings: Array<{ code: string }>;
        data: {
          octocode: { available: boolean };
          codebaseMemory: { id: string; enabled: boolean; expectedRange: string };
        };
      };
      expect(envelope.ok).toBe(true);
      expect(envelope.exitCode).toBe(0);
      expect(envelope.data.octocode.available).toBe(false);
      expect(envelope.data.codebaseMemory.id).toBe("codebaseMemory");
      expect(envelope.data.codebaseMemory.enabled).toBe(true);
      expect(envelope.data.codebaseMemory.expectedRange).toBe(">=0.13 <0.14");
      expect(envelope.findings.map((item) => item.code)).toContain("INTEGRATION_UNAVAILABLE");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("text mode prints the integrations table", async () => {
    const root = makeDir();
    try {
      const result = await capture(() => integrationsCommand.run!({ args: { path: root, format: "text" } } as never));
      expect(result.exit).toBe(EXIT.OK);
      expect(result.stdout).toContain("MyGRACE integrations");
      expect(result.stdout).toContain("octocode");
      expect(result.stdout).toContain("archify");
      expect(result.stdout).toContain("agentReach");
      expect(result.stdout).toContain("codebaseMemory");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
