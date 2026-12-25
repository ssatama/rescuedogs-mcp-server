import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

vi.mock("../../src/services/api-client.js", () => ({
  apiClient: { searchDogs: vi.fn(async () => []), getFilterCounts: vi.fn() },
}));

import { apiClient } from "../../src/services/api-client.js";
import { createMcpServer } from "../../src/server.js";

/**
 * Through the real SDK, which validates arguments before a handler sees them:
 * given only a schema's shape it dropped unknown keys, so a misnamed filter
 * returned unfiltered dogs as if it had been applied.
 */
describe("input validation through the SDK", () => {
  const client = new Client({ name: "test", version: "1.0.0" });

  beforeAll(async () => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createMcpServer().connect(serverSide);
    await client.connect(clientSide);
  });
  afterAll(() => client.close());

  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    const [first] = result.content as Array<{ text: string }>;
    return { isError: result.isError, text: first!.text };
  };

  it("advertises every tool's inputs as closed objects", async () => {
    const { tools } = await client.listTools();
    for (const tool of tools) {
      expect(tool.inputSchema.type, tool.name).toBe("object");
      expect(tool.inputSchema.additionalProperties, tool.name).toBe(false);
    }
  });

  it("advertises accepted values and keeps optional filters optional", async () => {
    const { tools } = await client.listTools();
    const { properties, required } = tools.find((t) => t.name === "rescuedogs_search_dogs")!
      .inputSchema as { properties: Record<string, { enum?: string[] }>; required?: string[] };
    expect(properties.size!.enum).toContain("Medium");
    expect(properties.breed_group!.enum).toContain("Herding");
    for (const key of ["size", "sex", "age_category", "breed_group"]) {
      expect(required ?? []).not.toContain(key);
    }
  });

  it("rejects an unknown filter instead of ignoring it", async () => {
    vi.mocked(apiClient.searchDogs).mockClear();
    const { isError, text } = await call("rescuedogs_search_dogs", { country: "DE" });
    expect(isError).toBe(true);
    expect(text).toContain("country");
    expect(apiClient.searchDogs).not.toHaveBeenCalled();
  });

  it("rejects an unknown nested filter", async () => {
    const { isError, text } = await call("rescuedogs_get_filter_counts", {
      current_filters: { colour: "black" },
    });
    expect(isError).toBe(true);
    expect(text).toContain("colour");
  });

  it("rejects a country name with a hint at the code to use", async () => {
    const { isError, text } = await call("rescuedogs_search_dogs", {
      adoptable_to_country: "Germany",
    });
    expect(isError).toBe(true);
    expect(text).toContain("two-letter ISO country code");
  });

  it("treats an empty country as not set", async () => {
    const { isError } = await call("rescuedogs_search_dogs", { adoptable_to_country: "" });
    expect(isError).toBeUndefined();
  });

  it("treats blank enum values as not set", async () => {
    const { isError } = await call("rescuedogs_search_dogs", {
      size: "",
      sex: " ",
      age_category: "",
      breed_group: "",
    });
    expect(isError).toBeUndefined();
    expect(apiClient.searchDogs).toHaveBeenLastCalledWith(
      expect.objectContaining({ standardized_size: undefined, sex: undefined, breed_group: undefined })
    );
  });

  it("treats a blank breed as not set", async () => {
    const result = await client.callTool({
      name: "rescuedogs_search_dogs",
      arguments: { breed: "  " },
    });
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).not.toHaveProperty("breed_match");
  });

  it("accepts enum values in any letter case", async () => {
    await call("rescuedogs_search_dogs", {
      size: "small",
      age_category: "Puppy",
      sex: "FEMALE",
      breed_group: "herding",
    });
    expect(apiClient.searchDogs).toHaveBeenLastCalledWith(
      expect.objectContaining({
        standardized_size: "Small",
        age_category: "Puppy",
        sex: "Female",
        breed_group: "Herding",
      })
    );
  });

  it("rejects organization_id 0, which used to search every organization", async () => {
    const { isError } = await call("rescuedogs_search_dogs", { organization_id: 0 });
    expect(isError).toBe(true);
  });

  it("rejects an empty slug", async () => {
    const { isError } = await call("rescuedogs_get_dog_details", { slug: " " });
    expect(isError).toBe(true);
  });
});
