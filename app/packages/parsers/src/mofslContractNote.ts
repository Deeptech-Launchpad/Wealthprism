import type { ParseResult, ParsedInvestmentTxn } from "./types.js";
import { parseDate, parseIndianNumber } from "./types.js";

/** Motilal Oswal (MOFSL) equity contract note, as text from pdftotext -layout.
 *  One note can hold several trades; each trade line in the "order and trades" table gives the side, quantity and
 *  gross rate. Charges are the difference between the net amount payable and the gross value of the trades. */
export function isMofslContractNote(text: string): boolean {
  const head = text.slice(0, 4000);
  return /CONTRACT NOTE/i.test(head) && /Motilal Oswal/i.test(head) && /Trade Date/i.test(head);
}

export function parseMofslContractNote(text: string): ParseResult<ParsedInvestmentTxn> {
  const errors: { row: number; message: string }[] = [];
  // the layout text puts the header labels and their values in different columns, so take the first date after
  // the "Contract Note" heading (the trade date comes before the settlement date); fall back to "Trade Date <date>"
  const tradeDateRaw = text.match(/Contract Note[\s\S]{0,400}?(\d{1,2}\s+[A-Za-z]{3}\s+\d{4})/i)?.[1]
    ?? text.match(/Trade Date\s+(\d{1,2}\s+[A-Za-z]{3}\s+\d{4})/i)?.[1];
  if (!tradeDateRaw) return { rows: [], errors: [{ row: 0, message: "contract note: trade date not found" }], provider: "motilal_oswal" };
  const date = parseDate(tradeDateRaw);
  const ref = text.match(/Contract Note[\s\S]{0,60}?\b(\d{6,})\b/i)?.[1] ?? "";
  const account = text.match(/(?:UCC\s*CODE|Back Office Code)[\s\S]{0,160}?\b([A-Z]{2,}\d{3,})\b/i)?.[1] ?? "unknown";
  const isinDefault = text.match(/ISIN\s*:\s*(IN[A-Z0-9]{10})/)?.[1] ?? text.match(/\b(IN[A-Z0-9]{10})\b/)?.[1];

  // trade lines: time, security (starts with a letter), B/S, quantity (delivery suffix allowed), gross rate, brokerage, net rate.
  // The layout text can split the order and trade numbers onto another line, so only these fields are matched.
  const tradeRe = /(\d{2}:\d{2}:\d{2})\s+([A-Z][A-Z0-9&.\- ]*?)\s+([BS])\s+(\d+)[A-Z]*\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/g;
  const trades: { name: string; side: "buy" | "sell"; quantity: number; price: number; gross: number; isin?: string }[] = [];
  for (const m of text.matchAll(tradeRe)) {
    const name = m[2].trim(), quantity = Number(m[4]), price = Number(m[5]);
    if (!(quantity > 0) || !(price > 0)) continue;
    // the table at the top gives each security's ISIN next to its name; fall back to the next "ISIN : ..." line
    const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\&]/g, "\\$&");
    const byName = text.match(new RegExp("(IN[A-Z0-9]{10})\\s+" + esc(name) + "\\b"))?.[1];
    const isin = byName ?? text.slice((m.index ?? 0) + m[0].length).match(/ISIN\s*:\s*(IN[A-Z0-9]{10})/)?.[1] ?? isinDefault;
    trades.push({ name, side: m[3] === "B" ? "buy" : "sell", quantity, price, gross: quantity * price, isin });
  }
  if (!trades.length) return { rows: [], errors: [{ row: 0, message: "contract note: no trade lines found in the order table" }], provider: "motilal_oswal" };

  // signed net amount for the note (negative = the client pays, positive = the client receives), from the summary row:
  // the line labelled "Total (Net)" or the NSE "Capital" row, whose last figure is the net amount (two decimals).
  // The layout text can split the label from its figures, so take the last such line in the note.
  // only summary rows: they start with the label and then list the figures; trade rows ("NSE - Capital (...)") do not
  const netLines = [...text.matchAll(/^\s*(?:Total \(Net\)|Capital)\s+(?:-?[\d,]+\.\d+\s+)+(-?[\d,]+\.\d{2})\s*$/gm)];
  const netRaw = netLines.length ? netLines[netLines.length - 1][1] : undefined;
  const netSigned = netRaw != null ? parseIndianNumber(netRaw) : null;
  const grossTotal = trades.reduce((s, t) => s + t.gross, 0);
  // what the trades alone would net to (sales in, purchases out); the gap to the note is the charges
  const expectedSigned = trades.reduce((s, t) => s + (t.side === "sell" ? t.gross : -t.gross), 0);
  const charges = netSigned != null ? Math.max(0, Math.abs(netSigned - expectedSigned)) : 0;
  if (netSigned == null) errors.push({ row: 0, message: "contract note: net amount not found, charges set to 0" });

  const rows: ParsedInvestmentTxn[] = trades.map((t, i) => {
    const isin = t.isin;
    const share = grossTotal ? (t.gross / grossTotal) * charges : 0;
    return {
      source: "contract_note", provider: "motilal_oswal",
      account: { kind: "demat", identifier: account },
      instrument: { name: t.name, isin, type: "stock" },
      type: t.side, date, quantity: t.quantity, price: t.price,
      amount: Math.round(t.gross * 100) / 100, charges: Math.round(share * 100) / 100,
      ref: `${ref || "contract"}-${i + 1}`,
    };
  });
  return { rows, errors, provider: "motilal_oswal" };
}
