// Tick-box and drop-down questions left without an answer (rule form.unanswered_questions, Checks tab).
// Found on the 23 orders of 2026-12-26 (docs/ROADMAP.md): single questions skipped inside an answered section, whole
// sections nobody touched (EZ offers "Omit Section" on some of them), and a whole extra form left empty.

import { formType, isGLOrder } from './snapshot.mjs';

const filled = v => String(v ?? '').trim() !== '';
const short = (t, n = 110) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** "Liability Hazards (omit on Property Only surveys) Liability Hazards (omit…" → "Liability Hazards" */
export const sectionName = t => String(t || '').replace(/\s*DUPLICATE[\s\S]*$/, '').replace(/\s*\([\s\S]*$/, '').replace(/\s+/g, ' ').trim() || 'Section';

/** The questions of a section. One-option boxes ("PT - Pass Through", "LH - Low Hazard"… on the CMIC Opinion of Risk)
 *  are one question between them: ticking any of them answers it. */
function questionsOf(sec) {
  const out = [], singles = [];
  for (const f of sec.fields || []) {
    if (f.type !== 'choice' || !f.options?.length) continue;
    if (f.options.length === 1) singles.push(f);
    else out.push({ key: f.key, label: f.label || sec.title, blank: !filled(f.value), comment: String(f.comment?.value || '').trim() });
  }
  if (singles.length) out.push({ key: singles[0].key, label: sectionName(sec.title), blank: !singles.some(f => filled(f.value)), comment: '' });
  return out;
}
/** Anything typed in the section: text answers, comments, table cells. */
const hasText = sec => (sec.fields || []).some(f => (f.type !== 'choice' && filled(f.value)) || filled(f.comment?.value)) || Object.values(sec.grid || {}).some(c => c.length);

// EZ shows the Omit Section box on some sections only (`canOmit` in the snapshot). Reviews from an extension that does
// not send it yet go by the title, which says when to omit ("(omit if no sprinkler system)").
const canOmit = sec => sec.canOmit ?? /\bomit\b/i.test(sec.title || '');

/** Why the order needs this section, going by the condition in its own title; '' when it may be omitted. */
function neededBecause(sec, snap) {
  const t = sec.title || '', of = snap.order?.orderForm || {}, liab = (of.liability || []).join(' ');
  if (/omit on liab\w* only|^\s*(public protection|exposures)\b/i.test(t) && (of.coverages || []).some(c => /property|package|bop/i.test(c))) return 'the order includes property coverage';
  if (/^\s*liability hazards/i.test(t) && isGLOrder(snap)) return 'the order includes liability coverage';
  if (/^\s*professional liability/i.test(t) && /professional/i.test(liab)) return 'professional liability is on the order';
  if (/^\s*auto liability/i.test(t) && /auto/i.test(liab)) return 'auto liability is on the order';
  return '';
}

/** A form nobody filled in: several sections with questions, nothing ticked, nothing typed. Omitted sections and TIS's
 *  QC Checklist don't count. */
export function isEmptyForm(form) {
  const secs = (form.sections || []).filter(s => !s.omitted && !s.internal);
  const withQs = secs.map(questionsOf).filter(qs => qs.length);
  return withQs.length > 1 && withQs.every(qs => qs.every(q => q.blank)) && !secs.some(hasText);
}

/** → findings as { suffix, title, severity, message, evidence, blank[], proposedWrites } */
export function unanswered(snap) {
  const out = [];
  for (const form of snap.forms || []) {
    if (form.qcRelevant === false || formType(form.name).qcRelevant === false) continue;
    const formId = `${form.formId ?? form.name}_${form.copy || 0}`;
    const secs = (form.sections || []).filter(s => !s.omitted && !s.internal).map(sec => ({ sec, qs: questionsOf(sec) }));
    const withQs = secs.filter(s => s.qs.length);
    const total = withQs.reduce((n, s) => n + s.qs.length, 0);
    // nothing at all on the form (an extra form attached to the order): one card, not one per section
    if (isEmptyForm(form)) {
      out.push({ suffix: 'form:' + formId, title: `${form.name} is empty`, evidence: { fields: [withQs[0].qs[0].key] },
        message: `None of its ${total} questions is answered and nothing is typed on it. Fill it in, or take the form off the order if it isn't needed.` });
      continue;
    }
    for (const { sec, qs } of withQs) {
      const blank = qs.filter(q => q.blank); if (!blank.length) continue;
      const name = sectionName(sec.title), suffix = `${formId}:${sec.sectionId}_${sec.copy || 1}`;
      if (blank.length === qs.length && !hasText(sec)) {
        const need = neededBecause(sec, snap), omit = canOmit(sec) && !need;
        const none = qs.length === 1 ? 'Its question is not answered' : `None of its ${qs.length} questions is answered`;
        out.push({ suffix, title: `${name}: nothing is ticked`, evidence: { fields: [blank[0].key] },
          message: omit ? `${none}. Omit the section if it doesn't apply, otherwise fill it in.` : need ? `${none}, and ${need}. Fill it in.` : `${none}. Fill it in.`,
          proposedWrites: omit ? [{ key: `cbox${sec.sectionId}_${sec.copy || 1}`, value: true, kind: 'omitSection' }] : [] });
        continue;
      }
      // the inspector wrote a comment but ticked nothing ("undetermined", "N/A"): the answer is there, the box is not
      const onlyComments = blank.every(q => q.comment);
      out.push({ suffix, title: `${name}: ${plural(blank.length, 'question')} not answered`, severity: onlyComments ? 'advisory' : undefined,
        evidence: { fields: blank.map(q => q.key) }, blank: blank.map(q => ({ key: q.key, label: short(q.label), ...(q.comment ? { comment: short(q.comment, 60) } : {}) })),
        message: onlyComments ? `No box is ticked, but ${blank.length === 1 ? 'a comment is' : 'comments are'} written.` : `${blank.length} of ${qs.length} questions ${blank.length === 1 ? 'has' : 'have'} no box ticked.` });
    }
  }
  return out;
}
