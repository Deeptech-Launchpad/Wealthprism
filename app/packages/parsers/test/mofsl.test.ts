import { describe, it, expect } from "vitest";
import { isMofslContractNote, parseMofslContractNote, detect, parseAny } from "../src/index.js";

// A made-up contract note in the same layout as MOFSL's pdftotext output. Names, numbers and codes are invented.
const NOTE = `CONTRACT NOTE
Motilal Oswal Financial Services Limited
Contract Note
Number
99887766 Settlement No. 2025999- T+1
Trade Date 10 Dec 2025 Settlement Date 11 Dec 2025
UCCCODE & Trading
Back Office Code
TESTC12345 PAN No ABXXX-XX-0F
Client Name TEST CLIENT
EQUITY SEGMENT
INE111A01011 ALPHA LTD 1 382.2000 9.5550 391.7550 391.7550 0 0.0000 0.0000 0.0000 0.0000 1 391.7550
INE222B01022 BETA LTD 0 0.0000 0.0000 0.0000 0.0000 2 1620.0000 9.6000 1610.4000 3220.8000
 1000000010000001 10:00:43 1000001 10:00:43 ALPHA LTD B 1D 382.2000 9.5550 391.7550 1.72 0.38 -391.76
 1000000010000002 11:00:00 1000002 11:00:00 BETA LTD S 2D 1620.0000 9.6000 1610.4000 1.72 0.00 3218.50
ISIN : INE111A01011 - Net Total 1.00 1.72 0.38 -391.76
ISIN : INE222B01022 - Net Total 2.00 1.72 0.00 3218.50
Total (Net) -382.20 3218.50 9.57 0.00 0.00 0.00 1.72 0.01 0.00 0.00 0.00 2825.01
`;

describe("MOFSL contract note", () => {
  it("is recognised by its header, and detect() routes it", () => {
    expect(isMofslContractNote(NOTE)).toBe(true);
    expect(detect(NOTE)).toBe("mofsl_note");
    expect(parseAny(NOTE).kind).toBe("mofsl_note");
  });

  it("reads each trade with its side, quantity, price, ISIN and date", () => {
    const r = parseMofslContractNote(NOTE);
    expect(r.errors).toEqual([]);
    expect(r.rows).toHaveLength(2);
    const buy = r.rows[0], sell = r.rows[1];
    expect(buy).toMatchObject({ type: "buy", quantity: 1, price: 382.2, date: "2025-12-10", ref: "99887766-1" });
    expect(buy.instrument).toMatchObject({ name: "ALPHA LTD", isin: "INE111A01011" });
    expect(sell).toMatchObject({ type: "sell", quantity: 2, price: 1620, date: "2025-12-10" });
    expect(sell.instrument).toMatchObject({ name: "BETA LTD", isin: "INE222B01022" });
  });

  it("works out charges from the difference between the trades and the net amount", () => {
    const r = parseMofslContractNote(NOTE);
    // buy 382.20 and sell 3240.00: trades net to +3240.00 - 382.20 = 2857.80; the note's total is 3218.50 - 393.49 = 2825.01
    // so the charges across both trades are 2857.80 - 2825.01 = 32.79, shared by value
    const totalCharges = r.rows.reduce((s, x) => s + x.charges, 0);
    expect(totalCharges).toBeCloseTo(32.79, 1);
    expect(r.rows[0].charges).toBeGreaterThan(0);
    expect(r.rows[1].charges).toBeGreaterThan(r.rows[0].charges);
  });

  it("refuses text that has no trade lines", () => {
    const r = parseMofslContractNote(NOTE.replace(/ 10000000100000\d\d .*\n/g, ""));
    expect(r.rows).toEqual([]);
    expect(r.errors[0].message).toMatch(/no trade lines/);
  });
});
