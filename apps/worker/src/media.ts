import exifr from 'exifr';
import sharp from 'sharp';

export interface ProcessedMedia {
  buffer: Buffer;
  mimeType: string;
  sizeBytes: number;
  exifStripped: boolean;
  coarseGps: { lat: number; lng: number } | null;
}

const IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const PASSTHROUGH_MIME_PREFIXES = ['video/', 'audio/'];
const PDF_MIME_TYPE = 'application/pdf';
const PDF_MAGIC = Buffer.from('%PDF-', 'latin1');

export async function processMediaBuffer(
  input: Buffer,
  mimeType: string,
): Promise<ProcessedMedia> {
  if (IMAGE_MIME_TYPES.includes(mimeType)) {
    return processImageBuffer(input, mimeType);
  }
  if (mimeType === PDF_MIME_TYPE) {
    if (input.length < PDF_MAGIC.length || !input.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC)) {
      throw new Error('PDF 檔頭無效');
    }
    return {
      buffer: input,
      mimeType,
      sizeBytes: input.length,
      exifStripped: true,
      coarseGps: null,
    };
  }
  if (PASSTHROUGH_MIME_PREFIXES.some((prefix) => mimeType.startsWith(prefix))) {
    // 影音不轉碼：安全檢核後原樣入庫；EXIF 保留由掃描與外景端自行控制
    return {
      buffer: input,
      mimeType,
      sizeBytes: input.length,
      exifStripped: false,
      coarseGps: null,
    };
  }
  throw new Error(`不支援的素材格式：${mimeType}`);
}

export async function processImageBuffer(
  input: Buffer,
  mimeType: string,
): Promise<ProcessedMedia> {
  let pipeline = sharp(input, { failOn: 'error' }).rotate();
  let outputMime = mimeType;

  if (mimeType === 'image/jpeg') {
    pipeline = pipeline.jpeg({ quality: 85, mozjpeg: true });
  } else if (mimeType === 'image/png') {
    pipeline = pipeline.png({ compressionLevel: 9 });
  } else if (mimeType === 'image/webp') {
    pipeline = pipeline.webp({ quality: 85 });
  } else {
    throw new Error(`不支援的圖片格式：${mimeType}`);
  }

  const gps = await exifr.gps(input).catch(() => null);
  outputMime = mimeType;

  const output = await pipeline.toBuffer();
  const metadata = await sharp(output).metadata();
  if (metadata.exif) {
    throw new Error('圖片重新編碼後仍含 EXIF');
  }

  return {
    buffer: output,
    mimeType: outputMime,
    sizeBytes: output.byteLength,
    exifStripped: true,
    coarseGps: gps
      ? {
          lat: roundCoordinate(gps.latitude),
          lng: roundCoordinate(gps.longitude),
        }
      : null,
  };
}

function roundCoordinate(value: number): number {
  return Math.round(value * 1000) / 1000;
}
