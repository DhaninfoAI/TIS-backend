// Questions with no box ticked, and sections to omit (rule form.unanswered_questions). No server, no OpenAI.
// Shapes taken from the 23 orders read on 2026-12-26.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runRules } from '../lib/rules.mjs';

const RULE = JSON.parse(readFileSync(new URL('../rules/rules.json', import.meta.url), 'utf8')).rules.filter(r => r.id === 'form.unanswered_questions');
let pass = 0, fail = 0, k = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('  ok  ', name); } catch (e) { fail++; console.log('  FAIL', name, '\n    ', e.message); } };
const q = (label, value = '', extra = {}) => ({ key: `F2_9_1_${++k}`, type: 'choice', label, options: ['Yes', 'No', 'N/A'], value, ...extra });
const sec = (title, fields, extra = {}) => ({ sectionId: String(++k), copy: 1, title, omitted: false, internal: false, fields, ...extra });
const done = () => sec('Construction', [q('1. Walls?', 'Yes')]);
const run = (sections, orderForm = {}) => runRules({ order: { orderForm }, forms: [{ formId: 2055, copy: 0, name: 'General Form', sections }] }, RULE);

t('everything answered: nothing', () => assert.equal(run([done(), sec('Hazards', [q('1. Floors?', 'No')])]).length, 0));
t('one question skipped: one card that lists it, no write', () => {
  const [i, ...rest] = run([done(), sec('Property Hazards (applies to both)', [q('22. EIFS?', 'N/A'), q('24. Floors in good condition?')])]);
  assert.equal(rest.length, 0); assert.equal(i.title, 'Property Hazards: 1 question not answered'); assert.equal(i.severity, 'warning');
  assert.deepEqual(i.blank.map(b => b.label), ['24. Floors in good condition?']); assert.deepEqual(i.evidence.fields, [i.blank[0].key]); assert.equal(i.proposedWrites.length, 0);
});
t('comment written but nothing ticked: advisory, with the comment', () => {
  const [i] = run([done(), sec('Private Protection', [q('1. Alarm?', 'Yes'), q('6. Smoke detectors?', '', { comment: { key: 'F1_1', value: 'Unknown' } })])]);
  assert.equal(i.severity, 'advisory'); assert.equal(i.blank[0].comment, 'Unknown');
});
t('untouched section with an Omit Section box: offers to omit it', () => {
  const s = sec("Comm'l Cooking Equipment (omit if no comm'l kitchen)", [q('1. Hood?'), q('2. Tag?')], { canOmit: true });
  const [i] = run([done(), s]);
  assert.equal(i.title, "Comm'l Cooking Equipment: nothing is ticked"); assert.deepEqual(i.proposedWrites, [{ key: `cbox${s.sectionId}_1`, value: true, kind: 'omitSection' }]);
});
t('untouched section without the box: no omit offered', () => assert.equal(run([done(), sec('Losses', [q('1. Losses?')], { canOmit: false })])[0].proposedWrites.length, 0));
t('older extension (no canOmit): goes by the title', () => {
  assert.equal(run([done(), sec('Dog Parks (omit if no dog park)', [q('1. Fence?')])])[0].proposedWrites.length, 1);
  assert.equal(run([done(), sec('Losses', [q('1. Losses?')])])[0].proposedWrites.length, 0);
});
t('text in the section but nothing ticked: not offered for omitting', () => {
  const [i] = run([done(), sec('Sprinkler Protection (omit if no sprinkler system)', [q('1. Wet?'), { key: 'F1_9', type: 'text', label: 'Coverage', value: '100%' }], { canOmit: true })]);
  assert.equal(i.proposedWrites.length, 0); assert.match(i.title, /1 question not answered/);
});
t('the order needs the section: fill it in, never omit', () => {
  const pub = () => sec('Public Protection (omit on Liability Only surveys)', [q('1. Hydrant?')], { canOmit: true });
  const [i] = run([done(), pub()], { coverages: ['Monoline Property'] });
  assert.equal(i.proposedWrites.length, 0); assert.match(i.message, /includes property coverage\. Fill it in/);
  assert.equal(run([done(), sec('Public Protection', [q('1. Hydrant?')], { canOmit: true })], { coverages: ['Package'] })[0].proposedWrites.length, 0);   // Property Only form: no condition in the title
  assert.equal(run([done(), pub()], { coverages: ['Monoline GL'], liability: ['Premises'] })[0].proposedWrites.length, 1);
  assert.equal(run([done(), sec('Liability Hazards (omit on Property Only surveys)', [q('1. Trip?')], { canOmit: true })], { coverages: ['Package'] })[0].proposedWrites.length, 0);
});
t('omitted sections and the QC Checklist are ignored', () => assert.equal(run([done(), sec('Crime', [q('1. Safe?')], { omitted: true }), sec('QC Checklist', [q('1.1')], { internal: true })]).length, 0));
t('one-option boxes are one question (CMIC Opinion of Risk)', () => {
  const one = (o, v = '') => ({ key: `F2_8_1_${++k}`, type: 'choice', label: 'Opinion of Risk', options: [o], value: v });
  assert.equal(run([done(), sec('Opinion of Risk', [one('PT'), one('LH', 'LH'), one('MH')])]).length, 0);
  const [i] = run([done(), sec('Opinion of Risk', [one('PT'), one('LH')])]); assert.match(i.message, /^Its question is not answered/);
});
t('a form nobody filled in: one card, not one per section', () => {
  const r = run([sec('Losses', [q('1.')]), sec('Crime (omit unless ordered)', [q('1.')], { canOmit: true }), sec('QC Checklist', [q('1.1', 'x')], { internal: true })]);
  assert.equal(r.length, 1); assert.equal(r[0].title, 'General Form is empty'); assert.equal(r[0].proposedWrites.length, 0);
});
t('sandbox orders: the same blanks as read from EZ', () => {
  const got = o => runRules(JSON.parse(readFileSync(new URL(`../fixtures/boost-${o}.json`, import.meta.url), 'utf8')), RULE).map(i => i.title);
  assert.deepEqual(got(1166305), ['Property Hazards: 2 questions not answered', 'Liability Hazards: 1 question not answered']);
  assert.deepEqual(got(1166309), ['Construction: 1 question not answered']);
  assert.deepEqual(got(1166310), ['Property Hazards: 2 questions not answered']);
  assert.deepEqual(got(1166311), ['Property Hazards: 3 questions not answered']);
  assert.deepEqual([got(1166307), got(1166312)], [[], []]);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
