/**
 * Phase 4H3: `GET /img?u=<Storage download URL>&w=<width>` — a resized copy of a product photo.
 * Only photos in the store's own Storage bucket (or the local Storage emulator) are fetched; widths
 * come from a fixed list. WebP when the browser accepts it, else the photo's own format. Results
 * are cached in memory (bounded). If anything fails the browser is redirected to the original
 * photo, so a picture never breaks because of this.
 */
import type { Request, Response } from 'express';
import firebaseConfig from '../../firebase-applet-config.json';
import { IMAGE_WIDTHS } from '../lib/imageUrl';

const MAX_SOURCE_BYTES = 25 * 1024 * 1024;
const CACHE_BYTES = 64 * 1024 * 1024;

export function allowedBuckets(): string[] {
  return [process.env.FIREBASE_STORAGE_BUCKET, (firebaseConfig as { storageBucket?: string }).storageBucket].filter((b): b is string => !!b);
}

/** The original photo URL if it is one we may fetch, else null. */
export function validSource(raw: unknown): URL | null {
  if (typeof raw !== 'string' || raw.length > 2048) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const emulator = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
  const hostOk =
    (u.protocol === 'https:' && u.host === 'firebasestorage.googleapis.com') ||
    (!!emulator && u.protocol === 'http:' && u.host === emulator.replace(/^https?:\/\//, ''));
  if (!hostOk || u.username || u.password) return null;
  if (!allowedBuckets().some((b) => u.pathname.startsWith(`/v0/b/${b}/o/`))) return null;
  return u;
}

type Entry = { body: Buffer; type: string };
const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<Entry>>();
let cacheBytes = 0;

function remember(key: string, e: Entry) {
  cache.set(key, e);
  cacheBytes += e.body.length;
  for (const [k, v] of cache) {
    if (cacheBytes <= CACHE_BYTES) break;
    cache.delete(k);
    cacheBytes -= v.body.length;
  }
}

export function clearImageCache() {
  cache.clear();
  inflight.clear();
  cacheBytes = 0;
}

type Fetcher = (url: string, init: { signal: AbortSignal }) => Promise<globalThis.Response>;

async function produce(src: URL, width: number, webp: boolean, fetcher: Fetcher): Promise<Entry> {
  const r = await fetcher(src.toString(), { signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`source ${r.status}`);
  const type = r.headers.get('content-type') || '';
  if (!type.startsWith('image/')) throw new Error(`source is ${type || 'not an image'}`);
  const len = Number(r.headers.get('content-length') || 0);
  if (len > MAX_SOURCE_BYTES) throw new Error('source too large');
  const input = Buffer.from(await r.arrayBuffer());
  if (input.length > MAX_SOURCE_BYTES) throw new Error('source too large');
  const sharp = (await import('sharp')).default;
  let img = sharp(input, { limitInputPixels: 80_000_000 }).rotate().resize({ width, withoutEnlargement: true });
  if (webp) return { body: await img.webp({ quality: 80, alphaQuality: 90, effort: 4 }).toBuffer(), type: 'image/webp' };
  const meta = await sharp(input).metadata();
  img = meta.hasAlpha || meta.format === 'png' ? img.png({ compressionLevel: 9, palette: false }) : img.jpeg({ quality: 82, mozjpeg: true });
  const body = await img.toBuffer();
  return { body, type: meta.hasAlpha || meta.format === 'png' ? 'image/png' : 'image/jpeg' };
}

export function createImageHandler(fetcher: Fetcher = (u, i) => fetch(u, i)) {
  return async (req: Request, res: Response) => {
    const src = validSource(req.query.u);
    const width = Number(req.query.w);
    if (!src || !(IMAGE_WIDTHS as readonly number[]).includes(width)) {
      res.status(400).type('text/plain').send('Bad image request');
      return;
    }
    const webp = /image\/webp/.test(String(req.headers.accept || ''));
    const key = `${width}|${webp ? 'webp' : 'orig'}|${src}`;
    res.setHeader('Vary', 'Accept');
    try {
      let e = cache.get(key);
      if (!e) {
        let p = inflight.get(key);
        if (!p) {
          p = produce(src, width, webp, fetcher).finally(() => inflight.delete(key));
          inflight.set(key, p);
        }
        e = await p;
        remember(key, e);
      }
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
      res.type(e.type).send(e.body);
    } catch (err) {
      console.warn(`Image resize failed (${src.pathname.slice(0, 120)}): ${(err as Error).message}; redirecting to the original.`);
      res.setHeader('Cache-Control', 'no-store');
      res.redirect(302, src.toString());
    }
  };
}
