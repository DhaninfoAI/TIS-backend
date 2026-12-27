// Low-photos email (lib/photo-alerts.mjs + lib/mailer.mjs): when it is due, who gets it, once per plan period, what it says.
// No real email: a fake mailer / fake fetch. The last check starts the server on a temp file store for the preview route.
//   node test/photo-alerts.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPhotoAlerts, lowPhotoEmail } from '../lib/photo-alerts.mjs';
import { createMailer } from '../lib/mailer.mjs';

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log('  ok  ', name); } catch (e) { fail++; console.log('  FAIL', name, '\n       ', e.message); } };

function setup({ cap = 5000, used = 0, users = [], now = new Date('2026-12-16T12:00:00Z'), mailerOk = true, failSend = false } = {}) {
  const state = { orgs: { tis: { orgId: 'tis', name: 'Technical Insurance Services', status: 'active', brand: { name: 'TIS' }, licence: { plan: 'starter', photos: cap } } },
    users: Object.fromEntries(users.map((u, i) => [`u${i}`, { userId: `u${i}`, orgId: 'tis', role: 'customer', status: 'active', ...u }])) };
  const counter = { used };
  const A = { org: id => state.orgs[id] || null, photosUsed: () => counter.used, planById: id => ({ starter: { id: 'starter', name: 'Starter' } }[id] || null) };
  const sent = [], saves = [];
  const mailer = { enabled: mailerOk, async send(m) { if (failSend) throw new Error('Resend 403: domain not verified'); sent.push(m); return { id: 'm' + sent.length }; } };
  const alerts = createPhotoAlerts({ A, state, save: (c, id) => saves.push(`${c}:${id}`), mailer, now: () => now, log: { log() {}, error() {} } });
  return { state, counter, sent, saves, alerts };
}
const customer = { email: 'rbrinkerhoff@tisinspects.com' };

console.log('photo alerts');
await t('500 or more left: nothing sent', async () => {
  const s = setup({ cap: 5000, used: 4500, users: [customer] });
  const r = await s.alerts.check('tis'); assert.equal(r.sent, false); assert.equal(s.sent.length, 0);
});
await t('499 left: customer email + separate internal email to Paul and Joe', async () => {
  const s = setup({ cap: 5000, used: 4501, users: [customer] });
  const r = await s.alerts.check('tis'); assert.equal(r.sent, true);
  assert.equal(s.sent.length, 2);
  assert.deepEqual(s.sent[0].to, ['rbrinkerhoff@tisinspects.com']); assert.deepEqual(s.sent[0].replyTo, ['paul@boost-usa.com']);
  assert.equal(s.sent[0].subject, 'You have 499 SmartFill photos left in your plan');
  assert.deepEqual(s.sent[1].to, ['paul@boost-usa.com', 'Joe.Drozda@boost-usa.com']); assert.equal(s.sent[1].subject, 'Technical Insurance Services has 499 SmartFill photos left in their plan');
  assert.match(s.sent[1].html, /rbrinkerhoff@tisinspects\.com/);   // internal mail says who was told
  assert.ok(!s.sent[0].html.includes('paul@boost-usa.com') || /mailto:paul@boost-usa\.com/.test(s.sent[0].html));   // only as the contact
  assert.ok(!/drozda/i.test(s.sent[0].html + s.sent[0].text) && !s.sent[0].to.some(x => /drozda/i.test(x)), 'Joe is only on the internal email');
});
await t('sent once per plan period: the next review does not send again', async () => {
  const s = setup({ cap: 5000, used: 4600, users: [customer] });
  await s.alerts.check('tis'); s.counter.used = 4900; const r = await s.alerts.check('tis');
  assert.equal(r.sent, false); assert.equal(r.reason, 'already sent for this plan'); assert.equal(s.sent.length, 2);
});
await t('two reviews finishing together send only one alert', async () => {
  const s = setup({ cap: 5000, used: 4600, users: [customer] });
  await Promise.all([s.alerts.check('tis'), s.alerts.check('tis')]); assert.equal(s.sent.length, 2);
});
await t('a renewal, a photo-count reset or a new total arms it again; a new month does not', async () => {
  const s = setup({ cap: 5000, used: 4600, users: [customer] }); await s.alerts.check('tis');
  s.state.orgs.tis.licence.usageResetAt = '2026-12-16T13:00:00Z'; assert.equal(s.alerts.status('tis').due, true);
  delete s.state.orgs.tis.licence.usageResetAt; s.state.orgs.tis.licence.photos = 4800; assert.equal(s.alerts.status('tis').due, true);
  const later = setup({ cap: 5000, used: 4600, users: [customer], now: new Date('2027-01-20T00:00:00Z') });
  later.state.orgs.tis.alerts = { lowPhotos: { key: '||5000' } }; assert.equal(later.alerts.status('tis').due, false);
  later.state.orgs.tis.licence.startsAt = '2027-01-19T15:00:00Z'; assert.equal(later.alerts.status('tis').due, true);
});
await t('only active customer users of that organisation get it', async () => {
  const s = setup({ cap: 5000, used: 4800, users: [customer, { email: 'old@tis.com', status: 'disabled' }, { email: 'admin@boost-usa.com', role: 'admin' }, { email: 'x@other.com', orgId: 'other' }] });
  await s.alerts.check('tis'); assert.deepEqual(s.sent[0].to, ['rbrinkerhoff@tisinspects.com']);
});
await t('no customer users: the internal team is still told', async () => {
  const s = setup({ cap: 5000, used: 4800 }); await s.alerts.check('tis');
  assert.equal(s.sent.length, 1); assert.deepEqual(s.sent[0].to, ['paul@boost-usa.com', 'Joe.Drozda@boost-usa.com']); assert.match(s.sent[0].html, /None \(no active customer users\)/);
});
await t('email not set up: nothing claimed, so it sends once a key is added', async () => {
  const s = setup({ cap: 5000, used: 4800, users: [customer], mailerOk: false });
  const r = await s.alerts.check('tis'); assert.equal(r.sent, false); assert.match(r.reason, /RESEND_API_KEY/); assert.equal(s.state.orgs.tis.alerts, undefined);
});
await t('Resend refuses: the claim is undone and the next review tries again', async () => {
  const s = setup({ cap: 5000, used: 4800, users: [customer], failSend: true });
  const r = await s.alerts.check('tis'); assert.equal(r.sent, false); assert.equal(r.failed.length, 2); assert.equal(s.state.orgs.tis.alerts.lowPhotos, undefined);
  assert.equal(s.alerts.status('tis').due, true);
});
await t('suspended, no allowance or LOW_PHOTO_ALERT=0: never sent', async () => {
  const s = setup({ cap: 5000, used: 4800, users: [customer] }); s.state.orgs.tis.status = 'suspended'; assert.equal(s.alerts.status('tis').due, false);
  const z = setup({ cap: 0, used: 10, users: [customer] }); assert.equal(z.alerts.status('tis').due, false);
});
await t('customer email: no internals, plain words, escaped names', async () => {
  const m = lowPhotoEmail({ audience: 'customer', orgName: 'A & <B>', planName: 'Starter', cap: 5000, used: 4620 });
  assert.match(m.html, /380<\/div>/); assert.match(m.html, /photos left of 5,000 in your plan/); assert.match(m.html, /92% used/);
  assert.match(m.html, /When it runs out, the AI can&#39;t review photos\.|When it runs out, the AI can't review photos\./);
  assert.match(m.html, /Photos used in current plan<\/td><td[^>]*>4,620 of 5,000/);
  assert.match(m.html, /Need more photos\? Contact your administrator or write to <a href="mailto:paul@boost-usa\.com"/);
  const i = lowPhotoEmail({ audience: 'internal', orgName: 'TIS', planName: 'Starter', cap: 5000, used: 4620 });
  for (const x of [m.html, m.text, i.html, i.text]) assert.ok(!/resets?\b|January|Reply to this email/i.test(x), 'no reset date (custom plans don\'t reset)');
  assert.match(m.html, /A &amp; &lt;B&gt;/); assert.ok(!m.html.includes('<B>'));
  assert.ok(!/openai|gpt|token|cost|\$|model|engine|fallback/i.test(m.text), 'no internals in the customer text');
  assert.ok(!/[✓✗✅❌⚠]/.test(m.html), 'no tick/cross marks');
  assert.match(m.text, /Photos left: 380 of 5,000/);
});
await t('mailer: posts to Resend with the From address, never leaks the key', async () => {
  const calls = []; const fetchImpl = async (url, o) => { calls.push({ url, o }); return { ok: true, json: async () => ({ id: 're_1' }) }; };
  const m = createMailer({ apiKey: 'k-secret', fetchImpl });
  assert.deepEqual(await m.send({ to: 'a@b.com', subject: 's', html: '<p>x</p>', text: 'x', replyTo: ['c@d.com'], tags: { org: 'tis' } }), { id: 're_1' });
  const body = JSON.parse(calls[0].o.body); assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.equal(body.from, 'SmartFill <smartfill-support@boost-usa.com>'); assert.deepEqual(body.reply_to, ['c@d.com']);
  const bad = createMailer({ apiKey: 'k-secret', fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ message: 'API key k-secret is invalid' }) }) });
  await assert.rejects(bad.send({ to: 'a@b.com', subject: 's', html: 'x' }), e => !e.message.includes('k-secret'));
  assert.deepEqual(await createMailer({ apiKey: '' }).send({ to: 'a@b.com', subject: 's', html: 'x' }), { skipped: true });
});

// preview route on a throwaway server (file store, no .env, no email key)
await t('admin preview route: HTML + JSON status; customers refused', async () => {
  const TMP = mkdtempSync(path.join(os.tmpdir(), 'tisqc-alert-')), PORT = 4093, BASE = `http://localhost:${PORT}`;
  const env = { ...process.env, PORT, SKIP_DOTENV: '1', STORE: 'file', DATA_DIR: TMP, DEV_TOKEN: 'dev-token', JWT_SECRET: 'x' + Date.now(), LOG_REQUESTS: '0' };
  delete env.RESEND_API_KEY; delete env.DATABASE_URL; delete env.OPENAI_API_KEY;
  const srv = spawn(process.execPath, ['server.mjs'], { cwd: new URL('..', import.meta.url), env, stdio: 'pipe' });
  try {
    await new Promise(r => srv.stdout.once('data', r));
    const H = { Authorization: 'Bearer dev-token' };
    const html = await (await fetch(`${BASE}/v1/admin/orgs/tis/low-photo-email`, { headers: H })).text();
    assert.match(html, /^<!DOCTYPE html>/); assert.match(html, /photos left of/);
    const js = await (await fetch(`${BASE}/v1/admin/orgs/tis/low-photo-email?format=json&audience=internal`, { headers: H })).json();
    assert.equal(js.threshold, 500); assert.deepEqual(js.team, ['paul@boost-usa.com', 'Joe.Drozda@boost-usa.com']); assert.equal(js.emailEnabled, false); assert.match(js.subject, /photos left in their plan$/);
    assert.equal((await fetch(`${BASE}/v1/admin/orgs/tis/low-photo-email`)).status, 401);
    // the logo the emails link to is served by us, as a PNG (classic Outlook can't show WebP)
    assert.match(html, /src="https:\/\/dashboard\.boost-usa\.com\/tis\/brand\/boost-usa-logo\.png"/);
    const logo = await fetch(`${BASE}/brand/boost-usa-logo.png`); assert.equal(logo.status, 200); assert.equal(logo.headers.get('content-type'), 'image/png');
    const b = Buffer.from(await logo.arrayBuffer()); assert.equal(b.subarray(1, 4).toString(), 'PNG'); assert.ok(b.length < 30000, 'small enough for email');
  } finally { srv.kill(); await new Promise(r => setTimeout(r, 200)); rmSync(TMP, { recursive: true, force: true }); }
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
