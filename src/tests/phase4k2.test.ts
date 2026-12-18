/**
 * Phase 4K-2: pre-generated photo sizes. sharp runs for real on generated images; Storage is an
 * in-memory fake bucket (no network, no emulator). The Firestore/Storage emulator side (importer,
 * backfill, admin endpoint) is in src/tests/emulator/phase4k2.emulator.test.ts.
 */
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import sharp from 'sharp';
import {
  normalizeCdnBase,
  imageCdnBase,
  parseImageSets,
  productPhotoUrls,
  variantUrl,
  variantWidths,
  VARIANT_CACHE_CONTROL,
  type ImageSet
} from '../lib/imageSets';
import { describeImage, ensureImageSet, mergeImageSets, storagePathFromUrl, type BucketLike } from '../server/imageVariants';
import { imageSource } from '../../scripts/catalog/importLaunchPack';
import { ProductImageView } from '../storefront/components/ProductImage';
import { productFromDoc } from '../lib/productMapping';
import { injectMeta } from '../server/seo';
import { finishDocument, snapshotForPage, photoOrigin } from '../server/ssr';
import config from '../../firebase-applet-config.json';

const BUCKET = (config as { storageBucket: string }).storageBucket;
const PHOTO = `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/products%2Fjar%2Fp1.jpeg?alt=media&token=abc`;
const CUT = `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/products%2Fjar%2Ftc.png?alt=media&token=def`;

const jpeg = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: { r: 120, g: 40, b: 50 } } }).jpeg().toBuffer();
const cutout = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: { create: { width: Math.round(width / 2), height: Math.round(height / 2), channels: 4, background: { r: 220, g: 200, b: 180, alpha: 1 } } }, gravity: 'center' }])
    .png()
    .toBuffer();

/** In-memory Storage bucket that records every save. */
function fakeBucket(name = BUCKET) {
  const objects = new Map<string, { data: Buffer; opts: Record<string, any> }>();
  const saves: string[] = [];
  const bucket: BucketLike = {
    name,
    file: (p: string) => ({
      exists: async () => [objects.has(p)] as [boolean],
      save: async (data: Buffer, opts: Record<string, any>) => {
        saves.push(p);
        objects.set(p, { data, opts });
      },
      download: async () => [objects.get(p)!.data] as [Buffer]
    })
  };
  return { bucket, objects, saves };
}

const SET: ImageSet = {
  src: PHOTO,
  w: 1472,
  h: 1962,
  placeholder: 'data:image/webp;base64,AAAA',
  alpha: false,
  variants: { path: 'products/jar/v/0123456789abcdef0123', widths: [400, 800, 1200], formats: ['avif', 'webp', 'jpg'] }
};

afterEach(() => {
  delete process.env.IMAGE_CDN_BASE;
});

describe('4K-2 sizes and record shape', () => {
  it('fixed widths 400/800/1200/1600, never above the original', () => {
    expect(variantWidths(3000)).toEqual([400, 800, 1200, 1600]);
    expect(variantWidths(1472)).toEqual([400, 800, 1200]);
    expect(variantWidths(400)).toEqual([400]);
    expect(variantWidths(300)).toEqual([300]);
  });

  it('a photo: { src, w, h, placeholder, variants } with AVIF/WebP/JPEG and a content-hash folder', async () => {
    const buf = await jpeg(1000, 700);
    const set = await describeImage(buf, 'jar', PHOTO);
    expect(set).toMatchObject({ src: PHOTO, w: 1000, h: 700, alpha: false, variants: { widths: [400, 800], formats: ['avif', 'webp', 'jpg'] } });
    expect(set.variants.path).toMatch(/^products\/jar\/v\/[a-f0-9]{20}$/);
    expect(set.placeholder).toMatch(/^data:image\/webp;base64,/);
    const ph = Buffer.from(set.placeholder.split(',')[1], 'base64');
    const meta = await sharp(ph).metadata();
    expect(meta.width).toBeGreaterThanOrEqual(16);
    expect(meta.width).toBeLessThanOrEqual(24);
    expect(set.placeholder.length).toBeLessThan(1000);
    // Same bytes → same folder (re-runs reuse it); other bytes → another folder.
    expect((await describeImage(buf, 'jar', PHOTO)).variants.path).toBe(set.variants.path);
    expect((await describeImage(await jpeg(1000, 701), 'jar', PHOTO)).variants.path).not.toBe(set.variants.path);
    expect(parseImageSets([JSON.parse(JSON.stringify(set))])).toEqual([set]);
  });

  it('a cut-out with transparency: WebP (alpha) + PNG, flagged alpha', async () => {
    const set = await describeImage(await cutout(900, 900), 'jar', CUT);
    expect(set).toMatchObject({ alpha: true, variants: { widths: [400, 800], formats: ['webp', 'png'] } });
  });

  it('uploads every copy once with the immutable cache header and the right type; a re-run uploads nothing', async () => {
    const { bucket, objects, saves } = fakeBucket();
    const buf = await jpeg(900, 1200);
    const first = await ensureImageSet(bucket, buf, 'jar', PHOTO, true);
    expect(first.uploaded).toBe(6);
    const names = [...objects.keys()].map((k) => k.replace(`${first.set.variants.path}/`, '')).sort();
    expect(names).toEqual(['400.avif', '400.jpg', '400.webp', '800.avif', '800.jpg', '800.webp']);
    for (const [k, v] of objects) {
      expect(v.opts.metadata.cacheControl).toBe(VARIANT_CACHE_CONTROL);
      expect(VARIANT_CACHE_CONTROL).toBe('public, max-age=31536000, immutable');
      const fmt = (await sharp(v.data).metadata()).format;
      expect({ avif: 'heif', webp: 'webp', jpg: 'jpeg' }[k.split('.').pop()!]).toBe(fmt);
      expect(v.opts.contentType).toBe({ avif: 'image/avif', webp: 'image/webp', jpg: 'image/jpeg' }[k.split('.').pop()!]);
    }
    expect((await sharp(objects.get(`${first.set.variants.path}/800.jpg`)!.data).metadata()).width).toBe(800);
    // The last copy is the "complete" marker: written after the others.
    expect(saves[saves.length - 1]).toBe(`${first.set.variants.path}/800.jpg`);
    const again = await ensureImageSet(bucket, buf, 'jar', PHOTO, true);
    expect(again.uploaded).toBe(0);
    expect(saves).toHaveLength(6);
  });

  it('dry run describes but uploads nothing', async () => {
    const { bucket, objects } = fakeBucket();
    const r = await ensureImageSet(bucket, await jpeg(500, 500), 'jar', PHOTO, false);
    expect(r.set.variants.widths).toEqual([400]);
    expect(objects.size).toBe(0);
  });

  it('malformed records are dropped (an old or bad doc still renders)', () => {
    expect(parseImageSets(undefined)).toEqual([]);
    expect(parseImageSets([{ ...SET, variants: { ...SET.variants, path: '../../etc' } }])).toEqual([]);
    expect(parseImageSets([{ ...SET, w: 0 }])).toEqual([]);
    expect(parseImageSets([{ ...SET, variants: { ...SET.variants, formats: ['gif'] } }])).toEqual([]);
    expect(parseImageSets([{ ...SET, placeholder: 'javascript:alert(1)' }])[0].placeholder).toBe('');
  });

  it('photo URLs of a product doc, and sets merged in that order (unused ones dropped)', () => {
    const d = { cutoutImage: CUT, images: [PHOTO, PHOTO], optionImages: { Ivory: 'https://x/o.png' }, variants: [{ image: CUT }, { image: 'https://x/v.png' }] };
    expect(productPhotoUrls(d)).toEqual([CUT, PHOTO, 'https://x/o.png', 'https://x/v.png']);
    const cut = { ...SET, src: CUT };
    const stale = { ...SET, src: 'https://old/photo.jpg' };
    expect(mergeImageSets([stale, SET], [cut], [CUT, PHOTO]).map((s) => s.src)).toEqual([CUT, PHOTO]);
    expect(storagePathFromUrl(PHOTO, BUCKET)).toBe('products/jar/p1.jpeg');
    expect(storagePathFromUrl(PHOTO, 'other-bucket')).toBeNull();
  });

  it('productFromDoc carries imageSets; docs without them have none', () => {
    expect(productFromDoc('jar', { name: 'Jar', images: [PHOTO], imageSets: [SET] }).imageSets).toEqual([SET]);
    expect(productFromDoc('jar', { name: 'Jar', images: [PHOTO] }).imageSets).toBeUndefined();
  });
});

describe('4K-2 URLs with and without IMAGE_CDN_BASE', () => {
  it('unset: the public Storage URL in the photo’s own bucket and host (no token)', () => {
    expect(imageCdnBase()).toBe('');
    expect(variantUrl(SET, 800, 'avif')).toBe(`https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent('products/jar/v/0123456789abcdef0123/800.avif')}?alt=media`);
    const emu = { ...SET, src: `http://127.0.0.1:9199/v0/b/${BUCKET}/o/products%2Fjar%2Fp1.jpeg?alt=media&token=t` };
    expect(variantUrl(emu, 400, 'jpg')).toBe(`http://127.0.0.1:9199/v0/b/${BUCKET}/o/${encodeURIComponent('products/jar/v/0123456789abcdef0123/400.jpg')}?alt=media`);
  });

  it('set: <base>/<path>/<w>.<ext>; invalid values are ignored', () => {
    process.env.IMAGE_CDN_BASE = 'https://img.thecalmflames.com/';
    expect(imageCdnBase()).toBe('https://img.thecalmflames.com');
    expect(variantUrl(SET, 1200, 'webp')).toBe('https://img.thecalmflames.com/products/jar/v/0123456789abcdef0123/1200.webp');
    for (const bad of ['ftp://x', 'not a url', 'https://cdn.example.com/?q=1', 'http://cdn.example.com']) expect(normalizeCdnBase(bad)).toBe('');
    expect(normalizeCdnBase('https://cdn.example.com/calm')).toBe('https://cdn.example.com/calm');
  });

  it('the server puts the CDN base in every page only when set', () => {
    const tpl = '<!doctype html><html><head><title>x</title></head><body><div id="root"></div></body></html>';
    const meta = { status: 200, title: 'T', description: 'D' } as any;
    expect(finishDocument(tpl, meta, {})).not.toContain('__TCF_IMG_BASE__');
    process.env.IMAGE_CDN_BASE = 'https://img.thecalmflames.com';
    expect(finishDocument(tpl, meta, {})).toContain('<script>window.__TCF_IMG_BASE__="https://img.thecalmflames.com"</script>');
    process.env.IMAGE_CDN_BASE = 'javascript:alert(1)';
    expect(finishDocument(tpl, meta, {})).not.toContain('__TCF_IMG_BASE__');
  });
});

describe('4K-2 storefront markup', () => {
  it('with sizes: <picture> AVIF → WebP → JPEG, srcset + sizes, width/height, blur placeholder, lazy', () => {
    const html = renderToString(React.createElement(ProductImageView, { src: PHOTO, set: SET, sizes: "50vw", alt: "Jar" }));
    expect(html).toMatch(/^<picture class="pimg"><source type="image\/avif" srcSet="[^"]+400\.avif[^"]+ 400w, [^"]+800\.avif[^"]+ 800w, [^"]+1200\.avif[^"]+ 1200w" sizes="50vw"\/><source type="image\/webp"/);
    expect(html).toContain('width="1472" height="1962"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('decoding="async"');
    expect(html).not.toContain('fetchPriority');
    expect(html).toContain('background-image:url(&quot;data:image/webp;base64,AAAA&quot;)');
    expect(html).toMatch(/<img src="[^"]+1200\.jpg[^"]*"/);
  });

  it('the first product image: high priority, never lazy; maxWidth caps the copies', () => {
    const html = renderToString(React.createElement(ProductImageView, { src: PHOTO, set: SET, eager: true, maxWidth: 800 }));
    expect(html).toContain('loading="eager"');
    expect(html).toContain('fetchPriority="high"');
    expect(html).not.toContain('1200.');
  });

  it('cut-outs: WebP + PNG, no placeholder behind the transparency', () => {
    const cut: ImageSet = { ...SET, src: CUT, alpha: true, variants: { ...SET.variants, formats: ['webp', 'png'] } };
    const html = renderToString(React.createElement(ProductImageView, { src: CUT, set: cut }));
    expect(html).toContain('type="image/webp"');
    expect(html).not.toContain('image/avif');
    expect(html).toMatch(/<img src="[^"]+\.png/);
    expect(html).not.toContain('background-image');
  });

  it('without sizes (older docs): the /img resizer as before', () => {
    const html = renderToString(React.createElement(ProductImageView, { src: PHOTO, set: undefined, fallbackWidths: [640, 1080], sizes: "50vw" }));
    expect(html).toContain(`src="/img?w=1080&amp;u=${encodeURIComponent(PHOTO)}"`);
    expect(html).not.toContain('<picture');
  });

  it('the server preloads the stage cut-out with the same AVIF/WebP srcset the page uses', () => {
    const tpl = '<html><head><title>x</title><meta name="description" content="" /></head><body></body></html>';
    const cut: ImageSet = { ...SET, src: CUT, alpha: true, variants: { ...SET.variants, formats: ['webp', 'png'] } };
    const html = injectMeta(tpl, { status: 200, title: 'Jar', description: 'd', preload: CUT, preloadBackdrop: PHOTO, product: { imageSets: [cut, SET] } } as any);
    expect(html).toMatch(/<link rel="preload" as="image" type="image\/webp" imagesrcset="[^"]+400\.webp[^"]+ 400w, [^"]+800\.webp[^"]+ 800w, [^"]+1200\.webp[^"]+ 1200w" imagesizes="\(min-width: 700px\) 520px, 78vw" fetchpriority="high" \/>/);
    // Soft backdrop (blurred, 480 px budget): only the 400 px AVIF.
    expect(html).toMatch(/<link rel="preload" as="image" type="image\/avif" imagesrcset="[^"]+400\.avif[^"]+ 400w" imagesizes="100vw"/);
    expect(html).not.toContain('/img?');
  });
});

describe('4K-2 inlined page data stays small', () => {
  const G2 = PHOTO.replace('p1.jpeg', 'p2.jpeg');
  const G3 = PHOTO.replace('p1.jpeg', 'p3.jpeg');
  const sets = [SET, { ...SET, src: G2 }, { ...SET, src: G3 }, { ...SET, src: CUT, alpha: true, placeholder: '' }];
  const product = (slug: string) => ({ id: slug, slug, name: slug, image: PHOTO, galleryImages: [PHOTO, G2, G3], imageSets: sets }) as any;
  const snap = { products: [product('jar'), product('pillar')], settings: {}, pages: [], taxonomy: { collections: [{ slug: 'c', headerImage: G3 }], scentFamilies: [], occasions: [] } } as any;

  it('other pages: only card, hover and header photos keep sizes; only the card photo keeps its placeholder', () => {
    const out = snapshotForPage(snap).products[0].imageSets!;
    expect(out.map((s) => s.src)).toEqual([PHOTO, G2, G3]);
    expect(out.map((s) => !!s.placeholder)).toEqual([true, false, false]);
    expect(snap.products[0].imageSets).toHaveLength(4); // the cached snapshot is not changed
  });

  it('a product page keeps everything for that product', () => {
    const out = snapshotForPage(snap, 'pillar');
    expect(out.products[1].imageSets).toBe(sets);
    expect(out.products[0].imageSets).toHaveLength(3);
  });

  it('server pages open the photo host early (CDN when set)', () => {
    expect(photoOrigin(snap, '')).toBe('https://firebasestorage.googleapis.com');
    expect(photoOrigin(snap, 'https://img.thecalmflames.com/x')).toBe('https://img.thecalmflames.com');
    expect(photoOrigin({ ...snap, products: [] }, '')).toBe('');
    const tpl = '<!doctype html><html><head><title>x</title></head><body><div id="root"></div></body></html>';
    const html = finishDocument(tpl, { status: 200, title: 'T', description: 'D' } as any, { appHtml: '<p>x</p>', snapshot: snap });
    expect(html).toContain('<head>\n    <link rel="preconnect" href="https://firebasestorage.googleapis.com" />');
    expect(finishDocument(tpl, { status: 200, title: 'T', description: 'D' } as any, {})).not.toContain('preconnect');
  });
});

describe('4K-2 importer prefers the 2x photos', () => {
  it('images-2x/<name> when present, else images/<name>', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-'));
    fs.mkdirSync(path.join(dir, 'images'));
    fs.mkdirSync(path.join(dir, 'images-2x'));
    fs.writeFileSync(path.join(dir, 'images', 'a.jpg'), '1x');
    fs.writeFileSync(path.join(dir, 'images', 'b.jpg'), '1x');
    fs.writeFileSync(path.join(dir, 'images-2x', 'a.jpg'), '2x');
    const pack = { imagesDir: path.join(dir, 'images'), images2xDir: path.join(dir, 'images-2x') };
    expect(imageSource(pack, 'a.jpg')).toBe(path.join(dir, 'images-2x', 'a.jpg'));
    expect(imageSource(pack, 'b.jpg')).toBe(path.join(dir, 'images', 'b.jpg'));
    expect(imageSource({ imagesDir: pack.imagesDir }, 'a.jpg')).toBe(path.join(dir, 'images', 'a.jpg'));
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
