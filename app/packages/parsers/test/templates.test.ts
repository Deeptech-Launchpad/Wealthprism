/** The CSV templates offered on the Imports page are read as they stand, with no column mapping. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { detect, parseAny, parseMappedContractNote, templateMapping, headerSignature } from "../src/index.js";

const template = (name: string) => readFileSync(new URL(`../../../apps/web/public/templates/${name}`, import.meta.url), "utf8");

describe("import templates", () => {
  it("reads a filled-in trade template, including one re-saved by Excel with a byte-order mark and day-first dates", () => {
    const text = "\uFEFF" + template("trades-template.csv") + "08/12/2026,Infosys,INE009A01021,Buy,10,\"1,500.50\",20,1,3.6,0.5,2,CN-1\r\n2026-12-09,Infosys,INE009A01021,S,4,1600,8,,,,,CN-2\r\n";
    const found = templateMapping(headerSignature(text));
    expect(found).not.toBeNull();
    const r = parseMappedContractNote(text, found!.mapping, found!.provider);
    expect(r.errors).toEqual([]);
    expect(r.rows.map((x) => [x.type, x.date, x.quantity, x.price, x.charges])).toEqual([["buy", "2026-12-08", 10, 1500.5, 27.1], ["sell", "2026-12-09", 4, 1600, 8]]);
  });
  it("reads a filled-in bank template as a bank statement", () => {
    const text = template("bank-statement-template.csv") + "08/12/2026,Rent received,R1,,25000,125000\r\n09/12/2026,Electricity,R2,1800,,123200\r\n";
    expect(detect(text)).toBe("bank_csv");
    expect(parseAny(text).result!.rows.map((x: any) => [x.date, x.amount, x.narration])).toEqual([["2026-12-08", 25000, "Rent received"], ["2026-12-09", -1800, "Electricity"]]);
  });
  it("does not claim a broker's own headers", () => {
    expect(templateMapping("trade date|scrip|buy/sell|quantity|rate")).toBeNull();
  });
});
