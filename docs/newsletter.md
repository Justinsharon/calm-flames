# Newsletter (owner guide)

People join from the sign-up form on the home page. Each sign-up is saved in Firestore first, then
copied to a list in Resend. The new subscriber gets one welcome email. You write and send the
newsletters themselves in Resend.

Until the steps below are done, sign-ups are still saved and no newsletter emails are sent.

> **Resend now calls an Audience a "Segment".** Same thing, new name. Our setting is still called
> `RESEND_AUDIENCE_ID`; put the Segment ID in it.

## 1. Create the list in Resend

1. In Resend, open **Audience → Segments** and choose **Create Segment**. Name it `Newsletter`.
2. Open the **⋯** menu next to it and copy the Segment ID.
3. Open **API keys** and check the key the shop uses. It needs **Full access**: a "Sending access" key
   can send emails but cannot add contacts. If yours is sending-only, create a full-access key and save it
   as a new version of `RESEND_API_KEY_PROD` (deploy.md §6.1).

Order emails must already work in production (`MAIL_PROVIDER`, `MAIL_FROM`; deploy.md §6.2).

## 2. Add the secrets (production only)

Never mount these on staging. Without them staging sends no welcome emails and does not touch your list.

In Cloud Shell, paste the variables from deploy.md step 1 and the `add_secret` helper from step 3, then:

```bash
add_secret RESEND_AUDIENCE_ID
```

Paste the Segment ID when asked. `NEWSLETTER_SECRET` signs the unsubscribe links. This makes a random one:

```bash
openssl rand -hex 32 | tr -d '\n' | gcloud secrets create NEWSLETTER_SECRET --replication-policy=automatic --data-file=- && gcloud secrets add-iam-policy-binding NEWSLETTER_SECRET --member="serviceAccount:$SA" --role=roles/secretmanager.secretAccessor >/dev/null
```

Create it once and **do not change it**: a new value breaks the unsubscribe links in emails already sent.

## 3. Redeploy production

Run deploy.md §6.2. The line "Mounting:" must list `RESEND_AUDIENCE_ID` and `NEWSLETTER_SECRET`.

## 4. Copy the people who signed up earlier

In Cloud Shell, in the project folder, after `npm ci`:

```bash
export RESEND_API_KEY="$(gcloud secrets versions access latest --secret=RESEND_API_KEY_PROD)" RESEND_AUDIENCE_ID="$(gcloud secrets versions access latest --secret=RESEND_AUDIENCE_ID)"
```

See what would be sent (changes nothing):

```bash
npm run newsletter:sync
```

Then send it:

```bash
npm run newsletter:sync -- --apply
```

It sends no emails and is safe to run again. Run it again whenever Admin → Subscribers says some people are
"not copied to Resend yet". It never re-subscribes somebody who unsubscribed in Resend.

## 5. Keep unsubscribes in step (recommended)

Every newsletter sent from Resend has its own unsubscribe link, and Resend always respects it. To have Admin →
Subscribers show it too:

1. In Resend, open **Webhooks → Add Webhook**. URL: `https://thecalmflames.com/api/hooks/resend`.
   Event: `contact.updated` only.
2. Copy the signing secret (it starts with `whsec_`), then:

```bash
add_secret RESEND_WEBHOOK_SECRET
```

3. Redeploy production again (step 3).

## 6. Write and send a newsletter

1. In Resend, open **Broadcasts → Create**.
2. From: an address on your verified domain. To: the `Newsletter` segment.
3. Write the email. Keep the unsubscribe link in the footer; if you build your own layout, use
   `{{{RESEND_UNSUBSCRIBE_URL}}}` as the link.
4. Send yourself a test email and read it on your phone.
5. Choose **Send**, or schedule it.

## Good to know

- **Welcome offer:** the welcome email and the home page mention an offer only if you set one in Admin → Store
  settings → Newsletter offer. Clear the box to stop mentioning it.
- **Subscribers:** Admin → Subscribers shows everyone, with search and CSV export. A CSV file holds personal
  data: delete it when you are done, and leave out anyone marked unsubscribed if you use it elsewhere.
- **Order emails** still reach people who unsubscribe from the newsletter.
- **Some mail scanners open every link** in an email to check it, which can unsubscribe a person who did not
  ask. They can simply sign up again.
