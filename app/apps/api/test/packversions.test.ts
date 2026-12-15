import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.STORAGE_DIR ??= mkdtempSync(join(tmpdir(), "fo-packver-"));
import { buildApp } from "../src/server.js";
import { pool, withFamily } from "../src/lib/db.js";
import { setSenders } from "../src/lib/notify.js";
import { extractPdfText } from "@fo/reports";

// Pack versions: a run is v1, v2, v3...; a correction supersedes exactly one earlier run, needs a note, and both stay on file.
const FAMILY = "11111111-1111-1111-1111-111111111111";
let app: ReturnType<typeof buildApp>; let owner = ""; let pack = "";
const h = () => ({ authorization: `Bearer ${owner}`, "x-family-id": FAMILY });
const send = async (url: string, payload: any = {}) => { const r = await app.inject({ method: "POST", url: `/api/v1${url}`, headers: h(), payload }); return { code: r.statusCode, body: r.json() }; };
const runs = async () => (await app.inject({ url: `/api/v1/report-packs/${pack}/runs`, headers: h() })).json() as any[];
const fetchPdf = async (url: string) => { const u = new URL(url, "http://x"); return (await app.inject({ url: u.pathname + u.search })).rawPayload; };

beforeAll(async () => {
  app = buildApp(); await app.ready(); setSenders({ email: async () => true });
  owner = (await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "arjun@example.com", password: "Prototype!2026" } })).json().access_token;
  await withFamily(FAMILY, (c) => c.query("update report_packs set deleted_at=now() where family_id=$1 and name like 'Test versions%'", [FAMILY]));
  const p = await send("/report-packs", { name: "Test versions pack", audience: "family", sections: [{ report_code: "capital_gains", params: { fy: "2026-27" } }], recipients: [] });
  expect(p.code).toBe(201); pack = p.body.id;
});
afterAll(async () => {
  // a correction points at the run it replaces, so clear those links before the runs are removed; otherwise reports.test's cleanup hits the foreign key
  await withFamily(FAMILY, async (c) => {
    await c.query("update report_pack_runs set supersedes_run_id=null, document_id=null where pack_id=$1", [pack]);
    await c.query("delete from report_pack_runs where pack_id=$1", [pack]);
    await c.query("update report_packs set deleted_at=now() where id=$1", [pack]);
  });
  await app.close(); await pool.end(); rmSync(process.env.STORAGE_DIR!, { recursive: true, force: true });
});

describe("pack versions", () => {
  it("v2 corrects v1: the note is required, both runs are kept, and v1 shows as superseded", async () => {
    const v1 = await send(`/report-packs/${pack}/run`, { period_label: "Jul–Sep 2026" }); expect(v1.body.version).toBe(1);
    expect((await send(`/report-packs/${pack}/run`, { supersedes_run_id: v1.body.id })).code).toBe(422);
    const v2 = await send(`/report-packs/${pack}/run`, { period_label: "Jul–Sep 2026", supersedes_run_id: v1.body.id, correction_note: "Gain restated" });
    expect(v2.code).toBe(202); expect(v2.body).toMatchObject({ version: 2, supersedes_run_id: v1.body.id });
    const list = await runs(); expect(list.map((r) => r.version)).toEqual([2, 1]);
    expect(list.find((r) => r.id === v1.body.id).superseded_by).toMatchObject({ version: 2 });
    expect(list.find((r) => r.id === v2.body.id).superseded_by).toBeNull();
    const cover = extractPdfText(await fetchPdf(v2.body.url)); expect(cover).toContain("Gain restated"); expect(cover).toContain("v1");
  });
  it("v3 can correct the current v2, and a run already corrected cannot be corrected again", async () => {
    const list = await runs(); const v1 = list.find((r) => r.version === 1), v2 = list.find((r) => r.version === 2);
    const v3 = await send(`/report-packs/${pack}/run`, { supersedes_run_id: v2.id, correction_note: "Second fix" });
    expect(v3.code).toBe(202); expect(v3.body.version).toBe(3);
    // v1 was already corrected by v2: correcting it again would leave two versions claiming to replace it
    const again = await send(`/report-packs/${pack}/run`, { supersedes_run_id: v1.id, correction_note: "Again" });
    expect(again.code).toBe(422);
  });
});
