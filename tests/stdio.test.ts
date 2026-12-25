import { describe, it, expect } from "vitest";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

describe("stdio entry point", () => {
  it.each(["legacy", "auto"] as const)("serves a client in %s mode", async (mode) => {
    const client = new Client({ name: "test", version: "1.0.0" }, { versionNegotiation: { mode } });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ["--import", "tsx", "src/index.ts"],
        stderr: "ignore",
      })
    );
    try {
      expect(client.getProtocolEra()).toBe(mode === "auto" ? "modern" : "legacy");
      expect((await client.listTools()).tools).toHaveLength(8);
    } finally {
      await client.close();
    }
  }, 20_000);
});
