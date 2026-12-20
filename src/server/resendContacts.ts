/**
 * Resend contacts (marketing list) over its REST API. Resend now calls an Audience a "Segment" and
 * has deprecated /audiences: contacts are global and belong to segments, so RESEND_AUDIENCE_ID holds
 * the segment ID (docs/newsletter.md). Off (null) unless RESEND_API_KEY and RESEND_AUDIENCE_ID are set.
 */
export interface ResendContacts {
  audienceId: string;
  /**
   * Make sure the contact exists and is in the audience. `optIn` = the person has just signed up, so
   * an earlier unsubscribe in Resend is lifted; otherwise it is left alone and reported back.
   */
  add(email: string, optIn: boolean): Promise<{ id: string; unsubscribed: boolean }>;
  /** Unsubscribe by contact ID or email. A contact Resend does not have is already done. */
  unsubscribe(idOrEmail: string): Promise<void>;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function getResendContacts(
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
  { attempts = 2, retryMs = 500 }: { attempts?: number; retryMs?: number } = {}
): ResendContacts | null {
  const key = env.RESEND_API_KEY;
  const audienceId = env.RESEND_AUDIENCE_ID;
  if (!key || !audienceId) return null;

  /** One API call; network errors, 429 and 5xx are tried again. Other answers are returned. */
  const call = async (method: string, path: string, body?: unknown): Promise<{ status: number; data: any }> => {
    for (let n = 1; ; n++) {
      let retryAfter = 0;
      let problem: string;
      try {
        const r = await fetchImpl(`https://api.resend.com${path}`, {
          method,
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          ...(body ? { body: JSON.stringify(body) } : {}),
          signal: AbortSignal.timeout(5000)
        });
        if (r.status !== 429 && r.status < 500) return { status: r.status, data: await r.json().catch(() => ({})) };
        problem = `Resend responded ${r.status}`;
        retryAfter = Number(r.headers.get('retry-after')) * 1000 || 0;
      } catch (e: any) {
        problem = `Resend could not be reached (${e?.name || 'error'})`;
      }
      if (n >= attempts) throw new Error(problem);
      await wait(Math.min(Math.max(retryAfter, retryMs * n), 5000));
    }
  };
  const expectOk = (r: { status: number }, what: string) => {
    if (r.status >= 300) throw new Error(`Resend responded ${r.status} (${what})`);
  };

  return {
    audienceId,
    async add(email, optIn) {
      const path = `/contacts/${encodeURIComponent(email)}`;
      const found = await call('GET', path);
      if (found.status === 404) {
        const made = await call('POST', '/contacts', { email, unsubscribed: false, segments: [{ id: audienceId }] });
        expectOk(made, 'create contact');
        if (!made.data?.id) throw new Error('Resend returned no contact ID');
        return { id: String(made.data.id), unsubscribed: false };
      }
      expectOk(found, 'find contact');
      if (!found.data?.id) throw new Error('Resend returned no contact ID');
      let unsubscribed = found.data.unsubscribed === true;
      if (unsubscribed && optIn) {
        expectOk(await call('PATCH', path, { unsubscribed: false }), 'resubscribe contact');
        unsubscribed = false;
      }
      const joined = await call('POST', `${path}/segments/${encodeURIComponent(audienceId)}`);
      if (joined.status !== 409) expectOk(joined, 'add to audience'); // 409 = already in it
      return { id: String(found.data.id), unsubscribed };
    },
    async unsubscribe(idOrEmail) {
      const r = await call('PATCH', `/contacts/${encodeURIComponent(idOrEmail)}`, { unsubscribed: true });
      if (r.status !== 404) expectOk(r, 'unsubscribe contact');
    }
  };
}
