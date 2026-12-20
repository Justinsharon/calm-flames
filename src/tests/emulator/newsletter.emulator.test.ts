/**
 * Newsletter against the Firestore emulator (real transactions and rules). Mocked: Resend (a fake
 * contacts API and mailer) and the ID-token check, as the suite has no Auth emulator; the admin role is
 * still read from Firestore.
 */
import { beforeEach, afterAll, describe, expect, it, vi } from 'vitest';
import crypto from 'crypto';
import request from 'supertest';
import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
vi.mock('firebase-admin/auth', async (orig) => ({
  ...(await orig<object>()),
  getAuth: () => ({ verifyIdToken: async (t: string) => { if (!t.startsWith('uid:')) throw new Error('bad token'); return { uid: t.slice(4) }; } })
}));
import { app } from '../../../server';
import { getAdminDb } from '../../server/firestoreAdmin';
import { applyResendEvent, subscribe, subscriberId, syncSubscribers, unsubscribe, unsubscribeToken, type NewsletterDeps } from '../../server/newsletter';
import type { MailMessage } from '../../server/mailer';
import { clearFirestore, getData } from './helpers';
import { clientFor, deleteClientApps } from './clientApps';

const SECRET = 'a-long-test-secret-value';
const EMAIL = 'asha@example.com';
const ID = subscriberId(EMAIL);
const record = (id = ID) => getData('newsletterSubscribers', id);

function fakes({ down = false, offer = undefined as string | undefined } = {}) {
  const list = new Map<string, { id: string; unsubscribed: boolean }>();
  const mails: MailMessage[] = [];
  const state = { down, calls: 0, savedFirst: undefined as any };
  const deps: NewsletterDeps = {
    contacts: {
      audienceId: 'aud',
      add: async (email, optIn) => {
        state.calls++;
        state.savedFirst ??= await record(subscriberId(email));
        if (state.down) throw new Error('Resend responded 503');
        const c = list.get(email) || { id: `c-${email}`, unsubscribed: false };
        if (optIn) c.unsubscribed = false;
        list.set(email, c);
        return { ...c };
      },
      unsubscribe: async (key) => {
        state.calls++;
        if (state.down) throw new Error('Resend responded 503');
        for (const [email, c] of list) if (email === key || c.id === key) c.unsubscribed = true;
      }
    },
    mailer: { name: 'fake', send: async (m) => { if (state.down) throw new Error('Resend responded 503'); mails.push(m); } },
    secret: SECRET,
    origin: 'https://shop.example',
    offer: async () => offer
  };
  return { deps, list, mails, state };
}

beforeEach(async () => {
  await clearFirestore();
  await getAdminDb().doc('customers/admin').set({ role: 'admin' });
  await getAdminDb().doc('customers/shopper').set({ role: 'customer' });
});
afterAll(deleteClientApps);

describe('sign-up', () => {
  it('stores the subscriber, then syncs to Resend and sends one welcome', async () => {
    const f = fakes({ offer: '5% off your first order' });
    expect(await subscribe(EMAIL, f.deps)).toBe('new');
    expect(f.state.savedFirst).toMatchObject({ email: EMAIL, status: 'subscribed' });
    expect(await record()).toMatchObject({ status: 'subscribed', source: 'storefront', resendContactId: `c-${EMAIL}`, resendStatus: 'subscribed', syncError: null, welcomeEmail: { status: 'sent' } });
    expect(f.mails[0].text).toContain('5% off your first order');
    expect(await subscribe(EMAIL, f.deps)).toBe('existing');
    expect([f.mails.length, f.state.calls]).toEqual([1, 1]);
  });
  it('a Resend failure still subscribes and records the error', async () => {
    const f = fakes({ down: true });
    expect(await subscribe(EMAIL, f.deps)).toBe('new');
    expect(await record()).toMatchObject({ status: 'subscribed', syncError: 'Resend responded 503', welcomeEmail: { status: 'failed' } });
  });
  it('a slow Resend does not hold up the visitor', async () => {
    const f = fakes();
    f.deps.contacts!.add = () => new Promise(() => {});
    const t = Date.now();
    expect(await subscribe(EMAIL, f.deps, 100)).toBe('new');
    expect(Date.now() - t).toBeLessThan(3000);
  });
  it('with nothing configured it saves in Firestore only', async () => {
    expect(await subscribe(EMAIL, { contacts: null, mailer: null, secret: null, origin: null, offer: async () => undefined })).toBe('new');
    expect((await record())!.welcomeEmail).toBeUndefined();
  });
});

describe('unsubscribe', () => {
  it('a valid token updates Firestore and Resend; coming back re-subscribes without a second welcome', async () => {
    const f = fakes();
    await subscribe(EMAIL, f.deps);
    expect(await unsubscribe(unsubscribeToken(EMAIL, SECRET), f.deps)).toBe('done');
    expect(await record()).toMatchObject({ status: 'unsubscribed', resendStatus: 'unsubscribed' });
    expect(f.list.get(EMAIL)!.unsubscribed).toBe(true);
    const calls = f.state.calls;
    expect(await unsubscribe(unsubscribeToken(EMAIL, SECRET), f.deps)).toBe('done');
    expect(f.state.calls).toBe(calls);
    expect(await subscribe(EMAIL, f.deps)).toBe('returned');
    expect([(await record())!.status, f.list.get(EMAIL)!.unsubscribed, f.mails.length]).toEqual(['subscribed', false, 1]);
  });
  it('a tampered token changes nothing', async () => {
    const f = fakes();
    await subscribe(EMAIL, f.deps);
    const mac = unsubscribeToken('ravi@example.com', SECRET).split('.')[1];
    expect(await unsubscribe(`${ID}.${mac}`, f.deps)).toBe('invalid');
    expect((await record())!.status).toBe('subscribed');
  });
  it('the link in the email works over HTTP', async () => {
    await subscribe(EMAIL, fakes().deps);
    vi.stubEnv('NEWSLETTER_SECRET', SECRET);
    const r = await request(app).get(`/unsubscribe?t=${unsubscribeToken(EMAIL, SECRET)}`);
    vi.unstubAllEnvs();
    expect([r.status, r.headers.location]).toEqual([303, '/unsubscribe?status=done']);
    expect((await record())!.status).toBe('unsubscribed');
  });
  it('a failed Resend call keeps the unsubscribe, and a stray contact edit cannot undo it', async () => {
    const f = fakes();
    await subscribe(EMAIL, f.deps);
    f.state.down = true;
    expect(await unsubscribe(unsubscribeToken(EMAIL, SECRET), f.deps)).toBe('done');
    expect(await record()).toMatchObject({ status: 'unsubscribed', syncError: 'Resend responded 503' });
    const later = new Date(Date.now() + 60_000).toISOString();
    expect(await applyResendEvent({ type: 'contact.updated', data: { email: EMAIL, unsubscribed: false, updated_at: later } })).toBe(false);
    f.state.down = false;
    expect(await syncSubscribers({ apply: true, contacts: f.deps.contacts, pauseMs: 0 })).toMatchObject({ toUnsubscribe: 1, synced: 1 });
    expect(f.list.get(EMAIL)!.unsubscribed).toBe(true);
  });
});

describe('Resend webhook', () => {
  const event = (unsubscribed: boolean, offsetMs: number, email = EMAIL) => ({ type: 'contact.updated', data: { email, unsubscribed, updated_at: new Date(Date.now() + offsetMs).toISOString() } });
  it('follows a broadcast unsubscribe, ignores late events, other types and strangers', async () => {
    await subscribe(EMAIL, fakes().deps);
    expect(await applyResendEvent(event(true, -60_000))).toBe(false);
    expect(await applyResendEvent(event(true, 1000, 'stranger@example.com'))).toBe(false);
    expect(await applyResendEvent({ ...event(true, 1000), type: 'contact.deleted' })).toBe(false);
    expect(await applyResendEvent(event(true, 1000))).toBe(true);
    expect((await record())!.status).toBe('unsubscribed');
    expect(await applyResendEvent(event(false, 2000))).toBe(true); // re-subscribed in Resend
    expect((await record())!.status).toBe('subscribed');
  });
  it('a signed request is applied over HTTP', async () => {
    await subscribe(EMAIL, fakes().deps);
    const key = crypto.randomBytes(24);
    vi.stubEnv('RESEND_WEBHOOK_SECRET', `whsec_${key.toString('base64')}`);
    const body = JSON.stringify(event(true, 1000));
    const ts = String(Math.floor(Date.now() / 1000));
    const r = await request(app).post('/api/hooks/resend').set('Content-Type', 'application/json').set('svix-id', 'm1').set('svix-timestamp', ts)
      .set('svix-signature', `v1,${crypto.createHmac('sha256', key).update(`m1.${ts}.${body}`).digest('base64')}`).send(body);
    vi.unstubAllEnvs();
    expect(r.body).toEqual({ ok: true, applied: true });
    expect((await record())!.status).toBe('unsubscribed');
  });
});

it('the list is for admins only: the server checks the role and the rules close the collection', async () => {
  await subscribe(EMAIL, fakes().deps);
  const get = (auth?: string) => { const r = request(app).get('/api/admin/newsletter/subscribers'); return auth ? r.set('Authorization', auth) : r; };
  expect((await get()).status).toBe(401);
  expect((await get('Bearer nonsense')).status).toBe(401);
  expect((await get('Bearer uid:shopper')).status).toBe(403);
  const ok = await get('Bearer uid:admin');
  expect(ok.status).toBe(200);
  expect(ok.body.subscribers).toEqual([{ email: EMAIL, createdAt: expect.any(String), status: 'subscribed', source: 'storefront' }]);
  for (const who of [undefined, { uid: 'shopper' }, { uid: 'admin', admin: true }]) {
    const { db } = clientFor(who as any);
    await expect(getDocs(collection(db, 'newsletterSubscribers'))).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(getDoc(doc(db, 'newsletterSubscribers', ID))).rejects.toMatchObject({ code: 'permission-denied' });
  }
});

describe('newsletter:sync', () => {
  it('dry run writes nothing; apply copies older records once; running again does nothing', async () => {
    const col = getAdminDb().collection('newsletterSubscribers');
    for (const e of [EMAIL, 'ravi@example.com']) await col.doc(subscriberId(e)).set({ email: e, source: 'storefront', createdAt: '2026-11-01T00:00:00.000Z' });
    const f = fakes();
    f.list.set('ravi@example.com', { id: 'c-ravi', unsubscribed: true }); // unsubscribed in Resend earlier
    expect(await syncSubscribers({ apply: false, contacts: null })).toMatchObject({ total: 2, toAdd: 2, synced: 0 });
    expect((await record())!.resendContactId).toBeUndefined();
    expect(await syncSubscribers({ apply: true, contacts: f.deps.contacts, pauseMs: 0 })).toMatchObject({ toAdd: 2, synced: 2, failed: 0 });
    expect(await record()).toMatchObject({ status: 'subscribed', resendContactId: `c-${EMAIL}` });
    expect((await record(subscriberId('ravi@example.com')))!.status).toBe('unsubscribed'); // never re-subscribed by a sync
    const before = [await record(), f.state.calls];
    expect(await syncSubscribers({ apply: true, contacts: f.deps.contacts, pauseMs: 0 })).toMatchObject({ upToDate: 2, toAdd: 0, toUnsubscribe: 0, synced: 0 });
    expect([await record(), f.state.calls]).toEqual(before);
    expect(f.mails).toHaveLength(0);
  });
});
