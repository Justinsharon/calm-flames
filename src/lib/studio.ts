/**
 * Studio details for the footer, read from the owner's published Contact page (`pages/contact`),
 * whose body has lines such as "Phone / WhatsApp: …", "Email: …", "Hours: …", "Studio: …",
 * "GSTIN: …". Nothing is hard-coded: a line the owner removes disappears from the footer.
 */
export interface StudioDetails {
  address?: string;
  email?: string;
  phone?: string;
  hours?: string;
  gstin?: string;
}

export function studioFromContact(body: string | undefined | null): StudioDetails {
  const out: StudioDetails = {};
  for (const raw of (body || '').split(/\r?\n/)) {
    const line = raw.replace(/\*\*/g, '').trim();
    const m = /^([^:]{2,30}):\s*(.+)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key.includes('studio') || key.includes('address')) out.address ??= val;
    else if (key.includes('email')) out.email ??= val.replace(/^\[([^\]]+)\]\([^)]*\)$/, '$1');
    else if (key.includes('phone') || key.includes('whatsapp')) out.phone ??= val;
    else if (key.includes('hour')) out.hours ??= val;
    else if (key.includes('gst')) out.gstin ??= val;
  }
  return out;
}

/** "+91 96639 95025" → "+919663995025" for tel:/WhatsApp links. */
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;
