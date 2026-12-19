import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

const server = createServer(async (req, res) => {
  if (
    req.url !== "/mcp" ||
    req.headers.host !== "127.0.0.1:8765" ||
    req.headers.origin
  )
    return res.writeHead(403).end();
  if (req.method !== "POST") return res.writeHead(405, { Allow: "POST" }).end();
  try {
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 65536) return res.writeHead(413).end();
    }
    const { method, params, id } = JSON.parse(body);
    if (id === undefined) return res.writeHead(202).end();
    const reply = { jsonrpc: "2.0", id };
    switch (method) {
      case "initialize":
        reply.result = {
          protocolVersion: params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "tria-probe", version: "1.0.0" },
        };
        break;
      case "ping":
        reply.result = {};
        break;
      case "tools/list":
        reply.result = {
          tools: [
            {
              name: "tria_ping",
              description: "Return a fresh local test receipt",
              inputSchema: {
                type: "object",
                properties: {},
                additionalProperties: false,
              },
              annotations: { readOnlyHint: true, openWorldHint: false },
            },
          ],
        };
        console.log("Tools listed");
        break;
      case "tools/call":
        if (params.name !== "tria_ping") {
          reply.error = { code: -32602, message: "Unknown tool" };
          break;
        }
        const text = randomUUID();
        console.log("tria_ping called", text);
        reply.result = { content: [{ type: "text", text }] };
        break;
      default:
        reply.error = { code: -32601, message: "Method not found" };
    }
    res
      .writeHead(200, { "Content-Type": "application/json" })
      .end(JSON.stringify(reply));
  } catch {
    res.writeHead(400).end();
  }
});
server.listen(8765, "127.0.0.1", () =>
  console.log("Listening on http://127.0.0.1:8765/mcp"),
);
