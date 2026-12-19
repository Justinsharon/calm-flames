/**
 * Phase 4K-4 against the Firestore + Storage emulators (nothing mocked): the importer copies the
 * boards' callouts, never overwrites the owner's, and an admin can save them through the rules.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { getAdminBucket, getAdminDb } from '../../server/firestoreAdmin';
import { importLaunchPack, readLaunchPack } from '../../../scripts/catalog/importLaunchPack';
import { updateProductDetails } from '../../services/adminCatalogService';
import { detailsFormFromProduct, detailsUpdateFromForm } from '../../components/admin/ProductDetailsFields';
import { clearFirestore, getData } from './helpers';
import { clientFor, deleteClientApps } from './clientApps';

const ADMIN = { uid: 'admin-uid', email: 'owner@example.com', admin: true };
const full = readLaunchPack('launch-pack');
const only = (ids: string[]) => ({
  ...full,
  products: full.products.filter((p) => ids.includes(p.id)),
  variants: full.variants.filter((v) => ids.includes(v.productId)),
  reviews: [], journal: [], infoPages: [], box: undefined
});
const run = (pack: any) => importLaunchPack({ db: getAdminDb(), bucket: getAdminBucket() as any, pack, apply: true });

beforeEach(async () => {
  await clearFirestore();
  await getAdminDb().collection('customers').doc(ADMIN.uid).set({ role: 'admin' });
});
afterAll(deleteClientApps);

describe('callouts import', () => {
  it('copies the board wording, then keeps owner edits (even an empty list) on later runs', async () => {
    const pack = only(['rosebud-coconut', 'classic-pillar']);
    const first = await run(pack);
    expect(first.errors).toEqual([]);
    expect(first.callouts).toMatchObject({ kept: [], unreadable: [] });
    expect(first.callouts.set.sort()).toEqual(['classic-pillar', 'rosebud-coconut']);
    const shell = await getData('products', 'rosebud-coconut');
    expect(shell!.callouts.map((c: any) => [c.label, c.value, c.sub])).toEqual([['Top', 'Dried rosebuds', 'Petite bowl'], ['Shell', 'Real coconut', 'Every shell unique'], ['Burn', '{burn}', '{size}']]);
    expect(shell!.stage).toMatchObject({ title: 'Rosebud', script: 'Coconut Candle', ghost: 'Rosebud' });
    expect(shell!.ingredients).toMatch(/^Soy wax/);

    const { db } = clientFor(ADMIN) as any;
    const form = detailsFormFromProduct({ id: 'rosebud-coconut', name: 'x', ...shell } as any);
    await updateProductDetails('rosebud-coconut', detailsUpdateFromForm({ ...form, calloutsTouched: true, callouts: [{ label: 'Shell', value: 'My own words' }] }), [], { db } as any);
    await getAdminDb().collection('products').doc('classic-pillar').update({ callouts: [] });

    const again = await run(pack);
    expect(again.callouts.kept.sort()).toEqual(['classic-pillar', 'rosebud-coconut']);
    expect((await getData('products', 'rosebud-coconut'))!.callouts).toEqual([{ label: 'Shell', value: 'My own words' }]);
    expect((await getData('products', 'classic-pillar'))!.callouts).toEqual([]);
  }, 120_000); // runs the launch-pack importer three times (~25 s on a slow machine)
  it('--board-copy fills only what is missing and leaves prices, text and stored wording alone', async () => {
    const ref = getAdminDb().collection('products').doc('classic-pillar');
    const before = { name: 'Owner name', price: 777, priceStatus: 'active', isActive: true, shortDescription: 'Mine', ingredients: 'Beeswax', variants: [] };
    await ref.set(before);
    const go = () => importLaunchPack({ db: getAdminDb(), bucket: getAdminBucket() as any, pack: only(['classic-pillar', 'carousel']), apply: true, boardCopyOnly: true });
    const r = await go();
    expect(r.products.update).toEqual(['classic-pillar']);
    expect(r.skippedMissing).toEqual(['carousel']);
    const after = await getData('products', 'classic-pillar');
    expect(after).toMatchObject(before);
    expect(after!.callouts).toHaveLength(3);
    expect((await getData('pages', 'candle-care'))!.body).toMatch(/^Burn 2–3 hours/);
    await getAdminDb().collection('pages').doc('candle-care').update({ body: 'Owner care' });
    expect((await go()).products.unchanged).toEqual(['classic-pillar']);
    expect((await getData('pages', 'candle-care'))!.body).toBe('Owner care');
  });
  it('reports a product whose board cannot be read and still imports it', async () => {
    const pack = only(['classic-pillar']);
    const r = await run({ ...pack, boards: {} });
    expect(r.callouts.unreadable).toEqual(['classic-pillar (no board)']);
    expect((await getData('products', 'classic-pillar'))!.callouts).toBeUndefined();
  });
});
