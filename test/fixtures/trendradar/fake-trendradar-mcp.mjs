/**
 * Fake TrendRadar MCP server for MyGRACE tests (fixtures only — never shipped).
 * Speaks minimal MCP over stdio: initialize → tools/list → tools/call.
 * Modes: ok | invalid | timeout | fail. No network, no real TrendRadar.
 */
import { Server } from "@modelcontextprotocol/sdk/server";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : fallback;
};
const mode = arg("--fake-mode", "ok");
const version = arg("--fake-version", "6.12.0");
const TOOL_NAMES = [
  "resolve_date_range", "get_latest_news", "get_trending_topics", "get_latest_rss", "search_rss",
  "get_rss_feeds_status", "get_latest_web_search", "search_web_history", "get_web_search_status",
  "get_news_by_date", "analyze_topic_trend", "analyze_data_insights", "analyze_sentiment",
  "find_related_news", "generate_summary_report", "aggregate_news", "compare_periods", "search_news",
  "get_system_status", "list_available_dates", "get_channel_format_guide",
  "trigger_crawl", "send_notification", "live_web_search", "get_current_config",
];
const text = (value) => ({ content: [{ type: "text", text: value }] });
const server = new Server({ name: "fake-trendradar", version: "4.2.0" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: TOOL_NAMES.map((name) => ({ name, description: "fake", inputSchema: { type: "object" } })),
}));
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  if (mode === "timeout") await new Promise((resolve) => setTimeout(resolve, 5_000));
  const name = request.params.name;
  const args = request.params.arguments ?? {};
  if (name === "get_system_status") {
    return text(JSON.stringify({
      system: { version, project_root: "/secret/project/root" },
      data: { oldest_record: "2026-12-01", latest_record: "2026-12-16", total_storage: "1.20 MB" },
      cache: { files: 1 },
      health: "healthy",
    }));
  }
  if (mode === "invalid") return text("not-json{{");
  if (mode === "fail") return text(JSON.stringify({ success: false, error: { code: "FAKE_ERROR", message: "boom" } }));
  return text(JSON.stringify({ success: true, tool: name, arguments: args, items: [{ title: "fixture", source: "fake" }] }));
});
await server.connect(new StdioServerTransport());
