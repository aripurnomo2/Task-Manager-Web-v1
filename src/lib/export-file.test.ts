import { describe, expect, it } from "vitest";
import { buildCsv, buildXlsx, type Cell } from "./export-file";

/** The checksum bit by bit, written apart from the table the app uses. */
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return ~c >>> 0;
}

/** Reads a zip of stored entries and checks each checksum. */
function unzip(bytes: Uint8Array): Record<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = new TextDecoder();
  const out: Record<string, string> = {};
  let at = 0;
  while (view.getUint32(at, true) === 0x04034b50) {
    expect(view.getUint16(at + 8, true), "stored, not compressed").toBe(0);
    const size = view.getUint32(at + 18, true);
    const nameLength = view.getUint16(at + 26, true);
    const start = at + 30 + nameLength + view.getUint16(at + 28, true);
    const name = text.decode(bytes.subarray(at + 30, at + 30 + nameLength));
    const data = bytes.subarray(start, start + size);
    expect(view.getUint32(at + 14, true), `checksum of ${name}`).toBe(crc32(data));
    out[name] = text.decode(data);
    at = start + size;
  }
  return out;
}

it("checks files with the standard CRC-32", () => {
  expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
});

describe("buildCsv", () => {
  it("starts with a BOM, uses CRLF and quotes only where needed", () => {
    expect(buildCsv([["A", "B"], ['say "hi"', "x,y"], [null, "two\nlines"]]))
      .toBe('\uFEFFA,B\r\n"say ""hi""","x,y"\r\n,"two\nlines"\r\n');
  });
  it("keeps formula-like text as text and negative numbers as numbers", () => {
    expect(buildCsv([["=1+1", "+a", "-b", "@c", "\td", -12.346]])).toBe("\uFEFF'=1+1,'+a,'-b,'@c,'\td,-12.35\r\n");
  });
  it("keeps a very long note whole", () => {
    expect(buildCsv([["x".repeat(40_000)]])).toBe(`\uFEFF${"x".repeat(40_000)}\r\n`);
  });
});

describe("buildXlsx", () => {
  const rows: Cell[][] = [["Ticket", "Hours"], ["BILL <1> & co", 7.5], ["=1+1", null]];
  const part = (name: string, of = rows) => unzip(buildXlsx(of, "Tasks"))[name];
  const sheet = (of = rows) => part("xl/worksheets/sheet1.xml", of);

  it("writes the parts Excel needs", () => {
    expect(Object.keys(unzip(buildXlsx(rows, "Tasks"))).sort()).toEqual([
      "[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml",
    ]);
    expect(part("xl/workbook.xml")).toContain('<sheet name="Tasks"');
    expect(part("xl/workbook.xml")).toContain("Tasks!$A$1:$B$3");
  });
  it("has a bold frozen header with a filter", () => {
    expect(sheet()).toContain('state="frozen"');
    expect(sheet()).toContain('<autoFilter ref="A1:B3"/>');
    expect(sheet()).toContain('<c r="A1" s="1"');
  });
  it("sizes columns to their content, within limits", () => {
    const xml = sheet([["A", "Header here", "C"], ["x", "short", "y".repeat(500)]]);
    expect([...xml.matchAll(/<col [^>]*width="(\d+)"/g)].map((m) => Number(m[1]))).toEqual([8, 13, 60]);
  });
  it("writes numbers as numbers, text as escaped text and leaves empty cells out", () => {
    expect(sheet()).toContain('<c r="B2"><v>7.5</v></c>');
    expect(sheet()).toContain("BILL &lt;1&gt; &amp; co");
    expect(sheet()).toContain('<c r="A3" t="inlineStr"><is><t xml:space="preserve">=1+1</t></is></c>');
    expect(sheet()).not.toContain('r="B3"');
  });
  it("drops characters XML forbids and cuts a cell Excel would refuse", () => {
    const xml = sheet([["Notes"], ["a\u0000b\uFFFEc"], ["x".repeat(40_000)]]);
    expect(xml).toContain(">abc</t>");
    expect(xml).toContain(`>${"x".repeat(32_766)}…</t>`);
  });
});
