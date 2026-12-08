import exifr from 'exifr';
import sharp from 'sharp';

export interface ProcessedImage {
  buffer: Buffer;
  mimeType: string;
  sizeBytes: number;
  exifStripped: boolean;
  coarseGps: Record<string, number> | null;
}

export async function processImageBuffer(
  input: Buffer,
  mimeType: string,
): Promise<ProcessedImage> {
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
          latitude: roundCoordinate(gps.latitude),
          longitude: roundCoordinate(gps.longitude),
        }
      : null,
  };
}

function roundCoordinate(value: number): number {
  return Math.round(value * 1000) / 1000;
}
