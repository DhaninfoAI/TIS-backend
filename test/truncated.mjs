// The answers step when the AI's reply is cut off at the output limit (1166310, 2026-12-26). In-process fake OpenAI, no cost.
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';

let limit = Infinity, asked = [];   // the fake cuts off any reply about more than `limit` questions
const srv = http.createServer((req, res) => {
  let b = ''; req.on('data', c => (b += c)); req.on('end', () => {
    const text = JSON.parse(b).messages.map(m => m.content).join('\n').split('# Choice questions').pop();
    const keys = [...text.matchAll(/^- \[(F[24]_\w+)\]/gm)].map(m => m[1]); asked.push(keys);
    const full = JSON.stringify({ findings: [{ key: keys[0], kind: 'differ', current: 'Yes', suggested: 'No', evidenceShows: 'unclear', reason: 'The comment says otherwise.', evidencePhotos: [], confidence: 0.8 }] });
    const cut = keys.length > limit;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ finish_reason: cut ? 'length' : 'stop', message: { content: cut ? full.slice(0, 60) : full } }], usage: { prompt_tokens: 10, completion_tokens: cut ? 16384 : 50 } }));
  });
});
await new Promise(r => srv.listen(0, r));
Object.assign(process.env, { LLM_PROVIDER: 'openai', OPENAI_API_KEY: 'sk-fake', OPENAI_BASE_URL: `http://localhost:${srv.address().port}`, MODEL_REASON: 'gpt-4o' });
const { AI } = await import('../lib/ai-modules.mjs');
const { budget } = await import('../lib/llm.mjs');

let pass = 0, fail = 0;
const t = async (name, fn) => { asked = []; try { await fn(); pass++; console.log('  ok  ', name); } catch (e) { fail++; console.log('  FAIL', name, '\n    ', e.message); } };
const snap = () => JSON.parse(readFileSync(new URL('../fixtures/boost-1166310.json', import.meta.url), 'utf8'));
const run = s => AI.questions(s, { rules: [], results: {}, photoInsights: {}, budget: budget() });
const emptyForm = { formId: 1, copy: 0, name: 'Mobile Home Park Program', version: 20, qcRelevant: true, sections: ['Fuel Tanks', 'Crime Controls'].map((title, i) => ({ sectionId: `90${i}`, copy: 1, title, omitted: false,
  fields: [{ key: `F2_90${i}_1_1`, type: 'choice', label: '1. OK?', options: ['Yes', 'No'], value: '' }] })) };

await t('a normal reply: one call', async () => { limit = Infinity; await run(snap()); assert.equal(asked.length, 1); });
await t('questions of an empty form are not sent', async () => {
  const s = snap(); s.forms.push(emptyForm); await run(s);
  assert.ok(asked[0].length > 50); assert.ok(!asked[0].some(k => k.startsWith('F2_90')));
});
await t('cut off: asked again in two halves, every question once, findings of both kept', async () => {
  limit = 100; const r = await run(snap()); assert.equal(asked.length, 3);
  assert.deepEqual([...asked[1], ...asked[2]].sort(), [...asked[0]].sort()); assert.equal(r.engine, 'openai');
  const got = r.items.map(i => i.evidence.fields[0]); assert.ok([asked[1][0], asked[2][0]].some(k => got.includes(k)));
});
await t('still cut off in halves: fails with a clear reason', async () => { limit = 5; await assert.rejects(run(snap()), /AI answer cut off at 16384 tokens \(questions\)/); });

srv.close(); srv.closeAllConnections();
console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;   // not process.exit(): on Windows Node aborts while the sockets close
