// Outgoing email through Resend (https://resend.com). Needs RESEND_API_KEY; the From address must be on a domain
// the key may send for (boost-usa.com). Without a key nothing is sent: send() returns { skipped: true }.
//   RESEND_API_KEY   the key (never logged)
//   MAIL_FROM        default "SmartFill <smartfill-support@boost-usa.com>"

export const DEFAULT_FROM = 'SmartFill <smartfill-support@boost-usa.com>';

export function createMailer({ apiKey = process.env.RESEND_API_KEY, from = process.env.MAIL_FROM || DEFAULT_FROM, fetchImpl = globalThis.fetch } = {}) {
  const key = String(apiKey || '').trim();
  return {
    enabled: !!key,
    from,
    /** Send one email. to/cc: string or list. Returns { id } (Resend's message id), or { skipped: true } without a key.
     *  Throws an Error with Resend's message (never the key) when Resend refuses it. */
    // attachments: [{ filename, content (base64), content_id }]; an image with content_id shows in the HTML as <img src="cid:…">
    async send({ to, cc, subject, html, text, replyTo, tags, attachments }) {
      const list = x => (Array.isArray(x) ? x : [x]).map(s => String(s || '').trim()).filter(Boolean);
      if (!list(to).length) throw new Error('no recipient');
      if (!key) return { skipped: true };
      const body = { from, to: list(to), subject, html, text };
      if (list(cc).length) body.cc = list(cc);
      if (list(replyTo).length) body.reply_to = list(replyTo);
      if (attachments?.length) body.attachments = attachments;
      if (tags) body.tags = Object.entries(tags).map(([name, value]) => ({ name, value: String(value).replace(/[^\w-]/g, '_') }));
      const r = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`Resend ${r.status}: ${String(out.message || out.name || 'send failed').replaceAll(key, '[key]').slice(0, 200)}`);
      return { id: out.id };
    },
  };
}
