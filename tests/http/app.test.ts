import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { request, type Server } from "node:http";
import { AddressInfo } from "node:net";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createHttpApp } from "../../src/http-app.js";
import { createMcpServer } from "../../src/server.js";

vi.mock("../../src/server.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../src/server.js")>();
  return { createMcpServer: vi.fn(original.createMcpServer) };
});

vi.mock("../../src/services/api-client.js", () => ({
  apiClient: {
    searchDogs: vi.fn().mockResolvedValue([]),
    getDogBySlug: vi.fn(),
    getBreedStats: vi.fn(),
    getStatistics: vi.fn(),
    getFilterCounts: vi.fn(),
    getOrganizations: vi.fn().mockResolvedValue([]),
  },
}));

function listen(app: ReturnType<typeof createHttpApp>): Promise<{
  server: Server;
  url: string;
}> {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

const close = (server: Server) =>
  new Promise<void>((resolve) => server.close(() => resolve()));

describe("http app", () => {
  let server: Server;
  let url: string;

  beforeAll(async () => {
    ({ server, url } = await listen(createHttpApp({ rateLimit: false })));
  });

  afterAll(async () => {
    await close(server);
  });

  it("serves a health check", async () => {
    const res = await fetch(`${url}/health`);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ status: "ok" });
  });

  it("completes an MCP handshake over streamable HTTP", async () => {
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`)));

    const { tools } = await client.listTools();
    expect(tools).toHaveLength(8);

    const search = tools.find((t) => t.name === "rescuedogs_search_dogs")!;
    expect(search.title).toBe("Search rescue dogs");
    expect(search.annotations).toMatchObject({
      readOnlyHint: true,
      openWorldHint: true,
    });

    await client.close();
  });

  it("calls a tool over streamable HTTP", async () => {
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`)));

    const result = await client.callTool({
      name: "rescuedogs_get_adoption_guide",
      arguments: { topic: "fees" },
    });
    const content = result.content as Array<{ type: string; text: string }>;
    expect(content[0]!.text).toContain("Adoption Fees");

    await client.close();
  });

  it("serves the 2026-07-28 protocol, without a fallback to 2025", async () => {
    const client = new Client(
      { name: "test", version: "1.0.0" },
      { versionNegotiation: { mode: { pin: "2026-07-28" } } }
    );
    await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`)));

    expect(client.getProtocolEra()).toBe("modern");
    expect((await client.listTools()).tools).toHaveLength(8);
    const result = await client.callTool({
      name: "rescuedogs_get_adoption_guide",
      arguments: { topic: "fees" },
    });
    expect(result.structuredContent).toMatchObject({ topic: "fees" });

    await client.close();
  });

  it("answers a 2026-07-28 subscription and ends it, as nothing here changes", async () => {
    const res = await fetch(`${url}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2026-07-28",
        "mcp-method": "subscriptions/listen",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "subscriptions/listen",
        params: {
          notifications: { toolsListChanged: true },
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientInfo": { name: "t", version: "1" },
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        },
      }),
      signal: AbortSignal.timeout(3000),
    });
    // Resolves only once the server closes the stream
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(text).not.toContain('"error"');
  });

  // The SDK's adapter would read up to 4 MB before refusing it
  it.each([
    ["text/plain", "x".repeat(2 * 1024 * 1024), 415],
    ["application/json", "", 400],
  ])("refuses a %s body it did not parse", async (type, body, status) => {
    const res = await fetch(`${url}/mcp`, {
      method: "POST",
      headers: { "content-type": type, accept: "application/json, text/event-stream" },
      body,
    });
    expect(res.status).toBe(status);
    expect(await res.json()).toMatchObject({ jsonrpc: "2.0", id: null });
  });

  it.each(["a b<secret>", "secret@host"])("is not bothered by a malformed Host: %s", async (host) => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const status = await new Promise((resolve, reject) => {
        const req = request(
          `${url}/mcp`,
          {
            method: "POST",
            headers: {
              host,
              "content-type": "application/json",
              accept: "application/json, text/event-stream",
            },
          },
          (res) => {
            res.resume();
            resolve(res.statusCode);
          }
        );
        req.on("error", reject);
        req.end(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }));
      });
      expect(status).toBe(200);
      expect(JSON.stringify(spy.mock.calls)).not.toContain("secret");
    } finally {
      spy.mockRestore();
    }
  });

  it("isolates concurrent requests from each other", async () => {
    // Stateless mode builds a server per request; a shared one would collide
    // on JSON-RPC request ids under concurrency.
    const results = await Promise.all(
      Array.from({ length: 5 }, async () => {
        const client = new Client({ name: "test", version: "1.0.0" });
        await client.connect(
          new StreamableHTTPClientTransport(new URL(`${url}/mcp`))
        );
        const { tools } = await client.listTools();
        await client.close();
        return tools.length;
      })
    );
    expect(results).toEqual([8, 8, 8, 8, 8]);
  });

  // The SDK client opens a standalone SSE stream with GET /mcp and treats 405
  // as "no GET stream here". A 404 instead surfaces as a transport error on
  // every session, so the exact status matters.
  it.each(["GET", "DELETE", "PUT"])("answers %s /mcp with 405", async (method) => {
    const res = await fetch(`${url}/mcp`, { method });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
    await expect(res.json()).resolves.toMatchObject({ jsonrpc: "2.0" });
  });

  it("answers malformed JSON with a JSON-RPC parse error, not an HTML stack", async () => {
    const res = await fetch(`${url}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });
    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toContain("application/json");
    await expect(res.json()).resolves.toMatchObject({
      jsonrpc: "2.0",
      error: { code: -32700 },
    });
  });

  it("answers an oversized body with a JSON-RPC error", async () => {
    const res = await fetch(`${url}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pad: "x".repeat(2 * 1024 * 1024) }),
    });
    expect(res.status).toBe(413);
    await expect(res.json()).resolves.toMatchObject({
      error: { code: -32600 },
    });
  });

  it("rejects a JSON-RPC batch of more than 100 messages", async () => {
    // Each message could be a tool call hitting the upstream API; the SDK
    // (>= 1.30.1) caps the batch so one request can't fan out unbounded.
    const batch = Array.from({ length: 101 }, (_, i) => ({
      jsonrpc: "2.0",
      id: i,
      method: "tools/list",
    }));
    const res = await fetch(`${url}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify(batch),
    });
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({
      error: { code: -32600 },
    });
  });

  it("answers a CORS preflight so browser clients can connect", async () => {
    const res = await fetch(`${url}/mcp`, {
      method: "OPTIONS",
      headers: {
        origin: "https://example.com",
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type,mcp-protocol-version,mcp-method,mcp-name",
      },
    });
    expect(res.status).toBeLessThan(300);
    expect(res.headers.get("access-control-allow-origin")).toBeTruthy();
    // Every 2026-07-28 request carries these
    expect(res.headers.get("access-control-allow-headers")).toMatch(/mcp-method.*mcp-name/);
  });
});

describe("domain verification", () => {
  it("serves the challenge token when one is configured", async () => {
    const { server, url } = await listen(
      createHttpApp({ rateLimit: false, challengeToken: "tok_abc123" })
    );
    const res = await fetch(`${url}/.well-known/openai-apps-challenge`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");
    await expect(res.text()).resolves.toBe("tok_abc123");
    await close(server);
  });

  it("404s when no token is configured", async () => {
    const { server, url } = await listen(createHttpApp({ rateLimit: false }));
    const res = await fetch(`${url}/.well-known/openai-apps-challenge`);
    expect(res.status).toBe(404);
    await close(server);
  });
});

describe("rate limiting", () => {
  it("returns 429 once the burst allowance is spent", async () => {
    const { server, url } = await listen(
      createHttpApp({ rateLimit: { burst: 3, burstWindowMs: 60_000 } })
    );

    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      const res = await fetch(`${url}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: i, method: "ping" }),
      });
      statuses.push(res.status);
    }

    expect(statuses.filter((s) => s === 429).length).toBeGreaterThan(0);
    expect(statuses.slice(0, 3).every((s) => s !== 429)).toBe(true);
    await close(server);
  });

  // Without this, 100 tool calls in one POST spend one request of the allowance
  it("counts every message of a batch", async () => {
    const { server, url } = await listen(
      createHttpApp({ rateLimit: { burst: 10, burstWindowMs: 60_000 } })
    );
    const post = (body: unknown) =>
      fetch(`${url}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify(body),
      });
    const batch = (size: number) =>
      Array.from({ length: size }, (_, id) => ({ jsonrpc: "2.0", id, method: "ping" }));

    const accepted = await post(batch(6));
    expect(accepted.status).toBe(200);
    // Written before the batch was counted, so it would promise too much
    expect(accepted.headers.has("ratelimit")).toBe(false);
    const refused = await post(batch(6));
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    await expect(refused.json()).resolves.toMatchObject({ error: { code: -32000 } });
    await close(server);
  });

  // Hosted clients share IPs, so this would lock out everyone behind one
  it("does not spend the allowance on a batch it refuses", async () => {
    const { server, url } = await listen(
      createHttpApp({ rateLimit: { burst: 10, burstWindowMs: 60_000 } })
    );
    const post = (body: unknown) =>
      fetch(`${url}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify(body),
      });
    const ping = { jsonrpc: "2.0", id: 1, method: "ping" };

    expect((await post(Array(11).fill(ping))).status).toBe(429);
    expect((await post(ping)).status).toBe(200);
    await close(server);
  });

  it("says that a batch is too large, not that the caller is rate limited", async () => {
    const { server, url } = await listen(createHttpApp());
    const res = await fetch(`${url}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify(Array(150).fill({ jsonrpc: "2.0", id: 1, method: "ping" })),
    });
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({ error: { code: -32600 } });
    await close(server);
  });

  it("applies the hourly allowance to batches too", async () => {
    const { server, url } = await listen(createHttpApp({ rateLimit: { sustained: 5 } }));
    const res = await fetch(`${url}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify(
        Array.from({ length: 6 }, (_, id) => ({ jsonrpc: "2.0", id, method: "ping" }))
      ),
    });
    expect(res.status).toBe(429);
    await close(server);
  });

  it("does not rate limit the health check", async () => {
    const { server, url } = await listen(
      createHttpApp({ rateLimit: { burst: 2, burstWindowMs: 60_000 } })
    );
    for (let i = 0; i < 5; i++) {
      expect((await fetch(`${url}/health`)).status).toBe(200);
    }
    await close(server);
  });
});

describe("client info logging", () => {
  let server: Server;
  let url: string;

  beforeAll(async () => {
    ({ server, url } = await listen(createHttpApp({ rateLimit: false })));
  });

  afterAll(async () => {
    await close(server);
  });

  const logLines = (spy: { mock: { calls: unknown[][] } }): Array<Record<string, unknown>> =>
    spy.mock.calls.flatMap(([line]) => {
      try {
        return [JSON.parse(String(line)) as Record<string, unknown>];
      } catch {
        return [];
      }
    });

  it("logs clientInfo once per initialize, not on other requests", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const client = new Client({ name: "some-client", version: "4.2.0" });
      await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`)));
      await client.listTools();
      await client.close();

      const inits = logLines(spy).filter((l) => l.event === "mcp_initialize");
      expect(inits).toHaveLength(1);
      expect(inits[0]).toMatchObject({
        level: "info",
        message: "mcp_initialize",
        client: "some-client",
        client_version: "4.2.0",
      });
      expect(typeof inits[0]!.requested_protocol_version).toBe("string");
    } finally {
      spy.mockRestore();
    }
  });

  // Answered with 200 and a "Method not found" error
  it.each([{}, { _meta: {} }, { _meta: null }, null])(
    "does not log a server/discover without a version: %j",
    async (params) => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        await post({ jsonrpc: "2.0", id: 1, method: "server/discover", params });
        expect(logLines(spy).filter((l) => l.event === "mcp_initialize")).toEqual([]);
      } finally {
        spy.mockRestore();
      }
    }
  );

  it("logs why a request failed, once", async () => {
    vi.mocked(createMcpServer).mockImplementationOnce(() => {
      throw new Error("broken tool schema");
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(await post({ jsonrpc: "2.0", id: 1, method: "tools/list" })).toBe(500);
      expect(logLines(spy).filter((l) => l.level === "error")).toEqual([
        expect.objectContaining({ event: "mcp_request_failed", error: "broken tool schema" }),
      ]);
    } finally {
      spy.mockRestore();
    }
  });

  it("does not log a refused request as a failure, or quote it", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const status = await post({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "secret-version",
            "io.modelcontextprotocol/clientInfo": { name: "t", version: "1" },
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        },
      });
      expect(status).toBe(400);
      expect(logLines(spy).map((l) => l.event)).toEqual(["mcp_request_rejected"]);
      expect(JSON.stringify(logLines(spy))).not.toContain("secret-version");
    } finally {
      spy.mockRestore();
    }
  });

  it("logs clientInfo once per 2026-07-28 connection", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const client = new Client(
        { name: "modern-client", version: "1.2.3" },
        { versionNegotiation: { mode: "auto" } }
      );
      await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`)));
      await client.listTools();
      await client.close();

      const inits = logLines(spy).filter((l) => l.event === "mcp_initialize");
      expect(inits).toHaveLength(1);
      expect(inits[0]).toMatchObject({
        client: "modern-client",
        client_version: "1.2.3",
        requested_protocol_version: "2026-07-28",
      });
    } finally {
      spy.mockRestore();
    }
  });

  const post = (body: unknown, accept = "application/json, text/event-stream") =>
    fetch(`${url}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept },
      body: JSON.stringify(body),
    }).then(async (res) => {
      await res.text();
      return res.status;
    });

  const initialize = (id: number, name: string) => ({
    jsonrpc: "2.0",
    id,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name, version: "1.0.0" },
    },
  });

  it("clips oversized client names", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(await post(initialize(1, "x".repeat(500)))).toBe(200);

      const inits = logLines(spy).filter((l) => l.event === "mcp_initialize");
      expect(inits).toHaveLength(1);
      expect(inits[0]!.client).toHaveLength(100);
      expect(inits[0]!.requested_protocol_version).toBe("2025-06-18");
    } finally {
      spy.mockRestore();
    }
  });

  it("logs nothing for initialize requests the transport rejects", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      // Several initializes in one batch: the SDK allows only one.
      const batch = Array.from({ length: 50 }, (_, i) => initialize(i, "flood"));
      expect(await post(batch)).toBe(400);
      // Unacceptable Accept header.
      expect(await post(initialize(1, "wrong-accept"), "text/html")).toBe(406);
      // Invalid params: clientInfo.version must be a string.
      await post({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "bad" } },
      });

      expect(logLines(spy).filter((l) => l.event === "mcp_initialize")).toHaveLength(0);
    } finally {
      spy.mockRestore();
    }
  });

  const rejectedLines = (spy: Parameters<typeof logLines>[0]) =>
    logLines(spy).filter((l) => l.event === "mcp_request_rejected");

  const rawPost = (body: string, headers: Record<string, string> = {}) =>
    fetch(`${url}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...headers,
      },
      body,
    }).then(async (res) => {
      await res.text();
      return res.status;
    });

  it("logs the protocol version of a rejected request, without params", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const status = await rawPost(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "rescuedogs_search_dogs", arguments: { breed: "secret-input" } },
        }),
        { "mcp-protocol-version": "2099-01-01" }
      );
      expect(status).toBe(400);

      await vi.waitFor(() => expect(rejectedLines(spy)).toHaveLength(1));
      expect(rejectedLines(spy)[0]).toMatchObject({
        level: "warn",
        status: 400,
        protocol_version: "2099-01-01",
        has_session_id: false,
        message_count: 1,
        methods: ["tools/call"],
      });
      expect(JSON.stringify(rejectedLines(spy)[0])).not.toContain("secret-input");
    } finally {
      spy.mockRestore();
    }
  });

  it("reduces client-controlled fields to known values", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const batch = [
        { jsonrpc: "2.0", id: 1, method: "user@example.com" },
        ...Array.from({ length: 9 }, (_, i) => initialize(i + 2, "flood")),
      ];
      expect(
        await rawPost(JSON.stringify(batch), {
          "mcp-protocol-version": "token-abc123",
          "mcp-session-id": "",
        })
      ).toBe(400);

      await vi.waitFor(() => expect(rejectedLines(spy)).toHaveLength(1));
      const line = rejectedLines(spy)[0]!;
      expect(line).toMatchObject({
        protocol_version: "invalid",
        has_session_id: false,
        message_count: 10,
        methods: ["other", "initialize", "initialize", "initialize", "initialize"],
      });
      expect(JSON.stringify(line)).not.toMatch(/user@example\.com|token-abc123/);
    } finally {
      spy.mockRestore();
    }
  });

  it("names 2026-07-28 probes and keeps Railway's request id", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const status = await rawPost(
        JSON.stringify({ jsonrpc: "2.0", id: 1, method: "server/discover" }),
        { "mcp-protocol-version": "2026-07-28", "x-railway-request-id": "oH2h7rYwT2a1PhTrYqdHTg" }
      );
      expect(status).toBe(400);

      await vi.waitFor(() => expect(rejectedLines(spy)).toHaveLength(1));
      expect(rejectedLines(spy)[0]).toMatchObject({
        protocol_version: "2026-07-28",
        methods: ["server/discover"],
        request_id: "oH2h7rYwT2a1PhTrYqdHTg",
      });
    } finally {
      spy.mockRestore();
    }
  });

  it("drops a request id that is not Railway-shaped", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(
        await rawPost('{"jsonrpc":', { "x-railway-request-id": "user@example.com" })
      ).toBe(400);

      await vi.waitFor(() => expect(rejectedLines(spy)).toHaveLength(1));
      expect(rejectedLines(spy)[0]).not.toHaveProperty("request_id");
      expect(JSON.stringify(rejectedLines(spy)[0])).not.toContain("user@example.com");
    } finally {
      spy.mockRestore();
    }
  });

  it("logs bodies rejected before they reach the transport", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(await rawPost('{"jsonrpc":')).toBe(400);

      await vi.waitFor(() => expect(rejectedLines(spy)).toHaveLength(1));
      expect(rejectedLines(spy)[0]).toMatchObject({ status: 400, message_count: 0, methods: [] });
    } finally {
      spy.mockRestore();
    }
  });

  it("does not log accepted requests as rejected", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(await post(initialize(1, "fine"))).toBe(200);
      // mcp_initialize is written on "close", which follows "finish": once it
      // is there, a rejection line would have been written too.
      await vi.waitFor(() =>
        expect(logLines(spy).filter((l) => l.event === "mcp_initialize")).toHaveLength(1)
      );
      expect(rejectedLines(spy)).toHaveLength(0);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("port resolution", () => {
  it.each([
    ["", 3000],
    ["   ", 3000],
    ["not-a-port", 3000],
    ["0", 3000],
    ["-1", 3000],
    ["70000", 3000],
    ["8080", 8080],
    [undefined, 3000],
  ])("resolves PORT=%o to %i", async (value, expected) => {
    const { resolvePort } = await import("../../src/http-app.js");
    expect(resolvePort(value)).toBe(expected);
  });
});
