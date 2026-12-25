// Recommendation library: the fixed list (rules/recommendations.json, lib/rec-library.mjs, GET /v1/rec-library) and the
// viewer's search over it (extension/common/rec-search.js, with MiniSearch). Throwaway file store, no .env, no AI.
//   node test/rec-library.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { loadLibrary } from '../lib/rec-library.mjs';

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log('  ok  ', name); } catch (e) { fail++; console.log('  FAIL', name, '\n       ', e.message); } };
const lib = loadLibrary();

console.log('recommendation library');
await t('the list: every entry has a category, text and its own id; no copies', () => {
  assert.ok(lib.length >= 200);
  assert.equal(new Set(lib.map(e => e.id)).size, lib.length);
  assert.equal(new Set(lib.map(e => e.text.toLowerCase().replace(/[^a-z0-9]+/g, ' '))).size, lib.length, 'a text is in the list twice');
  assert.ok(lib.every(e => e.category && e.text));
});
await t('the wording follows TIS\'s rules: starts with an action verb, one full sentence, plain characters', () => {
  for (const e of lib) {
    assert.doesNotMatch(e.text, /^(recommend|ensure|consider|maintain|the|a|an|there|missing|no) /i, e.text);
    assert.match(e.text, /^[A-Z][\x20-\x7e]+\.$/, e.text);
    assert.ok(e.text.length <= 250, e.text);
  }
});

// the search the viewer uses (the extension folder is only on a developer PC)
const SEARCH = new URL('../../extension/common/rec-search.js', import.meta.url);
if (existsSync(SEARCH)) {
  const { createRecSearch, highlight } = await import(SEARCH);
  const s = createRecSearch(lib);
  await t('search: part-words, small typos, several words, safe highlighting', () => {
    assert.ok(s.search('extin').length >= 2, 'part of a word');
    assert.match(s.search('extingusher')[0].text, /extinguisher/, 'a typo');
    assert.match(s.search('exit sign')[0].text, /exit signs/);
    assert.match(s.search('stab lok')[0].text, /Stab-Lok/);
    assert.deepEqual(s.search('x'), [], 'one letter: nothing yet');
    assert.match(highlight('Install illuminated exit signs above exit doors.', s.search('exit sign')[0].terms), /<b>exit<\/b> <b>signs<\/b>/);
    assert.match(highlight('<b>x</b> exit', ['exit']), /^&lt;b&gt;x&lt;\/b&gt; <b>exit<\/b>$/, 'escapes the text');
  });
  await t('search: keywords find entries that use other words, and are not returned', () => {
    for (const [q, re] of [['bbq', /grills/], ['gfi', /GFCI/], ['ansul', /suppression/], ['pothole', /parking lot/], ['panic bar', /panic hardware/]]) assert.match(s.search(q)[0]?.text || '', re, q);
    assert.ok(!('keywords' in s.search('bbq')[0]));
  });
  await t('photo suggestions from the real list', () => {
    const first = (...a) => s.similar(...a)[0]?.text || '';
    assert.match(first('A drive-thru window.', 3, 'Broken glass on drive-thru window.'), /^Replace broken or cracked windows/);
    assert.match(first('A water heater.', 3, 'Water heater not strapped. Secure water heater with straps.'), /seismic straps/);
    assert.match(first('A kitchen hood.', 3, 'Expired AES tag on equipment.'), /suppression system every six months/);
    assert.deepEqual(s.similar(''), []);
  });
  await t('photo suggestions: a breaker brand is only suggested when it was seen; typing always finds it', () => {
    const rust = s.similar('An electrical panel.', 3, 'Corrosion on the circuit breaker panel.').map(x => x.text).join();
    assert.ok(rust); assert.doesNotMatch(rust, /Zinsco|Federal Pacific|Challenger|Pushmatic/);
    assert.match(s.similar('An electrical panel.', 3, 'Zinsco circuit breakers in the panel.')[0].text, /Zinsco/);
    assert.match(s.search('challenger')[0].text, /Challenger/);
  });
  await t('photo suggestions: generic words don\'t count, weak matches are left out, the hazard decides', () => {
    const e = (id, text) => ({ id, text });
    const s = createRecSearch([e('win', 'Replace cracked/damaged window glass, as necessary and block window area from unauthorized entry.'),
      e('clad', 'Repair of cladding to prevent water intrusion on the right side of the building.'),
      e('walk', 'Repair or Replace uneven walk surfaces to prevent trips and falls.'),
      e('ceil', 'Restore ceilings to good condition.'), e('tag', 'Have the fire extinguisher inspection tag updated.'),
      e('bbq', 'Discontinue all use of propane grills and other BBQ units within 10 feet of the building.')]);
    const ids = (...a) => s.similar(...a).map(x => x.id);
    assert.deepEqual(ids('A drive-thru window with broken glass is visible on the side of a brick building.', 3, 'Broken glass on drive-thru window. Repair or replace broken window glass to ensure safety.'), ['win'], 'not the ones that share only side / building / repair / replace');
    assert.deepEqual(ids('Interior view of the building, the area is clean and in good condition.'), [], 'nothing rather than a poor match');
    assert.deepEqual(ids('A room with a stained ceiling.'), ['ceil'], 'one word is enough when the entry is only about that');
    assert.deepEqual(ids('A fire extinguisher with a tag, next to a broken window.', 3, 'Broken window glass.'), ['win'], 'with a hazard, only what fits the hazard');
    assert.deepEqual(ids('Exterior wall under a window.', 3, 'Visible damage on cladding.'), ['clad'], 'one word, the entry\'s main subject');
    assert.deepEqual(ids('A flat roof.', 3, 'Standing water on the roof.'), [], 'one word that is only mentioned');
    assert.deepEqual(ids('Two barbecue grills near a building.'), ['bbq'], 'barbecue = BBQ');
    assert.deepEqual(s.search('repair the damaged gutter'), [], 'typed: no weak results from generic words');
    assert.ok(s.search('repair').length >= 2, 'typed: a generic word still finds its texts');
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
  await t('GET /v1/rec-library: the list, the same for every organisation, whatever their orders say', async () => {
    const fx = readFileSync(new URL('../fixtures/boost-1166305.json', import.meta.url), 'utf8');
    assert.equal((await call('PUT', '/v1/orders/1166305/snapshot', JSON.parse(fx))).status, 200);
    const r = await call('GET', '/v1/rec-library'); assert.equal(r.status, 200);
    assert.deepEqual(r.body.entries.map(e => e.text), lib.map(e => e.text));
    assert.ok(r.body.entries.every(e => Object.keys(e).every(k => ['id', 'text', 'keywords', 'only'].includes(k))));
    assert.equal((await call('POST', '/v1/admin/orgs', { name: 'Other Co' })).status, 201);
    const pw = randomBytes(12).toString('base64url') + 'A1!';   // never printed
    assert.equal((await call('POST', '/v1/admin/users', { email: 'sam@other.test', password: pw, role: 'customer', orgId: 'other-co' })).status, 201);
    const H = { Authorization: 'Bearer ' + (await call('POST', '/v1/auth/login', { email: 'sam@other.test', password: pw, client: 'dashboard' }, {})).body.accessToken };
    assert.deepEqual((await call('GET', '/v1/rec-library', null, H)).body, r.body);
    assert.equal((await call('GET', '/v1/rec-library', null, {})).status, 401, 'signed in only');
  });
  await t('nobody can change the list through the API any more', async () => {
    for (const [m, p] of [['GET', ''], ['POST', ''], ['PATCH', '/r1'], ['DELETE', '/r1']]) assert.equal((await call(m, '/v1/admin/rec-library' + p, m === 'GET' ? null : { text: 'Install a self-closing device.' })).status, 404, m);
  });
} finally { srv.kill(); await new Promise(r => setTimeout(r, 200)); rmSync(TMP, { recursive: true, force: true }); }

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
