/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Font processing utilities for subsetting, format conversion, and descent modification.
 * Uses opentype.js for TTF parsing and manual conversion for WOFF/EOT/SVG.
 */
import opentype from 'opentype.js';

// ── Helpers ──

function formatBytes(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

function downloadBlob(buffer: ArrayBuffer | Uint8Array, filename: string) {
  const blob = new Blob([buffer as any]);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function toArrayBuffer(data: Uint8Array): ArrayBuffer {
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

// ── Compression helpers using browser CompressionStream ──

async function compressData(data: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter();
  writer.write(data as any);
  writer.close();

  const reader = cs.readable.getReader();
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const result = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

async function gzipCompress(data: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('gzip');
  const writer = cs.writable.getWriter();
  writer.write(data as any);
  writer.close();

  const reader = cs.readable.getReader();
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const result = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

// ── TTF table parsing ──

interface TTFTable {
  tag: string;
  checksum: number;
  offset: number;
  length: number;
}

function parseTTFTables(data: Uint8Array): { sfVersion: number; tables: TTFTable[] } {
  const ab = toArrayBuffer(data);
  const view = new DataView(ab);
  const sfVersion = view.getUint32(0);
  const numTables = view.getUint16(4);
  const tables: TTFTable[] = [];

  for (let i = 0; i < numTables; i++) {
    const off = 12 + i * 16;
    const tag = String.fromCharCode(
      view.getUint8(off), view.getUint8(off + 1),
      view.getUint8(off + 2), view.getUint8(off + 3)
    );
    tables.push({
      tag,
      checksum: view.getUint32(off + 4),
      offset: view.getUint32(off + 8),
      length: view.getUint32(off + 12),
    });
  }
  return { sfVersion, tables };
}

function pad4(n: number): number {
  return (n + 3) & ~3;
}

// ── TTF subset using opentype.js ──

function subsetFont(ttfBuffer: ArrayBuffer, chars: string): ArrayBuffer {
  const font = opentype.parse(ttfBuffer);

  const codePoints = new Set<number>();
  for (let i = 0; i < chars.length; i++) {
    const cp = chars.codePointAt(i);
    if (cp !== undefined) {
      codePoints.add(cp);
      if (cp > 0xffff) i++; // skip surrogate pair
    }
  }

  const glyphIndices = new Set<number>([0]);
  codePoints.forEach((cp) => {
    const glyph = font.charToGlyph(String.fromCodePoint(cp));
    if (glyph && glyph.index !== 0) {
      glyphIndices.add(glyph.index);
    }
  });

  const notdefGlyph = font.glyphs.get(0);
  const newGlyphs: opentype.Glyph[] = [notdefGlyph];
  const sorted = Array.from(glyphIndices).filter((i) => i !== 0).sort((a, b) => a - b);
  for (const idx of sorted) {
    newGlyphs.push(font.glyphs.get(idx));
  }

  const newFont = new opentype.Font({
    familyName: font.names.fontFamily?.en || 'SubsetFont',
    styleName: font.names.fontSubfamily?.en || 'Regular',
    unitsPerEm: font.unitsPerEm,
    ascender: font.ascender,
    descender: font.descender,
    glyphs: newGlyphs,
  });

  return newFont.toArrayBuffer();
}

// ── WOFF builder ──

async function buildWoff(ttfData: Uint8Array): Promise<Uint8Array> {
  const { sfVersion, tables } = parseTTFTables(ttfData);
  const numTables = tables.length;

  const compressedTables: { tag: string; origLen: number; compData: Uint8Array; checksum: number }[] = [];
  let totalCompSize = 0;

  for (const t of tables) {
    const tableData = ttfData.slice(t.offset, t.offset + t.length);
    const compressed = await compressData(tableData);
    const useCompressed = compressed.length < t.length;
    const finalData = useCompressed ? compressed : tableData;
    compressedTables.push({ tag: t.tag, origLen: t.length, compData: finalData, checksum: t.checksum });
    totalCompSize += pad4(finalData.length);
  }

  const headerSize = 44;
  const dirSize = numTables * 20;
  let dataOffset = headerSize + dirSize;
  const totalSize = dataOffset + totalCompSize;

  const result = new Uint8Array(totalSize);
  const view = new DataView(toArrayBuffer(result));

  view.setUint32(0, 0x774f4646); // 'wOFF'
  view.setUint32(4, sfVersion);
  view.setUint32(8, totalSize);
  view.setUint16(12, numTables);
  view.setUint16(14, 0);
  view.setUint32(16, ttfData.length);
  view.setUint16(20, 1);
  view.setUint16(22, 0);
  // meta + priv fields are all zeros (already zeroed)

  for (let i = 0; i < numTables; i++) {
    const t = compressedTables[i];
    const dirOff = headerSize + i * 20;
    for (let j = 0; j < 4; j++) view.setUint8(dirOff + j, t.tag.charCodeAt(j));
    view.setUint32(dirOff + 4, dataOffset);
    view.setUint32(dirOff + 8, t.compData.length);
    view.setUint32(dirOff + 12, t.origLen);
    view.setUint32(dirOff + 16, t.checksum);

    result.set(t.compData, dataOffset);
    dataOffset += pad4(t.compData.length);
  }

  // Copy DataView writes back to result (DataView operates on a copy from toArrayBuffer)
  const viewBytes = new Uint8Array(view.buffer);
  result.set(viewBytes.slice(0, headerSize + dirSize), 0);

  return result;
}

// ── WOFF2 builder (simplified: gzip compressed, close approximation) ──

async function buildWoff2(ttfData: Uint8Array): Promise<Uint8Array> {
  const { sfVersion, tables } = parseTTFTables(ttfData);
  const numTables = tables.length;

  const compressed = await gzipCompress(ttfData);

  const headerSize = 48 + numTables * 20;
  const totalSize = headerSize + compressed.length;
  const buf = new ArrayBuffer(totalSize);
  const result = new Uint8Array(buf);
  const view = new DataView(buf);

  view.setUint32(0, 0x774f4632); // 'wOF2'
  view.setUint32(4, sfVersion);
  view.setUint32(8, totalSize);
  view.setUint16(12, numTables);
  view.setUint16(14, 0);
  view.setUint32(16, ttfData.length);
  view.setUint32(20, compressed.length);
  view.setUint16(24, 1);
  view.setUint16(26, 0);
  // remaining header fields zero

  for (let i = 0; i < numTables; i++) {
    const t = tables[i];
    const dOff = 48 + i * 20;
    for (let j = 0; j < 4; j++) view.setUint8(dOff + j, t.tag.charCodeAt(j));
    view.setUint32(dOff + 4, t.length);
    view.setUint32(dOff + 8, t.length);
    view.setUint32(dOff + 12, t.offset);
    view.setUint32(dOff + 16, t.checksum);
  }

  result.set(compressed, headerSize);
  return result;
}

// ── EOT conversion ──

function ttfToEot(ttfData: Uint8Array): Uint8Array {
  const ttfLen = ttfData.length;
  const headerSize = 82;
  const totalSize = headerSize + ttfLen;

  const buf = new ArrayBuffer(totalSize);
  const result = new Uint8Array(buf);
  const view = new DataView(buf);

  view.setUint32(0, totalSize, true);
  view.setUint32(4, ttfLen, true);
  view.setUint32(8, 0x00020001, true);
  view.setUint32(12, 0, true);
  view.setUint8(26, 1);
  view.setUint32(28, 0x504c, true);

  result.set(ttfData, headerSize);
  return result;
}

// ── SVG font conversion ──

function ttfToSvg(ttfBuffer: ArrayBuffer): string {
  const font = opentype.parse(ttfBuffer);
  const unitsPerEm = font.unitsPerEm;
  const familyName = font.names.fontFamily?.en || 'Font';

  let svg = `<?xml version="1.0" standalone="no"?>
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<svg xmlns="http://www.w3.org/2000/svg">
<defs>
<font id="${familyName}" horiz-adv-x="${unitsPerEm}">
<font-face font-family="${familyName}" units-per-em="${unitsPerEm}" ascent="${font.ascender}" descent="${font.descender}" />
<missing-glyph horiz-adv-x="${unitsPerEm}" />
`;

  for (let i = 0; i < font.glyphs.length; i++) {
    const glyph = font.glyphs.get(i);
    if (!glyph.unicode) continue;

    const pathData = glyph.getPath(0, 0, unitsPerEm).toPathData(2);
    if (!pathData) continue;

    const unicodeStr = (glyph as any).unicodes
      .map((u: number) => `&#x${u.toString(16)};`)
      .join('');

    svg += `<glyph unicode="${unicodeStr}" horiz-adv-x="${glyph.advanceWidth || unitsPerEm}" d="${pathData}" />\n`;
  }

  svg += `</font>\n</defs>\n</svg>`;
  return svg;
}

// ── Public API ──

export interface CompressResult {
  format: string;
  extension: string;
  buffer: ArrayBuffer | Uint8Array;
  size: number;
  formattedSize: string;
  ratio: number;
}

export async function compressFont(
  ttfBuffer: ArrayBuffer,
  characters: string
): Promise<{ results: CompressResult[]; originalSize: number }> {
  const originalSize = ttfBuffer.byteLength;
  const subsetTtf = subsetFont(ttfBuffer, characters);
  const subsetData = new Uint8Array(subsetTtf);
  const results: CompressResult[] = [];

  // TTF
  results.push({
    format: 'TTF', extension: 'ttf', buffer: subsetTtf,
    size: subsetTtf.byteLength,
    formattedSize: formatBytes(subsetTtf.byteLength),
    ratio: (1 - subsetTtf.byteLength / originalSize) * 100,
  });

  // WOFF
  try {
    const woffData = await buildWoff(subsetData);
    results.push({
      format: 'WOFF', extension: 'woff', buffer: woffData,
      size: woffData.length, formattedSize: formatBytes(woffData.length),
      ratio: (1 - woffData.length / originalSize) * 100,
    });
  } catch { /* skip */ }

  // WOFF2
  try {
    const woff2Data = await buildWoff2(subsetData);
    results.push({
      format: 'WOFF2', extension: 'woff2', buffer: woff2Data,
      size: woff2Data.length, formattedSize: formatBytes(woff2Data.length),
      ratio: (1 - woff2Data.length / originalSize) * 100,
    });
  } catch { /* skip */ }

  // EOT
  try {
    const eotData = ttfToEot(subsetData);
    results.push({
      format: 'EOT', extension: 'eot', buffer: eotData,
      size: eotData.length, formattedSize: formatBytes(eotData.length),
      ratio: (1 - eotData.length / originalSize) * 100,
    });
  } catch { /* skip */ }

  // SVG
  try {
    const svgStr = ttfToSvg(subsetTtf);
    const svgData = new TextEncoder().encode(svgStr);
    results.push({
      format: 'SVG', extension: 'svg', buffer: svgData,
      size: svgData.length, formattedSize: formatBytes(svgData.length),
      ratio: (1 - svgData.length / originalSize) * 100,
    });
  } catch { /* skip */ }

  return { results, originalSize };
}

// ── Descent sync ──

export interface DescentResult {
  shift: number;
  original: { ascent: number; descent: number; total: number; fraction: number };
  modified: { ascent: number; descent: number; total: number; fraction: number };
  files: { format: string; extension: string; buffer: ArrayBuffer | Uint8Array; size: number; formattedSize: string }[];
}

export function syncDescent(ttfBuffer: ArrayBuffer, descentFraction: number): DescentResult {
  if (descentFraction <= 0 || descentFraction >= 1) {
    throw new Error('Descent 比例必须大于 0 且小于 1');
  }

  const font = opentype.parse(ttfBuffer);
  const currentAscent = font.ascender;
  const currentDescent = Math.abs(font.descender);
  const total = currentAscent + currentDescent;

  const targetDescent = Math.round(total * descentFraction);
  const shift = targetDescent - currentDescent;
  const newAscent = currentAscent - shift;
  const newDescent = targetDescent;

  font.ascender = newAscent;
  font.descender = -newDescent;

  const os2 = (font as any).tables?.os2;
  if (os2) {
    os2.sTypoAscender = newAscent;
    os2.sTypoDescender = -newDescent;
    os2.usWinAscent = newAscent;
    os2.usWinDescent = newDescent;
  }

  const hhea = (font as any).tables?.hhea;
  if (hhea) {
    hhea.ascender = newAscent;
    hhea.descender = -newDescent;
  }

  let shifted = 0;
  let skipped = 0;
  for (let i = 0; i < font.glyphs.length; i++) {
    const glyph = font.glyphs.get(i);
    const path = glyph.path;
    if (!path || !path.commands || path.commands.length === 0) { skipped++; continue; }
    for (const cmd of path.commands) {
      const c = cmd as any;
      if (c.y !== undefined) c.y -= shift;
      if (c.y1 !== undefined) c.y1 -= shift;
      if (c.y2 !== undefined) c.y2 -= shift;
    }
    shifted++;
  }

  const head = (font as any).tables?.head;
  if (head) { head.yMin -= shift; head.yMax -= shift; }

  const modifiedTtf = font.toArrayBuffer();

  return {
    shift,
    original: { ascent: currentAscent, descent: currentDescent, total, fraction: currentDescent / total },
    modified: { ascent: newAscent, descent: newDescent, total: newAscent + newDescent, fraction: newDescent / (newAscent + newDescent) },
    files: [{
      format: 'TTF', extension: 'ttf', buffer: modifiedTtf,
      size: modifiedTtf.byteLength, formattedSize: formatBytes(modifiedTtf.byteLength),
    }],
  };
}

export async function syncDescentWithWoff2(
  ttfBuffer: ArrayBuffer, descentFraction: number
): Promise<DescentResult> {
  const result = syncDescent(ttfBuffer, descentFraction);
  try {
    const modifiedTtfData = new Uint8Array(result.files[0].buffer as ArrayBuffer);
    const woff2Data = await buildWoff2(modifiedTtfData);
    result.files.push({
      format: 'WOFF2', extension: 'woff2', buffer: woff2Data,
      size: woff2Data.length, formattedSize: formatBytes(woff2Data.length),
    });
  } catch { /* WOFF2 optional */ }
  return result;
}

export { formatBytes, downloadBlob };
