import { describe, it, expect } from "vitest";
import { solve, type RbSnapshot } from "../src/rebalance.js";

// Cash ₹2,16,000 in the bank, a ₹1,10,000 working-capital float. Spending ₹2,00,000 a year (₹16,667/month).
// The policy keeps 12 months of spending liquid (₹2,00,000) — above the float, so the policy must win.
const SNAP = (over: Partial<RbSnapshot> = {}): RbSnapshot => ({
  asOf: "2026-11-23", fyEnd: "2027-03-31", floatRequired: 110000, rules: [], slabRate: { h: 30 }, exemptionRemaining: { h: 125000 },
  cash: [{ accountId: "hdfc", entityId: "h", balance: 216000 }], holdings: [], needs: [],
  targets: [{ key: "equity", target: 50, min: 40, max: 60 }, { key: "debt", target: 30, min: 20, max: 40 }, { key: "cash", target: 20, min: 10, max: 35 }],
  contributions: [], buyInstrument: { equity: { id: "i-nifty", name: "Nifty 50 index fund", settlementDays: 1 }, debt: { id: "i-tmf", name: "Target maturity fund", settlementDays: 1 } },
  ...over,
});

describe("rebalancing respects the policy's liquidity months (finding 7)", () => {
  it("without a policy floor, cash above the float is free to deploy", () => {
    const plan = solve(SNAP(), "needs_plus_bands");
    expect(plan.summary.idle_cash).toBe(106000);                       // 2,16,000 − 1,10,000
    expect(plan.warnings.some((w) => w.startsWith("cash kept at"))).toBe(false);
  });

  it("with 12 months of spending as the floor, only the cash above that floor is free", () => {
    const plan = solve(SNAP({ liquidityFloor: 200000, monthlySpend: 16666.67, liquidityMonthsMin: 12 }), "needs_plus_bands");
    expect(plan.summary.idle_cash).toBe(16000);                        // 2,16,000 − 2,00,000
    expect(plan.warnings.some((w) => w.includes("cash kept at ₹2,00,000") && w.includes("12 months"))).toBe(true);
  });

  it("buys never take cash below the policy floor", () => {
    // ₹3,00,000 in cash with a ₹2,00,000 floor: at most ₹1,00,000 can be put to work, however far the bands are off
    const plan = solve(SNAP({ liquidityFloor: 200000, monthlySpend: 16666.67, liquidityMonthsMin: 12, cash: [{ accountId: "hdfc", entityId: "h", balance: 300000 }] }), "needs_plus_bands");
    const buys = plan.moves.filter((m) => m.kind === "buy").reduce((x, m) => x + m.amount, 0);
    expect(buys).toBeLessThanOrEqual(100000 + 0.01);
  });
});
