// Recommendations a reviewer adds from a photo (viewer → POST /v1/orders/:id/user-recs, lib/user-recs.mjs): checked,
// kept per order, shown on the Recs tab of every review of that order, removable, private to the organisation.
// Throwaway file store, no .env, practice engine (no AI, no cost).
//   node test/user-recs.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { cleanUserRec, userRecItem } from '../lib/user-recs.mjs';

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log('  ok  ', name); } catch (e) { fail++; console.log('  FAIL', name, '\n       ', e.message); } };

const snap = { photos: [{ imageId: '18441067' }, { imageId: '18441030' }], recommendations: [{ text: 'Repair the loose handrail at the rear stairs.' }] };
console.log('added recommendations');
await t('checks: text needed, photo must be in the order, requirement defaults to advisory', () => {
  assert.equal(cleanUserRec({ photoId: '18441067', text: ' x ' }, snap).error.code, 'INVALID_PAYLOAD');
  assert.match(cleanUserRec({ photoId: '999', text: 'Replace the cracked outlet cover.' }, snap).error.message, /not part of this order/);
  assert.match(cleanUserRec({ photoId: '18441067', text: 'a'.repeat(2001) }, snap).error.message, /under 2000/);
  assert.deepEqual(cleanUserRec({ photoId: '18441067', text: '  Replace   the cracked outlet cover. ', requirement: 'nonsense' }, snap).rec,
    { photoId: '18441067', text: 'Replace the cracked outlet cover.', requirement: 'advisory' });
});
await t('card: writes the next free slot + its photo; Required = must fix', () => {
  const i = userRecItem({ id: 'ur_1', photoId: '18441067', text: 'Replace the cracked outlet cover.', requirement: 'required' }, snap);
  assert.deepEqual(i.proposedWrites, [{ key: 'F14:new', value: 'Replace the cracked outlet cover.', kind: 'rec' }, { key: 'RECIMAGEID_F14:new', value: '18441067t.jpg', kind: 'recImage' }]);
  assert.equal(i.severity, 'blocker'); assert.equal(i.status, 'fail'); assert.equal(i.module, 'recommendations'); assert.equal(i.userAdded, true);
  assert.deepEqual(i.evidence.photos, ['18441067']); assert.equal(i.confidence, null);
});
await t('card: once the report has the same text it is a pass (no second Apply)', () => {
  const i = userRecItem({ id: 'ur_2', photoId: '18441030', text: 'Repair the loose handrail at the rear stairs', requirement: 'advisory' }, snap);
  assert.equal(i.status, 'pass'); assert.equal(i.inReport, true); assert.equal(i.severity, 'info');
});

// the routes, on a throwaway server
const TMP = mkdtempSync(path.join(os.tmpdir(), 'tisqc-userrec-')), PORT = 4092, BASE = `http://localhost:${PORT}`;
const env = { ...process.env, PORT, SKIP_DOTENV: '1', STORE: 'file', DATA_DIR: TMP, DEV_TOKEN: 'dev-token', JWT_SECRET: 'x' + Date.now(), LOG_REQUESTS: '0', MOCK_DELAY_MS: '0' };
for (const k of ['RESEND_API_KEY', 'DATABASE_URL', 'OPENAI_API_KEY', 'ADMIN_EMAIL', 'ADMIN_PASSWORD']) delete env[k];
const srv = spawn(process.execPath, ['server.mjs'], { cwd: new URL('..', import.meta.url), env, stdio: 'pipe' });
await new Promise(r => srv.stdout.once('data', r));
const DEV = { Authorization: 'Bearer dev-token' };
const call = async (method, p, body, headers = DEV) => { const r = await fetch(BASE + p, { method, headers: { ...headers, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
const OID = 1166305, fixture = JSON.parse(readFileSync(new URL(`../fixtures/boost-${OID}.json`, import.meta.url), 'utf8'));
const photo = fixture.photos[0].imageId;
const done = async id => { for (let n = 0; n < 100; n++) { const a = (await call('GET', `/v1/analyses/${id}`)).body; if (a?.status === 'done') return a; await new Promise(r => setTimeout(r, 100)); } throw new Error('review did not finish'); };
const recItems = a => (a.modules.recommendations?.items || []).filter(i => i.userAdded);
try {
  await t('before the order is read: 404 with a plain message', async () => {
    const r = await call('POST', `/v1/orders/${OID}/user-recs`, { photoId: photo, text: 'Replace the cracked outlet cover.' });
    assert.equal(r.status, 404); assert.match(r.body.error.message, /Open the order in EZ first/);
  });
  assert.equal((await call('PUT', `/v1/orders/${OID}/snapshot`, fixture)).status, 200);
  const first = await done((await call('POST', `/v1/orders/${OID}/analyses`, {})).body.analysisId);
  let added;
  await t('add: 201 with the card; bad input 400', async () => {
    assert.equal((await call('POST', `/v1/orders/${OID}/user-recs`, { photoId: 'nope', text: 'Replace the cracked outlet cover.' })).status, 400);
    const r = await call('POST', `/v1/orders/${OID}/user-recs`, { photoId: photo, text: 'Replace the cracked outlet cover in the kitchen.', requirement: 'required' });
    assert.equal(r.status, 201); added = r.body.item;
    assert.match(added.id, /^ur_/); assert.equal(added.severity, 'blocker'); assert.equal(added.proposedWrites[1].value, `${photo}t.jpg`);
  });
  await t('the review shows it on the Recs tab (latest and by id)', async () => {
    const latest = (await call('GET', `/v1/orders/${OID}/analyses/latest`)).body;
    assert.deepEqual(recItems(latest).map(i => i.id), [added.id]);
    assert.deepEqual(recItems((await call('GET', `/v1/analyses/${first.analysisId}`)).body).map(i => i.id), [added.id]);
    assert.deepEqual((await call('GET', `/v1/orders/${OID}/user-recs`)).body.items.map(i => i.id), [added.id]);
  });
  await t('kept across a new review of the order', async () => {
    const again = await done((await call('POST', `/v1/orders/${OID}/analyses?force=true`, {})).body.analysisId);
    assert.notEqual(again.analysisId, first.analysisId); assert.deepEqual(recItems(again).map(i => i.id), [added.id]);
  });
  await t('another organisation cannot see or remove it', async () => {
    assert.equal((await call('POST', '/v1/admin/orgs', { name: 'Other Co' })).status, 201);
    const pw = randomBytes(12).toString('base64url') + 'A1!';   // never printed
    assert.equal((await call('POST', '/v1/admin/users', { email: 'sam@other.test', password: pw, role: 'customer', orgId: 'other-co' })).status, 201);
    const login = await call('POST', '/v1/auth/login', { email: 'sam@other.test', password: pw, client: 'dashboard' }, {});
    assert.equal(login.status, 200, JSON.stringify(login.body?.error));
    const H = { Authorization: 'Bearer ' + login.body.accessToken };
    assert.equal((await call('GET', `/v1/orders/${OID}/user-recs`, null, H)).status, 200);
    assert.deepEqual((await call('GET', `/v1/orders/${OID}/user-recs`, null, H)).body.items, []);
    assert.equal((await call('DELETE', `/v1/orders/${OID}/user-recs/${added.id}`, null, H)).status, 404);
    assert.equal((await call('POST', `/v1/orders/${OID}/user-recs`, { photoId: photo, text: 'Replace the cover.' }, H)).status, 404);   // not their order
  });
  await t('remove: gone from the review; a second remove is 404', async () => {
    assert.equal((await call('DELETE', `/v1/orders/9999999/user-recs/${added.id}`)).status, 404);   // wrong order
    assert.equal((await call('DELETE', `/v1/orders/${OID}/user-recs/${added.id}`)).status, 200);
    assert.deepEqual(recItems((await call('GET', `/v1/orders/${OID}/analyses/latest`)).body), []);
    assert.equal((await call('DELETE', `/v1/orders/${OID}/user-recs/${added.id}`)).status, 404);
  });
} finally { srv.kill(); await new Promise(r => setTimeout(r, 200)); rmSync(TMP, { recursive: true, force: true }); }

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
