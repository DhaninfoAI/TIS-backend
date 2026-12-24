// Recommendations a reviewer adds by hand from a photo (the viewer's "Add a recommendation"). Kept on the server per
// order (collection userRecs), so they survive closing the panel, a browser restart and a new review. Each one is shown
// as a card on the panel's Recs tab, the same shape as an AI-drafted photo recommendation: its Apply writes the text
// into the next free "Add another recommendation" slot (F14:new) and picks the photo in that slot's photo picker.
import { recSame } from './snapshot.mjs';

export const REQUIREMENTS = ['required', 'advisory'];
const MAX_TEXT = 2000;

/** Check a new recommendation against the order's snapshot. → { rec } or { error: { code, message } } */
export function cleanUserRec(body = {}, snap = {}) {
  const text = String(body.text ?? '').replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
  const photoId = String(body.photoId ?? '').trim();
  const requirement = REQUIREMENTS.includes(body.requirement) ? body.requirement : 'advisory';
  if (text.length < 3) return { error: { code: 'INVALID_PAYLOAD', message: 'Write the recommendation first.' } };
  if (text.length > MAX_TEXT) return { error: { code: 'INVALID_PAYLOAD', message: `Keep the recommendation under ${MAX_TEXT} characters.` } };
  if (!(snap.photos || []).some(p => String(p.imageId) === photoId)) return { error: { code: 'INVALID_PAYLOAD', message: 'That photo is not part of this order.' } };
  return { rec: { photoId, text, requirement } };
}

/** The Recs-tab card for one added recommendation. Once the report has it (EZ saved, order read again), it is a pass. */
export function userRecItem(r, snap = {}) {
  const inReport = (snap.recommendations || []).some(x => x.text && recSame(x.text, r.text));
  return {
    id: r.id, module: 'recommendations', kind: 'missing', source: 'reviewer', userAdded: true, requirement: r.requirement,
    title: 'Recommendation you added', message: inReport ? 'This recommendation is in the report now.' : '',
    before: null, after: r.text, photoId: r.photoId, inReport,
    severity: inReport ? 'info' : r.requirement === 'required' ? 'blocker' : 'advisory', status: inReport ? 'pass' : 'fail', checklistItem: '4.1',
    evidence: { photos: [r.photoId], fields: [], text: [] },
    proposedWrites: [{ key: 'F14:new', value: r.text, kind: 'rec' }, { key: 'RECIMAGEID_F14:new', value: `${r.photoId}t.jpg`, kind: 'recImage' }],
    confidence: null, createdAt: r.createdAt,
  };
}

/** The order's added recommendations that this caller may see, oldest first. */
export function userRecsFor(state, orderId, canSee) {
  return Object.values(state.userRecs || {}).filter(r => String(r.orderId) === String(orderId) && canSee(r))
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}
