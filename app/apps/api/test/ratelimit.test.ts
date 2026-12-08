/** Request limits behind the proxies: each visitor has their own budget, and the address cannot be forged. No database needed. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/server.js";
import { internalHeaders } from "../src/lib/internal.js";

const saved = process.env.RATE_LIMIT_MAX;
let app: ReturnType<typeof buildApp>;
beforeAll(async () => { process.env.RATE_LIMIT_MAX = "3"; app = buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); if (saved === undefined) delete process.env.RATE_LIMIT_MAX; else process.env.RATE_LIMIT_MAX = saved; });

const hit = async (remoteAddress: string, headers: Record<string, string> = {}) => (await app.inject({ url: "/api/v1/entities", remoteAddress, headers })).statusCode;
const times = async (n: number, fn: (i: number) => Promise<number>) => { const out: number[] = []; for (let i = 0; i < n; i++) out.push(await fn(i)); return out; };
const proxy = "172.18.0.5";   // the Caddy container; 172.18.0.1 is the host's nginx as Caddy sees it

describe("request limit", () => {
  it("counts each visitor behind the proxy on their own", async () => {
    const first = await times(4, () => hit(proxy, { "x-forwarded-for": "203.0.113.7, 172.18.0.1" }));
    expect(first[3]).toBe(429);
    expect(await hit(proxy, { "x-forwarded-for": "203.0.113.8, 172.18.0.1" })).not.toBe(429);
  });
  it("ignores addresses a visitor writes into the header themselves", async () => {
    const codes = await times(4, (i) => hit(proxy, { "x-forwarded-for": `198.51.100.${i}, 203.0.113.9, 172.18.0.1` }));
    expect(codes[3]).toBe(429);
  });
  it("ignores the header from a direct public connection", async () => {
    const codes = await times(4, (i) => hit("203.0.113.20", { "x-forwarded-for": `198.51.100.${i}` }));
    expect(codes[3]).toBe(429);
  });
  it("does not count the API's calls to itself, and cannot be talked into that from outside", async () => {
    expect(await times(6, () => hit("127.0.0.1", internalHeaders()))).not.toContain(429);
    expect((await times(4, () => hit("203.0.113.30", { "x-fo-internal": "guess" })))[3]).toBe(429);
  });
});
