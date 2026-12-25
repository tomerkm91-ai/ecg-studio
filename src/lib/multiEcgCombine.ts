import type {
  AnalysisResult,
  CombinedAnalysisResult,
  ConductionCriterion,
  ConductionResult,
  EcgMeasurements,
  LeadConductionFeature,
  LeadCoverageEntry,
  MetricDiscrepancy,
  PerPhotoSummaryRow,
  VerdictKey,
} from '../types/ecg';

export const LIMB_LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF'] as const;
export const CHEST_LEADS = ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'] as const;
export const ALL_12_LEADS = [...LIMB_LEADS, ...CHEST_LEADS] as const;

const LIMB_SET = new Set<string>(LIMB_LEADS);

const QRS_COMPLETE_MS = 120;
const QRS_INCOMPLETE_MS = 110;
const QRS_ERR_SINGLE_MS = 17;
const QRS_ERR_AGREED_MS = 12;
const RPT_V1_MS = 50;
const RPT_V6_MS = 60;
const S_WIDE_MS = 40;
const LAD_DEG = -45;
const RAD_DEG = 100;

const ST_GROUPS: Array<{ label: string; leads: string[] }> = [
  { label: 'תחתוניים (II, III, aVF)', leads: ['II', 'III', 'aVF'] },
  { label: 'צדיים גבוהים (I, aVL)', leads: ['I', 'aVL'] },
  { label: 'קדמיים-ספטליים (V1, V2)', leads: ['V1', 'V2'] },
  { label: 'קדמיים (V3, V4)', leads: ['V3', 'V4'] },
  { label: 'צדיים (V5, V6)', leads: ['V5', 'V6'] },
];
const ST_UP = 1.0;
const ST_UP_V = 1.5;
const ST_DOWN = -0.5;
const T_INV = -1.0;
const T_NEAR_MS = 40;

const DISCLAIMER =
  'כלי הוראה ולמידה בלבד. מיועד להדגמה ולתרגול קריאת אק״ג, ' +
  'ואינו משמש מכשיר רפואי, לאבחון או לקבלת החלטות קליניות.';

export interface PhotoAnalysisInput {
  photoId: string;
  photoIndex: number; // 1-based
  name: string;
  result: AnalysisResult;
}

function roundTo(val: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Shortest angular difference in degrees in [0, 180]. */
export function circularDiffDeg(a: number, b: number): number {
  const raw = Math.abs((((a - b) % 360) + 540) % 360 - 180);
  return raw;
}

/** Circular weighted mean in degrees normalized to (-180, 180]. */
export function circularWeightedMeanDeg(
  items: Array<{ deg: number; weight: number }>
): number {
  let sx = 0;
  let sy = 0;
  for (const { deg, weight } of items) {
    const rad = (deg * Math.PI) / 180;
    const w = Math.max(0.01, weight);
    sx += Math.cos(rad) * w;
    sy += Math.sin(rad) * w;
  }
  if (Math.hypot(sx, sy) < 1e-9) {
    return items[0]?.deg ?? 0;
  }
  let out = (Math.atan2(sy, sx) * 180) / Math.PI;
  if (out <= -180) out += 360;
  if (out > 180) out -= 360;
  return roundTo(out, 0);
}

function circularMaxSpreadDeg(degs: number[]): number {
  let maxDiff = 0;
  for (let i = 0; i < degs.length; i++) {
    for (let j = i + 1; j < degs.length; j++) {
      maxDiff = Math.max(maxDiff, circularDiffDeg(degs[i], degs[j]));
    }
  }
  return roundTo(maxDiff, 0);
}

/** Weighted median (interpolates midpoint when two items tie at 50% weight). */
function weightedMedian(items: Array<{ value: number; weight: number }>): number {
  const sorted = items
    .map((x) => ({ value: x.value, weight: Math.max(0.01, x.weight) }))
    .sort((a, b) => a.value - b.value);
  const total = sorted.reduce((acc, x) => acc + x.weight, 0);
  const half = total / 2;
  let cum = 0;
  for (let i = 0; i < sorted.length; i++) {
    cum += sorted[i].weight;
    if (Math.abs(cum - half) < 1e-9 && i + 1 < sorted.length) {
      return (sorted[i].value + sorted[i + 1].value) / 2;
    }
    if (cum >= half) {
      return sorted[i].value;
    }
  }
  return sorted[sorted.length - 1].value;
}

function presentLeadsOf(result: AnalysisResult): Set<string> {
  const out = new Set<string>();
  const m = result.measurements;
  const meta = result.meta;
  for (const k of meta?.leads_present || []) out.add(k);
  for (const k of Object.keys(m?.st_j60_mm || {})) out.add(k);
  for (const k of Object.keys(m?.st_j40_mm || {})) out.add(k);
  for (const k of Object.keys(m?.st_j_mm || {})) out.add(k);
  for (const k of Object.keys(m?.t_amp_mm || {})) out.add(k);
  for (const k of Object.keys(m?.leads_unusable || {})) out.add(k);
  for (const k of Object.keys(result.conduction?.lead_features || {})) out.add(k);
  return out;
}

/** Quality score per analyzed photo used to weight overlapping readings. */
export function computePhotoQualityWeight(result: AnalysisResult): number {
  const meta = result.meta || {};
  const m = result.measurements || {};
  let w = 1.0;

  if (meta.scale_from?.startsWith('grid')) w *= 1.35;
  else if (meta.scale_from?.startsWith('calibration')) w *= 0.85;

  if (meta.extra_row === 'rhythm') w *= 1.2;

  if (isFiniteNum(m.n_beats) && m.n_beats > 0) {
    w *= Math.min(1.4, 0.7 + 0.08 * m.n_beats);
  }

  const present = presentLeadsOf(result);
  const unusable = Object.keys(m.leads_unusable || {}).length;
  if (present.size > 0) {
    const cleanFrac = Math.max(0.25, (present.size - unusable) / present.size);
    w *= cleanFrac;
  }

  if (m.axis_uncertain) w *= 0.85;
  else if (isFiniteNum(m.axis_deg)) w *= 1.05;

  return roundTo(Math.max(0.25, w), 2);
}

function mergeLeadFeatureEntries(
  entries: Array<{ feat: LeadConductionFeature; weight: number }>
): LeadConductionFeature {
  const numField = (key: keyof LeadConductionFeature, digits = 3): number =>
    roundTo(
      weightedMedian(
        entries.map((e) => ({ value: Number(e.feat[key] ?? 0), weight: e.weight }))
      ),
      digits
    );

  const boolField = (key: 'terminal_positive' | 'qs_or_rs'): boolean => {
    let yesW = 0;
    let totalW = 0;
    for (const e of entries) {
      totalW += e.weight;
      if (e.feat[key]) yesW += e.weight;
    }
    return yesW >= totalW / 2;
  };

  return {
    dur_ms: numField('dur_ms', 1),
    pp_mv: numField('pp_mv', 3),
    net_mv: numField('net_mv', 3),
    q_ms: numField('q_ms', 1),
    q_mv: numField('q_mv', 3),
    r_peak_ms: numField('r_peak_ms', 1),
    r_last_ms: numField('r_last_ms', 1),
    s_mv: numField('s_mv', 3),
    s_ms: numField('s_ms', 1),
    terminal_mv: numField('terminal_mv', 3),
    terminal_positive: boolField('terminal_positive'),
    qs_or_rs: boolField('qs_or_rs'),
    notches: Math.round(numField('notches', 0)),
    beats: entries.reduce((acc, e) => acc + (e.feat.beats || 0), 0),
  };
}

function crit(criterion: string, met: boolean | null, detail: string): ConductionCriterion {
  return { criterion, met, detail };
}

function assessCombinedConduction(
  mergedFeatures: Record<string, LeadConductionFeature>,
  measurements: EcgMeasurements,
  qrsErrMs: number
): ConductionResult {
  const q = measurements.qrs_ms;
  if (!isFiniteNum(q)) {
    return {
      verdict: 'לא ניתן להעריך: רוחב QRS לא נמדד',
      verdict_key: 'uncertain',
      qrs_ms: null,
      qrs_band_ms: null,
      lead_features: mergedFeatures,
    };
  }

  const lo = Math.round(q - qrsErrMs);
  const hi = Math.round(q + qrsErrMs);

  let width: string;
  if (hi < QRS_INCOMPLETE_MS) width = 'narrow';
  else if (lo >= QRS_COMPLETE_MS) width = 'complete';
  else if (lo < QRS_COMPLETE_MS && QRS_COMPLETE_MS <= hi) width = 'uncertain';
  else if (lo >= QRS_INCOMPLETE_MS) width = 'incomplete';
  else width = 'narrow_or_incomplete';

  const g = (lead: string, field: keyof LeadConductionFeature): number =>
    Number(mergedFeatures[lead]?.[field] ?? 0);
  const b = (lead: string, field: 'terminal_positive' | 'qs_or_rs'): boolean =>
    Boolean(mergedFeatures[lead]?.[field]);
  const has = (...leads: string[]): boolean => leads.every((k) => k in mergedFeatures);

  // LBBB criteria
  const lb: ConductionCriterion[] = [];
  lb.push(
    crit(
      'QRS ≥ 120 ms',
      width === 'uncertain' ? null : width === 'complete',
      `${q} ms (טווח מדידה ${lo}–${hi})`
    )
  );
  if (has('V1')) {
    lb.push(
      crit(
        'V1: QS או rS, בלי R סופי',
        b('V1', 'qs_or_rs'),
        `שטח נטו ${g('V1', 'net_mv') >= 0 ? '+' : ''}${g('V1', 'net_mv').toFixed(2)} mV·ms, סוף הקומפלקס ${g('V1', 'terminal_mv') >= 0 ? '+' : ''}${g('V1', 'terminal_mv').toFixed(2)} mV`
      )
    );
  }
  for (const k of ['I', 'V5', 'V6']) {
    if (k in mergedFeatures) {
      lb.push(
        crit(
          `${k}: ללא גל q`,
          g(k, 'q_ms') < 10,
          `q של ${g(k, 'q_ms').toFixed(0)} ms, ${g(k, 'q_mv').toFixed(2)} mV`
        )
      );
    }
  }
  for (const k of ['V5', 'V6']) {
    if (k in mergedFeatures) {
      lb.push(
        crit(
          `${k}: זמן שיא R > ${RPT_V6_MS} ms`,
          g(k, 'r_peak_ms') > RPT_V6_MS,
          `${g(k, 'r_peak_ms').toFixed(0)} ms`
        )
      );
    }
  }
  const notchLeads = ['I', 'aVL', 'V1', 'V2', 'V5', 'V6'].filter(
    (k) => k in mergedFeatures && g(k, 'notches') >= 1
  );
  lb.push(
    crit(
      'חריץ באמצע ה-QRS ב-2 לידים לפחות (Strauss)',
      notchLeads.length >= 2,
      `${notchLeads.length} לידים: ${notchLeads.join(', ') || '—'}`
    )
  );

  // RBBB criteria
  const rb: ConductionCriterion[] = [];
  rb.push(
    crit(
      'QRS ≥ 120 ms',
      width === 'uncertain' ? null : width === 'complete',
      `${q} ms (טווח מדידה ${lo}–${hi})`
    )
  );
  if (has('V1')) {
    rb.push(
      crit(
        "V1: R סופי (rsR' / rSR')",
        b('V1', 'terminal_positive'),
        `סוף הקומפלקס ${g('V1', 'terminal_mv') >= 0 ? '+' : ''}${g('V1', 'terminal_mv').toFixed(2)} mV, שיא R אחרון ב-${g('V1', 'r_last_ms').toFixed(0)} ms`
      )
    );
    rb.push(
      crit(
        `V1: זמן שיא R > ${RPT_V1_MS} ms`,
        g('V1', 'r_peak_ms') > RPT_V1_MS,
        `${g('V1', 'r_peak_ms').toFixed(0)} ms`
      )
    );
  }
  const wideS = ['I', 'V6'].filter((k) => k in mergedFeatures && g(k, 's_ms') > S_WIDE_MS);
  if (has('I') || has('V6')) {
    rb.push(
      crit(
        `I ו-V6: גל S רחב מ-${S_WIDE_MS} ms`,
        wideS.length >= 1,
        ['I', 'V6']
          .filter((k) => k in mergedFeatures)
          .map((k) => `${k} ${g(k, 's_ms').toFixed(0)} ms`)
          .join(', ')
      )
    );
  }

  const reqL = lb
    .slice(1, 4)
    .map((c) => c.met)
    .filter((v): v is boolean => v !== null);
  const reqR = rb
    .slice(1)
    .map((c) => c.met)
    .filter((v): v is boolean => v !== null);
  const lOk = reqL.length > 0 && reqL.slice(0, 2).every(Boolean);
  const rOk = reqR.length > 0 && reqR[0] && (reqR.length < 3 || reqR[reqR.length - 1]);

  let verdict: string;
  let verdictKey: VerdictKey;

  if (width === 'uncertain') {
    verdict = `לא מוכרע: רוחב ה-QRS חוצה את סף 120 ms בתוך טווח שגיאת המדידה (${lo}–${hi} ms). צריך קריאה בתרשים המקורי.`;
    verdictKey = 'uncertain';
  } else if (width === 'narrow_or_incomplete') {
    const pat = lOk ? 'שמאלי' : rOk ? 'ימני' : null;
    verdict =
      `אין חסם צרור מלא — ה-QRS מתחת ל-120 ms גם בקצה העליון של טווח המדידה (${lo}–${hi} ms). ` +
      (pat
        ? `המורפולוגיה היא של צד ${pat}, וייתכן חסם חלקי.`
        : 'האבחנה בין תקין לחסם חלקי אינה מוכרעת.');
    verdictKey = 'no_complete_block';
  } else if (width === 'narrow') {
    verdict = `QRS צר (${q} ms) — אין חסם צרור מלא ואין חלקי.`;
    verdictKey = 'normal';
  } else if (width === 'incomplete') {
    const pat = lOk ? 'שמאלי' : rOk ? 'ימני' : null;
    verdict = pat
      ? `QRS ${q} ms עם מורפולוגיה של חסם ${pat} — דפוס של חסם חלקי.`
      : `QRS ${q} ms בלי מורפולוגיה אופיינית — הפרעת הולכה לא ספציפית.`;
    verdictKey = pat === 'שמאלי' ? 'incomplete_lbbb' : pat === 'ימני' ? 'incomplete_rbbb' : 'ivcd';
  } else if (lOk && !rOk) {
    verdict = `דפוס תואם חסם צרור שמאלי (LBBB), QRS ${q} ms.`;
    verdictKey = 'lbbb';
  } else if (rOk && !lOk) {
    verdict = `דפוס תואם חסם צרור ימני (RBBB), QRS ${q} ms.`;
    verdictKey = 'rbbb';
  } else if (lOk && rOk) {
    verdict =
      'הקריטריונים של שני הצדדים התקיימו — זה לא קורה בחסם אמיתי ומעיד על קריאה שגויה של הלידים. לא מוכרע.';
    verdictKey = 'conflict';
  } else {
    verdict = `QRS רחב (${q} ms) בלי מורפולוגיה של חסם שמאלי או ימני — הפרעת הולכה תוך-חדרית לא ספציפית (IVCD).`;
    verdictKey = 'ivcd';
  }

  let fascicular: { name: string | null; note: string } | null = null;
  const ax = measurements.axis_deg;
  if (measurements.axis_uncertain || !isFiniteNum(ax)) {
    fascicular = {
      name: null,
      note: measurements.axis_note || 'הציר אינו אמין — לא נבדק חסם פסיקולרי',
    };
  } else if (width === 'narrow' || width === 'incomplete') {
    if (ax <= LAD_DEG) {
      fascicular = { name: 'LAFB', note: `ציר ${ax}° (סף ≤ ${LAD_DEG}°) עם QRS לא רחב` };
    } else if (ax >= RAD_DEG) {
      fascicular = {
        name: 'LPFB',
        note: `ציר ${ax}° (סף ≥ ${RAD_DEG}°) — אבחנת שלילה בלבד`,
      };
    }
  }

  return {
    verdict,
    verdict_key: verdictKey,
    qrs_ms: q,
    qrs_band_ms: [lo, hi],
    width_class: width,
    lbbb: lb,
    rbbb: rb,
    lbbb_pattern: lOk,
    rbbb_pattern: rOk,
    fascicular,
    lead_features: mergedFeatures,
  };
}

function computeCombinedFlags(m: EcgMeasurements): string[] {
  const f: string[] = [];
  if (isFiniteNum(m.hr_bpm)) {
    if (m.hr_bpm < 60) f.push('ברדיקרדיה');
    if (m.hr_bpm > 100) f.push('טכיקרדיה');
  }
  if (m.regular === false) f.push('קצב לא סדיר');
  if (isFiniteNum(m.pr_ms)) {
    if (m.pr_ms > 200) f.push('PR מוארך (מתאים לחסם AV דרגה 1 אם כל P מועבר)');
    else if (m.pr_ms > 0 && m.pr_ms < 120) f.push('PR קצר');
  }
  if (isFiniteNum(m.qrs_ms)) {
    if (m.qrs_ms >= 120) f.push('QRS רחב (≥120 ms)');
    else if (m.qrs_ms >= 110) f.push('QRS גבולי (110-119 ms)');
  }
  if (m.axis_uncertain) {
    f.push('הציר אינו אמין בחלק מהצילומים — לא מוכרז עליו דגל');
  } else if (isFiniteNum(m.axis_deg)) {
    if (m.axis_deg >= -90 && m.axis_deg < -30) f.push('סטיית ציר שמאלית');
    else if (m.axis_deg > 90 && m.axis_deg <= 180) f.push('סטיית ציר ימנית');
    else if (m.axis_deg < -90) f.push('ציר קיצוני');
  }
  if (isFiniteNum(m.p_waves_per_qrs) && m.p_waves_per_qrs < 0.5) {
    f.push('לא זוהו גלי P בעקביות');
  }

  if (isFiniteNum(m.qtc_bazett_ms)) {
    const qb = m.qtc_bazett_ms;
    const qf = m.qtc_fridericia_ms;
    if (qb >= 500) f.push(`QTc מוארך מאוד (${qb} ms, Bazett) — סיכון מוגבר ל-torsades`);
    else if (qb >= 460) f.push(`QTc מוארך (${qb} ms, Bazett)`);
    else if (qb >= 450) f.push(`QTc גבולי (${qb} ms) — מוארך לגברים, תקין-גבולי לנשים`);
    else if (qb < 340) f.push(`QTc קצר (${qb} ms, Bazett)`);
    if (isFiniteNum(qf) && Math.abs(qb - qf) > 25) {
      f.push(`תיקון הקצב ל-QT אינו יציב בדופק הזה (Bazett ${qb} מול Fridericia ${qf} ms)`);
    }
  }

  const st = m.st_j60_mm || m.st_j40_mm || {};
  const tamp = m.t_amp_mm || {};
  const tpk = m.t_peak_ms || {};
  const at = m.st_late_point || 'J+60ms';
  const atMs = at.includes('40') ? 40 : 60;

  const onTheT = (leads: string[]) => {
    const near = leads.filter((k) => k in tpk && Math.abs(tpk[k] - atMs) < T_NEAR_MS);
    return near.length >= Math.max(1, leads.length - 1);
  };

  const fmtSigned = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} mm`;

  for (const { label, leads } of ST_GROUPS) {
    const vals = leads.filter((k) => k in st).map((k) => [k, st[k]] as const);
    const up = vals
      .filter(([k, v]) => v >= (k === 'V2' || k === 'V3' ? ST_UP_V : ST_UP))
      .map(([k]) => k);
    const dn = vals.filter(([, v]) => v <= ST_DOWN).map(([k]) => k);

    if (up.length >= 2) {
      let txt =
        `עליית ST ב-${label} ב-${at}: ` +
        up.map((k) => `${k} ${fmtSigned(st[k])}`).join(', ') +
        (up.some((k) => k === 'V2' || k === 'V3') ? ' (סף V2/V3 תלוי מין וגיל)' : '');
      if (onTheT(up)) {
        txt += ' — שיא גל T סמוך לנקודת המדידה, ייתכן שהערך משקף את גל T ולא את מקטע ST';
      }
      f.push(txt);
    }
    if (dn.length >= 2) {
      let txt =
        `צניחת ST ב-${label} ב-${at}: ` + dn.map((k) => `${k} ${fmtSigned(st[k])}`).join(', ');
      if (dn.every((k) => (tamp[k] ?? 1) < 0) || onTheT(dn)) {
        txt += ' — גל T הפוך או סמוך לנקודת המדידה, ייתכן שהערך משקף את גל T ולא את מקטע ST';
      }
      f.push(txt);
    }
    const inv = leads.filter((k) => k in tamp && tamp[k] <= T_INV);
    if (inv.length >= 2) {
      let note = '';
      if (inv.every((k) => k === 'V1' || k === 'V2')) note = ' (הפוך ב-V1 שכיח כווריאנט תקין)';
      else if (inv.every((k) => k === 'III' || k === 'aVF')) {
        note = ' (הפוך ב-III שכיח כווריאנט תקין)';
      }
      f.push(
        `היפוך גל T ב-${label}: ` + inv.map((k) => `${k} ${fmtSigned(tamp[k])}`).join(', ') + note
      );
    }
  }

  if (isFiniteNum(m.p_ms) && m.p_ms >= 120) {
    f.push(`גל P רחב (${m.p_ms} ms) — מתאים להפרעת פרוזדור שמאל`);
  }
  if (isFiniteNum(m.p_amp_ii_mm) && m.p_amp_ii_mm >= 2.5) {
    f.push(`גל P גבוה ב-II (${m.p_amp_ii_mm} mm) — מתאים להעמסת פרוזדור ימין (P pulmonale)`);
  }
  if (isFiniteNum(m.ptf_v1_mm_s) && m.ptf_v1_mm_s <= -0.04) {
    f.push(`כוח סופי שלילי ב-V1 (${m.ptf_v1_mm_s} mm·s) — מתאים להפרעת פרוזדור שמאל (Morris)`);
  }
  if (isFiniteNum(m.p_axis_deg) && !(m.p_axis_deg >= 0 && m.p_axis_deg <= 75)) {
    f.push(`ציר P חריג (${m.p_axis_deg}°) — ייתכן קצב פרוזדורי אקטופי ולא סינוס`);
  }
  return f;
}

/**
 * Fuse 1..4 independently analyzed ECG photos of the same patient into a single
 * 12-lead combined reading with quality weighting, coverage tracking, and conflict detection.
 */
export function combineEcgAnalyses(inputs: PhotoAnalysisInput[]): CombinedAnalysisResult {
  const valid = inputs.filter((x) => x.result?.ok);
  if (valid.length === 0) {
    throw new Error('אין תוצאות תקינות לאיחוד');
  }

  const weighted = valid.map((item) => ({
    ...item,
    weight: computePhotoQualityWeight(item.result),
    present: presentLeadsOf(item.result),
    unusable: new Set(Object.keys(item.result.measurements?.leads_unusable || {})),
  }));

  // 1. Per-photo summary rows
  const perPhoto: PerPhotoSummaryRow[] = weighted.map((item) => {
    const m = item.result.measurements || {};
    const cleanCount = [...item.present].filter((k) => !item.unusable.has(k)).length;
    return {
      photoId: item.photoId,
      photoIndex: item.photoIndex,
      name: item.name,
      layout: item.result.meta?.layout || '—',
      weight: item.weight,
      leadsRead: cleanCount,
      hrBpm: m.hr_bpm,
      prMs: m.pr_ms,
      qrsMs: m.qrs_ms,
      qtcBazettMs: m.qtc_bazett_ms,
      axisDeg: m.axis_uncertain ? undefined : m.axis_deg,
      verdictKey: item.result.conduction?.verdict_key,
      verdictText: item.result.conduction?.verdict,
    };
  });

  // 2. 12-lead coverage & per-lead ST/T + conduction feature fusion
  const coverage: LeadCoverageEntry[] = [];
  const mergedStJ: Record<string, number> = {};
  const mergedStLate: Record<string, number> = {};
  const mergedTAmp: Record<string, number> = {};
  const mergedTPeak: Record<string, number> = {};
  const mergedUnusable: Record<string, number> = {};
  const mergedFeatures: Record<string, LeadConductionFeature> = {};

  const useJ40 = weighted.some((w) => w.result.measurements?.st_late_point === 'J+40ms');
  const stLatePoint = useJ40 ? 'J+40ms' : 'J+60ms';

  for (const lead of ALL_12_LEADS) {
    const cleanSources: typeof weighted = [];
    const unusableIndices: number[] = [];

    for (const item of weighted) {
      if (!item.present.has(lead)) continue;
      if (item.unusable.has(lead)) {
        unusableIndices.push(item.photoIndex);
      } else {
        cleanSources.push(item);
      }
    }

    coverage.push({
      lead,
      group: LIMB_SET.has(lead) ? 'limb' : 'chest',
      sources: cleanSources.map((s) => s.photoIndex),
      unusableIn: unusableIndices,
    });

    if (cleanSources.length === 0) {
      if (unusableIndices.length > 0) {
        const vals = weighted
          .map((w) => w.result.measurements?.leads_unusable?.[lead])
          .filter(isFiniteNum);
        if (vals.length > 0) mergedUnusable[lead] = roundTo(Math.max(...vals), 2);
      }
      continue;
    }

    const fuseLeadMap = (
      pick: (m: EcgMeasurements) => number | undefined,
      digits = 2
    ): number | undefined => {
      const pts: Array<{ value: number; weight: number }> = [];
      for (const s of cleanSources) {
        const v = pick(s.result.measurements || {});
        if (isFiniteNum(v)) pts.push({ value: v, weight: s.weight });
      }
      return pts.length > 0 ? roundTo(weightedMedian(pts), digits) : undefined;
    };

    const jVal = fuseLeadMap((m) => m.st_j_mm?.[lead], 2);
    if (jVal !== undefined) mergedStJ[lead] = jVal;

    const lateVal = fuseLeadMap((m) => m.st_j60_mm?.[lead] ?? m.st_j40_mm?.[lead], 2);
    if (lateVal !== undefined) mergedStLate[lead] = lateVal;

    const tVal = fuseLeadMap((m) => m.t_amp_mm?.[lead], 2);
    if (tVal !== undefined) mergedTAmp[lead] = tVal;

    const tpVal = fuseLeadMap((m) => m.t_peak_ms?.[lead], 0);
    if (tpVal !== undefined) mergedTPeak[lead] = tpVal;

    const featEntries: Array<{ feat: LeadConductionFeature; weight: number }> = [];
    for (const s of cleanSources) {
      const f = s.result.conduction?.lead_features?.[lead];
      if (f) featEntries.push({ feat: f, weight: s.weight });
    }
    if (featEntries.length > 0) {
      mergedFeatures[lead] = mergeLeadFeatureEntries(featEntries);
    }
  }

  // 3. Scalar measurements fusion & discrepancy detection
  const fuseScalar = (
    pick: (m: EcgMeasurements) => number | undefined,
    digits = 0
  ): { value?: number; points: Array<{ photoIndex: number; value: number; weight: number }> } => {
    const points: Array<{ photoIndex: number; value: number; weight: number }> = [];
    for (const item of weighted) {
      const v = pick(item.result.measurements || {});
      if (isFiniteNum(v)) {
        points.push({ photoIndex: item.photoIndex, value: v, weight: item.weight });
      }
    }
    if (points.length === 0) return { points };
    return { value: roundTo(weightedMedian(points), digits), points };
  };

  const hrFused = fuseScalar((m) => m.hr_bpm, 0);
  const rrCvFused = fuseScalar((m) => m.rr_cv, 3);
  const prFused = fuseScalar((m) => m.pr_ms, 0);
  const qrsFused = fuseScalar((m) => m.qrs_ms, 0);
  const qtFused = fuseScalar((m) => m.qt_ms, 0);
  const qtcBazettFused = fuseScalar((m) => m.qtc_bazett_ms, 0);
  const qtcFridFused = fuseScalar((m) => m.qtc_fridericia_ms, 0);
  const pMsFused = fuseScalar((m) => m.p_ms, 0);
  const pAmpFused = fuseScalar((m) => m.p_amp_ii_mm, 2);
  const pPerQrsFused = fuseScalar((m) => m.p_waves_per_qrs, 2);
  const ptfV1Fused = fuseScalar((m) => m.ptf_v1_mm_s, 3);

  // Circular fusion for frontal axis (prefer reliable non-uncertain readings)
  const reliableAxisPts = weighted
    .filter((w) => isFiniteNum(w.result.measurements?.axis_deg) && !w.result.measurements?.axis_uncertain)
    .map((w) => ({
      photoIndex: w.photoIndex,
      deg: w.result.measurements!.axis_deg!,
      weight: w.weight,
    }));
  const fallbackAxisPts = weighted
    .filter((w) => isFiniteNum(w.result.measurements?.axis_deg))
    .map((w) => ({
      photoIndex: w.photoIndex,
      deg: w.result.measurements!.axis_deg!,
      weight: w.weight,
    }));

  const axisPts = reliableAxisPts.length > 0 ? reliableAxisPts : fallbackAxisPts;
  const axisDeg = axisPts.length > 0 ? circularWeightedMeanDeg(axisPts) : undefined;
  const axisUncertain = reliableAxisPts.length === 0 && fallbackAxisPts.length > 0;

  const pAxisPts = weighted
    .filter((w) => isFiniteNum(w.result.measurements?.p_axis_deg))
    .map((w) => ({ deg: w.result.measurements!.p_axis_deg!, weight: w.weight }));
  const pAxisDeg = pAxisPts.length > 0 ? circularWeightedMeanDeg(pAxisPts) : undefined;

  // Rhythm regularity: irregular if any high-weight / rhythm-strip photo reports irregular,
  // or weighted vote leans irregular
  let regTrueW = 0;
  let regFalseW = 0;
  for (const item of weighted) {
    const reg = item.result.measurements?.regular;
    if (reg === true) regTrueW += item.weight;
    else if (reg === false) regFalseW += item.weight;
  }
  const regular =
    regTrueW + regFalseW > 0 ? regTrueW >= regFalseW : undefined;

  // Discrepancy checks
  const discrepancies: MetricDiscrepancy[] = [];
  const checkScalarSpread = (
    metric: string,
    label: string,
    unit: string,
    threshold: number,
    pts: Array<{ photoIndex: number; value: number }>
  ) => {
    if (pts.length < 2) return;
    const vals = pts.map((p) => p.value);
    const spread = roundTo(Math.max(...vals) - Math.min(...vals), 1);
    if (spread > threshold) {
      const detail = pts.map((p) => `תמונה ${p.photoIndex}: ${p.value}`).join(', ');
      discrepancies.push({
        metric,
        label,
        spread,
        unit,
        values: pts,
        message: `פער ב-${label} בין התמונות (${spread} ${unit}): ${detail} — בדקו שהשורות מיושרות ושכל הצילומים מאותה בדיקה.`,
      });
    }
  };

  checkScalarSpread('hr_bpm', 'דופק', 'bpm', 10, hrFused.points);
  checkScalarSpread('qrs_ms', 'רוחב QRS', 'ms', 15, qrsFused.points);
  checkScalarSpread('pr_ms', 'מרווח PR', 'ms', 25, prFused.points);
  checkScalarSpread('qtc_bazett_ms', 'QTc', 'ms', 35, qtcBazettFused.points);

  if (reliableAxisPts.length >= 2) {
    const spread = circularMaxSpreadDeg(reliableAxisPts.map((p) => p.deg));
    if (spread > 30) {
      const detail = reliableAxisPts.map((p) => `תמונה ${p.photoIndex}: ${p.deg}°`).join(', ');
      discrepancies.push({
        metric: 'axis_deg',
        label: 'ציר חשמלי',
        spread,
        unit: '°',
        values: reliableAxisPts.map((p) => ({ photoIndex: p.photoIndex, value: p.deg })),
        message: `פער בציר החשמלי בין התמונות (${spread}°): ${detail} — ייתכן שסדר הלידים (תקני/Norav) או גבולות ה-QRS שונים בין הצילומים.`,
      });
    }
  }

  // Narrow QRS uncertainty band modestly only when >=2 photos agree closely (<= 10 ms)
  let qrsAgreementNarrowed = false;
  let qrsErrMs = QRS_ERR_SINGLE_MS;
  if (qrsFused.points.length >= 2) {
    const qVals = qrsFused.points.map((p) => p.value);
    const qSpread = Math.max(...qVals) - Math.min(...qVals);
    if (qSpread <= 10) {
      qrsErrMs = QRS_ERR_AGREED_MS;
      qrsAgreementNarrowed = true;
    }
  }

  const totalBeats = weighted.reduce(
    (acc, w) => acc + (w.result.measurements?.n_beats || 0),
    0
  );
  const totalQrsBeats = weighted.reduce(
    (acc, w) => acc + (w.result.measurements?.qrs_beats_used || 0),
    0
  );

  const qtLeadsSet = new Set<string>();
  for (const w of weighted) {
    for (const k of w.result.measurements?.qt_leads_used || []) qtLeadsSet.add(k);
  }

  const mergedMeasurements: EcgMeasurements = {
    hr_bpm: hrFused.value,
    rr_cv: rrCvFused.value,
    regular,
    n_beats: totalBeats || undefined,
    qrs_beats_used: totalQrsBeats || undefined,
    qrs_ms: qrsFused.value,
    pr_ms: prFused.value,
    p_ms: pMsFused.value,
    p_amp_ii_mm: pAmpFused.value,
    p_axis_deg: pAxisDeg,
    p_waves_per_qrs: pPerQrsFused.value,
    ptf_v1_mm_s: ptfV1Fused.value,
    qt_ms: qtFused.value,
    qt_leads_used: qtLeadsSet.size > 0 ? [...qtLeadsSet] : undefined,
    qtc_bazett_ms: qtcBazettFused.value,
    qtc_fridericia_ms: qtcFridFused.value,
    axis_deg: axisDeg,
    axis_uncertain: axisUncertain || undefined,
    axis_from:
      axisPts.length > 1
        ? `איחוד ${axisPts.length} תמונות`
        : weighted.find((w) => isFiniteNum(w.result.measurements?.axis_deg))?.result.measurements
            ?.axis_from,
    st_late_point: stLatePoint,
    st_j_mm: Object.keys(mergedStJ).length > 0 ? mergedStJ : undefined,
    st_j60_mm: !useJ40 && Object.keys(mergedStLate).length > 0 ? mergedStLate : undefined,
    st_j40_mm: useJ40 && Object.keys(mergedStLate).length > 0 ? mergedStLate : undefined,
    t_amp_mm: Object.keys(mergedTAmp).length > 0 ? mergedTAmp : undefined,
    t_peak_ms: Object.keys(mergedTPeak).length > 0 ? mergedTPeak : undefined,
    leads_unusable: Object.keys(mergedUnusable).length > 0 ? mergedUnusable : undefined,
  };

  // 4. Conduction assessment & clinical flags on the combined 12-lead dataset
  const conduction =
    Object.keys(mergedFeatures).length > 0 || weighted.length > 1
      ? assessCombinedConduction(mergedFeatures, mergedMeasurements, qrsErrMs)
      : weighted[0].result.conduction;

  const flags = computeCombinedFlags(mergedMeasurements);

  // 5. Select highest-quality trace for 3D Heart & Beat Compare
  let bestTraceItem: (typeof weighted)[number] | null = null;
  let bestTraceScore = -1;
  for (const item of weighted) {
    const tr = item.result.trace;
    if (!tr || !tr.beats_s || tr.beats_s.length < 2) continue;
    const rhythmBonus = item.result.meta?.extra_row === 'rhythm' ? 4 : 0;
    const score = item.weight * 3 + Math.min(12, tr.beats_s.length) * 0.4 + rhythmBonus;
    if (score > bestTraceScore) {
      bestTraceScore = score;
      bestTraceItem = item;
    }
  }

  const limbLeadsCovered = coverage.filter((c) => c.group === 'limb' && c.sources.length > 0).length;
  const chestLeadsCovered = coverage.filter((c) => c.group === 'chest' && c.sources.length > 0).length;
  const totalLeadsCovered = limbLeadsCovered + chestLeadsCovered;

  const notes: string[] = [
    `תמונה מאוחדת מתוך ${weighted.length} צילומי אק״ג (${totalLeadsCovered}/12 לידים נקיים: ${limbLeadsCovered}/6 גפיים + ${chestLeadsCovered}/6 חזה).`,
  ];
  if (qrsAgreementNarrowed) {
    notes.push(
      `הסכמה גבוהה ברוחב QRS בין הצילומים — טווח אי-הוודאות צומצם מ-±${QRS_ERR_SINGLE_MS} ms ל-±${QRS_ERR_AGREED_MS} ms.`
    );
  }
  if (totalLeadsCovered < 12) {
    const missing = coverage.filter((c) => c.sources.length === 0).map((c) => c.lead);
    notes.push(`לידים שטרם כוסו בצילומים: ${missing.join(', ')}. אפשר להוסיף צילום נוסף (עד 4 תמונות) להשלמת 12 הלידים.`);
  }
  for (const d of discrepancies) {
    notes.push(d.message);
  }

  const totalElapsed = weighted.reduce((acc, w) => acc + (w.result.elapsedSec || 0), 0);

  const combinedResult: AnalysisResult = {
    ok: true,
    meta: {
      layout: `מאוחד (${weighted.length} תמונות)`,
      lead_order: weighted[0].result.meta?.lead_order || 'standard',
      scale_from: weighted.every((w) => w.result.meta?.scale_from?.startsWith('grid'))
        ? 'grid'
        : 'mixed',
      leads_present: coverage.filter((c) => c.sources.length > 0).map((c) => c.lead),
    },
    measurements: mergedMeasurements,
    flags,
    notes,
    conduction,
    trace: bestTraceItem?.result.trace ?? weighted[0].result.trace,
    disclaimer: DISCLAIMER,
    elapsedSec: totalElapsed > 0 ? roundTo(totalElapsed, 1) : undefined,
  };

  return {
    result: combinedResult,
    photoCount: weighted.length,
    totalLeadsCovered,
    limbLeadsCovered,
    chestLeadsCovered,
    coverage,
    discrepancies,
    perPhoto,
    bestTracePhotoId: bestTraceItem?.photoId ?? null,
    bestTracePhotoIndex: bestTraceItem?.photoIndex ?? null,
    qrsAgreementNarrowed,
  };
}
