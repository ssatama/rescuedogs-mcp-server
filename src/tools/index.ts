import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerSearchDogsTool } from "./search-dogs.js";
import { registerGetDogDetailsTool } from "./get-dog-details.js";
import { registerListBreedsTool } from "./list-breeds.js";
import { registerGetStatisticsTool } from "./get-statistics.js";
import { registerGetFilterCountsTool } from "./get-filter-counts.js";
import { registerListOrganizationsTool } from "./list-organizations.js";
import { registerMatchPreferencesTool } from "./match-preferences.js";
import { registerGetAdoptionGuideTool } from "./get-adoption-guide.js";
import { log } from "../log.js";

type ToolResult = {
  content: Array<{ type: string; text?: string; data?: string; mimeType?: string }>;
  isError?: boolean;
};

// How the API client's error messages start
const FAILURES = [
  "Not found",
  "Invalid request",
  "Rate limited",
  "Server error",
  "Request timeout",
  "Connection error",
  "Network error",
] as const;

/** What kind of failure it was. Not the message, which can quote the input. */
function failureOf(result: ToolResult): string {
  const message = result.content[0]?.text?.replace(/^Error: /, "") ?? "";
  return FAILURES.find((kind) => message.startsWith(kind)) ?? "Other";
}

type ToolHandler = (...args: unknown[]) => Promise<ToolResult>;

export function wrapWithLogging(server: McpServer): McpServer {
  const originalRegisterTool = server.registerTool.bind(server) as (
    ...args: unknown[]
  ) => unknown;

  (server as unknown as {
    registerTool: (...args: unknown[]) => unknown;
  }).registerTool = (...args: unknown[]): unknown => {
    // registerTool(name, config, handler) - the handler is the last argument
    const handler = args[args.length - 1] as ToolHandler;
    const toolName = args[0] as string;

    const wrappedHandler: ToolHandler = async (...handlerArgs: unknown[]) => {
      const start = Date.now();
      try {
        const result = await handler(...handlerArgs);
        const duration_ms = Date.now() - start;
        const status = result.isError ? "error" : "ok";
        // isError is a handled failure reported to the client; a throw is not.
        log(result.isError ? "warn" : "info", `tool ${toolName} ${status}`, {
          tool: toolName,
          duration_ms,
          status,
          ...(result.isError && { failure: failureOf(result) }),
        });
        return result;
      } catch (error) {
        const duration_ms = Date.now() - start;
        log("error", `tool ${toolName} threw`, {
          tool: toolName,
          duration_ms,
          status: "error",
          error: error instanceof Error ? error.message : String(error),
        });
        throw error;
      }
    };

    args[args.length - 1] = wrappedHandler;
    // registerTool returns a RegisteredTool used for update/enable/disable;
    // dropping it would make server.registerTool(...).disable() throw.
    return originalRegisterTool(...args);
  };

  return server;
}

export function registerAllTools(server: McpServer): void {
  wrapWithLogging(server);
  registerSearchDogsTool(server);
  registerGetDogDetailsTool(server);
  registerListBreedsTool(server);
  registerGetStatisticsTool(server);
  registerGetFilterCountsTool(server);
  registerListOrganizationsTool(server);
  registerMatchPreferencesTool(server);
  registerGetAdoptionGuideTool(server);
}
