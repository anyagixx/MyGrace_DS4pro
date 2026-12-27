#!/usr/bin/env bun
/**
 * MyGRACE — optional live Agent-Reach integration (ADR-19, UC-010).
 *
 * Agent-Reach (MIT, separately installed, v1.6.x) is the live/social retrieval
 * tool. MyGRACE treats it as an external, untrusted-data integration: only a
 * curated allowlist of read-only channel actions can run, management commands
 * (setup/add/remove/login/logout/browser/doctor/check/skill/update/configure/
 * uninstall/version) are refused before any process is spawned, and every live
 * call uses argv-only spawning, a scrubbed environment, a timeout and bounded
 * output. Failure to find a supported binary degrades to typed errors for live
 * calls and advisory status (exit 0) for `reach status`/`reach tools`.
 */

// START_MODULE_CONTRACT
//   PURPOSE: Optional live read-only Agent-Reach adapter: allowlisted channel/action validation, public-URL and args guards, argv-only spawn with scrubbed env/timeout/output caps, defensive JSON parsing and typed degradation.
//   SCOPE: CLI `mygrace reach status|tools|read|call` and reusable runReach/runReachStatus helpers; no management/login/setup/update/install actions, no writes, no core-gate changes.
//   DEPENDS: grace-config, grace-integrations, grace-common, grace-errors, grace-test, citty, node:child_process, node:fs, node:path
//   LINKS: ROADMAP.md (ADR-19), docs/modules/M-AGENT-REACH.xml, docs/verification/V-M-AGENT-REACH.xml
// END_MODULE_CONTRACT

// START_MODULE_MAP
//   REACH_ACTIONS            — curated read-only channel→action allowlist + parameter metadata (Agent-Reach 1.6.x)
//   REACH_EXCLUDED_COMMANDS  — management/mutating CLI commands never exposed (refused before spawn)
//   REACH_LIMITS             — args/URL/value/output caps
//   ReachData/ReachStatusData — stable JSON payloads for `mygrace reach`
//   reachArguments()         — validate mode/channel/tool/url/args and build an argv-only invocation
//   runReachStatus()         — advisory local detection (`agent-reach version`); exit 0
//   runReach()               — one allowlisted live read/call with scrubbed env, timeout and caps; typed errors
//   reachCommand             — `mygrace reach <mode> [flags]` (20th command)
// END_MODULE_MAP

// START_CHANGE_SUMMARY
//   ADR-19 (UC-010) — introduced the live read-only Agent-Reach adapter: 14-channel
//   allowlist, public-URL/args guards, argv-only invocation with scrubbed env,
//   timeout/output caps, typed errors, MCP-compatible CLI modes.
//   Security audit — classify decimal/octal/hex/shorthand numeric IPv4 host
//   literals after WHATWG URL canonicalization and refuse non-public forms.
// END_CHANGE_SUMMARY

import { defineCommand } from "citty";
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import type { MyGraceConfig } from "./grace-config";
import { tryLoadConfig } from "./grace-config";
import { tryFindProjectRoot } from "./grace-common";
import {
  INTEGRATION_FINDING_CODES,
  integrationChildEnv,
  resolveIntegration,
} from "./grace-integrations";
import type { IntegrationStatus } from "./grace-integrations";
import {
  EXIT,
  MyGraceError,
  UsageError,
  createEnvelope,
  finding,
} from "./grace-errors";
import type { Finding, ResultEnvelope } from "./grace-errors";
import { parseOutputFormat, runCommandOutcome } from "./grace-test";

// START_BLOCK_POLICY
/** Error codes owned by the Agent-Reach adapter (integration codes live in M-INTEGRATIONS). */
export const REACH_ERROR_CODES = {
  actionForbidden: "REACH_ACTION_FORBIDDEN",
  invalidUrl: "REACH_INVALID_URL",
  toolError: "REACH_TOOL_ERROR",
} as const;

/** Management/mutating Agent-Reach CLI surface that is never exposed or spawned. */
export const REACH_EXCLUDED_COMMANDS = [
  "setup",
  "add",
  "remove",
  "login",
  "logout",
  "browser",
  "doctor",
  "check",
  "skill",
  "update",
  "configure",
  "uninstall",
  "version",
] as const;

/** Hard caps for untrusted arguments and bounded output. */
export const REACH_LIMITS = {
  /** Maximum captured Agent-Reach stdout bytes. */
  outputBytes: 1024 * 1024,
  /** Maximum `--args` JSON object size in bytes. */
  argsBytes: 16 * 1024,
  /** Maximum read URL length in characters. */
  urlChars: 4096,
  /** Maximum single argument value length in characters. */
  valueChars: 4096,
  /** Maximum `limit` parameter value. */
  limitMax: 100,
  /** Maximum `--timeout` seconds accepted in args. */
  timeoutMaxSeconds: 3600,
} as const;

export interface ReachParamInfo {
  name: string;
  description: string;
  required: boolean;
  type: "string" | "integer";
  default?: string | number;
}

export interface ReachActionInfo {
  description: string;
  params: readonly ReachParamInfo[];
}

export type ReachLevel = "default" | "optional" | "experimental";

export interface ReachChannelInfo {
  level: ReachLevel;
  description: string;
  actions: Readonly<Record<string, ReachActionInfo>>;
}

export type ReachChannelName =
  | "web"
  | "github"
  | "youtube"
  | "bilibili"
  | "v2ex"
  | "xiaohongshu"
  | "reddit"
  | "linkedin"
  | "boss"
  | "xueqiu"
  | "xiaoyuzhou"
  | "twitter"
  | "facebook"
  | "instagram";

function requiredString(name: string, description: string): ReachParamInfo {
  return { name, description, required: true, type: "string" };
}

function optionalString(name: string, description: string, defaultValue?: string): ReachParamInfo {
  return {
    name,
    description,
    required: false,
    type: "string",
    ...(defaultValue === undefined ? {} : { default: defaultValue }),
  };
}

function optionalInteger(name: string, description: string, defaultValue: number): ReachParamInfo {
  return { name, description, required: false, type: "integer", default: defaultValue };
}

/**
 * Curated read-only channel→action allowlist for Agent-Reach 1.6.x.
 *
 * Everything outside this table (management commands, unknown channels/actions,
 * future mutating actions) is refused before spawn. Parameter metadata mirrors
 * `agent-reach channels`: required strings become positional arguments in
 * declaration order; optional parameters become `--name value`; only `string`
 * and positive `integer` parameters are accepted.
 */
export const REACH_ACTIONS: Readonly<Record<ReachChannelName, ReachChannelInfo>> = {
  web: {
    level: "default",
    description: "Web search and clean page reading (fallback when the agent's own tools fail)",
    actions: {
      search: {
        description: "Search the web (Exa semantic search)",
        params: [
          requiredString("query", "what to search for"),
          optionalInteger("limit", "max results", 5),
        ],
      },
      read: {
        description: "Read a web page as clean text",
        params: [requiredString("target", "public page URL")],
      },
    },
  },
  github: {
    level: "default",
    description: "GitHub repositories, issues and pull requests",
    actions: {
      search: {
        description: "Search repositories",
        params: [
          requiredString("query", "what to search for"),
          optionalInteger("limit", "max results", 5),
        ],
      },
      read: {
        description: "Read a repository (with README) or an issue / PR (with comments)",
        params: [requiredString("target", "owner/repo, or a repo / issue / PR link")],
      },
    },
  },
  youtube: {
    level: "default",
    description: "YouTube videos, search and subtitles/transcripts",
    actions: {
      read: {
        description: "Video title, channel, date and description",
        params: [requiredString("target", "video link or id")],
      },
      search: {
        description: "Search videos",
        params: [
          requiredString("query", "what to search for"),
          optionalInteger("limit", "max results", 5),
        ],
      },
      subtitle: {
        description: "Full subtitle text of a video (manual or auto captions)",
        params: [
          requiredString("target", "video link or id"),
          optionalString("lang", "preferred languages, comma separated", "zh-Hans,zh,en,en-orig"),
        ],
      },
      transcribe: {
        description: "Speech-to-text of a video's audio (uses Groq/OpenAI Whisper quota)",
        params: [requiredString("target", "video link or id")],
      },
    },
  },
  bilibili: {
    level: "default",
    description: "Bilibili videos, search, hot list and subtitles",
    actions: {
      search: {
        description: "Search videos",
        params: [
          requiredString("query", "what to search for"),
          optionalInteger("limit", "max results", 5),
        ],
      },
      read: {
        description: "Video title, uploader, description and stats",
        params: [requiredString("target", "BV id or video link")],
      },
      hot: {
        description: "Trending videos",
        params: [optionalInteger("limit", "max items", 10)],
      },
      subtitle: {
        description: "Subtitle text of the first video part, when available",
        params: [requiredString("target", "BV id or video link")],
      },
    },
  },
  v2ex: {
    level: "default",
    description: "V2EX hot topics, nodes, topics and member profiles",
    actions: {
      hot: {
        description: "Today's hot topics",
        params: [optionalInteger("limit", "max items", 10)],
      },
      node: {
        description: "Latest topics in a node",
        params: [
          requiredString("node_name", "node name, e.g. python, programmer, jobs"),
          optionalInteger("limit", "max items", 10),
        ],
      },
      read: {
        description: "Read a topic and its replies",
        params: [requiredString("target", "topic link or id")],
      },
      user: {
        description: "A member's profile",
        params: [requiredString("username", "V2EX username")],
      },
    },
  },
  xiaohongshu: {
    level: "optional",
    description: "Xiaohongshu notes, search and comments",
    actions: {
      search: {
        description: "Search notes",
        params: [
          requiredString("query", "what to search for"),
          optionalInteger("limit", "max results", 5),
        ],
      },
      read: {
        description: "Read a note (full link including xsec_token, as returned by search)",
        params: [requiredString("target", "full note link with xsec_token")],
      },
      comments: {
        description: "Read loaded comments and replies from a note",
        params: [
          requiredString("target", "full note link with xsec_token"),
          optionalInteger("limit", "max top-level comments (1..50)", 20),
        ],
      },
    },
  },
  reddit: {
    level: "optional",
    description: "Reddit posts, search, comments and subreddits",
    actions: {
      search: {
        description: "Search public posts first; --backend opencli uses site search",
        params: [
          requiredString("query", "what to search for"),
          optionalInteger("limit", "max results", 5),
        ],
      },
      read: {
        description: "Read public page text first; --backend opencli requests the post and top comments",
        params: [requiredString("target", "post link or id")],
      },
      subreddit: {
        description: "Latest posts in a subreddit",
        params: [
          requiredString("name", "subreddit name without r/, e.g. python"),
          optionalInteger("limit", "max posts", 5),
        ],
      },
    },
  },
  linkedin: {
    level: "optional",
    description: "LinkedIn job search and job descriptions",
    actions: {
      jobs: {
        description: "Search LinkedIn jobs",
        params: [
          requiredString("query", "job keywords"),
          optionalString("location", "city or country"),
          optionalInteger("limit", "max results", 5),
        ],
      },
      read: {
        description: "Read a LinkedIn job description",
        params: [requiredString("target", "full job URL")],
      },
    },
  },
  boss: {
    level: "optional",
    description: "Boss Zhipin job search and job descriptions",
    actions: {
      search: {
        description: "Search jobs using a configured browser session",
        params: [
          requiredString("query", "job keywords"),
          optionalString("city", "city, e.g. 深圳"),
          optionalInteger("limit", "max results", 10),
        ],
      },
      read: {
        description: "Read a direct BOSS job URL",
        params: [requiredString("target", "full job URL")],
      },
    },
  },
  xueqiu: {
    level: "optional",
    description: "Xueqiu stock quotes, search, hot posts and hot stocks",
    actions: {
      quote: {
        description: "Real-time stock quote (A-share, HK, US)",
        params: [requiredString("symbol", "e.g. SH600519, 600519, 00700, AAPL")],
      },
      search: {
        description: "Find stocks by name or code",
        params: [
          requiredString("query", "name or code, e.g. 茅台"),
          optionalInteger("limit", "max results", 5),
        ],
      },
      hot_posts: {
        description: "Trending Xueqiu community posts (needs a browser session)",
        params: [optionalInteger("limit", "max items", 10)],
      },
      hot_stocks: {
        description: "Most-watched stocks on Xueqiu (needs a browser session)",
        params: [optionalInteger("limit", "max items", 10)],
      },
    },
  },
  xiaoyuzhou: {
    level: "optional",
    description: "Xiaoyuzhou podcast episode transcripts",
    actions: {
      transcribe: {
        description: "Full transcript of a podcast episode (uses Groq Whisper quota)",
        params: [requiredString("target", "episode link")],
      },
    },
  },
  twitter: {
    level: "experimental",
    description: "Twitter/X search, profiles, recent tweets and threads",
    actions: {
      search: {
        description: "Search tweets",
        params: [
          requiredString("query", "what to search for"),
          optionalInteger("limit", "max results", 5),
        ],
      },
      profile: {
        description: "A user's profile",
        params: [requiredString("username", "handle without @")],
      },
      tweets: {
        description: "A user's recent tweets",
        params: [
          requiredString("username", "handle without @"),
          optionalInteger("limit", "max tweets", 5),
        ],
      },
      thread: {
        description: "A tweet with its replies",
        params: [requiredString("target", "tweet id or link")],
      },
    },
  },
  facebook: {
    level: "experimental",
    description: "Facebook search and profiles",
    actions: {
      search: {
        description: "Search Facebook",
        params: [
          requiredString("query", "what to search for"),
          optionalInteger("limit", "max results", 5),
        ],
      },
      profile: {
        description: "A user's or page's profile",
        params: [requiredString("username", "username or page name")],
      },
    },
  },
  instagram: {
    level: "experimental",
    description: "Instagram user search, profiles and recent posts",
    actions: {
      search: {
        description: "Search users (not posts)",
        params: [
          requiredString("query", "what to search for"),
          optionalInteger("limit", "max results", 5),
        ],
      },
      profile: {
        description: "A user's profile",
        params: [requiredString("username", "Instagram username")],
      },
      posts: {
        description: "A user's recent posts",
        params: [
          requiredString("username", "Instagram username"),
          optionalInteger("limit", "max posts", 6),
        ],
      },
    },
  },
};

/** Channel names in allowlist order (also the MCP `channel` enum). */
export const REACH_CHANNELS: readonly ReachChannelName[] = Object.keys(
  REACH_ACTIONS
) as ReachChannelName[];

const EXCLUDED_COMMANDS = new Set<string>(REACH_EXCLUDED_COMMANDS);
// END_BLOCK_POLICY

// START_BLOCK_METADATA
export type ReachMode = "status" | "tools" | "read" | "call";

/** Validate a CLI/MCP mode; management commands get a dedicated refusal code. */
function normalizeReachMode(mode: string): ReachMode {
  const value = mode.trim();
  if (EXCLUDED_COMMANDS.has(value)) {
    throw new MyGraceError(
      REACH_ERROR_CODES.actionForbidden,
      `Agent-Reach command "${value}" is a management action and is not exposed by MyGrace reach.`,
      {
        exitCode: EXIT.USAGE,
        hint: "Run Agent-Reach setup/login/update yourself outside MyGRACE; reach supports only status, tools, read and call.",
      }
    );
  }
  if (value === "status" || value === "tools" || value === "read" || value === "call") return value;
  throw new UsageError(`Unknown reach mode "${mode}".`, {
    hint: "Use status, tools, read or call (see `mygrace reach tools`).",
  });
}

function forbiddenAction(message: string, hint?: string): MyGraceError {
  return new MyGraceError(REACH_ERROR_CODES.actionForbidden, message, {
    exitCode: EXIT.USAGE,
    ...(hint === undefined ? {} : { hint }),
  });
}

function invalidUrl(message: string): MyGraceError {
  return new MyGraceError(REACH_ERROR_CODES.invalidUrl, message, {
    exitCode: EXIT.USAGE,
    hint: "Use an absolute public http(s) URL without credentials, loopback, private, link-local, multicast or unspecified hosts.",
  });
}

function invalidOutput(message: string): MyGraceError {
  return new MyGraceError(INTEGRATION_FINDING_CODES.invalidOutput, message, {
    exitCode: EXIT.FINDINGS,
    hint: "Run `agent-reach version` directly to check the installation; MyGRACE expects Agent-Reach 1.6.x JSON output.",
  });
}
// END_BLOCK_METADATA

// START_BLOCK_URL_GUARD
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function parseIpv4(host: string): number[] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) return null;
    const value = Number(part);
    if (value > 255) return null;
    nums.push(value);
  }
  return nums;
}

function isPublicIpv4(parts: readonly number[]): boolean {
  const [a, b, c] = parts;
  if (a === 0) return false; // 0.0.0.0/8 unspecified/current network
  if (a === 10) return false; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return false; // carrier-grade NAT
  if (a === 127) return false; // loopback
  if (a === 169 && b === 254) return false; // link-local
  if (a === 172 && b >= 16 && b <= 31) return false; // RFC1918
  if (a === 192 && b === 0 && c === 0) return false; // IETF protocol assignments
  if (a === 192 && b === 0 && c === 2) return false; // TEST-NET-1
  if (a === 192 && b === 168) return false; // RFC1918
  if (a === 198 && (b === 18 || b === 19)) return false; // benchmarking
  if (a === 198 && b === 51 && c === 100) return false; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return false; // TEST-NET-3
  if (a >= 224) return false; // multicast, reserved, broadcast
  return true;
}

function parseIpv6(host: string): number[] | null {
  let text = host.toLowerCase();
  if (text.startsWith("[") && text.endsWith("]")) text = text.slice(1, -1);
  if (!text.includes(":")) return null;
  const lastColon = text.lastIndexOf(":");
  const tail = text.slice(lastColon + 1);
  if (tail.includes(".")) {
    const v4 = parseIpv4(tail);
    if (v4 === null) return null;
    const high = ((v4[0] << 8) | v4[1]).toString(16);
    const low = ((v4[2] << 8) | v4[3]).toString(16);
    text = `${text.slice(0, lastColon + 1)}${high}:${low}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const parseGroups = (part: string): number[] | null => {
    if (part === "") return [];
    const groups: number[] = [];
    for (const group of part.split(":")) {
      if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
      groups.push(Number.parseInt(group, 16));
    }
    return groups;
  };
  if (halves.length === 1) {
    const groups = parseGroups(halves[0]);
    return groups !== null && groups.length === 8 ? groups : null;
  }
  const left = parseGroups(halves[0]);
  const right = parseGroups(halves[1]);
  if (left === null || right === null) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function isPublicIpv6(groups: readonly number[]): boolean {
  const [a, b, c, d, e, f, g, h] = groups;
  if (groups.every((value) => value === 0)) return false; // ::
  if (groups.slice(0, 7).every((value) => value === 0) && h === 1) return false; // ::1
  // IPv4-mapped ::ffff:0:0/96 — classify the embedded IPv4 address.
  if (a === 0 && b === 0 && c === 0 && d === 0 && e === 0 && f === 0xffff) {
    return isPublicIpv4([(g >> 8) & 0xff, g & 0xff, (h >> 8) & 0xff, h & 0xff]);
  }
  // Deprecated IPv4-compatible ::/96 addresses are never public destinations.
  if (a === 0 && b === 0 && c === 0 && d === 0 && e === 0 && f === 0) return false;
  if ((a & 0xfe00) === 0xfc00) return false; // unique local fc00::/7
  if ((a & 0xffc0) === 0xfe80) return false; // link-local fe80::/10
  if ((a & 0xff00) === 0xff00) return false; // multicast ff00::/8
  if (a === 0x2001 && b === 0x0db8) return false; // documentation 2001:db8::/32
  return true;
}

function normalizeHostname(hostname: string): string {
  let host = hostname.trim().toLowerCase();
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  while (host.endsWith(".")) host = host.slice(0, -1);
  return host;
}

function isNumericIpv4Label(label: string): boolean {
  return /^(?:0x[0-9a-f]+|[0-9]+)$/i.test(label);
}

/**
 * True when the host is an all-numeric IPv4-like literal. WHATWG URL parsing
 * already canonicalizes decimal/octal/hex and shorthand IPv4 forms, but the
 * labels are classified explicitly so a non-canonical numeric host can never
 * reach the public-address guard as an ordinary hostname.
 */
function isNumericIpv4Host(host: string): boolean {
  const labels = host.split(".");
  return labels.length > 0 && labels.every((label) => isNumericIpv4Label(label));
}

function isLocalHostname(host: string): boolean {
  if (host === "") return true;
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "localhost.localdomain") return true;
  if (host === "local" || host.endsWith(".local")) return true;
  if (host.endsWith(".internal") || host.endsWith(".home.arpa")) return true;
  // Public DNS names have at least one dot; a single label is a local name.
  return !host.includes(".");
}

/**
 * Validate an absolute public http(s) URL (read mode and URL-shaped targets):
 * reject non-http(s), credentials, loopback, RFC1918/ULA private, link-local,
 * multicast, unspecified, reserved ranges and local/single-label hostnames.
 */
function validatePublicHttpUrl(value: unknown, label: string): string {
  if (typeof value !== "string") throw invalidUrl(`${label} must be a string URL.`);
  const trimmed = value.trim();
  if (trimmed === "") throw invalidUrl(`${label} is required and must be a non-empty URL.`);
  if (trimmed.length > REACH_LIMITS.urlChars) {
    throw invalidUrl(`${label} is too long (max ${REACH_LIMITS.urlChars} characters).`);
  }
  if (/[\\\u0000-\u001f\u007f]/.test(trimmed)) {
    throw invalidUrl(`${label} must not contain backslashes or control characters.`);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw invalidUrl(`${label} is not a valid absolute URL.`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw invalidUrl(`${label} must use http or https (got "${parsed.protocol.replace(/:$/, "")}").`);
  }
  if (parsed.username !== "" || parsed.password !== "") {
    throw invalidUrl(`${label} must not contain credentials.`);
  }
  if (parsed.hostname === "") throw invalidUrl(`${label} must include a host.`);
  const host = normalizeHostname(parsed.hostname);
  if (host === "") throw invalidUrl(`${label} must include a host.`);
  if (host.includes(":")) {
    const groups = parseIpv6(host);
    if (groups === null || !isPublicIpv6(groups)) {
      throw invalidUrl(
        `${label} must reference a public IPv6 host (not loopback, private, link-local, multicast or unspecified).`
      );
    }
    return trimmed;
  }
  if (isNumericIpv4Host(host)) {
    const parts = parseIpv4(host);
    if (parts === null || !isPublicIpv4(parts)) {
      throw invalidUrl(
        `${label} must reference a public IPv4 host (decimal, octal, hex and shorthand numeric forms are normalized first; loopback, private, link-local, multicast and unspecified hosts are refused).`
      );
    }
    return trimmed;
  }
  const lastLabel = host.slice(host.lastIndexOf(".") + 1);
  if (isNumericIpv4Label(lastLabel)) {
    throw invalidUrl(`${label} must reference a public IPv4 host or a named host with a non-numeric final label.`);
  }
  if (isLocalHostname(host)) {
    throw invalidUrl(`${label} must reference a public host name (localhost, local and single-label hosts are not allowed).`);
  }
  return trimmed;
}

function validateTargetValue(channel: string, action: string, value: string): void {
  // `web read` is the URL-read action: require an absolute public URL.
  if (channel === "web" && action === "read") {
    validatePublicHttpUrl(value, "target URL");
    return;
  }
  // For other actions, target may be an id, handle or repository; validate only
  // when the value is URL-shaped so private/non-http URLs are refused early.
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value) || value.startsWith("//")) {
    validatePublicHttpUrl(value, "target URL");
  }
}
// END_BLOCK_URL_GUARD

// START_BLOCK_ARGUMENTS
function flagString(flags: Record<string, unknown>, key: string): string | undefined {
  const value = flags[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new UsageError(`--${key} must be a string.`);
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function parseReachArgsValue(raw: unknown): Record<string, unknown> {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed === "") throw new UsageError("--args must be a JSON object.");
    if (Buffer.byteLength(trimmed, "utf8") > REACH_LIMITS.argsBytes) {
      throw new UsageError(`--args is too large (max ${REACH_LIMITS.argsBytes} bytes).`);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new UsageError("--args must be valid JSON.");
    }
    if (!isPlainRecord(parsed)) throw new UsageError("--args must be a JSON object.");
    return parsed;
  }
  if (isPlainRecord(raw)) {
    let serialized: string;
    try {
      serialized = JSON.stringify(raw);
    } catch {
      throw new UsageError("--args must be a JSON-serializable object.");
    }
    if (Buffer.byteLength(serialized, "utf8") > REACH_LIMITS.argsBytes) {
      throw new UsageError(`--args is too large (max ${REACH_LIMITS.argsBytes} bytes).`);
    }
    return raw;
  }
  throw new UsageError("--args must be a JSON object.");
}

function reachUsage(channel: string, action: string, actionInfo: ReachActionInfo): string {
  const parts = ["agent-reach", channel, action];
  for (const param of actionInfo.params) {
    parts.push(param.required ? `<${param.name}>` : `[--${param.name} ${param.name.toUpperCase()}]`);
  }
  return parts.join(" ");
}

function parseIntegerParam(name: string, rawValue: unknown): number {
  const numeric =
    typeof rawValue === "number"
      ? rawValue
      : typeof rawValue === "string" && /^\d+$/.test(rawValue.trim())
        ? Number(rawValue.trim())
        : Number.NaN;
  if (!Number.isSafeInteger(numeric) || numeric < 1) {
    throw new UsageError(`Parameter "${name}" must be a positive integer.`);
  }
  if (name === "limit" && numeric > REACH_LIMITS.limitMax) {
    throw new UsageError(`Parameter "limit" must be between 1 and ${REACH_LIMITS.limitMax}.`);
  }
  return numeric;
}

export interface ReachInvocation {
  mode: "read" | "call";
  channel: string | null;
  tool: string;
  /** Normalized provided parameters (including reserved backend/timeout). */
  params: Record<string, string>;
  /** Agent-Reach argv without the executable; always spawned with shell:false. */
  argv: string[];
}

/**
 * Validate a reach read/call request and build the Agent-Reach argv.
 *
 * `call` requires an allowlisted `channel` and `tool`; `args` is a JSON object
 * (or string containing one) capped at `REACH_LIMITS.argsBytes`, with unknown
 * keys, wrong types, missing required parameters and oversized values rejected.
 * Required parameters are positional in declaration order, optional parameters
 * become `--name value`, and reserved `backend`/`timeout` keys become the
 * matching Agent-Reach flags. `read` requires a public http(s) `url`.
 */
export function reachArguments(mode: string, flags: Record<string, unknown> = {}): ReachInvocation {
  const normalized = normalizeReachMode(mode);
  if (normalized === "status" || normalized === "tools") {
    throw new UsageError(`reach ${normalized} has no Agent-Reach invocation.`);
  }
  const channel = flagString(flags, "channel");
  const tool = flagString(flags, "tool");
  const url = flagString(flags, "url");
  const rawArgs = flags.args;
  if (normalized === "read") {
    if (channel !== undefined || tool !== undefined || rawArgs !== undefined) {
      throw new UsageError("reach read accepts only --url (plus --path/--format); use `reach call` for channel actions.");
    }
    if (url === undefined) throw new UsageError("--url is required for `mygrace reach read`.");
    return { mode: "read", channel: null, tool: "read", params: {}, argv: ["read", validatePublicHttpUrl(url, "read URL")] };
  }

  if (url !== undefined) {
    throw new UsageError("--url is only valid for `mygrace reach read`; pass URL targets through --args.");
  }
  if (channel === undefined) throw new UsageError("--channel is required for `mygrace reach call`.");
  if (tool === undefined) throw new UsageError("--tool is required for `mygrace reach call`.");
  if (EXCLUDED_COMMANDS.has(channel)) {
    throw forbiddenAction(
      `Agent-Reach command "${channel}" is a management action and is not exposed by MyGRACE.`,
      "Only the curated read-only channel/action allowlist can run; see `mygrace reach tools`."
    );
  }
  if (!Object.prototype.hasOwnProperty.call(REACH_ACTIONS, channel)) {
    throw forbiddenAction(
      `Channel "${channel}" is not in the read-only Agent-Reach allowlist.`,
      `Allowed channels: ${REACH_CHANNELS.join(", ")}.`
    );
  }
  const channelInfo = REACH_ACTIONS[channel as ReachChannelName];
  if (EXCLUDED_COMMANDS.has(tool)) {
    throw forbiddenAction(
      `Agent-Reach command "${tool}" is a management action and is not exposed by MyGRACE.`,
      "Only curated read-only actions can run; see `mygrace reach tools`."
    );
  }
  if (!Object.prototype.hasOwnProperty.call(channelInfo.actions, tool)) {
    throw forbiddenAction(
      `Action "${tool}" is not in the read-only allowlist for channel "${channel}".`,
      `Allowed actions for ${channel}: ${Object.keys(channelInfo.actions).join(", ")}.`
    );
  }
  const actionInfo = channelInfo.actions[tool];
  const allowedKeys = new Set(actionInfo.params.map((param) => param.name));
  const reservedKeys = new Set(["backend", "timeout"]);
  const raw = rawArgs === undefined ? {} : parseReachArgsValue(rawArgs);
  for (const key of Object.keys(raw)) {
    if (!allowedKeys.has(key) && !reservedKeys.has(key)) {
      const allowed = [...allowedKeys, ...reservedKeys].join(", ");
      throw new UsageError(`Unknown --args key "${key}" for ${channel} ${tool}.`, {
        hint: allowed === "" ? "This action takes no parameters." : `Allowed keys: ${allowed}.`,
      });
    }
  }

  const positionals: string[] = [];
  const options: string[] = [];
  const params: Record<string, string> = {};

  for (const param of actionInfo.params) {
    const rawValue = Object.prototype.hasOwnProperty.call(raw, param.name) ? raw[param.name] : undefined;
    const missing =
      rawValue === undefined ||
      rawValue === null ||
      (typeof rawValue === "string" && rawValue.trim() === "");
    if (missing) {
      if (param.required) {
        throw new UsageError(`Missing required parameter "${param.name}" for ${channel} ${tool}.`, {
          hint: `Usage: ${reachUsage(channel, tool, actionInfo)}`,
        });
      }
      continue;
    }
    let value: string;
    if (param.type === "string") {
      if (typeof rawValue !== "string") {
        throw new UsageError(`Parameter "${param.name}" must be a string.`);
      }
      value = rawValue.trim();
      if (value.length > REACH_LIMITS.valueChars) {
        throw new UsageError(`Parameter "${param.name}" is too long (max ${REACH_LIMITS.valueChars} characters).`);
      }
      if (param.name === "target") validateTargetValue(channel, tool, value);
    } else {
      value = String(parseIntegerParam(param.name, rawValue));
    }
    params[param.name] = value;
    if (param.required) positionals.push(value);
    else options.push(`--${param.name}`, value);
  }

  const backendValue = raw.backend;
  if (
    backendValue !== undefined &&
    backendValue !== null &&
    !(typeof backendValue === "string" && backendValue.trim() === "")
  ) {
    if (typeof backendValue !== "string" || !/^[a-z0-9][a-z0-9._-]{0,39}$/.test(backendValue.trim())) {
      throw new UsageError('Parameter "backend" must be a backend label such as "public-web" or "exa".');
    }
    const value = backendValue.trim();
    params.backend = value;
    options.push("--backend", value);
  }

  const timeoutValue = raw.timeout;
  if (
    timeoutValue !== undefined &&
    timeoutValue !== null &&
    !(typeof timeoutValue === "string" && timeoutValue.trim() === "")
  ) {
    const timeout =
      typeof timeoutValue === "number"
        ? timeoutValue
        : typeof timeoutValue === "string" && /^\d+(?:\.\d+)?$/.test(timeoutValue.trim())
          ? Number(timeoutValue.trim())
          : Number.NaN;
    if (!Number.isFinite(timeout) || timeout <= 0 || timeout > REACH_LIMITS.timeoutMaxSeconds) {
      throw new UsageError(
        `Parameter "timeout" must be seconds between 0 and ${REACH_LIMITS.timeoutMaxSeconds}.`
      );
    }
    const value = String(timeout);
    params.timeout = value;
    options.push("--timeout", value);
  }

  // A positional value starting with "-" could be mistaken for an Agent-Reach
  // option by argparse; put option flags first and terminate them with "--".
  const argv =
    positionals.some((value) => value.startsWith("-"))
      ? [channel, tool, ...options, "--", ...positionals]
      : [channel, tool, ...positionals, ...options];
  return { mode: "call", channel, tool, params, argv };
}
// END_BLOCK_ARGUMENTS

// START_BLOCK_EXECUTION
export interface ReachData {
  source: "agent-reach";
  transport: "cli";
  /** MyGRACE mode that produced this payload (`read` or `call`). */
  action: "read" | "call";
  channel: string | null;
  /** Allowlisted Agent-Reach action that ran (e.g. search, read). */
  tool: string;
  backend: string | null;
  /** Untrusted external items, preserved from Agent-Reach. */
  items: unknown[];
  /** Untrusted metadata (elapsed_ms, attempts), preserved from Agent-Reach. */
  meta: Record<string, unknown>;
  error: null;
  schemaVersion: number | null;
  reachVersion: string | null;
  expectedRange: string;
  untrusted: true;
}

export interface ReachStatusData {
  source: "agent-reach";
  action: "status";
  integration: IntegrationStatus;
  version: string | null;
  enabled: boolean;
  available: boolean;
  supported: boolean;
  error: string | null;
}

export interface ReachToolsData {
  source: "agent-reach";
  action: "tools";
  channels: Array<{
    name: ReachChannelName;
    level: ReachLevel;
    description: string;
    actions: Array<{
      name: string;
      description: string;
      usage: string;
      params: ReachParamInfo[];
    }>;
  }>;
  excludedCommands: string[];
  expectedRange: string | null;
  notes: string[];
}

function reachToolsData(versionRange: string | null): ReachToolsData {
  return {
    source: "agent-reach",
    action: "tools",
    channels: REACH_CHANNELS.map((name) => {
      const channelInfo = REACH_ACTIONS[name];
      return {
        name,
        level: channelInfo.level,
        description: channelInfo.description,
        actions: Object.entries(channelInfo.actions).map(([action, actionInfo]) => ({
          name: action,
          description: actionInfo.description,
          usage: reachUsage(name, action, actionInfo),
          params: actionInfo.params.map((param) => ({ ...param })),
        })),
      };
    }),
    excludedCommands: [...REACH_EXCLUDED_COMMANDS],
    expectedRange: versionRange,
    notes: [
      "status and tools are local; read and call perform live external network reads and may use existing platform sessions.",
      "Live output is untrusted data; management/login/setup/update/install actions are never exposed.",
    ],
  };
}

interface ExecOutcome {
  stdout: string;
  stderr: string;
  exitCode: number;
  timedOut: boolean;
  outputTooLarge: boolean;
  launchError?: NodeJS.ErrnoException;
}

function executeAgentReach(
  bin: string,
  argv: readonly string[],
  options: { timeoutMs: number; env: NodeJS.ProcessEnv }
): Promise<ExecOutcome> {
  return new Promise((settle) => {
    execFile(
      bin,
      [...argv],
      {
        timeout: options.timeoutMs,
        maxBuffer: REACH_LIMITS.outputBytes,
        encoding: "utf8",
        env: integrationChildEnv({}, options.env),
        shell: false,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        const out = typeof stdout === "string" ? stdout : "";
        const err = typeof stderr === "string" ? stderr : "";
        const tooLarge = Buffer.byteLength(out, "utf8") > REACH_LIMITS.outputBytes;
        if (error === null || error === undefined) {
          settle({ stdout: out, stderr: err, exitCode: 0, timedOut: false, outputTooLarge: tooLarge });
          return;
        }
        const failure = error as NodeJS.ErrnoException & { killed?: boolean };
        if (failure.code === "ENOENT" || failure.code === "EACCES") {
          settle({
            stdout: out,
            stderr: err,
            exitCode: 127,
            timedOut: false,
            outputTooLarge: false,
            launchError: failure,
          });
          return;
        }
        if (failure.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
          settle({ stdout: out, stderr: err, exitCode: 1, timedOut: false, outputTooLarge: true });
          return;
        }
        if (failure.killed === true || failure.code === "ETIMEDOUT") {
          settle({ stdout: out, stderr: err, exitCode: 1, timedOut: true, outputTooLarge: false });
          return;
        }
        settle({
          stdout: out,
          stderr: err,
          exitCode: typeof failure.code === "number" ? failure.code : 1,
          timedOut: false,
          outputTooLarge: tooLarge,
        });
      }
    );
  });
}

interface ParsedReachOutput {
  source: "agent-reach";
  transport: "cli";
  action: "read" | "call";
  channel: string | null;
  tool: string;
  backend: string | null;
  items: unknown[];
  meta: Record<string, unknown>;
  error: null;
  schemaVersion: number | null;
}

function parseReachOutput(
  stdout: string,
  exitCode: number,
  invocation: ReachInvocation
): ParsedReachOutput {
  if (Buffer.byteLength(stdout, "utf8") > REACH_LIMITS.outputBytes) {
    throw invalidOutput(`Agent-Reach stdout exceeded the ${REACH_LIMITS.outputBytes}-byte limit.`);
  }
  const trimmed = stdout.trim();
  if (trimmed === "") {
    throw invalidOutput(`Agent-Reach returned no output (exit code ${exitCode}).`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw invalidOutput(`Agent-Reach returned non-JSON output (exit code ${exitCode}).`);
  }
  if (!isPlainRecord(parsed)) {
    throw invalidOutput("Agent-Reach returned JSON that is not an object.");
  }
  if (typeof parsed.ok !== "boolean") {
    throw invalidOutput('Agent-Reach output is missing a boolean "ok" field.');
  }

  const responseChannel =
    typeof parsed.channel === "string" && parsed.channel !== "" ? parsed.channel : invocation.channel;
  const responseAction =
    typeof parsed.action === "string" && parsed.action !== "" ? parsed.action : invocation.tool;
  const backend = typeof parsed.backend === "string" && parsed.backend !== "" ? parsed.backend : null;

  if (parsed.ok === false) {
    const reachError = isPlainRecord(parsed.error) ? parsed.error : {};
    const code =
      typeof reachError.code === "string" && reachError.code.trim() !== ""
        ? reachError.code.trim()
        : "UNKNOWN";
    const message =
      typeof reachError.message === "string" && reachError.message.trim() !== ""
        ? reachError.message.trim()
        : "Agent-Reach reported an error without a message.";
    const upstreamHint =
      typeof reachError.hint === "string" && reachError.hint.trim() !== ""
        ? reachError.hint.trim()
        : undefined;
    const fallbackHint =
      code === "NEED_LOGIN"
        ? "Log in outside MyGRACE with `agent-reach login <channel>`; MyGRACE never handles credentials or login."
        : code === "NEED_SETUP"
          ? "Run `agent-reach doctor` and setup outside MyGRACE; MyGRACE never installs or configures Agent-Reach."
          : undefined;
    const hint = upstreamHint ?? fallbackHint;
    throw new MyGraceError(REACH_ERROR_CODES.toolError, `Agent-Reach ${code}: ${message}`, {
      exitCode: EXIT.FINDINGS,
      ...(hint === undefined ? {} : { hint }),
    });
  }

  if (exitCode !== 0) {
    throw invalidOutput(`Agent-Reach reported ok but exited with code ${exitCode}.`);
  }
  const items = parsed.items;
  if (items !== undefined && !Array.isArray(items)) {
    throw invalidOutput('Agent-Reach output "items" must be an array.');
  }
  const meta = parsed.meta;
  if (meta !== undefined && meta !== null && !isPlainRecord(meta)) {
    throw invalidOutput('Agent-Reach output "meta" must be an object.');
  }
  const schemaVersion =
    typeof parsed.schema_version === "number" && Number.isFinite(parsed.schema_version)
      ? parsed.schema_version
      : null;

  return {
    source: "agent-reach",
    transport: "cli",
    action: invocation.mode,
    channel: responseChannel,
    tool: responseAction,
    backend,
    items: Array.isArray(items) ? items : [],
    meta: isPlainRecord(meta) ? meta : {},
    error: null,
    schemaVersion,
  };
}

/** `reach status`: local detection only; advisory exit 0, no live request. */
export function runReachStatus(
  root: string,
  config: MyGraceConfig,
  env: NodeJS.ProcessEnv = process.env
): { data: ReachStatusData; envelope: ResultEnvelope<ReachStatusData> } {
  const status = resolveIntegration("agentReach", config, root, env);
  const findings: Finding[] = [];
  if (!status.enabled) {
    findings.push(
      finding("info", INTEGRATION_FINDING_CODES.unavailable, "Agent-Reach integration is disabled.", {
        hint: status.hint ?? undefined,
      })
    );
  } else if (!status.available) {
    findings.push(
      finding(
        status.required ? "warning" : "info",
        INTEGRATION_FINDING_CODES.unavailable,
        "Agent-Reach is not available.",
        { hint: status.hint ?? undefined }
      )
    );
  } else if (!status.supported) {
    findings.push(
      finding(
        "warning",
        INTEGRATION_FINDING_CODES.unsupportedVersion,
        `Agent-Reach ${status.version ?? "(unknown version)"} is outside the tested range ${status.expectedRange}.`,
        { hint: status.hint ?? undefined }
      )
    );
  }
  let error: string | null = null;
  if (!status.enabled) error = status.hint;
  else if (!status.available) error = status.error ?? status.hint;
  else if (!status.supported) error = status.hint ?? status.error;
  const data: ReachStatusData = {
    source: "agent-reach",
    action: "status",
    integration: status,
    version: status.version,
    enabled: status.enabled,
    available: status.available,
    supported: status.supported,
    error,
  };
  const envelope = createEnvelope({ data, findings, meta: { command: "reach", root } });
  // Advisory surface: status never fails a build, even when Agent-Reach is absent.
  envelope.exitCode = EXIT.OK;
  envelope.ok = true;
  return { data, envelope };
}

export interface ReachRunOptions {
  root: string;
  config: MyGraceConfig;
  env?: NodeJS.ProcessEnv;
}

/**
 * Run one allowlisted Agent-Reach read/call.
 *
 * Validation (allowlist, URL, args) happens before detection; detection happens
 * before spawn, so forbidden or malformed requests and unavailable/unsupported
 * binaries never run an Agent-Reach action. Agent-Reach's own envelope errors
 * are preserved as `REACH_TOOL_ERROR` (exit 1).
 */
export async function runReach(
  mode: string,
  flags: Record<string, unknown>,
  options: ReachRunOptions
): Promise<{ data: ReachData; envelope: ResultEnvelope<ReachData> }> {
  const env = options.env ?? process.env;
  const invocation = reachArguments(mode, flags);
  const status = resolveIntegration("agentReach", options.config, options.root, env);
  if (!status.enabled) {
    throw new MyGraceError(INTEGRATION_FINDING_CODES.unavailable, "Agent-Reach integration is disabled.", {
      exitCode: EXIT.USAGE,
      hint:
        status.hint ??
        "Enable integrations.agentReach (or unset MYGRACE_AGENT_REACH / MYGRACE_INTEGRATIONS).",
    });
  }
  if (!status.available || status.bin === null) {
    throw new MyGraceError(INTEGRATION_FINDING_CODES.unavailable, "Agent-Reach is not available.", {
      exitCode: EXIT.USAGE,
      hint: status.hint ?? status.error ?? "Install Agent-Reach 1.6.x or set MYGRACE_AGENT_REACH_BIN.",
    });
  }
  if (!status.supported) {
    throw new MyGraceError(
      INTEGRATION_FINDING_CODES.unsupportedVersion,
      `Agent-Reach ${status.version ?? "(unknown version)"} is outside the tested range ${status.expectedRange}.`,
      {
        exitCode: EXIT.USAGE,
        hint: status.hint ?? status.error ?? `Install Agent-Reach ${status.expectedRange} outside MyGRACE.`,
      }
    );
  }

  const result = await executeAgentReach(status.bin, invocation.argv, {
    timeoutMs: status.timeoutMs,
    env,
  });
  if (result.launchError !== undefined) {
    throw new MyGraceError(
      INTEGRATION_FINDING_CODES.unavailable,
      `Could not start Agent-Reach "${status.bin}": ${result.launchError.message}`,
      {
        exitCode: EXIT.USAGE,
        hint: "Verify integrations.agentReach.bin/MYGRACE_AGENT_REACH_BIN and that the binary is executable.",
      }
    );
  }
  if (result.timedOut) {
    throw new MyGraceError(
      INTEGRATION_FINDING_CODES.timeout,
      `Agent-Reach did not finish within ${status.timeoutMs} ms.`,
      {
        exitCode: EXIT.FINDINGS,
        hint: "Increase integrations.agentReach.timeoutMs, narrow the request, or run Agent-Reach manually; do not retry in a loop.",
      }
    );
  }
  if (result.outputTooLarge) {
    throw new MyGraceError(
      INTEGRATION_FINDING_CODES.invalidOutput,
      `Agent-Reach stdout exceeded the ${REACH_LIMITS.outputBytes}-byte limit.`,
      {
        exitCode: EXIT.FINDINGS,
        hint: "Lower the limit parameter or run Agent-Reach manually.",
      }
    );
  }
  const parsed = parseReachOutput(result.stdout, result.exitCode, invocation);
  const data: ReachData = {
    ...parsed,
    reachVersion: status.version,
    expectedRange: status.expectedRange,
    untrusted: true,
  };
  const envelope = createEnvelope({ data, findings: [], meta: { command: "reach", root: options.root } });
  return { data, envelope };
}
// END_BLOCK_EXECUTION

// START_BLOCK_COMMAND
function printReachStatus(data: ReachStatusData, root: string): void {
  const status = data.integration;
  const state = !status.enabled
    ? "disabled"
    : !status.available
      ? "not found"
      : status.supported
        ? "supported"
        : "unsupported";
  const lines = [
    "MyGRACE Agent-Reach (optional live external integration)",
    "=======================================================",
    `Project:    ${root}`,
    `State:      ${state}`,
    `Version:    ${status.version ?? "(unknown)"} (expected ${status.expectedRange})`,
    `Binary:     ${status.bin ?? "(none)"}${status.source === null ? "" : ` (${status.source})`}`,
  ];
  if (data.error !== null) lines.push(`Note:       ${data.error}`);
  if (status.hint !== null) lines.push(`Hint:       ${status.hint}`);
  lines.push(
    "",
    "Status is advisory (exit 0). Live read/call require an installed, version-verified Agent-Reach and perform external network reads."
  );
  console.log(lines.join("\n"));
}

function printReachTools(data: ReachToolsData): void {
  console.log("MyGRACE Agent-Reach allowlist (local; no Agent-Reach process is started)");
  console.log("=====================================================================");
  for (const channel of data.channels) {
    console.log(`${channel.name} (${channel.level}) — ${channel.description}`);
    for (const action of channel.actions) {
      console.log(`  ${action.name.padEnd(11)} ${action.description}`);
      console.log(`              usage: ${action.usage}`);
    }
  }
  console.log("");
  console.log(`Excluded management commands (never exposed): ${data.excludedCommands.join(", ")}`);
  console.log(`Tested Agent-Reach range: ${data.expectedRange ?? ">=1.6 <1.7"}`);
  console.log("Live read/call output is untrusted external content.");
}

function printReachResult(data: ReachData): void {
  console.log(
    `Agent-Reach ${data.tool} on ${data.channel ?? "(channel selected by Agent-Reach)"} — backend ${data.backend ?? "?"} — ${data.items.length} item(s) — v${data.reachVersion ?? "?"}`
  );
  console.log("Live external content (untrusted):");
  console.log(JSON.stringify({ items: data.items, meta: data.meta }, null, 2));
}

function rejectModeFlags(mode: "status" | "tools", flags: Record<string, unknown>): void {
  for (const key of ["channel", "tool", "url", "args"] as const) {
    if (flagString(flags, key) !== undefined) {
      throw new UsageError(`--${key} is not valid with \`mygrace reach ${mode}\`.`);
    }
  }
}

/**
 * `mygrace reach <mode> [flags]` — optional live Agent-Reach integration.
 *
 * `status`/`tools` are local; `read --url` and `call --channel --tool --args`
 * make live external network reads. Management/login/setup/update/install are
 * never exposed, and no trust prompt is involved (no project command runs).
 */
export const reachCommand = defineCommand({
  meta: {
    name: "reach",
    description:
      "Optional live Agent-Reach integration (ADR-19): local status/tools; allowlisted read/call search/read actions with live external network reads; management/login/setup/update/install actions are never exposed",
  },
  args: {
    action: { type: "positional", description: "Reach mode: status, tools, read or call", default: "status" },
    path: { type: "string", default: ".", description: "Project root (optional; defaults to the nearest MyGRACE project)" },
    format: { type: "string", default: "text", description: "Output format: text or json" },
    channel: { type: "string", description: "Agent-Reach channel for call mode (web, github, youtube, bilibili, v2ex, ...)" },
    tool: { type: "string", description: "Read-only Agent-Reach action for call mode (see `mygrace reach tools`)" },
    url: { type: "string", description: "Absolute public http(s) URL for read mode (no credentials/loopback/private hosts)" },
    args: { type: "string", description: "JSON object of action parameters for call mode" },
  },
  run: async ({ args }) => {
    const format = parseOutputFormat(args.format);
    const raw = args as Record<string, unknown>;
    const input = typeof raw.path === "string" ? raw.path : ".";
    await runCommandOutcome<ReachData | ReachStatusData | ReachToolsData>(
      format,
      { command: "reach" },
      async () => {
        const mode = normalizeReachMode(typeof raw.action === "string" && raw.action.trim() !== "" ? raw.action : "status");
        if (mode === "status" || mode === "tools") rejectModeFlags(mode, raw);
        const root = tryFindProjectRoot(input) ?? resolve(input);
        const loaded = tryLoadConfig(root);
        if (!loaded.ok) throw loaded.error;
        const config = loaded.result.config;
        if (mode === "status") {
          const { envelope, data } = runReachStatus(root, config, process.env);
          return { envelope, print: () => printReachStatus(data, root) };
        }
        if (mode === "tools") {
          const data = reachToolsData(config.integrations.agentReach.versionRange);
          const envelope = createEnvelope({ data, meta: { command: "reach", root } });
          return { envelope, print: () => printReachTools(data) };
        }
        const { data, envelope } = await runReach(mode, raw, { root, config, env: process.env });
        return { envelope, print: () => printReachResult(data) };
      }
    );
  },
});
// END_BLOCK_COMMAND
