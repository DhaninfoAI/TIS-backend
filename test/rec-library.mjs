// Recommendation library (lib/rec-library.mjs + routes) and the viewer's search over it (extension/common/rec-search.js,
// with MiniSearch): built per organisation from order snapshots + reviewer-added recs, copies merged, admin curation,
// search-as-you-type ranking. Throwaway file store, no .env, no AI.
//   node test/rec-library.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { buildLibrary, curate, addCustom, nearSame } from '../lib/rec-library.mjs';

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log('  ok  ', name); } catch (e) { fail++; console.log('  FAIL', name, '\n       ', e.message); } };

const EXT = 'Have a company certified to service/inspect portable fire extinguishers and affix a current inspection tag.';
const snap = (client, ...texts) => ({ snapshot: { order: { client }, recommendations: texts.map(text => ({ text })) } });
const state = () => ({
  snapshots: {
    1: { ...snap('Seneca NYBO', EXT, 'Install illuminated exit signs above exit doors.'), orgId: 'tis' },
    2: { ...snap('Seneca NYBO', EXT.toUpperCase(), 'N/A'), orgId: 'tis' },
    3: { ...snap('Arrowhead', 'Have a company certified to service and inspect portable fire extinguishers and affix a current inspection tag'), orgId: 'tis' },
    4: { ...snap('Arrowhead', 'Have a company certified to sell & service portable fire extinguishers; provide fire extinguishers throughout.'), orgId: 'tis' },
    9: { ...snap('Elsewhere', 'Secret wording of another customer about their boiler room.'), orgId: 'acme' },
  },
  userRecs: { u1: { orderId: '1', orgId: 'tis', text: 'Repair the damaged handrail on the rear stairs.' } },
  recLibrary: {},
});

console.log('recommendation library');
await t('built from the org\'s orders + added recs; copies and near-copies merged; "N/A" left out', () => {
  const lib = buildLibrary(state(), 'tis');
  const ext = lib.find(e => /service\/inspect|service and inspect/i.test(e.text));
  assert.equal(ext.uses, 3); assert.deepEqual(ext.clients.sort(), ['Arrowhead', 'Seneca NYBO']);
  assert.equal(ext.text, EXT, 'the most used wording');
  assert.ok(lib.some(e => /sell & service/.test(e.text)), 'a different extinguisher recommendation stays separate');
  assert.ok(lib.some(e => /handrail/.test(e.text))); assert.ok(!lib.some(e => e.text === 'N/A'));
  assert.equal(lib.length, 4); assert.equal(lib[0].id, ext.id, 'most used first');
});
await t('never another organisation\'s recommendations', () => {
  assert.ok(!buildLibrary(state(), 'tis').some(e => /boiler/.test(e.text)));
  assert.deepEqual(buildLibrary(state(), 'acme').map(e => e.text), ['Secret wording of another customer about their boiler room.']);
});
await t('near-same is strict: "service + tag" and "sell + provide" are different', () => {
  assert.equal(nearSame(EXT, 'Have a company certified to sell & service portable fire extinguishers; provide fire extinguishers throughout.'), false);
  assert.equal(nearSame(EXT, EXT.replace('/', ' and ')), true);
});
await t('curation: hide, Standard first, new wording, back to the original; own entries', () => {
  const s = state(), ids = buildLibrary(s, 'tis', { includeHidden: true }).map(e => e.id);
  const hand = buildLibrary(s, 'tis').find(e => /handrail/.test(e.text)), exit = buildLibrary(s, 'tis').find(e => /exit signs/.test(e.text));
  assert.ok(!curate(s, 'tis', hand.id, { standard: true }, ids).error);
  assert.equal(buildLibrary(s, 'tis')[0].id, hand.id, 'Standard first');
  curate(s, 'tis', exit.id, { hidden: true }, ids);
  assert.ok(!buildLibrary(s, 'tis').some(e => e.id === exit.id)); assert.ok(buildLibrary(s, 'tis', { includeHidden: true }).find(e => e.id === exit.id).hidden);
  curate(s, 'tis', hand.id, { text: 'Repair the handrail at the rear stairs and secure loose balusters.' }, ids);
  const h = buildLibrary(s, 'tis', { includeHidden: true }).find(e => e.id === hand.id);
  assert.equal(h.edited, true); assert.match(h.text, /balusters/); assert.match(h.original, /damaged handrail/);
  curate(s, 'tis', hand.id, { text: null }, ids); assert.equal(buildLibrary(s, 'tis').find(e => e.id === hand.id).edited, false);
  assert.equal(curate(s, 'tis', 'rl_nope', { hidden: true }, ids).error.status, 404);
  assert.equal(addCustom(s, 'tis', { text: 'short' }).error.status, 400);
  const c = addCustom(s, 'tis', { text: 'Install a self-closing device on the pool gate.' });
  assert.ok(buildLibrary(s, 'tis').find(e => e.id === c.id && e.custom && e.standard));
});

// the search the viewer uses (the extension folder is only on a developer PC)
const SEARCH = new URL('../../extension/common/rec-search.js', import.meta.url);
if (existsSync(SEARCH)) {
  const { createRecSearch, highlight } = await import(SEARCH);
  const lib = buildLibrary(state(), 'tis');
  await t('search: part-words, small typos, several words, same client ranked higher', () => {
    const s = createRecSearch(lib, { client: 'Arrowhead' });
    assert.ok(s.search('extin').length >= 2, 'part of a word');
    assert.ok(s.search('extingusher').length >= 1, 'a typo');
    assert.match(s.search('exit sign')[0].text, /exit signs/);
    assert.match(s.search('handrail stairs')[0].text, /handrail/);
    assert.deepEqual(s.search('x'), [], 'one letter: nothing yet');
    const two = [{ id: 'n', text: 'Repair the cracked sidewalk slab at the entrance.', uses: 3, clients: ['Seneca NYBO'] }, { id: 'a', text: 'Repair the cracked sidewalk near the entrance steps.', uses: 3, clients: ['Arrowhead'] }];
    assert.equal(createRecSearch(two, { client: 'Arrowhead' }).search('cracked sidewalk')[0].id, 'a');
    assert.equal(createRecSearch(two, { client: 'Seneca NYBO' }).search('cracked sidewalk')[0].id, 'n');
    assert.match(highlight('Install illuminated exit signs above exit doors.', s.search('exit sign')[0].terms), /<b>exit<\/b> <b>signs<\/b>/);
    assert.match(highlight('<b>x</b> exit', ['exit']), /^&lt;b&gt;x&lt;\/b&gt; <b>exit<\/b>$/, 'escapes the text');
  });
  await t('search: what the AI saw in a photo finds a close recommendation', () => {
    const s = createRecSearch(lib);
    assert.match(s.similar('Portable fire extinguisher without a current inspection tag on the wall')[0]?.text || '', /extinguishers/);
    assert.deepEqual(s.similar(''), []);
  });
}

// the routes, on a throwaway server
const TMP = mkdtempSync(path.join(os.tmpdir(), 'tisqc-reclib-')), PORT = 4091, BASE = `http://localhost:${PORT}`;
const env = { ...process.env, PORT, SKIP_DOTENV: '1', STORE: 'file', DATA_DIR: TMP, DEV_TOKEN: 'dev-token', JWT_SECRET: 'x' + Date.now(), LOG_REQUESTS: '0', MOCK_DELAY_MS: '0' };
for (const k of ['RESEND_API_KEY', 'DATABASE_URL', 'OPENAI_API_KEY', 'ADMIN_EMAIL', 'ADMIN_PASSWORD']) delete env[k];
const srv = spawn(process.execPath, ['server.mjs'], { cwd: new URL('..', import.meta.url), env, stdio: 'pipe' });
await new Promise(r => srv.stdout.once('data', r));
const DEV = { Authorization: 'Bearer dev-token' };
const call = async (method, p, body, headers = DEV) => { const r = await fetch(BASE + p, { method, headers: { ...headers, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
try {
  const fx = (await import('node:fs')).readFileSync(new URL('../fixtures/boost-1166305.json', import.meta.url), 'utf8');
  assert.equal((await call('PUT', '/v1/orders/1166305/snapshot', JSON.parse(fx))).status, 200);
  let entry;
  await t('GET /v1/rec-library: the order\'s recommendations, nothing internal', async () => {
    const r = await call('GET', '/v1/rec-library'); assert.equal(r.status, 200); assert.equal(r.body.orgId, 'tis');
    assert.ok(r.body.entries.length >= 1); entry = r.body.entries[0];
    assert.deepEqual(Object.keys(entry).sort(), ['clients', 'id', 'standard', 'text', 'uses']);
  });
  await t('admin: hide → gone for reviewers; add → shown first; delete own; customers refused', async () => {
    assert.equal((await call('PATCH', `/v1/admin/rec-library/${entry.id}`, { hidden: true })).status, 200);
    assert.ok(!(await call('GET', '/v1/rec-library')).body.entries.some(e => e.id === entry.id));
    assert.ok((await call('GET', '/v1/admin/rec-library')).body.entries.find(e => e.id === entry.id).hidden);
    const add = await call('POST', '/v1/admin/rec-library', { text: 'Install a self-closing device on the pool gate.' }); assert.equal(add.status, 201);
    assert.equal((await call('GET', '/v1/rec-library')).body.entries[0].id, add.body.id);
    assert.equal((await call('DELETE', `/v1/admin/rec-library/${entry.id}`)).status, 404, 'only own entries can be deleted');
    assert.equal((await call('DELETE', `/v1/admin/rec-library/${add.body.id}`)).status, 200);
    assert.equal((await call('POST', '/v1/admin/orgs', { name: 'Other Co' })).status, 201);
    const pw = randomBytes(12).toString('base64url') + 'A1!';   // never printed
    assert.equal((await call('POST', '/v1/admin/users', { email: 'sam@other.test', password: pw, role: 'customer', orgId: 'other-co' })).status, 201);
    const H = { Authorization: 'Bearer ' + (await call('POST', '/v1/auth/login', { email: 'sam@other.test', password: pw, client: 'dashboard' }, {})).body.accessToken };
    const theirs = await call('GET', '/v1/rec-library?org=tis', null, H);
    assert.equal(theirs.body.orgId, 'other-co', 'a customer cannot pick another organisation'); assert.deepEqual(theirs.body.entries, []);
    assert.equal((await call('GET', '/v1/admin/rec-library', null, H)).status, 403);
  });
} finally { srv.kill(); await new Promise(r => setTimeout(r, 200)); rmSync(TMP, { recursive: true, force: true }); }

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
