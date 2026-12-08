/** Invitations: the sender sees the token, so accepting must never change the password of an account that is already in use. */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { buildApp } from "../src/server.js";
import { pool } from "../src/lib/db.js";

let app: ReturnType<typeof buildApp>; let owner: Record<string, string>;
const stamp = Date.now();
const victim = { email: `victim.${stamp}@example.com`, password: "victims-own-password", name: "Victim", family_name: "Victim Family" };
const fresh = `fresh.${stamp}@example.com`;
const post = (url: string, payload: unknown, headers: Record<string, string> = {}) => app.inject({ method: "POST", url: `/api/v1${url}`, payload: payload as any, headers });
const login = (email: string, password: string) => post("/auth/login", { email, password });
const invite = async (email: string) => (await post("/external-access", { email, label: "Banker", scope: { reports: ["net_worth"], entities: [] }, expires_on: "2099-01-01" }, owner)).json();

beforeAll(async () => {
  app = buildApp(); await app.ready();
  const a = (await post("/auth/register", { email: `sender.${stamp}@example.com`, password: "senders-password", name: "Sender", family_name: "Sender Family" })).json();
  owner = { authorization: `Bearer ${a.access_token}`, "x-family-id": a.families[0].id ?? a.families[0].family_id };
  expect((await post("/auth/register", victim)).statusCode).toBe(201);
});
afterAll(async () => { await app.close(); await pool.end(); });

describe("outside-viewer invitation", () => {
  it("refuses to replace the password of an account that is already in use", async () => {
    const { invite_token } = await invite(victim.email);
    const r = await post("/external-access/accept", { email: victim.email, token: invite_token, password: "chosen-by-the-sender" });
    expect(r.statusCode).toBe(401);
    expect((await login(victim.email, "chosen-by-the-sender")).statusCode).toBe(401);
    expect((await login(victim.email, victim.password)).statusCode).toBe(200);
  });
  it("lets the real owner of that account accept with their own password", async () => {
    const { invite_token } = await invite(victim.email);
    expect((await post("/external-access/accept", { email: victim.email, token: invite_token, password: victim.password })).statusCode).toBe(200);
    expect((await login(victim.email, victim.password)).json().families).toHaveLength(2);
  });
  it("lets a new person set their password", async () => {
    const { invite_token, accept_url } = await invite(fresh);
    expect(accept_url).toContain("/accept-invite?");
    expect((await post("/external-access/accept", { email: fresh, token: invite_token, password: "my-new-password" })).statusCode).toBe(200);
    expect((await login(fresh, "my-new-password")).statusCode).toBe(200);
  });
});

describe("what an outside viewer can open", () => {
  it("shows only the reports in the invitation, not what others in the family have run", async () => {
    const mine = await post("/reports/net_worth/run", { format: "html" }, owner); expect(mine.statusCode).toBe(202);
    const outside = await post("/reports/capital_gains/run", { format: "html" }, owner); expect(outside.statusCode).toBe(202);
    const who = `reader.${stamp}@example.com`; const { invite_token } = await invite(who);
    expect((await post("/external-access/accept", { email: who, token: invite_token, password: "readers-password" })).statusCode).toBe(200);
    const s = (await login(who, "readers-password")).json(); const h = { authorization: `Bearer ${s.access_token}`, "x-family-id": owner["x-family-id"] };
    const get = (url: string) => app.inject({ url: `/api/v1${url}`, headers: h });
    expect((await get("/reports/jobs")).json().map((j: any) => j.report_code)).toEqual(["net_worth"]);
    expect((await get(`/reports/jobs/${outside.json().id}`)).statusCode).toBe(404);
    expect((await get(`/reports/jobs/${mine.json().id}`)).statusCode).toBe(200);
    expect((await get("/report-schedules")).json()).toEqual([]);
    for (const url of ["/dashboard", "/members", "/deposits", "/savings-accounts", "/holding-receipts", "/lump-sums", "/risk-questionnaire-responses", "/holdings", "/bank-accounts"]) expect([url, (await get(url)).statusCode]).toEqual([url, 403]);
    expect((await get("/entities")).statusCode).toBe(200);
    expect((await post("/reports/net_worth/run", { format: "html" }, h)).statusCode).toBe(202);   // the report still reads what it needs
  });
});

describe("member invitation", () => {
  it("keeps the same rule: a third family inviting an existing account cannot choose its password", async () => {
    const b = (await post("/auth/register", { email: `third.${stamp}@example.com`, password: "thirds-password", name: "Third", family_name: "Third Family" })).json();
    const t = await post("/auth/invite", { email: victim.email, role: "member" }, { authorization: `Bearer ${b.access_token}`, "x-family-id": b.families[0].id ?? b.families[0].family_id });
    expect(t.statusCode).toBe(201);
    expect((await post("/auth/invite/accept", { email: victim.email, token: t.json().invite_token, password: "chosen-by-the-sender" })).statusCode).toBe(401);
    expect((await post("/auth/invite/accept", { email: victim.email, token: t.json().invite_token, password: victim.password })).statusCode).toBe(200);
  });
});
