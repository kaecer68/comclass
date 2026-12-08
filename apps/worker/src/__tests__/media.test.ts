import { describe, expect, it } from 'vitest';
import exifr from 'exifr';
import sharp from 'sharp';
import { processImageBuffer } from '../media.js';

describe('media image processing', () => {
  it('re-encodes a JPEG and removes EXIF metadata', async () => {
    const input = await sharp({
      create: { width: 64, height: 48, channels: 3, background: { r: 255, g: 255, b: 255 } },
    })
      .jpeg()
      .withMetadata({
        exif: {
          IFD0: {
            Copyright: 'secret-school',
          },
        },
      })
      .toBuffer();
    const before = await sharp(input).metadata();
    expect(before.exif).toBeDefined();

    const processed = await processImageBuffer(input, 'image/jpeg');
    const after = await sharp(processed.buffer).metadata();
    expect(after.exif).toBeUndefined();
    expect(await exifr.parse(processed.buffer)).toBeUndefined();
    expect(processed.exifStripped).toBe(true);
    expect(processed.mimeType).toBe('image/jpeg');
    expect(processed.sizeBytes).toBeGreaterThan(0);
  });

  it('rejects unsupported image types', async () => {
    await expect(processImageBuffer(Buffer.from('not-an-image'), 'image/gif')).rejects.toThrow(
      '不支援的圖片格式',
    );
  });
});
