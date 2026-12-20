/**
 * Phase 4K-5 against the Firestore + Storage emulators (nothing mocked): the newsletter offer saves
 * through the rules, and `--board-copy` fills review labels, card notes and the support questions once.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { doc, setDoc } from 'firebase/firestore';
import { getAdminBucket, getAdminDb } from '../../server/firestoreAdmin';
import { importLaunchPack, readLaunchPack } from '../../../scripts/catalog/importLaunchPack';
import { clearFirestore, getData } from './helpers';
import { clientFor, deleteClientApps } from './clientApps';

const ADMIN = { uid: 'admin-uid', email: 'owner@example.com', admin: true };
beforeEach(async () => {
  await clearFirestore();
  await getAdminDb().collection('customers').doc(ADMIN.uid).set({ role: 'admin' });
});
afterAll(deleteClientApps);

it('settings/store accepts a short newsletter offer from an admin only', async () => {
  const ref = (who?: any) => doc(clientFor(who).db, 'settings', 'store');
  await setDoc(ref(ADMIN), { newsletterOffer: '5% off your first order' });
  expect((await getData('settings', 'store'))!.newsletterOffer).toBe('5% off your first order');
  await expect(setDoc(ref(ADMIN), { newsletterOffer: 'x'.repeat(81) })).rejects.toMatchObject({ code: 'permission-denied' });
  await expect(setDoc(ref(), { newsletterOffer: 'free' })).rejects.toMatchObject({ code: 'permission-denied' });
});

describe('--board-copy', () => {
  it('fills labels, card notes and support questions, then keeps the owner\'s versions', async () => {
    const full = readLaunchPack('launch-pack');
    const reviews = full.reviews.slice(0, 2).map((r) => ({ ...r, productIds: [] })); // only the carousel is in this pack
    const pack = { ...full, products: full.products.filter((p) => p.id === 'carousel'), variants: full.variants.filter((v) => v.productId === 'carousel'), reviews, journal: [], infoPages: [], box: undefined };
    const db = getAdminDb();
    await db.collection('products').doc('carousel').set({ name: 'Carousel', price: 777, callouts: [], stage: { title: 'Mine', script: 'Own' } });
    const ids = reviews.map((r) => `owner-import-${r.id}`);
    await db.collection('reviews').doc(ids[0]).set({ body: 'a', status: 'approved' });
    await db.collection('reviews').doc(ids[1]).set({ body: 'b', status: 'pending', label: 'Owner label' });
    const go = () => importLaunchPack({ db, bucket: getAdminBucket() as any, pack: pack as any, apply: true, boardCopyOnly: true });
    await go();
    expect(await getData('products', 'carousel')).toMatchObject({ name: 'Carousel', price: 777, callouts: [], stage: { title: 'Mine', script: 'Own', note: 'Sculptural keepsake' } });
    const first = await getData('reviews', ids[0]);
    expect(first!.label).toBeTruthy();
    expect(first).toMatchObject({ body: 'a', status: 'approved' });
    expect((await getData('reviews', ids[1]))!.label).toBe('Owner label');
    expect(await getData('pages', 'support-faq')).toMatchObject({ type: 'faq', published: true });
    await db.collection('pages').doc('support-faq').update({ body: 'Owner text' });
    const again = await go();
    expect(again.products.unchanged).toEqual(['carousel']);
    expect(again.pages.create).not.toContain('support-faq');
    expect((await getData('pages', 'support-faq'))!.body).toBe('Owner text');
  });
});
