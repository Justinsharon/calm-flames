/**
 * Newsletter: sign-up, welcome email, unsubscribe, Resend webhook and the catch-up sync.
 *
 * Firestore `newsletterSubscribers/{sha256(email)}` is the record and is always written first:
 *   email, source, createdAt, status, statusChangedAt, welcomeEmail {status, at}
 *   resendContactId, resendAudienceId, resendStatus (what Resend was last told), syncedAt, syncError
 * Resend is a copy. If it fails, the sign-up or unsubscribe still stands, `syncError` is recorded
 * and `npm run newsletter:sync -- --apply` finishes the job. Logs never contain addresses.
 */
import crypto from 'crypto';
import { getAdminDb } from './firestoreAdmin';
import { getStoreSettings } from './catalogService';
import { getMailer, type MailMessage, type Mailer } from './mailer';
import { getResendContacts, type ResendContacts } from './resendContacts';
import { publicOrigin } from './siteIndex';
import { safeEqual } from './safeCompare';
import type { SubscriberRow, SubscriberStatus } from '../lib/newsletter';

const COLLECTION = 'newsletterSubscribers';
export const subscriberId = (email: string) => crypto.createHash('sha256').update(email).digest('hex');
const subscriberRef = (id: string) => getAdminDb().collection(COLLECTION).doc(id);
/** Records from before this feature have no status: they signed up, so they are subscribed. */
const statusOf = (d: any): SubscriberStatus => (d?.status === 'unsubscribed' ? 'unsubscribed' : 'subscribed');
const errText = (e: any) => String(e?.message || e).slice(0, 200);

// ---- unsubscribe token: <subscriber id>.<HMAC>; carries no address ----
function newsletterSecret(env: NodeJS.ProcessEnv = process.env): string | null {
  const s = env.NEWSLETTER_SECRET;
  return s && s.length >= 16 ? s : null;
}
const sign = (id: string, secret: string) => crypto.createHmac('sha256', secret).update(`newsletter-unsubscribe:${id}`).digest('base64url');
export const unsubscribeToken = (email: string, secret: string) => `${subscriberId(email)}.${sign(subscriberId(email), secret)}`;

/** Subscriber ID for a genuine token, else null. */
export function readUnsubscribeToken(token: unknown, secret: string | null): string | null {
  if (!secret || typeof token !== 'string') return null;
  const m = /^([0-9a-f]{64})\.([\w-]{43})$/.exec(token);
  return m && safeEqual(m[2], sign(m[1], secret)) ? m[1] : null;
}

// ---- welcome email ----
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function welcomeEmail(to: string, o: { origin: string; token: string; offer?: string }): MailMessage {
  const shop = `${o.origin}/shop`;
  const privacy = `${o.origin}/info#privacy`;
  const unsubscribe = `${o.origin}/unsubscribe?t=${o.token}`;
  const offer = o.offer ? `Your welcome offer: ${o.offer.replace(/\.$/, '')}.` : '';
  const text = [
    'Welcome to The Calm Flame.', '',
    "Thank you for joining our letters from the studio. We'll write when there is a new scent or an offer worth sharing.", '',
    ...(offer ? [offer, ''] : []),
    `See our candles: ${shop}`, '',
    'The Calm Flame', '',
    `You are receiving this because you signed up on our website. Unsubscribe: ${unsubscribe}`,
    `Privacy: ${privacy}`
  ].join('\n');
  const html = `<div style="font-family:Georgia,serif;color:#3A2226;max-width:560px">
<p style="font-size:22px">Welcome to The Calm Flame.</p>
<p>Thank you for joining our letters from the studio. We'll write when there is a new scent or an offer worth sharing.</p>
${offer ? `<p><strong>${esc(offer)}</strong></p>\n` : ''}<p><a href="${esc(shop)}" style="color:#7B1E2E">See our candles</a></p>
<p>The Calm Flame</p>
<p style="font-size:12px;color:#7A6266">You are receiving this because you signed up on our website. <a href="${esc(unsubscribe)}" style="color:#7A6266">Unsubscribe</a> · <a href="${esc(privacy)}" style="color:#7A6266">Privacy</a></p></div>`;
  return {
    to,
    subject: 'Welcome to The Calm Flame',
    text,
    html,
    headers: { 'List-Unsubscribe': `<${unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
  };
}

export interface NewsletterDeps {
  contacts: ResendContacts | null;
  mailer: Mailer | null;
  secret: string | null;
  origin: string | null;
  offer: () => Promise<string | undefined>;
}
export const defaultDeps = (): NewsletterDeps => ({
  contacts: getResendContacts(),
  mailer: getMailer(),
  secret: newsletterSecret(),
  origin: publicOrigin() || null,
  offer: async () => (await getStoreSettings()).newsletterOffer
});

// ---- copy one subscriber to Resend ----
/**
 * Bring Resend in line with the record and note the result on it. Never throws. `optIn` only for
 * somebody who has just signed up; without it an unsubscribe made in Resend wins and is copied back.
 */
async function pushToResend(id: string, email: string, status: SubscriberStatus, contacts: ResendContacts, optIn: boolean, contactId?: string): Promise<boolean> {
  const ref = subscriberRef(id);
  const now = () => new Date().toISOString();
  try {
    const done: Record<string, unknown> = { resendAudienceId: contacts.audienceId, resendStatus: status, syncError: null };
    let unsubscribedInResend = false;
    if (status === 'unsubscribed') await contacts.unsubscribe(contactId || email);
    else {
      const c = await contacts.add(email, optIn);
      done.resendContactId = c.id;
      unsubscribedInResend = c.unsubscribed;
      if (c.unsubscribed) done.resendStatus = 'unsubscribed';
    }
    await getAdminDb().runTransaction(async (tx) => {
      const d = (await tx.get(ref)).data();
      if (!d) return;
      const flip = unsubscribedInResend && statusOf(d) === 'subscribed';
      tx.update(ref, { ...done, status: flip ? 'unsubscribed' : statusOf(d), syncedAt: now(), ...(flip ? { statusChangedAt: now() } : {}) });
    });
    return true;
  } catch (e) {
    console.error(`[newsletter] Resend sync failed for ${id.slice(0, 8)}:`, errText(e));
    await ref.update({ syncError: errText(e), syncErrorAt: now() }).catch(() => {});
    return false;
  }
}

async function sendWelcome(id: string, email: string, deps: NewsletterDeps): Promise<void> {
  const { mailer, secret, origin } = deps;
  if (!mailer || !secret || !origin) {
    console.log('[newsletter] Welcome email skipped (needs the mailer, NEWSLETTER_SECRET and PUBLIC_SITE_URL).');
    return;
  }
  const mark = (status: string) => subscriberRef(id).update({ welcomeEmail: { status, at: new Date().toISOString() } });
  try {
    // Unreadable settings = no offer is mentioned; the welcome still goes out.
    const offer = await deps.offer().catch(() => undefined);
    await mailer.send(welcomeEmail(email, { origin, offer, token: unsubscribeToken(email, secret) }));
    await mark('sent');
  } catch (e) {
    console.error(`[newsletter] Welcome email failed for ${id.slice(0, 8)}:`, errText(e));
    await mark('failed').catch(() => {});
  }
}

// ---- sign-up ----
/**
 * Save the sign-up, then copy it to Resend and send the welcome. Throws only if Firestore cannot
 * save it. Somebody who had unsubscribed and signs up again is subscribed again, without a second
 * welcome. Resend gets at most `waitMs` before the visitor is answered.
 */
export async function subscribe(email: string, deps: NewsletterDeps = defaultDeps(), waitMs = 8000): Promise<'new' | 'existing' | 'returned'> {
  const id = subscriberId(email);
  const ref = subscriberRef(id);
  const result = await getAdminDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const now = new Date().toISOString();
    if (!snap.exists) {
      tx.create(ref, { email, source: 'storefront', status: 'subscribed', statusChangedAt: now, createdAt: now });
      return 'new' as const;
    }
    if (statusOf(snap.data()) === 'subscribed') return 'existing' as const;
    tx.update(ref, { status: 'subscribed', statusChangedAt: now });
    return 'returned' as const;
  });
  if (result === 'existing') return result;
  const work: Promise<unknown>[] = [];
  if (deps.contacts) work.push(pushToResend(id, email, 'subscribed', deps.contacts, true));
  else console.log('[newsletter] RESEND_API_KEY or RESEND_AUDIENCE_ID unset; saved in Firestore only.');
  if (result === 'new') work.push(sendWelcome(id, email, deps));
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([Promise.all(work), new Promise((r) => (timer = setTimeout(r, waitMs)))]);
  clearTimeout(timer);
  return result;
}

// ---- unsubscribe ----
/** 'invalid' = not a genuine link. Throws if Firestore cannot save the change. Safe to repeat. */
export async function unsubscribe(token: unknown, deps: Pick<NewsletterDeps, 'contacts' | 'secret'> = defaultDeps()): Promise<'done' | 'invalid'> {
  const id = readUnsubscribeToken(token, deps.secret);
  if (!id) return 'invalid';
  const ref = subscriberRef(id);
  const cur = await getAdminDb().runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data();
    if (d && statusOf(d) === 'subscribed') {
      const now = new Date().toISOString();
      tx.update(ref, { status: 'unsubscribed', statusChangedAt: now, unsubscribedAt: now });
    }
    return d;
  });
  if (cur && deps.contacts && (cur.resendStatus !== 'unsubscribed' || cur.syncError)) {
    await pushToResend(id, cur.email, 'unsubscribed', deps.contacts, false, cur.resendContactId);
  }
  return 'done';
}

// ---- Resend webhook (signed by Svix) ----
/** Check svix-id / svix-timestamp / svix-signature over the raw body; 5 minutes' tolerance. */
export function verifyResendWebhook(raw: Buffer | undefined, headers: Record<string, unknown>, secret: string, now = Date.now()): boolean {
  const id = headers['svix-id'];
  const ts = headers['svix-timestamp'];
  const sigs = headers['svix-signature'];
  if (!raw || typeof id !== 'string' || typeof ts !== 'string' || typeof sigs !== 'string') return false;
  if (!/^\d+$/.test(ts) || Math.abs(now / 1000 - Number(ts)) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  if (!key.length) return false;
  const want = crypto.createHmac('sha256', key).update(`${id}.${ts}.`).update(raw).digest('base64');
  return sigs.split(' ').some((s) => s.startsWith('v1,') && safeEqual(s.slice(3), want));
}

/**
 * contact.updated → Firestore. Events older than the last change here are ignored (they can arrive
 * late), and "subscribed" is accepted only if Resend had been told about the unsubscribe, so an
 * unrelated edit can never re-subscribe somebody whose unsubscribe has not reached Resend yet.
 */
export async function applyResendEvent(event: any): Promise<boolean> {
  const c = event?.data;
  if (event?.type !== 'contact.updated' || typeof c?.email !== 'string' || typeof c.unsubscribed !== 'boolean') return false;
  const at = Date.parse(c.updated_at || event.created_at || '');
  if (!Number.isFinite(at)) return false;
  const next: SubscriberStatus = c.unsubscribed ? 'unsubscribed' : 'subscribed';
  const ref = subscriberRef(subscriberId(c.email.trim().toLowerCase()));
  return getAdminDb().runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data();
    if (!d || statusOf(d) === next) return false;
    if (at < Date.parse(d.statusChangedAt || d.createdAt || 0)) return false;
    if (next === 'subscribed' && d.resendStatus !== 'unsubscribed') return false;
    const iso = new Date(at).toISOString();
    tx.update(ref, { status: next, statusChangedAt: iso, resendStatus: next, syncError: null, ...(next === 'unsubscribed' ? { unsubscribedAt: iso } : {}) });
    return true;
  });
}

// ---- admin list ----
export async function listSubscribers(): Promise<SubscriberRow[]> {
  const snap = await getAdminDb().collection(COLLECTION).get();
  return snap.docs
    .map((s) => s.data())
    .map((d) => ({ email: String(d.email || ''), createdAt: String(d.createdAt || ''), status: statusOf(d), source: String(d.source || ''), ...(d.syncError ? { syncError: String(d.syncError) } : {}) }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// ---- catch-up sync (npm run newsletter:sync) ----
/** Does Resend still need to hear about this record? */
export function needsSync(d: any, audienceId: string | null): boolean {
  if (statusOf(d) === 'unsubscribed') return d.resendStatus !== 'unsubscribed' && Boolean(d.resendContactId || d.syncError);
  return !d.resendContactId || Boolean(d.syncError) || d.resendStatus !== 'subscribed' || (audienceId !== null && d.resendAudienceId !== audienceId);
}

export async function syncSubscribers({ apply, contacts, pauseMs = 350 }: { apply: boolean; contacts: ResendContacts | null; pauseMs?: number }) {
  if (apply && !contacts) throw new Error('Set RESEND_API_KEY and RESEND_AUDIENCE_ID first.');
  const snap = await getAdminDb().collection(COLLECTION).get();
  const due = snap.docs.filter((s) => s.data().email && needsSync(s.data(), contacts?.audienceId ?? null));
  const report = { total: snap.size, upToDate: snap.size - due.length, toAdd: 0, toUnsubscribe: 0, synced: 0, failed: 0 };
  for (const s of due) {
    const d = s.data();
    const status = statusOf(d);
    report[status === 'subscribed' ? 'toAdd' : 'toUnsubscribe']++;
    if (!apply) continue;
    // A person who returned after unsubscribing has newer consent than Resend knows about.
    const returned = status === 'subscribed' && Boolean(d.unsubscribedAt) && d.statusChangedAt > d.unsubscribedAt;
    report[(await pushToResend(s.id, d.email, status, contacts!, returned, d.resendContactId)) ? 'synced' : 'failed']++;
    await new Promise((r) => setTimeout(r, pauseMs)); // up to 3 calls each; Resend allows 10 a second
  }
  return report;
}
