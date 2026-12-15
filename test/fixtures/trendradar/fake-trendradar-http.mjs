/**
 * Fake TrendRadar MCP HTTP server for MyGRACE tests (fixtures only).
 * Streamable HTTP on an ephemeral 127.0.0.1 port; prints PORT=<port>.
 */
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { Server } from "@modelcontextprotocol/sdk/server";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

const version = "6.12.0";
const text = (value) => ({ content: [{ type: "text", text: value }] });
const server = new Server({ name: "fake-trendradar-http", version: "4.2.0" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: ["get_system_status", "get_latest_news"].map((name) => ({ name, description: "fake", inputSchema: { type: "object" } })),
}));
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const name = request.params.name;
  if (name === "get_system_status") {
    return text(JSON.stringify({ system: { version, project_root: "/secret" }, data: { latest_record: "2026-12-16" }, health: "healthy" }));
  }
  return text(JSON.stringify({ success: true, tool: name, arguments: request.params.arguments ?? {}, items: [{ title: "http-fixture" }] }));
});
const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: () => randomUUID(), enableJsonResponse: true });
await server.connect(transport);
const http = createServer((req, res) => {
  if (req.method !== "POST") {
    res.statusCode = 405;
    res.end();
    return;
  }
  let body = "";
  req.on("data", (chunk) => { body += chunk; });
  req.on("end", async () => {
    try {
      await transport.handleRequest(req, res, JSON.parse(body));
    } catch (error) {
      res.statusCode = 500;
      res.end(String(error));
    }
  });
});
http.listen(0, "127.0.0.1", () => {
  const address = http.address();
  if (address && typeof address === "object") console.log(`PORT=${address.port}`);
});
