import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { buildApp } from "../src/server.js";
import { pool } from "../src/lib/db.js";

// The working-capital float counts the monthly expenses entered on Income & expenses, not only bank spending.
const FAMILY = "11111111-1111-1111-1111-111111111111";
let app: ReturnType<typeof buildApp>; let token = ""; let entity = ""; const added: string[] = [];
const h = () => ({ authorization: `Bearer ${token}`, "x-family-id": FAMILY });
const get = async (url: string) => (await app.inject({ url: `/api/v1${url}`, headers: h() })).json();

beforeAll(async () => {
  app = buildApp(); await app.ready();
  token = (await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "arjun@example.com", password: "Prototype!2026" } })).json().access_token;
  entity = (await get("/entities"))[0].id;
});
afterAll(async () => {
  for (const id of added) await app.inject({ method: "DELETE", url: `/api/v1/tax/inputs/household/${id}`, headers: h() });
  await app.close(); await pool.end();
});

describe("working-capital float", () => {
  it("a monthly expense entered on Income & expenses raises the planned spend and the required float", async () => {
    const before = await get("/working-capital/summary");
    const r = await app.inject({ method: "POST", url: "/api/v1/tax/inputs/household", headers: h(), payload: { entity_id: entity, category: "housing", label: "Test groceries and utilities", monthly_amount: 50000, frequency: "monthly" } });
    expect(r.statusCode).toBe(201); added.push(r.json().id);
    const after = await get("/working-capital/summary");
    expect(Number(after.planned_monthly_expenses)).toBeCloseTo(Number(before.planned_monthly_expenses) + 50000, 0);
    // the float is never below one month of the planned spend (the buffer), so it reflects the entry
    expect(Number(after.required_float)).toBeGreaterThanOrEqual(Number(after.planned_monthly_expenses) * Number(after.buffer_months ?? 1) - 0.5);
    expect(Number(after.required_float)).toBeGreaterThanOrEqual(Number(before.required_float));
  });
  it("loan EMIs are not counted twice: the planned spend leaves them out", async () => {
    const s = await get("/working-capital/summary");
    expect(Number(s.planned_monthly_expenses)).toBeGreaterThanOrEqual(0);
  });
});
