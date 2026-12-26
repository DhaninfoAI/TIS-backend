// Reading EZ's flag(…) instruction (extension/content/snapshot.js, parseFlag). Attributes copied from the 23 orders of 2026-12-26.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';

const file = new URL('../../extension/content/snapshot.js', import.meta.url);
if (!existsSync(file)) { console.log('SKIPPED: no extension folder next to the backend'); process.exit(0); }
const self = {}; vm.runInNewContext(readFileSync(file, 'utf8'), { self });
const read = a => { const r = self.TIS_SNAPSHOT.parseFlag(a); return r && JSON.parse(JSON.stringify(r)); };
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok  ', name); };

t('an answer with brackets is read in full, with its recommendation', () => assert.deepEqual(
  read("flag('radio','Face-sealed (barrier) EIFS Assembly',this[this.selectedIndex].value,'10705169', 2,'Face-sealed (barrier) EIFS Assembly', '112416_1');"),
  { trigger: ['Face-sealed (barrier) EIFS Assembly'], id: '10705169', line: 'Face-sealed (barrier) EIFS Assembly' }));
t('"Yes (detail)" with a different line', () => assert.deepEqual(
  read("flag('radio','Yes (detail)',this[this.selectedIndex].value,'10705169', 2,'Reported losses', '112415_1');"),
  { trigger: ['Yes (detail)'], id: '10705169', line: 'Reported losses' }));
t('an empty recommendation id means none is needed', () => assert.equal(read("flag('cbox','No','F2_111471_1_10707367','', 2,'', '111471_1');"), null));
t("an escaped apostrophe in the line doesn't end it early", () => assert.deepEqual(
  read("flag('radio','No',this[this.selectedIndex].value,'10705169', 2,'Hazardous occupancies within 100\\' of risk', '112431_1');"),
  { trigger: ['No'], id: '10705169', line: "Hazardous occupancies within 100' of risk" }));
t('several answers; the trailing | is not a blank answer', () => assert.deepEqual(
  read("flag('cbox','No-a|No-b|','F2_111466_1_11384135','111466_1_11384135', 2,'', '111466_1');"),
  { trigger: ['No-a', 'No-b'], id: '111466_1_11384135', line: '' }));
t('no instruction at all', () => { assert.equal(read(''), null); assert.equal(read(null), null); assert.equal(read("omitsection('1_1')"), null); });
console.log(`${n} passed, 0 failed`);
