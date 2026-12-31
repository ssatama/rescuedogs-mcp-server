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

  it("waits for a slow body for as long as it keeps coming", async () => {
    const host = await serve((_req, res) => {
      let sent = 0;
      const timer = setInterval(() => {
        res.write("x");
        if (++sent === 8) {
          clearInterval(timer);
          res.end();
        }
      }, 50);
    });
    const response = await get(`http://${host}/`, { timeout: 200, headers: {} });
    expect(await response.text()).toBe("xxxxxxxx");
  });

  it("gives up on a body that stalls", async () => {
    const host = await serve((_req, res) => void res.write("stalled"));
    const response = await get(`http://${host}/`, { timeout: 100, headers: {} });
    await expect(response.text()).rejects.toMatchObject({ name: "TimeoutError" });
  }, 2000);

  it("gives up on a body that never ends", async () => {
    const host = await serve((_req, res) => {
      const timer = setInterval(() => res.write("x"), 20);
      res.on("close", () => clearInterval(timer));
    });
    const response = await get(`http://${host}/`, { timeout: 200, bodyTimeout: 400, headers: {} });
    await expect(response.text()).rejects.toMatchObject({ name: "TimeoutError" });
  }, 2000);
});
