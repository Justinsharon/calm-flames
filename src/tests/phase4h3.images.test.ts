/**
 * Phase 4H3 resized store photos (`/img`). Mocked: the Storage download (a fake fetch returning a
 * generated PNG); sharp runs for real. No network, no emulator.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import sharp from 'sharp';
import { createImageHandler, clearImageCache, validSource } from '../server/imageResize';
import { sizedImage, imageSrcSet, isStorePhoto, STAGE_WIDTHS } from '../lib/imageUrl';
import { injectMeta } from '../server/seo';
import config from '../../firebase-applet-config.json';

const BUCKET = (config as { storageBucket: string }).storageBucket;
const PHOTO = `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/products%2Fjar.png?alt=media&token=abc`;

async function pngWithAlpha(width = 1600, height = 1600) {
  return sharp({ create: { width, height, channels: 4, background: { r: 200, g: 120, b: 80, alpha: 0.5 } } }).png().toBuffer();
}

function appWith(fetcher: Parameters<typeof createImageHandler>[0]) {
  const app = express();
  app.get('/img', createImageHandler(fetcher));
  return app;
}

const okFetch = (body: Buffer, type = 'image/png') => vi.fn(async () => new Response(new Uint8Array(body), { status: 200, headers: { 'content-type': type, 'content-length': String(body.length) } }));

beforeEach(() => clearImageCache());

describe('4H3 store photo URLs', () => {
  it('only the store bucket is resized; other images are used as they are', () => {
    expect(isStorePhoto(PHOTO)).toBe(true);
    expect(sizedImage(PHOTO, 640)).toBe(`/img?w=640&u=${encodeURIComponent(PHOTO)}`);
    expect(imageSrcSet(PHOTO, STAGE_WIDTHS)).toBe(`/img?w=640&u=${encodeURIComponent(PHOTO)} 640w, /img?w=1080&u=${encodeURIComponent(PHOTO)} 1080w`);
    for (const other of ['https://firebasestorage.googleapis.com/v0/b/someone-else/o/x.png?alt=media', 'https://example.com/x.png', '/assets/x.avif', '', undefined]) {
      expect(isStorePhoto(other)).toBe(false);
      expect(sizedImage(other, 640)).toBe(other);
    }
  });

  it('the server refuses anything but a store photo at a listed width', () => {
    expect(validSource(PHOTO)?.toString()).toBe(PHOTO);
    expect(validSource(PHOTO.replace(BUCKET, 'evil-bucket'))).toBeNull();
    expect(validSource(PHOTO.replace('https://firebasestorage.googleapis.com', 'https://evil.example'))).toBeNull();
    expect(validSource('http://169.254.169.254/v0/b/' + BUCKET + '/o/x')).toBeNull();
    expect(validSource(PHOTO.replace('https://', 'https://user:pw@'))).toBeNull();
  });

  it('400 for a foreign URL or an unlisted width (nothing fetched)', async () => {
    const f = okFetch(await pngWithAlpha(10, 10));
    const app = appWith(f);
    expect((await request(app).get('/img').query({ u: 'https://example.com/a.png', w: 640 })).status).toBe(400);
    expect((await request(app).get('/img').query({ u: PHOTO, w: 777 })).status).toBe(400);
    expect(f).not.toHaveBeenCalled();
  });

  it('resizes to WebP (keeping transparency) for browsers that take it, caches the result', async () => {
    const f = okFetch(await pngWithAlpha());
    const app = appWith(f);
    const r = await request(app).get('/img').query({ u: PHOTO, w: 640 }).set('Accept', 'image/avif,image/webp,*/*').buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('image/webp');
    expect(r.headers.vary).toMatch(/Accept/);
    expect(r.headers['cache-control']).toMatch(/public, max-age=86400/);
    const meta = await sharp(r.body as Buffer).metadata();
    expect(meta.width).toBe(640);
    expect(meta.hasAlpha).toBe(true);
    await request(app).get('/img').query({ u: PHOTO, w: 640 }).set('Accept', 'image/webp');
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('keeps the original format without WebP and never enlarges', async () => {
    const f = okFetch(await sharp({ create: { width: 500, height: 300, channels: 3, background: '#a33' } }).jpeg().toBuffer(), 'image/jpeg');
    const r = await request(appWith(f)).get('/img').query({ u: PHOTO, w: 1080 }).set('Accept', 'image/*').buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(r.headers['content-type']).toBe('image/jpeg');
    expect((await sharp(r.body as Buffer).metadata()).width).toBe(500);
  });

  it('sends the browser to the original photo if the download or resize fails', async () => {
    const down = vi.fn(async () => new Response('nope', { status: 503 }));
    const r1 = await request(appWith(down)).get('/img').query({ u: PHOTO, w: 640 });
    expect(r1.status).toBe(302);
    expect(r1.headers.location).toBe(PHOTO);
    const notImage = okFetch(Buffer.from('<html>'), 'text/html');
    const r2 = await request(appWith(notImage)).get('/img').query({ u: PHOTO, w: 640 });
    expect(r2.status).toBe(302);
    const broken = okFetch(Buffer.from('not really a png'));
    const r3 = await request(appWith(broken)).get('/img').query({ u: PHOTO, w: 640 });
    expect(r3.status).toBe(302);
    expect(r3.headers['cache-control']).toBe('no-store');
  });

  it('the product page preloads exactly the stage and backdrop sizes the page loads', () => {
    const html = injectMeta('<html><head><title>x</title></head></html>', { status: 200, title: 't', description: 'd', preload: PHOTO, preloadBackdrop: PHOTO.replace('jar.png', 'room.jpg') });
    const u = encodeURIComponent(PHOTO).replace(/&/g, '&amp;');
    expect(html).toContain(`<link rel="preload" as="image" href="/img?w=1080&amp;u=${u}" imagesrcset="/img?w=640&amp;u=${u} 640w, /img?w=1080&amp;u=${u} 1080w" imagesizes="(min-width: 700px) 520px, 78vw" fetchpriority="high" />`);
    expect(html).toContain(`href="/img?w=480&amp;u=${encodeURIComponent(PHOTO.replace('jar.png', 'room.jpg')).replace(/&/g, '&amp;')}"`);
  });
});
