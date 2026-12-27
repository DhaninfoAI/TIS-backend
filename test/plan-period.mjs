// One photo total per plan period, up to and including the valid-until day (US Eastern): no monthly reset, renewal,
// start date, and the conversion of licences that still had photos per month. Fake clock, in-memory, no server.
//   node test/plan-period.mjs
import assert from 'node:assert/strict';
import { createAuth, _setClock, dayOf, planPeriodKey } from '../lib/auth.mjs';

let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('  ok  ', name); } catch (e) { fail++; console.log('  FAIL', name, '\n       ', e.message); } };
let clock = Date.parse('2026-12-28T15:00:00Z'); _setClock(() => clock);
const at = s => { clock = Date.parse(s); };
const fresh = (seed = {}) => { const state = { users: {}, orgs: {}, sessions: {}, analyses: {}, photoInsights: {}, meta: {}, ...seed };
  const A = createAuth({ state, save: () => {}, secret: 'plan-test' }); A.ensureDefaultOrg(); return { state, A }; };
const photo = (state, id, firstAt, orgId = 'co') => { state.photoInsights[id] = { orgId, orderId: '1', imageId: id, firstAt }; };
const lic = (A, id = 'co') => A.publicOrg(A.org(id)).licence;

console.log('plan period');
t('valid through the whole last day in US Eastern, ended at its midnight', () => {
  const { A } = fresh(); A.createOrg({ name: 'Co', licence: { photos: 100, validUntil: '2026-12-31' } });
  assert.equal(lic(A).daysLeft, 3);
  at('2027-01-01T04:59:00Z'); assert.equal(A.planEnded(A.org('co')), null); assert.equal(lic(A).daysLeft, 0);
  at('2027-01-01T05:00:00Z'); assert.match(A.planEnded(A.org('co')).message, /ended on Dec 31, 2026/); assert.equal(A.licenceState(A.org('co')).ok, true);
});
t('summer time: the day ends at 04:00 UTC', () => {
  at('2026-06-01T12:00:00Z'); const { A } = fresh(); A.createOrg({ name: 'Co', licence: { validUntil: '2026-06-30' } });
  at('2026-07-01T03:59:00Z'); assert.equal(A.planEnded(A.org('co')), null); at('2026-07-01T04:00:00Z'); assert.ok(A.planEnded(A.org('co')));
});
t('no date = never ends', () => { const { A } = fresh(); A.createOrg({ name: 'Co', licence: {} }); at('2050-01-01T00:00:00Z'); assert.equal(A.planEnded(A.org('co')), null); assert.equal(lic(A).daysLeft, null); });
t('a new month does not reset the count', () => {
  at('2026-12-28T15:00:00Z'); const { state, A } = fresh(); A.createOrg({ name: 'Co', licence: { photos: 100, validUntil: '2027-06-30' } });
  photo(state, 'a', '2026-12-29T00:00:00Z'); photo(state, 'b', '2027-01-15T00:00:00Z'); at('2027-02-10T00:00:00Z'); assert.equal(A.photosUsed('co'), 2);
});
t('renew: count back to 0, new start; the old date is refused and nothing changes', () => {
  at('2026-12-28T15:00:00Z'); const { state, A } = fresh(); A.createOrg({ name: 'Co', licence: { photos: 100, validUntil: '2026-12-31' } });
  photo(state, 'a', '2026-12-29T00:00:00Z'); at('2027-01-05T15:00:00Z');
  assert.equal(A.updateOrg('co', { renew: true, name: 'Changed', licence: {} }).error.code, 'INVALID_PAYLOAD'); assert.equal(A.org('co').name, 'Co'); assert.equal(A.photosUsed('co'), 1);
  A.updateOrg('co', { renew: true, licence: { photos: 200, startsOn: '2026-12-28', validUntil: '2027-12-31' } });
  assert.equal(A.photosUsed('co'), 0); assert.equal(lic(A).startsOn, '2027-01-05'); assert.equal(lic(A).ended, false); assert.equal(lic(A).photos, 200);
  photo(state, 'b', '2027-01-05T16:00:00Z');
  A.updateOrg('co', { licence: { startsOn: '2027-01-05', seats: 4 } });   // saving the form later that day keeps the exact start
  assert.equal(A.org('co').licence.startsAt, '2027-01-05T15:00:00.000Z'); assert.equal(A.photosUsed('co'), 1);
});
t('start date: an earlier day counts earlier photos; a future or malformed date is refused', () => {
  at('2026-12-28T15:00:00Z'); const { state, A } = fresh(); A.createOrg({ name: 'Co', licence: { photos: 100 } }); photo(state, 'a', '2026-12-10T00:00:00Z');
  assert.equal(A.photosUsed('co'), 0); A.updateOrg('co', { licence: { startsOn: '2026-12-01' } }); assert.equal(A.photosUsed('co'), 1);
  assert.equal(A.org('co').licence.startsAt, '2026-12-01T05:00:00.000Z');
  for (const bad of [{ startsOn: '2027-01-01' }, { validUntil: '12/31/2026' }, { validUntil: '2026-02-30' }]) assert.equal(A.updateOrg('co', { licence: bad }).error?.code, 'INVALID_PAYLOAD', JSON.stringify(bad));
  assert.equal(A.createOrg({ name: 'Bad', licence: { validUntil: 'soon' } }).error.code, 'INVALID_PAYLOAD');
});
t('licences with photos per month are converted once; the count carries on; no second low-photos email', () => {
  at('2026-12-28T15:00:00Z');
  const org = (orgId, licence, extra) => ({ orgId, name: orgId, status: 'active', licence, ...extra });
  const { state, A } = fresh({ meta: { plans: [{ id: 'starter', name: 'Starter', imagesPerMonth: 5000, seats: 3, price: '' }] }, photoInsights: {}, orgs: {
    tis: org('tis', { plan: 'starter', imagesPerMonth: 7000, seats: 3, usageResetAt: null, expiresAt: '2027-03-31T00:00:00.000Z' }, { alerts: { lowPhotos: { key: '2026-12||7000' } } }),
    co: org('co', { plan: 'starter', imagesPerMonth: 5000, seats: 3, usageResetAt: '2026-12-15T10:00:00.000Z', expiresAt: null }) } });
  photo(state, 'old', '2026-11-20T00:00:00Z', 'tis'); photo(state, 'dec', '2026-12-05T00:00:00Z', 'tis'); photo(state, 'pre', '2026-12-05T00:00:00Z'); photo(state, 'post', '2026-12-16T00:00:00Z');
  assert.equal(A.plans()[0].photos, 5000); assert.ok(!('imagesPerMonth' in A.plans()[0]));
  const L = state.orgs.tis.licence; assert.deepEqual([L.photos, L.validUntil, dayOf(L.startsAt)], [7000, '2027-03-31', '2026-12-01']); assert.ok(!('expiresAt' in L) && !('imagesPerMonth' in L));
  assert.equal(A.photosUsed('tis'), 1); assert.equal(A.photosUsed('co'), 1); assert.equal(state.orgs.co.licence.validUntil, null);
  assert.equal(state.orgs.tis.alerts.lowPhotos.key, planPeriodKey(L));
  const before = JSON.stringify(state.orgs); at('2027-01-10T00:00:00Z'); A.ensureDefaultOrg(); assert.equal(JSON.stringify(state.orgs), before);
});
t('existing admins move out of the customer once, with their reviews and photos; the customer keeps its own', () => {
  at('2026-12-28T15:00:00Z'); const u = (userId, role) => ({ userId, orgId: 'tis', email: userId + '@x.test', role, status: 'active' });
  const run = (id, userId, orderId, h) => ({ analysisId: id, userId, orderId, orgId: 'tis', status: 'done', createdAt: `2026-12-20T${h}:00:00Z`, finishedAt: `2026-12-20T${h}:05:00Z` });
  const ph = (orderId, h) => ({ orgId: 'tis', orderId, imageId: orderId + h, firstAt: `2026-12-20T${h}:01:00Z` });
  const { state, A } = fresh({ users: { ad: u('ad', 'admin'), cu: u('cu', 'customer') }, analyses: { a1: run('a1', 'ad', 1, '10'), a2: run('a2', 'cu', 2, '11'), a3: run('a3', 'ad', 2, '12') },
    photoInsights: { p1: ph('1', '10'), p2: ph('2', '11') }, feedback: { f1: { userId: 'ad', orgId: 'tis', analysisId: 'a1' } },
    snapshots: { 1: { orgId: 'tis', userId: 'ad' }, 2: { orgId: 'tis', userId: 'ad' } },
    orgs: { tis: { orgId: 'tis', name: 'TIS', status: 'active', licence: { plan: 'starter', photos: 100, seats: 3, startsAt: '2026-12-01T05:00:00.000Z', validUntil: null } } } });
  const orgs = c => Object.fromEntries(Object.entries(state[c]).map(([k, d]) => [k, d.orgId]));
  assert.deepEqual(orgs('users'), { ad: 'boost', cu: 'tis' }); assert.deepEqual(orgs('analyses'), { a1: 'boost', a2: 'tis', a3: 'boost' }); assert.equal(state.feedback.f1.orgId, 'boost');
  assert.deepEqual(orgs('photoInsights'), { p1: 'boost', p2: 'tis' }); assert.deepEqual(orgs('snapshots'), { 1: 'boost', 2: 'tis' });   // order 2 stays with the customer who reviewed it
  assert.equal(A.photosUsed('tis'), 1); assert.equal(A.ordersInPlan('tis'), 1);
  assert.equal(A.updateUser('ad', { role: 'customer' }).error.code, 'INVALID_PAYLOAD'); assert.equal(A.updateUser('cu', { role: 'admin' }).user.orgId, 'boost');
});
t('extension versions up to 1.0.7 still get the names they read', () => {
  const { A } = fresh(); A.createOrg({ name: 'Co', licence: { photos: 100, validUntil: '2027-06-30' } }); const o = A.publicOrg(A.org('co'));
  assert.equal(o.licence.imagesPerMonth, 100); assert.equal(o.usage.imagesThisMonth, 0); assert.equal(o.licence.expiresAt, '2027-06-30T12:00:00.000Z');
});

_setClock(null);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
