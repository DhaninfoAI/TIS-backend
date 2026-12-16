// "Running low on photos" email. When a customer organisation has fewer than LOW_PHOTO_ALERT photos left of its
// monthly allowance (default 500), its active customer users get one email and the Boost team (ALERT_EMAILS,
// default paul@boost-usa.com + Joe.Drozda@boost-usa.com) gets a separate internal one. Once per organisation per month; a photo-count reset or a
// new allowance arms it again. Checked after every review that ran the photo step (server.mjs → runAnalysis).
//   LOW_PHOTO_ALERT   photos left that trigger the email (default 500, 0 = off)
//   ALERT_EMAILS      internal recipients, comma-separated (default paul@boost-usa.com,Joe.Drozda@boost-usa.com); the
//                     first one is the customer's contact (named in the customer email, gets its replies)
//   DASHBOARD_URL     link in the emails (default https://dashboard.boost-usa.com/tis/dashboard)
//   MAIL_LOGO_URL     logo at the top of the emails (default our PNG copy of the Boost USA logo, served at /brand/)

export const DEFAULTS = {
  threshold: 500,
  internal: ['paul@boost-usa.com', 'Joe.Drozda@boost-usa.com'],
  dashboardUrl: 'https://dashboard.boost-usa.com/tis/dashboard',
  logoUrl: 'https://dashboard.boost-usa.com/tis/brand/boost-usa-logo.png',   // public/brand/boost-usa-logo.png (480×110, from boost-usa.com)
};

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = n => Number(n || 0).toLocaleString('en-US');
const monthKey = (d = new Date()) => d.toISOString().slice(0, 7);

/** Subject, HTML and plain text of the email. audience: 'customer' (the organisation's users) or 'internal' (Boost). */
export function lowPhotoEmail({ audience = 'customer', orgName, planName, cap, used, dashboardUrl = DEFAULTS.dashboardUrl,
  logoUrl = DEFAULTS.logoUrl, contactEmail = DEFAULTS.internal[0], notified = [] }) {
  const left = Math.max(0, cap - used), pctUsed = Math.min(100, Math.max(0, Math.round((used / (cap || 1)) * 100)));
  const internal = audience === 'internal';
  const subject = internal ? `${orgName} has ${num(left)} SmartFill photos left in their plan`
    : `You have ${num(left)} SmartFill photos left in your plan`;
  const preheader = internal ? `${orgName} has used ${num(used)} of the ${num(cap)} photos in their current plan.`
    : `You've used ${num(used)} of the ${num(cap)} photos in your current plan.`;
  const heading = internal ? `${esc(orgName)} is running low on photos` : 'You are running low on photos';
  const intro = internal
    ? `${esc(orgName)} has ${num(left)} photos left in their SmartFill photo allowance. When it reaches zero, the AI stops reviewing new photos for them until you add more.`
    : 'Your team has used most of your SmartFill photo allowance. When it runs out, the AI can\'t review photos. Orders the AI has already reviewed can still be run again.';
  const rows = [
    ...(internal ? [['Organisation', esc(orgName)]] : []),
    ['Plan', esc(planName || '-')],
    ['Photos used in current plan', `${num(used)} of ${num(cap)}`],
    ['Photos left', `<b>${num(left)}</b>`],
    ...(internal ? [['Customer users emailed', notified.length ? notified.map(esc).join('<br>') : 'None (no active customer users)']] : []),
  ];
  const cta = internal ? { label: 'Open the admin dashboard', href: dashboardUrl } : { label: 'View your usage', href: dashboardUrl };
  const help = internal
    ? 'To give them more photos, change their plan or photos per month on the Organisations tab of the dashboard.'
    : `Need more photos this month? Contact your administrator or write to <a href="mailto:${esc(contactEmail)}" style="color:#1a3a6b;text-decoration:underline;">${esc(contactEmail)}</a> and we'll increase your allowance.`;
  const footer = internal ? 'Internal SmartFill alert for the Boost USA team.'
    : `You're getting this email because you have a SmartFill account with ${esc(orgName)}.`;

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only">
<title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f3f4f7;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#f3f4f7;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f3f4f7;">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e3e6ec;border-radius:12px;overflow:hidden;font-family:'Segoe UI',Helvetica,Arial,sans-serif;color:#1c2333;">
  <tr><td style="height:4px;background:#ff3045;line-height:4px;font-size:0;">&nbsp;</td></tr>
  <tr><td style="padding:24px 32px 8px 32px;">
    <img src="${esc(logoUrl)}" width="160" height="37" alt="Boost USA" style="display:block;width:160px;height:auto;border:0;color:#1a3a6b;font-weight:700;font-size:18px;">
  </td></tr>
  <tr><td style="padding:16px 32px 0 32px;">
    <div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#6b7385;font-weight:600;">SmartFill${internal ? ' · Internal alert' : ' · Photo allowance'}</div>
    <h1 style="margin:8px 0 12px 0;font-size:22px;line-height:1.3;color:#12254a;font-weight:700;">${heading}</h1>
    <p style="margin:0 0 20px 0;font-size:15px;line-height:1.6;color:#3b4256;">${intro}</p>
  </td></tr>
  <tr><td style="padding:0 32px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f6f7fa;border:1px solid #e3e6ec;border-radius:10px;">
      <tr><td style="padding:20px 24px 8px 24px;">
        <div style="font-size:40px;line-height:1;font-weight:700;color:#12254a;">${num(left)}</div>
        <div style="margin-top:6px;font-size:14px;color:#6b7385;">photos left of ${num(cap)} this month</div>
      </td></tr>
      <tr><td style="padding:12px 24px 20px 24px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-radius:6px;overflow:hidden;">
          <tr>
            ${pctUsed > 0 ? `<td width="${pctUsed}%" style="height:10px;background:#12254a;line-height:10px;font-size:0;">&nbsp;</td>` : ''}
            ${pctUsed < 100 ? `<td style="height:10px;background:#dfe3ea;line-height:10px;font-size:0;">&nbsp;</td>` : ''}
          </tr>
        </table>
        <div style="margin-top:8px;font-size:12px;color:#6b7385;">${pctUsed}% used</div>
      </td></tr>
    </table>
  </td></tr>
  <tr><td style="padding:20px 32px 4px 32px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:14px;">
      ${rows.map(([k, v], i) => `<tr><td style="padding:10px 0;color:#6b7385;vertical-align:top;${i ? 'border-top:1px solid #eceef2;' : ''}">${k}</td><td align="right" style="padding:10px 0;color:#1c2333;vertical-align:top;${i ? 'border-top:1px solid #eceef2;' : ''}">${v}</td></tr>`).join('\n      ')}
    </table>
  </td></tr>
  <tr><td style="padding:20px 32px 8px 32px;">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
      <td style="border-radius:8px;background:#12254a;"><a href="${esc(cta.href)}" style="display:inline-block;padding:12px 22px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">${esc(cta.label)}</a></td>
    </tr></table>
  </td></tr>
  <tr><td style="padding:12px 32px 28px 32px;">
    <p style="margin:0;font-size:14px;line-height:1.6;color:#3b4256;">${help}</p>
  </td></tr>
  <tr><td style="padding:16px 32px;background:#f6f7fa;border-top:1px solid #e3e6ec;font-size:12px;line-height:1.6;color:#8a91a3;">
    SmartFill by Boost USA &middot; ${footer}
  </td></tr>
</table>
</td></tr></table>
</body></html>`;

  const text = [
    internal ? `${orgName} is running low on SmartFill photos.` : 'You are running low on SmartFill photos.', '',
    `Photos left this month: ${num(left)} of ${num(cap)} (${pctUsed}% used)`,
    ...(internal ? [`Organisation: ${orgName}`] : []),
    `Plan: ${planName || '-'}`, `Photos used in current plan: ${num(used)} of ${num(cap)}`,
    ...(internal ? [`Customer users emailed: ${notified.join(', ') || 'none'}`] : []), '',
    internal ? 'To give them more photos, change their plan or photos per month on the Organisations tab of the dashboard.'
      : `Need more photos this month? Contact your administrator or write to ${contactEmail} and we'll increase your allowance.`,
    `${cta.label}: ${dashboardUrl}`, '', `SmartFill by Boost USA`,
  ].join('\n');
  return { subject, html, text };
}

/** The alert: call check(orgId) after photos were used. A, state, save: the server's; mailer: lib/mailer.mjs. */
export function createPhotoAlerts({ A, state, save, mailer, threshold = DEFAULTS.threshold, internal = DEFAULTS.internal,
  dashboardUrl = DEFAULTS.dashboardUrl, logoUrl = DEFAULTS.logoUrl, now = () => new Date(), log = console }) {
  const limit = Math.max(0, Math.floor(Number(threshold) || 0));
  const team = (Array.isArray(internal) ? internal : String(internal || '').split(',')).map(s => s.trim()).filter(Boolean);

  /** What the alert would do now: { due, reason, left, cap, used, key, customers }. */
  function status(orgId) {
    const o = A.org(orgId); if (!o) return { due: false, reason: 'no organisation' };
    if (!limit) return { due: false, reason: 'alert off' };
    if (o.status === 'suspended') return { due: false, reason: 'organisation suspended' };
    const cap = Number(o.licence?.imagesPerMonth || 0); if (!cap) return { due: false, reason: 'no photo allowance' };
    const used = A.imagesThisMonth(orgId), left = Math.max(0, cap - used);
    const key = `${monthKey(now())}|${o.licence?.usageResetAt || ''}|${cap}`;
    const customers = Object.values(state.users).filter(u => u.orgId === orgId && u.role === 'customer' && u.status === 'active').map(u => u.email);
    const base = { left, cap, used, key, customers };
    if (left >= limit) return { ...base, due: false, reason: 'enough photos left' };
    if (o.alerts?.lowPhotos?.key === key) return { ...base, due: false, reason: 'already sent this month' };
    return { ...base, due: true };
  }

  /** The two emails for an organisation as things stand (also used for the admin preview). */
  function emails(orgId, st = status(orgId)) {
    const o = A.org(orgId), planName = A.planById(o?.licence?.plan)?.name || o?.licence?.plan || '';
    const common = { orgName: o?.brand?.name || o?.name || orgId, planName, cap: st.cap, used: st.used, dashboardUrl, logoUrl, contactEmail: team[0] };
    return { customer: lowPhotoEmail({ ...common, audience: 'customer' }), internal: lowPhotoEmail({ ...common, audience: 'internal', orgName: o?.name || orgId, notified: st.customers || [] }) };
  }

  let busy = Promise.resolve();
  /** Send the alert if it is due. Never throws; returns what happened. Runs one at a time (no double sends). */
  function check(orgId) {
    busy = busy.then(() => run(orgId)).catch(e => ({ sent: false, reason: e.message }));
    return busy;
  }
  async function run(orgId) {
    const st = status(orgId); if (!st.due) return { sent: false, reason: st.reason };
    if (!mailer?.enabled) return { sent: false, reason: 'email not set up (RESEND_API_KEY)' };
    const o = A.org(orgId), prev = o.alerts?.lowPhotos;
    o.alerts = { ...(o.alerts || {}), lowPhotos: { key: st.key, sentAt: now().toISOString(), left: st.left } }; save('orgs', orgId);   // claimed before sending
    const m = emails(orgId, st), sent = [], failed = [];
    const tags = { kind: 'low_photos', org: orgId };
    if (st.customers.length) {
      try { await mailer.send({ to: st.customers, replyTo: team.slice(0, 1), subject: m.customer.subject, html: m.customer.html, text: m.customer.text, tags }); sent.push(...st.customers); }
      catch (e) { failed.push(`customers: ${e.message}`); }
    }
    if (team.length) {
      try { await mailer.send({ to: team, subject: m.internal.subject, html: m.internal.html, text: m.internal.text, tags }); sent.push(...team); }
      catch (e) { failed.push(`team: ${e.message}`); }
    }
    if (!sent.length) {   // nothing went out: try again after the next review
      o.alerts = { ...o.alerts, lowPhotos: prev }; if (!prev) delete o.alerts.lowPhotos; save('orgs', orgId);
    } else { o.alerts.lowPhotos.to = sent; save('orgs', orgId); }
    if (failed.length) log.error?.('[photo-alert]', orgId, failed.join(' · '));
    else log.log?.(`[photo-alert] ${orgId}: ${st.left} photos left, emailed ${sent.length}`);
    return { sent: sent.length > 0, to: sent, failed };
  }

  return { status, emails, check, threshold: limit, team };
}
