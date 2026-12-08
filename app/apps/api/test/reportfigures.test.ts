import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { buildApp } from "../src/server.js";
import { pool, withFamily } from "../src/lib/db.js";

const FAMILY = "11111111-1111-1111-1111-111111111111";
let app: ReturnType<typeof buildApp>; let token = "";
const h = () => ({ authorization: `Bearer ${token}`, "x-family-id": FAMILY });
const get = async (url: string) => (await app.inject({ url: `/api/v1${url}`, headers: h() })).json();
/** The report as plain text, cells separated by |. */
const preview = async (code: string, params: Record<string, string> = {}) => {
  const r = await app.inject({ method: "POST", url: `/api/v1/reports/${code}/preview`, headers: h(), payload: params });
  return { code: r.statusCode, text: r.body.replace(/<(style|script)[\s\S]*?<\/\1>/g, "").replace(/<\/t[dh]>/g, "|").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") };
};
const inr = (v: unknown) => Number(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

beforeAll(async () => {
  app = buildApp(); await app.ready();
  token = (await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "arjun@example.com", password: "Prototype!2026" } })).json().access_token;
});
afterAll(async () => { await app.close(); await pool.end(); });

describe("report figures", () => {
  it("net worth for one entity subtracts its loans and lists every asset class", async () => {
    const family = await get("/net-worth");
    const owing = family.by_entity.find((e: any) => Number(e.liabilities) > 0);
    expect(owing).toBeDefined();
    const one = await get(`/net-worth?entity_id=${owing.entity_id}`);
    const r = await preview("net_worth", { entity_id: owing.entity_id });
    expect(r.code).toBe(200);
    expect(r.text).toContain(`Net worth ${inr(one.net_worth)}`);
    expect(r.text).toContain(inr(one.liabilities));
    const all = await preview("net_worth");
    expect(all.text).toContain(`Net worth ${inr(family.net_worth)}`);
    expect(all.text).toContain(inr(family.assets));
    expect(all.text).toContain("Less: liabilities");
    for (const c of family.by_class) expect(all.text.toLowerCase()).toContain(c.klass.replace(/_/g, " "));
  });
  it("balance sheet and Schedule AL name the lender of each loan", async () => {
    const loan = (await withFamily(FAMILY, async (c) => (await c.query("select l.lender, l.secured_by_type from liabilities l join entities e on e.id=l.entity_id where l.family_id=$1 and l.status='active' and l.deleted_at is null and e.type='individual' order by l.secured_by_type nulls last limit 1", [FAMILY])).rows))[0];
    expect(loan).toBeDefined();
    const bs = await preview("balance_sheet"); expect(bs.text).toContain(loan.lender);
    const fa = await preview("schedule_fa"); expect(fa.text).toContain(loan.lender); expect(fa.text).not.toContain("undefined");
  });
  it("rebalance history and working capital read as words and counts", async () => {
    const hist = await preview("rebalance_history"); expect(hist.code).toBe(200); expect(hist.text).not.toContain("[object");
    const wc = await get("/working-capital/summary"); const r = await preview("working_capital");
    expect(r.text).toMatch(new RegExp(`Upcoming committed payments ${wc.committed_outflows}(?![.\d])`));
  });
  it("the ledger asks for an account in plain words", async () => {
    const entity = (await get("/entities"))[0].id;
    const r = await preview("books_ledger", { entity_id: entity });
    expect(r.code).toBe(422); expect(r.text).toContain("Choose an account");
  });
});
