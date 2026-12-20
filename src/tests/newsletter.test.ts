/** Newsletter unit tests: no network, Firestore off. Resend is a fake fetch. */
import crypto from 'crypto';
import { describe, it, expect, vi, afterEach } from 'vitest';
import request from 'supertest';
import { app } from '../../server';
import { needsSync, readUnsubscribeToken, subscriberId, unsubscribeToken, verifyResendWebhook, welcomeEmail } from '../server/newsletter';
import { getResendContacts } from '../server/resendContacts';
import { getMailer } from '../server/mailer';
import { searchSubscribers, subscribersCsv } from '../lib/newsletter';

const SECRET = 'a-long-test-secret-value';
const row = (email: string, extra = {}) => ({ email, createdAt: '2026-12-20T10:00:00.000Z', status: 'subscribed' as const, source: 'storefront', ...extra });
afterEach(() => vi.unstubAllEnvs());

describe('unsubscribe token', () => {
  const t = unsubscribeToken('asha@example.com', SECRET);
  it('a genuine token names its subscriber and carries no address', () => {
    expect(readUnsubscribeToken(t, SECRET)).toBe(subscriberId('asha@example.com'));
    expect(t).not.toContain('asha');
  });
  it('tampered, swapped, foreign and malformed tokens are refused', () => {
    const [id, mac] = t.split('.');
    const other = unsubscribeToken('ravi@example.com', SECRET);
    expect(readUnsubscribeToken(`${id}.${(mac[0] === 'A' ? 'B' : 'A') + mac.slice(1)}`, SECRET)).toBeNull();
    expect(readUnsubscribeToken(`${other.split('.')[0]}.${mac}`, SECRET)).toBeNull();
    expect(readUnsubscribeToken(unsubscribeToken('asha@example.com', 'another-long-secret-value'), SECRET)).toBeNull();
    for (const bad of ['', id, 'x.y', undefined, ['a'], `${t}x`]) expect(readUnsubscribeToken(bad, SECRET)).toBeNull();
    expect(readUnsubscribeToken(t, null)).toBeNull();
  });
});

describe('welcome email', () => {
  const o = { origin: 'https://thecalmflames.com', token: 'tok' };
  it('mentions an offer only when the owner set one, and escapes it', () => {
    const none = welcomeEmail('a@b.co', o);
    expect(none.text + none.html).not.toMatch(/offer:|%/i);
    const some = welcomeEmail('a@b.co', { ...o, offer: '5% off <b>today</b>.' });
    expect(some.text).toContain('Your welcome offer: 5% off <b>today</b>.');
    expect(some.html).toContain('5% off &lt;b&gt;today&lt;/b&gt;.');
  });
  it('has the unsubscribe link in the body and the one-click headers, which reach Resend', async () => {
    const m = welcomeEmail('a@b.co', o);
    expect(m.html).toContain('https://thecalmflames.com/unsubscribe?t=tok');
    const f = vi.fn(async (_url: any, _init?: any) => new Response('{}'));
    await getMailer({ MAIL_PROVIDER: 'resend', RESEND_API_KEY: 'k', MAIL_FROM: 'Shop <s@b.co>' } as any, f as any)!.send(m);
    expect(JSON.parse(f.mock.calls[0][1].body)).toMatchObject({ from: 'Shop <s@b.co>', headers: { 'List-Unsubscribe': '<https://thecalmflames.com/unsubscribe?t=tok>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
  });
});

describe('Resend contacts API', () => {
  const env = { RESEND_API_KEY: 'key', RESEND_AUDIENCE_ID: 'aud' } as any;
  const fake = (...answers: [number, unknown][]) => {
    const calls: string[] = [];
    const f = (async (url: string, init: any) => {
      calls.push(`${init.method} ${url.replace('https://api.resend.com', '')}${init.body ? ` ${init.body}` : ''}`);
      const [status, body] = answers.shift() || [200, {}];
      if (status === 0) throw new TypeError('network');
      return new Response(JSON.stringify(body), { status });
    }) as typeof fetch;
    return { calls, api: getResendContacts(env, f, { attempts: 2, retryMs: 1 })! };
  };
  it('is off without a key or an audience', () => {
    expect(getResendContacts({ RESEND_API_KEY: 'k' } as any)).toBeNull();
    expect(getResendContacts({ RESEND_AUDIENCE_ID: 'a' } as any)).toBeNull();
  });
  it('creates a missing contact inside the audience', async () => {
    const { calls, api } = fake([404, {}], [201, { id: 'c1' }]);
    expect(await api.add('a@b.co', true)).toEqual({ id: 'c1', unsubscribed: false });
    expect(calls).toEqual(['GET /contacts/a%40b.co', 'POST /contacts {"email":"a@b.co","unsubscribed":false,"segments":[{"id":"aud"}]}']);
  });
  it('lifts an old unsubscribe only for a fresh sign-up', async () => {
    const a = fake([200, { id: 'c1', unsubscribed: true }], [200, {}], [409, {}]);
    expect(await a.api.add('a@b.co', true)).toEqual({ id: 'c1', unsubscribed: false });
    expect(a.calls[1]).toBe('PATCH /contacts/a%40b.co {"unsubscribed":false}');
    const b = fake([200, { id: 'c1', unsubscribed: true }], [200, {}]);
    expect(await b.api.add('a@b.co', false)).toEqual({ id: 'c1', unsubscribed: true });
    expect(b.calls.some((c) => c.startsWith('PATCH'))).toBe(false);
  });
  it('retries network errors, 429 and 5xx, then gives up; 4xx fails at once', async () => {
    const ok = fake([0, {}], [200, {}]);
    await ok.api.unsubscribe('c1');
    expect(ok.calls).toHaveLength(2);
    const down = fake([503, {}], [429, {}]);
    await expect(down.api.unsubscribe('c1')).rejects.toThrow('429');
    const denied = fake([403, {}]);
    await expect(denied.api.unsubscribe('c1')).rejects.toThrow('403');
    expect(denied.calls).toHaveLength(1);
    await fake([404, {}]).api.unsubscribe('gone'); // not in Resend: nothing to do
  });
});

describe('webhook signature', () => {
  const key = crypto.randomBytes(24);
  const secret = `whsec_${key.toString('base64')}`;
  const raw = Buffer.from('{"type":"contact.updated"}');
  const now = 1_800_000_000_000;
  const headers = (ts = String(now / 1000), body = raw) => ({ 'svix-id': 'msg_1', 'svix-timestamp': ts, 'svix-signature': `v1,AAAA v1,${crypto.createHmac('sha256', key).update(`msg_1.${ts}.${body}`).digest('base64')}` });
  it('accepts a signed body; refuses a changed body, old timestamp, wrong secret or missing header', () => {
    expect(verifyResendWebhook(raw, headers(), secret, now)).toBe(true);
    expect(verifyResendWebhook(Buffer.from('{}'), headers(), secret, now)).toBe(false);
    expect(verifyResendWebhook(raw, headers(String(now / 1000 - 600)), secret, now)).toBe(false);
    expect(verifyResendWebhook(raw, headers(), 'whsec_b3RoZXI=', now)).toBe(false);
    expect(verifyResendWebhook(raw, { ...headers(), 'svix-signature': undefined }, secret, now)).toBe(false);
  });
  it('the endpoint answers 503 without a secret and 401 for a bad signature', async () => {
    vi.stubEnv('RESEND_WEBHOOK_SECRET', '');
    expect((await request(app).post('/api/hooks/resend').send({})).status).toBe(503);
    vi.stubEnv('RESEND_WEBHOOK_SECRET', secret);
    expect((await request(app).post('/api/hooks/resend').send({})).status).toBe(401);
  });
});

describe('admin list helpers', () => {
  it('searches email, status and source', () => {
    const rows = [row('asha@example.com'), row('ravi@example.com', { status: 'unsubscribed' })];
    expect(searchSubscribers(rows, ' RAVI ').map((r) => r.email)).toEqual(['ravi@example.com']);
    expect(searchSubscribers(rows, 'unsub')).toHaveLength(1);
    expect(searchSubscribers(rows, '')).toHaveLength(2);
  });
  it('CSV quotes cells and disarms spreadsheet formulas', () => {
    const csv = subscribersCsv([row('=cmd@x.co', { source: 'a"b' })]).split('\r\n');
    expect(csv[0]).toBe('"Email","Date","Status","Source"');
    expect(csv[1]).toBe(`"'=cmd@x.co","2026-12-20T10:00:00.000Z","subscribed","a""b"`);
  });
});

it('needsSync: older records, errors, a new audience and unsent unsubscribes are due; settled ones are not', () => {
  const ok = { resendContactId: 'c', resendAudienceId: 'aud', resendStatus: 'subscribed', status: 'subscribed' };
  expect(needsSync(ok, 'aud')).toBe(false);
  expect(needsSync({ email: 'a@b.co' }, 'aud')).toBe(true);
  expect(needsSync({ ...ok, syncError: 'x' }, 'aud')).toBe(true);
  expect(needsSync(ok, 'other')).toBe(true);
  expect(needsSync({ ...ok, status: 'unsubscribed' }, 'aud')).toBe(true);
  expect(needsSync({ ...ok, status: 'unsubscribed', resendStatus: 'unsubscribed' }, 'aud')).toBe(false);
  expect(needsSync({ status: 'unsubscribed' }, 'aud')).toBe(false); // Resend never had them
});

describe('unsubscribe URL', () => {
  it('a bad link redirects to the page without its token; one-click POST answers 400', async () => {
    vi.stubEnv('NEWSLETTER_SECRET', SECRET);
    const r = await request(app).get('/unsubscribe?t=nope');
    expect([r.status, r.headers.location, r.headers['x-robots-tag']]).toEqual([303, '/unsubscribe?status=invalid', 'noindex']);
    expect((await request(app).post('/unsubscribe?t=nope')).status).toBe(400);
  });
  it('a genuine link while the database is down says so instead of claiming success', async () => {
    vi.stubEnv('NEWSLETTER_SECRET', SECRET);
    const r = await request(app).get(`/unsubscribe?t=${unsubscribeToken('a@b.co', SECRET)}`);
    expect(r.headers.location).toBe('/unsubscribe?status=error');
  });
});
