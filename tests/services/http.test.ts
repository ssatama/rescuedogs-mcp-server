import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { get } from "../../src/services/http.js";

let server: Server;
const serve = async (listener: RequestListener) => {
  server = createServer(listener);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `127.0.0.1:${(server.address() as AddressInfo).port}`;
};
afterEach(() => {
  server.closeAllConnections();
  server.close();
});

describe("get", () => {
  // fetch refuses such a URL, with an error that quotes the password
  it.each([
    ["user:s%40cret", "user:s@cret"],
    ["user:100%", "user:100%"],
    ["us%40er:100%", "us@er:100%"],
  ])("sends the credentials %s as a header", async (written, sent) => {
    const host = await serve((req, res) => res.end(req.headers.authorization));
    const response = await get(`http://${written}@${host}/`, { timeout: 1000, headers: {} });
    expect(await response.text()).toBe(`Basic ${Buffer.from(sent).toString("base64")}`);
  });

  it("gives up when no answer comes in time", async () => {
    const host = await serve(() => {});
    await expect(get(`http://${host}/`, { timeout: 50, headers: {} })).rejects.toMatchObject({
      name: "TimeoutError",
    });
  });

  it("lets the body take longer than the answer may", async () => {
    const host = await serve((_req, res) => {
      res.write("slow ");
      setTimeout(() => res.end("link"), 300);
    });
    const response = await get(`http://${host}/`, { timeout: 100, headers: {} });
    expect(await response.text()).toBe("slow link");
  });

  it("gives up on a body that never ends", async () => {
    const host = await serve((_req, res) => void res.write("forever"));
    const response = await get(`http://${host}/`, { timeout: 100, bodyTimeout: 50, headers: {} });
    await expect(response.text()).rejects.toMatchObject({ name: "TimeoutError" });
  });
});
