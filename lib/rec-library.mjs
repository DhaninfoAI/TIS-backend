// Recommendation library: the recommendation texts an organisation has used, for search-as-you-type in the viewer's
// "Add a recommendation" box. Built on request from what the server already holds, never shared between organisations:
//   - every recommendation in the organisation's order snapshots (what inspectors wrote in EZ),
//   - recommendations reviewers added from photos (collection userRecs).
// Copies and near-copies (about 80% the same words) become one entry, worded as most often used, with a use count
// (orders) and the clients it was used for. Admins curate it on the dashboard (collection recLibrary, key
// "<orgId>:<entryId>"): hide an entry, fix its wording, mark it Standard (ranked first), or add their own.
import { createHash } from 'node:crypto';

const STOP = new Set(('the a an and or of to in on at for with by from as is are be all any each per into onto that this these those ' +
  'have has had should shall must will may can not no it its their there where which who whom been being than then so such').split(' '));
export const normText = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
const words = t => new Set(normText(t).split(' ').filter(w => w.length > 2 && !STOP.has(w)));
export const entryId = t => 'rl_' + createHash('sha1').update(normText(t)).digest('hex').slice(0, 12);
const clean = t => String(t || '').replace(/\s+/g, ' ').trim();

/** About the same recommendation: most subject words shared both ways (stricter than recSame, which is "covers it"). */
export function nearSame(a, b) {
  const A = words(a), B = words(b); if (A.size < 3 || B.size < 3) return normText(a) === normText(b);
  let n = 0; for (const w of A) if (B.has(w)) n++;
  return n / (A.size + B.size - n) >= 0.8;
}

const MIN = 12, MAX = 1200;   // shorter is not a recommendation ("N/A", "See above"); longer is a pasted report section

/** The organisation's library. includeHidden: admins see hidden entries too (flagged). */
export function buildLibrary(state, orgId, { includeHidden = false, defaultOrg = 'tis' } = {}) {
  const org = x => x?.orgId || defaultOrg;
  const uses = [];   // { text, orderId, client }
  for (const [oid, s] of Object.entries(state.snapshots || {})) {
    if (org(s) !== orgId) continue;
    const client = s.snapshot?.order?.client || '';
    for (const r of s.snapshot?.recommendations || []) { const t = clean(r.text); if (t.length >= MIN && t.length <= MAX) uses.push({ text: t, orderId: String(oid), client }); }
  }
  for (const u of Object.values(state.userRecs || {})) {
    if (org(u) !== orgId) continue;
    const t = clean(u.text); if (t.length >= MIN && t.length <= MAX) uses.push({ text: t, orderId: String(u.orderId), client: state.snapshots?.[u.orderId]?.snapshot?.order?.client || '' });
  }
  // 1. exact copies (same words, any case / punctuation)
  const exact = new Map();
  for (const u of uses) {
    const k = normText(u.text), g = exact.get(k) || { variants: new Map(), orders: new Set(), clients: new Map() };
    g.variants.set(u.text, (g.variants.get(u.text) || 0) + 1); g.orders.add(u.orderId); if (u.client) g.clients.set(u.client, (g.clients.get(u.client) || 0) + 1);
    exact.set(k, g);
  }
  // 2. near-copies join the most used group they resemble
  const groups = [...exact.values()].map(g => ({ ...g, text: [...g.variants.entries()].sort((a, b) => b[1] - a[1])[0][0], ids: [] }))
    .sort((a, b) => b.orders.size - a.orders.size);
  const merged = [];
  for (const g of groups) {
    g.ids.push(entryId(g.text));
    const home = merged.find(m => nearSame(m.text, g.text));
    if (!home) { merged.push(g); continue; }
    for (const id of g.ids) home.ids.push(id);
    for (const o of g.orders) home.orders.add(o);
    for (const [c, n] of g.clients) home.clients.set(c, (home.clients.get(c) || 0) + n);
  }
  // 3. admin curation
  const cur = Object.values(state.recLibrary || {}).filter(c => c.orgId === orgId);
  const byId = new Map(cur.map(c => [c.id, c]));
  const out = merged.map(g => {
    const c = g.ids.map(id => byId.get(id)).find(Boolean);
    return { id: g.ids[0], text: c?.text || g.text, original: c?.text ? g.text : undefined, uses: g.orders.size,
      clients: [...g.clients.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name).slice(0, 5),
      standard: !!c?.standard, hidden: !!c?.hidden, custom: false, edited: !!c?.text };
  });
  for (const c of cur) if (c.custom) out.push({ id: c.id, text: c.text, uses: 0, clients: [], standard: !!c.standard, hidden: !!c.hidden, custom: true, edited: false });
  return out.filter(e => includeHidden || !e.hidden)
    .sort((a, b) => (b.standard - a.standard) || (b.uses - a.uses) || a.text.localeCompare(b.text));
}

/** An admin change to one entry: { hidden?, standard?, text? (null = back to the original wording) }. */
export function curate(state, orgId, id, patch = {}, existingIds = []) {
  const key = `${orgId}:${id}`, prev = state.recLibrary[key] || { orgId, id };
  if (!prev.custom && !existingIds.includes(id)) return { error: { status: 404, code: 'NOT_FOUND', message: 'Not in the library.' } };
  const next = { ...prev, updatedAt: new Date().toISOString() };
  if (patch.hidden !== undefined) next.hidden = !!patch.hidden;
  if (patch.standard !== undefined) next.standard = !!patch.standard;
  if (patch.text !== undefined) {
    const t = patch.text == null ? '' : clean(patch.text);
    if (t && (t.length < MIN || t.length > MAX)) return { error: { status: 400, code: 'INVALID_PAYLOAD', message: `Between ${MIN} and ${MAX} characters, please.` } };
    if (t) next.text = t; else if (prev.custom) return { error: { status: 400, code: 'INVALID_PAYLOAD', message: 'Write the recommendation.' } }; else delete next.text;
  }
  state.recLibrary[key] = next;
  return { key };
}

/** An admin's own entry. */
export function addCustom(state, orgId, { text, standard = true } = {}) {
  const t = clean(text);
  if (t.length < MIN || t.length > MAX) return { error: { status: 400, code: 'INVALID_PAYLOAD', message: `Between ${MIN} and ${MAX} characters, please.` } };
  const id = 'rc_' + createHash('sha1').update(orgId + ':' + normText(t) + ':' + Date.now()).digest('hex').slice(0, 12);
  const key = `${orgId}:${id}`;
  state.recLibrary[key] = { orgId, id, text: t, custom: true, standard: !!standard, createdAt: new Date().toISOString() };
  return { key, id };
}
