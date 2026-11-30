import assert from 'node:assert/strict';
import test from 'node:test';
import {
  THUMBNAIL_UPLOAD_LIMITS,
  getThumbnailFileError,
  getThumbnailImageError,
  getThumbnailUploadError
} from './upload-validation.js';

/** Smallest WebP container that carries a canvas size (VP8X). */
function createWebP(width: number, height: number): ArrayBuffer {
  const bytes = new Uint8Array(30);
  const ascii = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) bytes[offset + i] = value.charCodeAt(i);
  };
  ascii(0, 'RIFF');
  new DataView(bytes.buffer).setUint32(4, bytes.length - 8, true);
  ascii(8, 'WEBP');
  ascii(12, 'VP8X');
  bytes[16] = 10;
  const w = width - 1;
  const h = height - 1;
  bytes.set([w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff], 24);
  bytes.set([h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff], 27);
  return bytes.buffer;
}

const webp = { type: 'image/webp', size: 1024 };

test('thumbnail limits are the submission form numbers', () => {
  assert.deepEqual(THUMBNAIL_UPLOAD_LIMITS, { width: 750, height: 995, maxSize: 300 * 1024 });
});

test('a WebP thumbnail of exactly 750x995 at the weight limit passes', () => {
  assert.equal(
    getThumbnailUploadError({ type: 'image/webp', size: 300 * 1024 }, createWebP(750, 995)),
    null
  );
});

test('a thumbnail that is not WebP is rejected', () => {
  assert.equal(
    getThumbnailFileError({ type: 'image/png', size: 1024 }),
    'Thumbnail must be a WebP file (image/webp).'
  );
});

test('a thumbnail over 300 KB is rejected with its weight', () => {
  assert.equal(
    getThumbnailFileError({ type: 'image/webp', size: 300 * 1024 + 1 }),
    'Thumbnail exceeds 300KB (300KB).'
  );
  assert.equal(
    getThumbnailFileError({ type: 'image/webp', size: 444566 }),
    'Thumbnail exceeds 300KB (434KB).'
  );
});

test('a file with no WebP data is rejected', () => {
  assert.equal(getThumbnailImageError(new ArrayBuffer(64)), 'Thumbnail is not a valid WebP file.');
});

test('a WebP whose size cannot be read is rejected', () => {
  const bytes = new Uint8Array(createWebP(750, 995)).slice(0, 12);
  assert.equal(getThumbnailImageError(bytes.buffer), 'Could not read thumbnail dimensions.');
});

test('a thumbnail that is not exactly 750x995 is rejected with its size', () => {
  for (const [w, h] of [
    [1500, 1990],
    [1440, 900],
    [750, 996]
  ]) {
    assert.equal(
      getThumbnailImageError(createWebP(w, h)),
      `Thumbnail must be exactly 750×995 (got ${w}×${h}).`
    );
  }
});

test('the type and weight errors come before the size error', () => {
  assert.equal(
    getThumbnailUploadError({ type: 'image/png', size: 1024 }, createWebP(1440, 900)),
    'Thumbnail must be a WebP file (image/webp).'
  );
  assert.equal(getThumbnailUploadError(webp, createWebP(750, 995)), null);
});
