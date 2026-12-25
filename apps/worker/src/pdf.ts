export function utf16beHex(text: string): string {
  const le = Buffer.from(text, 'utf16le');
  const be = Buffer.alloc(le.length);
  for (let i = 0; i < le.length; i += 2) {
    be[i] = le[i + 1]!;
    be[i + 1] = le[i]!;
  }
  return be.toString('hex').toUpperCase();
}

function pdfString(text: string): string {
  return `<${utf16beHex(text)}>`;
}

function contentStream(lines: string[]): string {
  const parts = ['BT', '/F1 11 Tf', '40 800 Td', '16 TL'];
  for (const line of lines) {
    parts.push(`${pdfString(line)} Tj`, 'T*');
  }
  parts.push('ET');
  return parts.join('\n');
}

/** 極簡原生 PDF 產生器：使用台灣繁體中文標準 CID 字型（MSung-Light / UniCNS-UCS2-H），不依賴外部套件。 */
export function buildPdf(pages: string[][]): Buffer {
  const pageCount = Math.max(1, pages.length);
  const objects: string[] = [];
  // 1 catalog, 2 pages, 3 font, 4 cidfont, 5 descriptor
  const pageObjectStart = 6;
  const pageRefs = Array.from({ length: pageCount }, (_, i) => `${pageObjectStart + i * 2} 0 R`).join(' ');
  objects[1] = `<< /Type /Catalog /Pages 2 0 R >>`;
  objects[2] = `<< /Type /Pages /Kids [${pageRefs}] /Count ${pageCount} >>`;
  objects[3] = `<< /Type /Font /Subtype /Type0 /BaseFont /MSung-Light /Encoding /UniCNS-UCS2-H /DescendantFonts [4 0 R] >>`;
  objects[4] = `<< /Type /Font /Subtype /CIDFontType0 /BaseFont /MSung-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (CNS1) /Supplement 4 >> /FontDescriptor 5 0 R /DW 1000 >>`;
  objects[5] = `<< /Type /FontDescriptor /FontName /MSung-Light /Flags 4 /FontBBox [-25 -254 1000 880] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>`;
  for (let i = 0; i < pageCount; i += 1) {
    const pageObj = pageObjectStart + i * 2;
    const contentObj = pageObj + 1;
    const stream = contentStream(pages[i] ?? []);
    const streamBytes = Buffer.byteLength(stream, 'latin1');
    objects[pageObj] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObj} 0 R >>`;
    objects[contentObj] = `<< /Length ${streamBytes} >>\nstream\n${stream}\nendstream`;
  }
  const maxObj = objects.length - 1;
  const chunks: Buffer[] = [];
  let offset = 0;
  const push = (text: string) => {
    const buf = Buffer.from(text, 'latin1');
    chunks.push(buf);
    offset += buf.length;
  };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const offsets: number[] = [];
  for (let i = 1; i <= maxObj; i += 1) {
    offsets[i] = offset;
    push(`${i} 0 obj\n${objects[i]}\nendobj\n`);
  }
  const xrefOffset = offset;
  push(`xref\n0 ${maxObj + 1}\n0000000000 65535 f \n`);
  for (let i = 1; i <= maxObj; i += 1) {
    push(`${String(offsets[i] ?? 0).padStart(10, '0')} 00000 n \n`);
  }
  push(`trailer\n<< /Size ${maxObj + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
  return Buffer.concat(chunks);
}

const MAX_LINE_WIDTH = 42;

/** 半形字元計 0.5 個全形寬度，全形／中文字元計 1；每行上限 42 個全形字寬度。 */
function charDisplayWidth(char: string): number {
  const code = char.codePointAt(0) ?? 0;
  return code <= 0x7f ? 0.5 : 1;
}

function wrapLine(line: string, maxWidth = MAX_LINE_WIDTH): string[] {
  if (line.length === 0) return [''];
  const wrapped: string[] = [];
  let current = '';
  let width = 0;
  for (const char of Array.from(line)) {
    const charWidth = charDisplayWidth(char);
    if (current.length > 0 && width + charWidth > maxWidth) {
      wrapped.push(current);
      current = char;
      width = charWidth;
    } else {
      current += char;
      width += charWidth;
    }
  }
  if (current.length > 0) wrapped.push(current);
  return wrapped.length > 0 ? wrapped : [''];
}

export function paginateLines(lines: string[], perPage = 42): string[][] {
  const pages: string[][] = [];
  const clean = lines
    .flatMap((line) => line.replace(/\r/g, '').split('\n'))
    .flatMap((line) => wrapLine(line));
  if (clean.length === 0) return [['（無內容）']];
  for (let i = 0; i < clean.length; i += perPage) {
    pages.push(clean.slice(i, i + perPage));
  }
  return pages;
}
