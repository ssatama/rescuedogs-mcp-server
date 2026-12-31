import cors from "cors";
import express, {
  type Express,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import { ipKeyGenerator, MemoryStore, rateLimit } from "express-rate-limit";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, isInitializeRequest, ProtocolError } from "@modelcontextprotocol/server";
import { createMcpServer } from "./server.js";
import { RATE_LIMITS } from "./constants.js";
import { log } from "./log.js";

interface RateLimitOptions {
  burst?: number;
  burstWindowMs?: number;
  sustained?: number;
  sustainedWindowMs?: number;
}

export interface HttpAppOptions {
  /** `false` disables limiting entirely - for tests only, never in production. */
  rateLimit?: RateLimitOptions | false;
  /** Token served at /.well-known/openai-apps-challenge for domain verification. */
  challengeToken?: string;
}

const JSON_BODY_LIMIT = "1mb";
// The SDK's own limit, checked before a batch is charged for
const MAX_BATCH = 100;
const DEFAULT_PORT = 3000;

/**
 * PORT="" or any non-numeric value coerces to 0 or NaN, both of which Node
 * binds to a random free port. The process then logs "listening" and looks
 * healthy while the platform health check fails against the expected port.
 */
export function resolvePort(value: string | undefined): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed < 65536
    ? parsed
    : DEFAULT_PORT;
}

export function createHttpApp(options: HttpAppOptions = {}): Express {
  const app = express();

  // Railway terminates TLS upstream, so the client IP arrives in
  // X-Forwarded-For. Trust exactly one proxy hop: trusting all of them would
  // let a caller spoof the header and walk straight past the rate limiter.
  app.set("trust proxy", 1);

  // Browser-resident clients (the MCP Inspector among them) preflight the
  // POST. mcp-session-id is exposed because the spec carries it in a header.
  app.use(
    cors({
      origin: true,
      // GET and DELETE are included so a browser client's preflight succeeds
      // and it can reach the 405 below, rather than being blocked by CORS and
      // surfacing a network error on every session.
      methods: ["POST", "GET", "DELETE", "OPTIONS"],
      allowedHeaders: [
        "content-type",
        "accept",
        "mcp-session-id",
        "mcp-protocol-version",
        "mcp-method",
        "mcp-name",
        "last-event-id",
      ],
      exposedHeaders: ["mcp-session-id"],
      maxAge: 86400,
    })
  );

  app.get("/health", (_req: Request, res: Response) => {
    res.json({ status: "ok" });
  });

  if (options.challengeToken) {
    const token = options.challengeToken;
    app.get("/.well-known/openai-apps-challenge", (_req, res) => {
      res.type("text/plain").send(token);
    });
  }

  const { limiters, chargeBatch } = buildLimiters(options.rateLimit);
  app.post(
    "/mcp",
    // First, so rate-limited and unparseable requests are logged too. On
    // "finish", once the status is final and the response fully written.
    (req: Request, res: Response, next: NextFunction) => {
      res.on("finish", () => logRejectedRequest(req, res));
      next();
    },
    ...limiters,
    express.json({ limit: JSON_BODY_LIMIT }),
    refuseUnparsedBody,
    chargeBatch,
    handleMcpRequest
  );

  // The SDK client opens a standalone SSE stream with GET /mcp after a
  // notifications-only POST. It treats 405 as "this server has no GET stream"
  // and moves on; any other status, 404 included, surfaces as a transport
  // error on every session. Answer explicitly rather than letting Express 404.
  app.all("/mcp", (_req: Request, res: Response) => {
    res.set("Allow", "POST").status(405).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Method Not Allowed. Use POST." },
      id: null,
    });
  });

  app.use(handleBodyParseError);

  return app;
}

/**
 * express.json() rejects malformed and oversized bodies by handing an error to
 * Express's default handler, which renders HTML - and a stack trace outside
 * production. An MCP client expects a JSON-RPC error object.
 */
function handleBodyParseError(
  err: unknown,
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!err || res.headersSent) {
    next(err);
    return;
  }

  const { status, type } = err as { status?: number; type?: string };

  // Only body-parser raises these. Anything else reaching this handler is a
  // server fault, and reporting it as a client JSON syntax error would send
  // whoever is debugging it in precisely the wrong direction.
  if (type === "entity.too.large") {
    res.status(status ?? 413).json(rpcError(-32600, "Request body too large."));
    return;
  }
  if (type?.startsWith("entity.") || type?.startsWith("encoding.")) {
    res
      .status(status ?? 400)
      .json(rpcError(-32700, "Parse error: request body is not valid JSON."));
    return;
  }

  log("error", "unhandled_error", {
    event: "unhandled_error",
    error: err instanceof Error ? err.message : String(err),
  });
  res.status(status ?? 500).json(rpcError(-32603, "Internal server error"));
}

/**
 * Refuses a body that express.json() skipped. The SDK's Node adapter would read
 * it by itself, up to 4 MB, before refusing it.
 */
function refuseUnparsedBody(req: Request, res: Response, next: NextFunction): void {
  if (req.body !== undefined) {
    next();
  } else if (/^application\/json\s*(;|$)/i.test(req.headers["content-type"] ?? "")) {
    res.status(400).json(rpcError(-32700, "Parse error: request body is empty."));
  } else {
    res.status(415).json(rpcError(-32000, "Content-Type must be application/json."));
  }
}

function rpcError(code: number, message: string) {
  return { jsonrpc: "2.0" as const, error: { code, message }, id: null };
}

function buildLimiters(config: RateLimitOptions | false | undefined) {
  if (config === false) {
    const chargeBatch: RequestHandler = (_req, _res, next) => next();
    return { limiters: [], chargeBatch };
  }

  const {
    burst = RATE_LIMITS.BURST,
    burstWindowMs = RATE_LIMITS.BURST_WINDOW_MS,
    sustained = RATE_LIMITS.SUSTAINED,
    sustainedWindowMs = RATE_LIMITS.SUSTAINED_WINDOW_MS,
  } = config ?? {};

  const message = rpcError(-32000, "Rate limit exceeded. Please retry in a moment.");
  const keyGenerator = (req: Request) => ipKeyGenerator(req.ip ?? "");
  const allowances = [
    { limit: burst, windowMs: burstWindowMs, store: new MemoryStore() },
    { limit: sustained, windowMs: sustainedWindowMs, store: new MemoryStore() },
  ];

  /**
   * The limiters run before the body is parsed, so they count a POST as one
   * request. Charge for the other messages of a batch, unless they don't all
   * fit: then the batch is refused, and costs only the POST.
   */
  const chargeBatch: RequestHandler = async (req, res, next) => {
    const size = Array.isArray(req.body) ? req.body.length : 1;
    if (size > MAX_BATCH) {
      res.status(400).json(rpcError(-32600, `Batch must not exceed ${MAX_BATCH} messages`));
      return;
    }
    const extra = size - 1;
    // The limiters wrote it before the batch was counted, so it is too high
    if (extra > 0) res.removeHeader("RateLimit");
    const key = keyGenerator(req);
    for (const { limit, windowMs, store } of allowances) {
      const { totalHits = 0, resetTime } = (await store.get(key)) ?? {};
      if (extra > 0 && totalHits + extra > limit) {
        const waitMs = resetTime ? resetTime.getTime() - Date.now() : windowMs;
        res.set("Retry-After", String(Math.max(1, Math.ceil(waitMs / 1000))));
        res.status(429).json(message);
        return;
      }
    }
    for (const { store } of allowances) {
      for (let i = 0; i < extra; i++) await store.increment(key);
    }
    next();
  };

  const limiters = allowances.map((allowance) =>
    rateLimit({
      ...allowance,
      keyGenerator,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message,
    })
  );
  return { limiters, chargeBatch };
}

/**
 * Logs which application connected (e.g. claude-ai, cursor), from the request
 * a client opens with: initialize, or server/discover since 2026-07-28.
 * User-Agent can't answer this: it names the HTTP stack or a proxy in front of
 * the client, and is often empty. Only answered requests are logged, and one
 * request logs at most once. The strings are client-controlled, so they are
 * clipped.
 */
function logClientInfo(body: unknown): void {
  const opening = (Array.isArray(body) ? body : [body]).find(isOpening);
  if (!opening) return;

  const { params } = opening;
  const meta = params._meta ?? {};
  const client = params.clientInfo ?? meta["io.modelcontextprotocol/clientInfo"];
  const clip = (value: unknown) =>
    typeof value === "string" ? value.slice(0, 100) : undefined;

  log("info", "mcp_initialize", {
    event: "mcp_initialize",
    client: clip(client?.name),
    client_version: clip(client?.version),
    // What the client asked for; the SDK falls back to its latest if unsupported.
    requested_protocol_version: clip(
      params.protocolVersion ?? meta["io.modelcontextprotocol/protocolVersion"]
    ),
  });
}

interface ClientInfo {
  name?: unknown;
  version?: unknown;
}

interface OpeningRequest {
  params: {
    protocolVersion?: unknown;
    clientInfo?: ClientInfo;
    _meta?: {
      "io.modelcontextprotocol/clientInfo"?: ClientInfo;
      "io.modelcontextprotocol/protocolVersion"?: unknown;
    };
  };
}

function isOpening(message: unknown): message is OpeningRequest {
  if (isInitializeRequest(message)) return true;
  const { method, params } = (message ?? {}) as {
    method?: unknown;
    params?: OpeningRequest["params"] | null;
  };
  // Without a version the SDK takes it for a 2025 request, where the method is unknown
  return (
    method === "server/discover" &&
    typeof params?._meta?.["io.modelcontextprotocol/protocolVersion"] === "string"
  );
}

// Methods a client sends to a server. Anything else is logged as "other": the
// field is client-controlled, and an allowlist keeps arbitrary strings (and
// whatever a broken client puts in them) out of the logs.
const KNOWN_METHODS = new Set([
  "initialize",
  "ping",
  "tools/list",
  "tools/call",
  "resources/list",
  "resources/read",
  "resources/templates/list",
  "resources/subscribe",
  "resources/unsubscribe",
  "prompts/list",
  "prompts/get",
  "completion/complete",
  "logging/setLevel",
  "tasks/get",
  "tasks/list",
  "tasks/result",
  "tasks/cancel",
  "notifications/initialized",
  "notifications/cancelled",
  "notifications/progress",
  "notifications/roots/list_changed",
  // 2026-07-28 (stateless) protocol
  "server/discover",
  "subscriptions/listen",
]);

const PROTOCOL_VERSION_FORMAT = /^\d{4}-\d{2}-\d{2}$/;
// Railway's edge request id, also present on its HTTP log lines: lets a
// rejection be joined to the User-Agent and IP there. Format-checked because
// a request can carry the header itself when it bypasses the edge.
const REQUEST_ID_FORMAT = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Logs every 4xx on POST /mcp - transport rejections, unparseable bodies and
 * rate limiting alike - so a client that connects but never gets to call a
 * tool shows up in the logs, not only as a status code in the access logs.
 * Only protocol metadata is recorded, reduced to known values: the
 * protocol-version header if it is date-shaped, whether a session id was sent,
 * the JSON-RPC method names and Railway's request id. Never params.
 */
function logRejectedRequest(req: Request, res: Response): void {
  if (res.statusCode < 400 || res.statusCode >= 500) return;

  const version = req.get("mcp-protocol-version");
  const requestId = req.get("x-railway-request-id");
  const body: unknown = req.body;
  const messages: unknown[] =
    body === undefined ? [] : Array.isArray(body) ? body : [body];
  const methodOf = (message: unknown) => {
    const method = (message as { method?: unknown } | null)?.method;
    if (method === undefined) return null;
    return typeof method === "string" && KNOWN_METHODS.has(method) ? method : "other";
  };

  log("warn", "mcp_request_rejected", {
    event: "mcp_request_rejected",
    status: res.statusCode,
    protocol_version:
      version === undefined
        ? undefined
        : PROTOCOL_VERSION_FORMAT.test(version)
          ? version
          : "invalid",
    has_session_id: Boolean(req.get("mcp-session-id")),
    message_count: messages.length,
    methods: messages.slice(0, 5).map(methodOf),
    request_id:
      requestId !== undefined && REQUEST_ID_FORMAT.test(requestId) ? requestId : undefined,
  });
}

// Stateless: a fresh server per request, for the 2026-07-28 protocol and for
// the 2025 ones alike. There is no per-user state to keep, and sharing one
// instance across concurrent requests would collide on JSON-RPC request ids.
const serveMcp = toNodeHandler(
  createMcpHandler(createMcpServer, {
    onerror: logRequestFailure,
  }),
  {
    // Turning the request into a web Request failed. The message can quote it.
    onerror: (error) => logRequestFailure(new Error(`Unreadable request (${error.name})`)),
  }
);

// What the SDK calls the requests it refuses, besides its protocol errors
const REFUSAL = /^(Rejected |Unsupported Media Type|subscriptions\/listen refused)/;

/**
 * Logs why the server failed to answer a request. The SDK reports refused
 * requests here too. logRejectedRequest covers those, without the message,
 * which can quote the client.
 */
function logRequestFailure(error: Error): void {
  if (error instanceof ProtocolError || REFUSAL.test(error.message)) return;
  log("error", "mcp_request_failed", { event: "mcp_request_failed", error: error.message });
}

async function handleMcpRequest(req: Request, res: Response): Promise<void> {
  res.on("finish", () => {
    if (res.statusCode === 200) logClientInfo(req.body);
  });
  // The SDK's Node adapter puts it in a URL, which fails if it is malformed.
  // Nothing here uses it.
  req.headers.host = "localhost";
  await serveMcp(req, res, req.body);
}
