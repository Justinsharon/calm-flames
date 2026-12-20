/**
 * Copy newsletter subscribers from Firestore to the Resend Audience (docs/newsletter.md).
 *
 *   npm run newsletter:sync             # dry run: counts only, nothing written or sent
 *   npm run newsletter:sync -- --apply  # sends what Resend is missing (safe to run again)
 *
 * Sends no emails. Needs RESEND_API_KEY (full access) and RESEND_AUDIENCE_ID to apply.
 */
import dotenv from 'dotenv';
import { getResendContacts } from '../src/server/resendContacts';
import { syncSubscribers } from '../src/server/newsletter';

dotenv.config({ path: '.env.local' });
dotenv.config();

const apply = process.argv.includes('--apply');

async function main() {
  const contacts = getResendContacts(process.env, fetch, { attempts: 4, retryMs: 1000 });
  const r = await syncSubscribers({ apply, contacts });
  console.log(`${apply ? '' : '[DRY RUN] '}Subscribers: ${r.total}. Up to date: ${r.upToDate}. To add: ${r.toAdd}. To unsubscribe in Resend: ${r.toUnsubscribe}.`);
  if (!apply) {
    if (!contacts) console.log('RESEND_API_KEY or RESEND_AUDIENCE_ID is not set here; both are needed to apply.');
    console.log('Nothing written. Re-run with -- --apply to send these to Resend.');
    return;
  }
  console.log(`Sent: ${r.synced}. Failed: ${r.failed}.`);
  if (r.failed) {
    console.error('Run the command again to retry the failed ones (the reason is in syncError and the log above).');
    process.exit(1);
  }
}
main().catch((e) => {
  console.error('newsletter-sync failed:', e?.message || e);
  process.exit(1);
});
