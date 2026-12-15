import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { buildApp } from "../src/server.js";
import { withFamily } from "../src/lib/db.js";

// Running a program twice replaces the first draft plan. Its coverage rows must go with it, or Funding needs lists the same sale twice
// and counts the need as funded twice.
const FAMILY = "11111111-1111-1111-1111-111111111111";
let app: ReturnType<typeof buildApp>; let owner = "";
const h = () => ({ authorization: `Bearer ${owner}`, "x-family-id": FAMILY });
const TABLES = ["funding_needs", "rebalance_runs", "rebalance_plans", "rebalance_moves", "tasks", "notifications"];
const before: Record<string, string[]> = {}; let runsBefore: any[] = [], plansBefore: any[] = [];

beforeAll(async () => {
  app = buildApp(); await app.ready();
  owner = (await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "arjun@example.com", password: "Prototype!2026" } })).json().access_token;
  await withFamily(FAMILY, async (c) => {
    for (const t of TABLES) before[t] = (await c.query(`select id::text k from ${t}`)).rows.map((r) => r.k);
    runsBefore = (await c.query("select id, status, plan_id from rebalance_runs")).rows; plansBefore = (await c.query("select id, status from rebalance_plans")).rows;
  });
});
afterAll(async () => {
  await withFamily(FAMILY, async (c) => {
    await c.query("delete from need_coverage where move_id in (select id from rebalance_moves where id::text <> all($1::text[])) or need_id in (select id from funding_needs where id::text <> all($2::text[]))", [before.rebalance_moves, before.funding_needs]);
    for (const t of ["rebalance_moves", "tasks", "notifications"]) await c.query(`delete from ${t} where id::text <> all($1::text[])`, [before[t]]);
    await c.query("update rebalance_runs set plan_id=null where plan_id in (select id from rebalance_plans where id::text <> all($1::text[]))", [before.rebalance_plans]);
    await c.query("delete from rebalance_plans where id::text <> all($1::text[])", [before.rebalance_plans]); await c.query("delete from rebalance_runs where id::text <> all($1::text[])", [before.rebalance_runs]);
    await c.query("delete from funding_needs where id::text <> all($1::text[])", [before.funding_needs]);
    for (const p of plansBefore) await c.query("update rebalance_plans set status=$2 where id=$1", [p.id, p.status]);
    for (const r of runsBefore) await c.query("update rebalance_runs set status=$2, plan_id=$3 where id=$1", [r.id, r.status, r.plan_id]);
  });
  await app.close();
});

describe("a second run replaces the first draft", () => {
  it("leaves no coverage rows behind on the superseded plan", async () => {
    const programs = (await app.inject({ url: "/api/v1/rebalance/programs", headers: h() })).json();
    const fam = programs.find((p: any) => p.name === "Family policy program"); expect(fam).toBeTruthy();
    // a dated need inside the look-ahead that the idle cash cannot cover, so each run has something to fund
    const due = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
    const need = await app.inject({ method: "POST", url: "/api/v1/funding-needs", headers: h(), payload: { entity_id: "33333333-0000-0000-0000-000000000002", kind: "planned_expense", label: "Coverage test need", need_date: due, amount: 300000, priority: 2, flexibility_days: 0 } });
    expect(need.statusCode).toBe(201);
    for (let i = 0; i < 2; i++) {
      const r = await app.inject({ method: "POST", url: `/api/v1/rebalance/programs/${fam.id}/run`, headers: h(), payload: { objective: "needs_plus_bands" } });
      expect(r.statusCode).toBe(200); expect(r.json().plan).toBeTruthy();
    }
    const left = await withFamily(FAMILY, async (c) => (await c.query("select count(*)::int n from need_coverage nc join rebalance_moves m on m.id=nc.move_id join rebalance_plans pl on pl.id=m.plan_id where pl.status in ('superseded','cancelled')")).rows[0].n);
    expect(left).toBe(0);
  });
});
