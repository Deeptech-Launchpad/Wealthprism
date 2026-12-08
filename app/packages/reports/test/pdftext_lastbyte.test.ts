/** A compressed page can end in a byte that looks like a newline; the reader must not trim it off and lose the page. */
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { extractPdfText } from "../src/index.js";

const page = (text: string) => deflateSync(Buffer.from(`BT /F1 12 Tf 1 0 0 1 72 700 Tm (${text}) Tj ET`, "latin1"));
/** The first wording whose compressed bytes end in the wanted byte. */
// the compressed data ends in a checksum that moves by 33 with each added "!", so every byte value comes up within 256 tries
const endingIn = (byte: number) => { for (let i = 0; i < 600; i++) { const text = `Contents ${"!".repeat(i)}`; const z = page(text); if (z[z.length - 1] === byte) return { text, z }; } throw new Error("no such page"); };
const pdf = (z: Buffer, dict: string) => Buffer.concat([Buffer.from(`%PDF-1.4\n1 0 obj\n<< ${dict} /Filter /FlateDecode >>\nstream\n`, "latin1"), z, Buffer.from("\nendstream\nendobj\n%%EOF\n", "latin1")]);

describe("PDF text: compressed data ending in a newline byte", () => {
  for (const [name, byte] of [["line feed", 0x0a], ["carriage return", 0x0d]] as const)
    it(`keeps the page when the last byte is a ${name}`, () => {
      const { text, z } = endingIn(byte);
      expect(extractPdfText(pdf(z, `/Length ${z.length}`))).toContain(text);
    });
  it("still reads a stream whose length is missing", () => {
    const z = page("No length given");
    expect(extractPdfText(pdf(z, ""))).toContain("No length given");
  });
});
