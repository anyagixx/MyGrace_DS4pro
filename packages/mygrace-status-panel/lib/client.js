/**
 * MyGRACE status-panel — browser half (LIVE status card).
 *
 * Registers a live card in the DSH web sidebar (`sidebar.footer.action` slot).
 * The card uses the root-scoped DSH standard prop `useSessions` (a
 * `SnapshotSelectorHook<SessionListState>` from the session controller) to
 * derive the active main-view session's workspace/worktree directory, then
 * fetches `api/mygrace.status?path=<encoded cwd>` when that directory is known.
 * It falls back to `api/mygrace.status` (server-side resolution) when the hook
 * or active session cwd is absent. It refetches every 30 s, when the tab
 * becomes visible again, and immediately when the active workspace/worktree
 * changes; in-flight requests are aborted and stale responses ignored.
 *
 * It renders module/phase/verification counts, lint badges, the ADR-1 trust
 * verdict, a project label (basename) with the full reported path in the
 * tooltip, and a freshness timestamp; any failure (host route missing/404,
 * non-JSON, `{ok:false,...}`) becomes a compact
 * "MyGRACE: not connected — <reason>" line instead of breaking the GUI.
 *
 * DSH API verification (0.2.x): `sidebar.footer.action` is a root-scoped list
 * slot whose owner props only carry `{wide}`; the renderer also passes the
 * root standard kit, including `useSessions`. See
 * `dsh-client-ui-sidebar/src/client/contract/slots.ts` (`sidebar.footer.action`),
 * `dsh-client-ui-session/src/client/index.ts` (`ctx.slots.provideRoot({hooks:
 * {sessions}})` + `GlobalStandardProps.useSessions`),
 * `dsh-client-ui-renderer/src/client/scoped-slots.tsx` (standard kit spread
 * into every root entry) and
 * `dsh-cordis-client-runner/src/client/slot-catalog.ts` (the slot lists
 * `useSessions` among its standard props). Retained main-view rows are the rows
 * in `SessionListState.byId` whose `retainedBy.mainView > 0`; the first row
 * with a directory wins. A row's directory is
 * `projectionsBySession[id].values.workingDirectory` (a worktree move records
 * `workspace-root/change`), else
 * `byId[id].projectionValues.workingDirectory`, else `Summary.cwd` — the same
 * precedence as DSH's `selectSessionDirectory`.
 *
 * No build step and no package dependencies: the factory uses only the seed
 * modules provided by the DSH web shell (`react`, `react/jsx-runtime`) and the
 * client runtime's `slots` service. The bundle format and slot registration
 * follow DSH's own client plugins (`window.__ModuleLoader__.load` /
 * `ctx.slots.inject` + `ctx.slots.register`), see
 * `dsh-agent-preset/skills/cordis-plugin-development/templates/decoration/`.
 */

// START_MODULE_CONTRACT
//   PURPOSE: Render live MyGRACE health for the active DSH workspace/worktree in the web sidebar and keep it fresh without user action.
//   SCOPE: One sidebar card; active-session cwd selection; fetch/poll/visibility lifecycle with abort; no writes, no host imports.
//   DEPENDS: DSH web shell seeds (react, react/jsx-runtime), root standard prop `useSessions`, `slots` client service, host route /api/mygrace.status
//   LINKS: ROADMAP.md, docs/requirements.xml (UC-012), lib/status-payload.js (payload schema), lib/index.js (route)
// END_MODULE_CONTRACT

// START_MODULE_MAP
//   STATUS_ROUTE       — document-relative fetch URL ("api/mygrace.status")
//   REFRESH_MS         — 30 s background refresh
//   selectActiveSessionCwd(state) — active main-view session's directory from the useSessions snapshot
//   sessionDirectoryOf(state,id)  — workingDirectory projection -> summary projection -> Summary.cwd
//   statusUrl(cwd)     — status URL with encoded ?path=, or the plain route when no cwd is known
//   projectPath()      — full reported project path (payload.project, else active cwd)
//   projectLabel()     — compact project basename for the card/tooltip
//   useActiveWorkspaceCwd() — reads the root `useSessions` prop; undefined fallback
//   useLiveStatus(url) — mount/interval/visibility fetch lifecycle (abort + stale guard, resets on url change)
//   LiveStatusCard     — collapsed monogram + expanded live card with project label
//   apply()            — registers the card in sidebar.footer.action
// END_MODULE_MAP

// START_CHANGE_SUMMARY
//   v1.3 (Wave 4.1): static decorative text replaced with the live card:
//   real data, polling, trust/lint badges, freshness and a safe error state.
//   v4.22.0 (UC-012): follows the active DSH workspace/worktree via the root
//   `useSessions` standard prop, sends ?path=<encoded cwd>, aborts stale
//   requests and refetches on workspace switch, shows the project label.
//   Unreleased: selectActiveSessionCwd scans every retained main-view row in
//   `byId` order, skipping rows that have no directory.
// END_CHANGE_SUMMARY

window.__ModuleLoader__.load({
  id: "mygrace-status-panel",
  factory: function (require) {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    var React = require("react");
    var jsxRuntime = require("react/jsx-runtime");

    var inject = ["slots"];

    /**
     * Document-relative URL: DSH serves API routes relative to the document
     * (`/api/...` in code becomes `api/...` in the browser bundle — the same
     * conversion as `dsh-client-ui-deliverables/lib/client.js`).
     */
    var STATUS_ROUTE = "/api/mygrace.status".slice(1);
    var REFRESH_MS = 30000;
    var COLORS = {
      text: "var(--dsw-alias-label-primary, #e8eaf0)",
      dim: "var(--dsw-alias-label-secondary, #9aa3b2)",
      bg: "var(--dsw-alias-bg-l2, #1b1f27)",
      ok: "#3fb950",
      warn: "#d29922",
      error: "#f85149",
      accent: "#6aa9ff",
    };

    /** @param {unknown} value @returns {string} */
    function messageOf(value) {
      return value instanceof Error ? value.message : String(value);
    }

    /** @param {unknown} value @returns {string} trimmed string, or "" for non-strings */
    function trimmedString(value) {
      return typeof value === "string" ? value.trim() : "";
    }

    /** Last path segment of a POSIX or Windows path ("" for empty input). */
    function basenameOf(value) {
      var text = trimmedString(value);
      if (text === "") return "";
      text = text.replace(/[\\/]+$/u, "");
      if (text === "") return "";
      var parts = text.split(/[\\/]/u);
      return parts[parts.length - 1] || "";
    }

    /** Non-empty workingDirectory from a `projectionsBySession` entry. */
    function projectedDirectoryOf(entry) {
      if (!entry || typeof entry !== "object") return undefined;
      var values = entry.values;
      if (!values || typeof values !== "object") return undefined;
      var value = values.workingDirectory;
      return trimmedString(value) === "" ? undefined : value;
    }

    /** Non-empty workingDirectory from a Summary row's `projectionValues`. */
    function rowProjectedDirectoryOf(row) {
      if (!row || typeof row !== "object") return undefined;
      var values = row.projectionValues;
      if (!values || typeof values !== "object") return undefined;
      var value = values.workingDirectory;
      return trimmedString(value) === "" ? undefined : value;
    }

    /**
     * Directory of one Session from the list snapshot, using DSH's
     * `selectSessionDirectory` precedence: projected `workingDirectory` (the
     * live workspace/worktree after `workspace-root/change`), then the
     * Summary's projection values, then `Summary.cwd`.
     */
    function sessionDirectoryOf(state, id) {
      if (!state || !id) return undefined;
      var projections = state.projectionsBySession;
      var projected = projections && typeof projections === "object" ? projectedDirectoryOf(projections[id]) : undefined;
      if (projected !== undefined) return projected;
      var byId = state.byId;
      var row = byId && typeof byId === "object" ? byId[id] : undefined;
      var rowProjected = rowProjectedDirectoryOf(row);
      if (rowProjected !== undefined) return rowProjected;
      if (row && trimmedString(row.cwd) !== "") return row.cwd;
      return undefined;
    }

    /**
     * Active main-view Session directory from a SessionListState snapshot.
     *
     * DSH retains the displayed main-view session with `retainedBy.mainView`;
     * like `ui-session`'s publishMain, rows with a positive count are retained
     * main-view sessions. Scans them in `byId` order and returns the first
     * defined directory, skipping rows without one. Returns undefined when no
     * retained row has a directory so the caller can fall back to the server's
     * own project resolution.
     */
    function selectActiveSessionCwd(state) {
      if (!state || typeof state !== "object") return undefined;
      var byId = state.byId;
      if (!byId || typeof byId !== "object") return undefined;
      var ids = Object.keys(byId);
      for (var index = 0; index < ids.length; index += 1) {
        var id = ids[index];
        var row = byId[id];
        if (!row || typeof row !== "object") continue;
        var retain = row.retainedBy;
        var mainView = retain && typeof retain.mainView === "number" ? retain.mainView : 0;
        if (mainView > 0) {
          var directory = sessionDirectoryOf(state, id);
          if (directory !== undefined) return directory;
        }
      }
      return undefined;
    }

    /** Status URL for an active cwd, or the plain route when the cwd is unknown. */
    function statusUrl(cwd) {
      var value = trimmedString(cwd);
      if (value === "") return STATUS_ROUTE;
      return STATUS_ROUTE + "?path=" + encodeURIComponent(value);
    }

    /** Full reported project path (payload.project wins, then the active cwd). */
    function projectPath(payload, cwd) {
      var fromPayload = payload && typeof payload.project === "string" ? payload.project.trim() : "";
      if (fromPayload !== "") return fromPayload;
      return trimmedString(cwd);
    }

    /** Compact project label (basename) for the card header and tooltip. */
    function projectLabel(payload, cwd) {
      var fromPayload = payload && typeof payload.project === "string" ? basenameOf(payload.project) : "";
      if (fromPayload !== "") return fromPayload;
      return basenameOf(cwd);
    }

    /** HH:MM:SS for an ISO timestamp, or "" when unparsable. */
    function formatClock(iso) {
      if (typeof iso !== "string") return "";
      var date = new Date(iso);
      if (isNaN(date.getTime())) return "";
      try {
        return date.toLocaleTimeString();
      } catch (error) {
        return date.toISOString().slice(11, 19);
      }
    }

    /** Compact "N modules · M phases · K verif" line. */
    function countsLine(payload) {
      var modules = payload && payload.modules ? payload.modules.total : 0;
      var phases = payload && payload.phases ? payload.phases.total : 0;
      var verifications = payload && payload.verifications ? payload.verifications.total : 0;
      return String(modules) + " modules \u00b7 " + String(phases) + " phases \u00b7 " + String(verifications) + " verif";
    }

    /** "done 3 · wip 1" for the module status breakdown (top 3 groups). */
    function moduleStatusLine(payload) {
      var byStatus = payload && payload.modules && payload.modules.byStatus ? payload.modules.byStatus : {};
      var keys = Object.keys(byStatus);
      if (keys.length === 0) return "";
      keys.sort();
      return keys.slice(0, 3).map(function (key) {
        return key + " " + String(byStatus[key]);
      }).join(" \u00b7 ");
    }

    /** Title/tooltip text shown on the collapsed monogram and the card. */
    function summaryTitle(state, label, fullPath) {
      var projectSuffix = label ? " (" + label + ")" : "";
      if (state.phase === "error") return "MyGRACE" + projectSuffix + ": not connected \u2014 " + (state.error || "unknown error");
      if (!state.payload) return "MyGRACE" + projectSuffix + ": loading\u2026";
      var payload = state.payload;
      var lint = payload.lint || { errors: 0, warnings: 0 };
      var title =
        "MyGRACE" + projectSuffix + " \u2014 " + countsLine(payload) + ", " + String(lint.errors) + " lint errors, " + String(lint.warnings) + " warnings";
      if (fullPath) title += " \u00b7 " + fullPath;
      return title;
    }

    /** Colour of the small status dot. */
    function dotColor(state) {
      if (state.phase === "error") return COLORS.error;
      if (!state.payload) return COLORS.warn;
      var lint = state.payload.lint || { errors: 0, warnings: 0 };
      if (lint.errors > 0) return COLORS.error;
      if (lint.warnings > 0) return COLORS.warn;
      return COLORS.ok;
    }

    /** Fallback no-session hook for shells/tests without the standard prop. */
    function useUnavailableSessions() {
      return undefined;
    }

    /**
     * Read the active session directory through DSH's root standard prop
     * `useSessions`. The prop is always supplied to root-scoped slots in DSH
     * 0.2.x; the fallback keeps the card working (server-side resolution) in
     * shells/tests without it.
     */
    function useActiveWorkspaceCwd(useSessions) {
      var readSessions = typeof useSessions === "function" ? useSessions : useUnavailableSessions;
      return readSessions(selectActiveSessionCwd);
    }

    /**
     * Fetch/poll/visibility lifecycle.
     *
     * - fetch on mount and whenever `url` changes (workspace/worktree switch);
     * - every 30 s while mounted;
     * - immediately when the tab becomes visible again;
     * - a previous request is aborted on URL change/cleanup and stale
     *   responses (old generation) are ignored;
     * - switching URL clears the previous project's payload immediately so a
     *   failed new project never displays the old project's data;
     * - a failure updates the error state but never throws.
     *
     * @param {string} url
     * @returns {{phase:"loading"|"refreshing"|"ok"|"error", payload:any|null, error:string|null, at:Date|null}}
     */
    function useLiveStatus(url) {
      var statePair = React.useState({ phase: "loading", payload: null, error: null, at: null });
      var state = statePair[0];
      var setState = statePair[1];
      var aliveRef = React.useRef(true);
      var generationRef = React.useRef(0);
      var lastUrlRef = React.useRef(null);

      var load = React.useCallback(function () {
        var generation = generationRef.current + 1;
        generationRef.current = generation;
        var urlChanged = lastUrlRef.current !== url;
        lastUrlRef.current = url;
        setState(function (previous) {
          if (urlChanged) {
            return { phase: "loading", payload: null, error: null, at: null };
          }
          return {
            phase: previous.payload ? "refreshing" : "loading",
            payload: previous.payload,
            error: null,
            at: previous.at,
          };
        });
        if (typeof fetch !== "function") {
          setState({ phase: "error", payload: null, error: "fetch is unavailable in this shell.", at: new Date() });
          return function () {};
        }
        var controller = typeof AbortController === "function" ? new AbortController() : null;
        var options = { cache: "no-store" };
        if (controller !== null) options.signal = controller.signal;
        var cancel = function () {
          generationRef.current += 1;
          if (controller !== null) {
            try {
              controller.abort();
            } catch (error) {
              // Aborting an already-settled request is harmless.
            }
          }
        };
        var request;
        try {
          request = fetch(url, options);
        } catch (error) {
          setState({ phase: "error", payload: null, error: messageOf(error), at: new Date() });
          return cancel;
        }
        Promise.resolve(request)
          .then(function (response) {
            if (!response.ok) {
              var hint = response.status === 404 ? " (host route missing \u2014 reinstall with `mygrace setup install --panel`)" : "";
              throw new Error("HTTP " + String(response.status) + hint);
            }
            return response.json();
          })
          .then(function (payload) {
            if (!aliveRef.current || generationRef.current !== generation) return;
            if (!payload || payload.ok !== true) {
              setState({
                phase: "error",
                payload: null,
                error: (payload && typeof payload.error === "string" && payload.error) || "MyGRACE backend reported an error.",
                at: new Date(),
              });
              return;
            }
            setState({ phase: "ok", payload: payload, error: null, at: new Date() });
          })
          .catch(function (error) {
            if (!aliveRef.current || generationRef.current !== generation) return;
            if (controller !== null && controller.signal.aborted) return;
            setState({ phase: "error", payload: null, error: messageOf(error), at: new Date() });
          });
        return cancel;
      }, [url]);

      React.useEffect(function () {
        aliveRef.current = true;
        var cancel = load();
        var timer = setInterval(function () {
          cancel();
          cancel = load();
        }, REFRESH_MS);
        function onVisibilityChange() {
          if (typeof document !== "undefined" && document.visibilityState === "visible") {
            cancel();
            cancel = load();
          }
        }
        if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibilityChange);
        return function () {
          aliveRef.current = false;
          clearInterval(timer);
          if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibilityChange);
          cancel();
        };
      }, [load]);

      return state;
    }

    /** Small inline badge. */
    function Badge(props) {
      return jsxRuntime.jsx(
        "span",
        {
          title: props.title,
          style: {
            display: "inline-block",
            padding: "0 5px",
            borderRadius: 4,
            fontSize: 10,
            lineHeight: "16px",
            fontWeight: 600,
            marginRight: 4,
            color: props.color,
            background: props.background,
            whiteSpace: "nowrap",
          },
          children: props.children,
        }
      );
    }

    /** The card: compact monogram when the sidebar is collapsed, live data when wide. */
    function LiveStatusCard(props) {
      var wide = !!(props && props.wide);
      var activeCwd = useActiveWorkspaceCwd(props && props.useSessions);
      var state = useLiveStatus(statusUrl(activeCwd));
      var label = projectLabel(state.payload, activeCwd);
      var fullPath = projectPath(state.payload, activeCwd);
      var title = summaryTitle(state, label, fullPath);
      var dot = dotColor(state);

      if (!wide) {
        return jsxRuntime.jsx(
          "div",
          {
            title: title,
            "aria-label": title,
            style: {
              position: "relative",
              width: 28,
              height: 28,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 12,
              fontWeight: 700,
              color: COLORS.accent,
            },
            children: [
              jsxRuntime.jsx("span", { key: "monogram", children: "MG" }),
              jsxRuntime.jsx("span", {
                key: "dot",
                style: {
                  position: "absolute",
                  right: 2,
                  bottom: 2,
                  width: 6,
                  height: 6,
                  borderRadius: "50%",
                  background: dot,
                },
              }),
            ],
          }
        );
      }

      var payload = state.payload;
      var lint = payload && payload.lint ? payload.lint : { errors: 0, warnings: 0 };
      var trust = payload ? payload.trust : null;
      var freshness = payload ? formatClock(payload.generatedAt) : "";
      var statusLine = payload ? moduleStatusLine(payload) : "";
      var errorText = state.phase === "error" ? state.error || "unknown error" : null;

      var brandChildren = [
        jsxRuntime.jsx("span", { key: "dot", style: { width: 7, height: 7, borderRadius: "50%", background: dot, display: "inline-block", flexShrink: 0 } }),
        jsxRuntime.jsx("span", { key: "label", children: "MyGRACE" }),
      ];
      if (label) {
        brandChildren.push(
          jsxRuntime.jsx("span", {
            key: "project",
            title: fullPath || label,
            style: {
              fontWeight: 400,
              fontSize: 11,
              color: COLORS.dim,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              minWidth: 0,
            },
            children: "\u00b7 " + label,
          })
        );
      }

      var children = [
        jsxRuntime.jsxs(
          "div",
          {
            key: "header",
            style: { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 2, gap: 6 },
            children: [
              jsxRuntime.jsx("div", {
                style: { fontWeight: 600, display: "flex", alignItems: "center", gap: 5, minWidth: 0, flex: "1 1 auto" },
                children: brandChildren,
              }),
              jsxRuntime.jsx("div", {
                key: "freshness",
                title: payload ? "generated at " + String(payload.generatedAt) : "",
                style: { fontSize: 10, color: COLORS.dim, flexShrink: 0 },
                children: state.phase === "loading" ? "loading\u2026" : freshness ? "updated " + freshness : "",
              }),
            ],
          }
        ),
        jsxRuntime.jsx("div", {
          key: "counts",
          style: { color: COLORS.text, opacity: 0.9 },
          children: payload ? countsLine(payload) : "waiting for the host route\u2026",
        }),
      ];

      if (statusLine) {
        children.push(jsxRuntime.jsx("div", { key: "status-line", style: { color: COLORS.dim, fontSize: 11 }, children: statusLine }));
      }

      var badges = [];
      if (payload) {
        badges.push(
          jsxRuntime.jsx(
            Badge,
            {
              key: "lint-errors",
              title: "lint errors reported by `mygrace status`",
              color: lint.errors > 0 ? COLORS.error : COLORS.ok,
              background: "rgba(255,255,255,0.06)",
              children: lint.errors > 0 ? String(lint.errors) + " lint errors" : "lint clean",
            }
          )
        );
        if (lint.warnings > 0) {
          badges.push(
            jsxRuntime.jsx(Badge, {
              key: "lint-warnings",
              title: "lint warnings reported by `mygrace status`",
              color: COLORS.warn,
              background: "rgba(255,255,255,0.06)",
              children: String(lint.warnings) + " warnings",
            })
          );
        }
        if (trust) {
          badges.push(
            jsxRuntime.jsx(Badge, {
              key: "trust",
              title: trust.authorized ? "project commands may run (" + (trust.via || "trust") + ")" : "project commands are refused until `mygrace trust`",
              color: trust.authorized ? COLORS.ok : COLORS.warn,
              background: "rgba(255,255,255,0.06)",
              children: trust.authorized ? "trusted" : "untrusted",
            })
          );
        }
      }
      children.push(jsxRuntime.jsx("div", { key: "badges", style: { marginTop: 3 }, children: badges }));

      if (errorText !== null) {
        children.push(
          jsxRuntime.jsx("div", {
            key: "error",
            title: errorText,
            style: {
              marginTop: 3,
              fontSize: 11,
              color: COLORS.error,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            },
            children: "MyGRACE: not connected \u2014 " + errorText,
          })
        );
      }

      return jsxRuntime.jsx(
        "div",
        {
          title: title,
          style: {
            padding: "8px 10px",
            margin: "4px 0",
            borderRadius: 8,
            background: COLORS.bg,
            color: COLORS.text,
            fontSize: 12,
            lineHeight: 1.5,
            overflow: "hidden",
          },
          children: children,
        }
      );
    }

    function apply(ctx) {
      ctx.slots.inject("sidebar.footer.action", function () {
        return ctx.slots.register(
          { name: "sidebar.footer.action", id: "mygrace-status-panel", order: 100 },
          LiveStatusCard
        );
      });
    }

    exports.apply = apply;
    exports.inject = inject;
    // Pure helpers are also exported for unit tests; DSH only reads apply/inject.
    exports.__testHelpers = {
      selectActiveSessionCwd: selectActiveSessionCwd,
      sessionDirectoryOf: sessionDirectoryOf,
      statusUrl: statusUrl,
      projectPath: projectPath,
      projectLabel: projectLabel,
      summaryTitle: summaryTitle,
    };
    return module.exports;
  },
});
