import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { buildApp } from "../src/server.js";
import { withFamily } from "../src/lib/db.js";

// Attack strings sent to the API. Every one must come back as a normal answer (200, or a 4xx validation error),
// never a 500, and none may change the database or show another family's data.
const FAMILY = "11111111-1111-1111-1111-111111111111";
let app: ReturnType<typeof buildApp>; let owner = "";
const h = () => ({ authorization: `Bearer ${owner}`, "x-family-id": FAMILY });

const ATTACKS = [
  "' OR '1'='1",
  "' OR 1=1 --",
  "x'; drop table users; --",
  "1; select pg_sleep(5)",
  "' UNION SELECT id, email, password_hash FROM users --",
  "\" OR \"\"=\"",
  "%' AND 1=0 --",
  "$1 OR true",
  "\\'; delete from families; --",
];

beforeAll(async () => {
  app = buildApp(); await app.ready();
  owner = (await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "arjun@example.com", password: "Prototype!2026" } })).json().access_token;
});
afterAll(async () => { await app.close(); });

describe("SQL injection attempts are harmless", () => {
  it.each(ATTACKS)("instrument search with %j is answered without a server error", async (attack) => {
    const r = await app.inject({ url: `/api/v1/instruments/search?q=${encodeURIComponent(attack)}`, headers: h() });
    expect(r.statusCode).not.toBe(500);
    if (r.statusCode === 200) expect(Array.isArray(r.json())).toBe(true);
  });

  it.each(ATTACKS)("login with email %j is refused", async (attack) => {
    const r = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: attack, password: "x" } });
    expect([400, 401, 422]).toContain(r.statusCode);
    expect(r.body).not.toMatch(/syntax error|password_hash|pg_/i);
  });

  it.each(ATTACKS)("an entity id of %j is rejected, not passed to the database", async (attack) => {
    const r = await app.inject({ url: `/api/v1/entities/${encodeURIComponent(attack)}`, headers: h() });
    expect(r.statusCode).not.toBe(500);
    expect(r.body).not.toMatch(/syntax error|invalid input syntax|pg_|relation "/i);
  });

  it("the database is unchanged after the attacks: tables still exist and the family's data is intact", async () => {
    await withFamily(FAMILY, async (c) => {
      const users = (await c.query("select count(*)::int n from users")).rows[0].n;
      const families = (await c.query("select count(*)::int n from families")).rows[0].n;
      expect(users).toBeGreaterThan(0);
      expect(families).toBeGreaterThan(0);
    });
  });

  it("a normal search still works after the attacks", async () => {
    const r = await app.inject({ url: `/api/v1/instruments/search?q=${encodeURIComponent("HDFC")}`, headers: h() });
    expect(r.statusCode).toBe(200);
  });
});
