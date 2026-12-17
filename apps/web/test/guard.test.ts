import { describe, expect, it } from "vitest";
import { allowedOrigins, crossSiteRefusal, ipBucket, readCapped } from "../lib/server/guard";

const h = (o: Record<string, string>) => new Headers(o);
const APP = "https://perpfunding.trade";

describe("same-origin JSON POSTs only (review H1)", () => {
  it("passes the app's own fetch", () => {
    expect(crossSiteRefusal(h({ "sec-fetch-site": "same-origin", origin: APP, "content-type": "application/json" }), APP)).toBeNull();
    expect(crossSiteRefusal(h({ "content-type": "application/json; charset=utf-8" }), APP)).toBeNull();
  });
  it("refuses another site's page", () => {
    expect(crossSiteRefusal(h({ "sec-fetch-site": "cross-site", "content-type": "application/json" }), APP)).toMatch(/cross-site/);
    expect(crossSiteRefusal(h({ origin: "https://evil.example", "content-type": "application/json" }), APP)).toMatch(/cross-origin/);
  });
  it("refuses a text/plain simple request", () => {
    expect(crossSiteRefusal(h({ "sec-fetch-site": "same-origin" }), APP)).toMatch(/content-type/);
    expect(crossSiteRefusal(h({ "content-type": "text/plain" }), APP)).toMatch(/content-type/);
  });
});

describe("every configured origin is the app's own (review 2, R2-M3)", () => {
  const req = (headers: Record<string, string>) => new Request("http://127.0.0.1:3100/api/rpc", { method: "POST", headers });
  it("accepts the apex and www from APP_ORIGIN", () => {
    const o = allowedOrigins(req({}), " https://perpfunding.trade/, https://www.perpfunding.trade ");
    expect(o).toEqual(["https://perpfunding.trade", "https://www.perpfunding.trade"]);
    const json = { "content-type": "application/json", "sec-fetch-site": "same-origin" };
    expect(crossSiteRefusal(h({ ...json, origin: "https://www.perpfunding.trade" }), o)).toBeNull();
    expect(crossSiteRefusal(h({ ...json, origin: "https://perpfunding.trade" }), o)).toBeNull();
    expect(crossSiteRefusal(h({ ...json, origin: "https://evil.example" }), o)).toMatch(/cross-origin/);
  });
  it("without APP_ORIGIN, the host and scheme the proxy states", () => {
    const o = allowedOrigins(req({ host: "perpfunding.trade", "x-forwarded-proto": "https" }), "");
    expect(o).toEqual(["https://perpfunding.trade"]);
  });
});

describe("request bodies are capped before they are buffered (review M4)", () => {
  const post = (body: string, headers: Record<string, string> = {}) =>
    new Request("http://x/api", { method: "POST", body, headers });
  it("reads a small body", async () => {
    expect(await readCapped(post('{"a":1}'), 100)).toBe('{"a":1}');
  });
  it("refuses a declared length over the cap without reading", async () => {
    expect(await readCapped(post("x".repeat(10), { "content-length": "1000000" }), 100)).toBeNull();
  });
  it("refuses a streamed body over the cap", async () => {
    const big = new Request("http://x/api", {
      method: "POST",
      body: new ReadableStream({
        start(c) {
          for (let i = 0; i < 20; i++) c.enqueue(new Uint8Array(64));
          c.close();
        },
      }),
      duplex: "half",
    } as RequestInit);
    expect(await readCapped(big, 100)).toBeNull();
  });
});

describe("IPv6 addresses share a limit per /64 (review H1)", () => {
  it("buckets", () => {
    expect(ipBucket("2001:db8:1:2:aaaa::1")).toBe("2001:db8:1:2::/64");
    expect(ipBucket("2001:db8:1:2:ffff:ffff:ffff:ffff")).toBe("2001:db8:1:2::/64");
    expect(ipBucket("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(ipBucket("::ffff:1.2.3.4")).toBe("1.2.3.4");
    expect(ipBucket("1.2.3.4")).toBe("1.2.3.4");
  });
});
