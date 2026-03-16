/* eslint-disable @typescript-eslint/no-explicit-any */
import { createFont, woff2, type FontEditor, type TTF } from 'fonteditor-core';
import { deflate as pakoDeflate } from 'pako';

type BinaryFontData = ArrayBuffer | Uint8Array;
type BinaryFontType = 'ttf' | 'woff' | 'woff2' | 'eot';

interface CompoundComponent {
  glyphIndex: number;
  points?: number[];
  transform?: {
    a: number;
    b: number;
    c: number;
    d: number;
    e: number;
    f: number;
  };
}

type ExtendedGlyph = TTF.Glyph & {
  compound?: boolean;
  glyfs?: CompoundComponent[];
};

const BASE_READ_OPTIONS = {
  type: 'ttf' as const,
  compound2simple: false,
};

const BASE_WRITE_OPTIONS = {
  toBuffer: false,
  hinting: false,
  kerning: true,
};

let woff2InitPromise: Promise<void> | null = null;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getMimeType(extension: string): string {
  switch (extension) {
    case 'ttf':
      return 'font/ttf';
    case 'woff':
      return 'font/woff';
    case 'woff2':
      return 'font/woff2';
    case 'eot':
      return 'application/vnd.ms-fontobject';
    case 'svg':
      return 'image/svg+xml';
    default:
      return 'application/octet-stream';
  }
}

function downloadBlob(buffer: BinaryFontData, filename: string) {
  const extension = filename.split('.').pop()?.toLowerCase() || '';
  const blob = new Blob([toArrayBuffer(buffer)], { type: getMimeType(extension) });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function toArrayBuffer(data: BinaryFontData): ArrayBuffer {
  if (data instanceof ArrayBuffer) {
    return data.slice(0);
  }

  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

function getUniqueCodePoints(text: string): number[] {
  const seen = new Set<number>();
  const codePoints: number[] = [];

  for (const char of Array.from(text)) {
    const codePoint = char.codePointAt(0);

    if (codePoint === undefined || seen.has(codePoint)) {
      continue;
    }

    seen.add(codePoint);
    codePoints.push(codePoint);
  }

  return codePoints;
}

function createTtfFont(ttfBuffer: ArrayBuffer, subset?: number[]): FontEditor.Font {
  return createFont(ttfBuffer, {
    ...BASE_READ_OPTIONS,
    subset,
  });
}

function deflateWoffData(rawData: number[]): number[] {
  return Array.from(pakoDeflate(Uint8Array.from(rawData)));
}

function writeBinaryFont(font: FontEditor.Font, type: BinaryFontType): ArrayBuffer {
  const output = font.write({
    ...BASE_WRITE_OPTIONS,
    type,
    deflate: type === 'woff' ? deflateWoffData : undefined,
  });

  return toArrayBuffer(output as BinaryFontData);
}

function writeSvgFont(font: FontEditor.Font): Uint8Array {
  const output = font.write({
    type: 'svg',
    toBuffer: false,
  });

  if (typeof output !== 'string') {
    throw new Error('SVG 导出失败');
  }

  return new TextEncoder().encode(output);
}

async function ensureWoff2Ready(): Promise<void> {
  if (!woff2InitPromise) {
    woff2InitPromise = woff2.init('/woff2.wasm').then(() => undefined);
  }

  return woff2InitPromise;
}

function hasPointAlignedCompoundGlyph(ttf: TTF.TTFObject): boolean {
  return ttf.glyf.some((glyph) => {
    const compoundGlyph = glyph as ExtendedGlyph;
    return Boolean(compoundGlyph.compound && compoundGlyph.glyfs?.some((component) => component.points?.length));
  });
}

function shiftSimpleGlyph(glyph: ExtendedGlyph, shift: number): boolean {
  if (!glyph.contours?.length) {
    return false;
  }

  for (const contour of glyph.contours) {
    for (const point of contour) {
      point.y -= shift;
    }
  }

  glyph.yMin -= shift;
  glyph.yMax -= shift;
  return true;
}

function shiftCompoundGlyph(glyph: ExtendedGlyph, shift: number): boolean {
  if (!glyph.glyfs?.length) {
    return false;
  }

  for (const component of glyph.glyfs) {
    if (component.transform) {
      component.transform.f -= shift;
    }
  }

  glyph.yMin -= shift;
  glyph.yMax -= shift;
  return true;
}

function createCompressResult(
  format: string,
  extension: string,
  buffer: BinaryFontData,
  originalSize: number
): CompressResult {
  const size = buffer.byteLength;

  return {
    format,
    extension,
    buffer,
    size,
    formattedSize: formatBytes(size),
    ratio: (1 - size / originalSize) * 100,
  };
}

function getMetrics(ttf: TTF.TTFObject) {
  const ascent = ttf.hhea.ascent;
  const descent = Math.abs(ttf.hhea.descent);
  const total = ascent + descent;

  return {
    ascent,
    descent,
    total,
    fraction: total === 0 ? 0 : descent / total,
  };
}

export interface CompressResult {
  format: string;
  extension: string;
  buffer: BinaryFontData;
  size: number;
  formattedSize: string;
  ratio: number;
}

export async function compressFont(
  ttfBuffer: ArrayBuffer,
  characters: string
): Promise<{ results: CompressResult[]; originalSize: number }> {
  const subset = getUniqueCodePoints(characters);

  if (!subset.length) {
    throw new Error('请先填写需要包含的字符');
  }

  const originalSize = ttfBuffer.byteLength;
  const font = createTtfFont(ttfBuffer, subset);

  const results: CompressResult[] = [];
  const subsetTtf = writeBinaryFont(font, 'ttf');
  results.push(createCompressResult('TTF', 'ttf', subsetTtf, originalSize));

  try {
    const woffData = writeBinaryFont(font, 'woff');
    results.push(createCompressResult('WOFF', 'woff', woffData, originalSize));
  } catch {
    // Keep TTF download available even if a secondary format fails.
  }

  try {
    await ensureWoff2Ready();
    const woff2Data = writeBinaryFont(font, 'woff2');
    results.push(createCompressResult('WOFF2', 'woff2', woff2Data, originalSize));
  } catch {
    // WOFF2 depends on wasm initialization and is optional.
  }

  try {
    const eotData = writeBinaryFont(font, 'eot');
    results.push(createCompressResult('EOT', 'eot', eotData, originalSize));
  } catch {
    // Some fonts may not be convertible to EOT; keep other results.
  }

  try {
    const svgData = writeSvgFont(font);
    results.push(createCompressResult('SVG', 'svg', svgData, originalSize));
  } catch {
    // SVG export is optional.
  }

  return { results, originalSize };
}

export interface DescentResult {
  shift: number;
  original: { ascent: number; descent: number; total: number; fraction: number };
  modified: { ascent: number; descent: number; total: number; fraction: number };
  files: { format: string; extension: string; buffer: BinaryFontData; size: number; formattedSize: string }[];
}

export function syncDescent(ttfBuffer: ArrayBuffer, descentFraction: number): DescentResult {
  if (descentFraction <= 0 || descentFraction >= 1) {
    throw new Error('Descent 比例必须大于 0 且小于 1');
  }

  const font = createTtfFont(ttfBuffer);

  if (hasPointAlignedCompoundGlyph(font.get())) {
    font.compound2simple();
  }

  const ttf = font.get();
  const original = getMetrics(ttf);
  const targetDescent = Math.round(original.total * descentFraction);
  const shift = targetDescent - original.descent;
  const newAscent = original.ascent - shift;
  const newDescent = targetDescent;

  ttf.hhea.ascent = newAscent;
  ttf.hhea.descent = -newDescent;
  ttf['OS/2'].sTypoAscender = newAscent;
  ttf['OS/2'].sTypoDescender = -newDescent;
  ttf['OS/2'].usWinAscent = newAscent;
  ttf['OS/2'].usWinDescent = newDescent;

  for (const glyph of ttf.glyf as ExtendedGlyph[]) {
    if (glyph.compound) {
      shiftCompoundGlyph(glyph, shift);
      continue;
    }

    shiftSimpleGlyph(glyph, shift);
  }

  const modifiedTtf = writeBinaryFont(font, 'ttf');
  const modified = getMetrics(ttf);

  return {
    shift,
    original,
    modified,
    files: [
      {
        format: 'TTF',
        extension: 'ttf',
        buffer: modifiedTtf,
        size: modifiedTtf.byteLength,
        formattedSize: formatBytes(modifiedTtf.byteLength),
      },
    ],
  };
}

export async function syncDescentWithWoff2(
  ttfBuffer: ArrayBuffer,
  descentFraction: number
): Promise<DescentResult> {
  const result = syncDescent(ttfBuffer, descentFraction);

  try {
    await ensureWoff2Ready();
    const font = createTtfFont(toArrayBuffer(result.files[0].buffer));
    const woff2Data = writeBinaryFont(font, 'woff2');
    result.files.push({
      format: 'WOFF2',
      extension: 'woff2',
      buffer: woff2Data,
      size: woff2Data.byteLength,
      formattedSize: formatBytes(woff2Data.byteLength),
    });
  } catch {
    // Keep the corrected TTF available if WOFF2 export fails.
  }

  return result;
}

export { formatBytes, downloadBlob };
