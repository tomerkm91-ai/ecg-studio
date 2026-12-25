import { describe, expect, it } from 'vitest';
import {
  circularDiffDeg,
  circularWeightedMeanDeg,
  combineEcgAnalyses,
  computePhotoQualityWeight,
  type PhotoAnalysisInput,
} from '../src/lib/multiEcgCombine';
import type { AnalysisResult, LeadConductionFeature } from '../src/types/ecg';

function makeFeature(overrides: Partial<LeadConductionFeature> = {}): LeadConductionFeature {
  return {
    dur_ms: 92,
    pp_mv: 1.2,
    net_mv: 12,
    q_ms: 0,
    q_mv: 0,
    r_peak_ms: 36,
    r_last_ms: 36,
    s_mv: 0.2,
    s_ms: 18,
    terminal_mv: -0.02,
    terminal_positive: false,
    qs_or_rs: false,
    notches: 0,
    beats: 5,
    ...overrides,
  };
}

function makeAnalysis(overrides: Partial<AnalysisResult> = {}): AnalysisResult {
  return {
    ok: true,
    meta: {
      layout: '6x2',
      lead_order: 'standard',
      scale_from: 'grid',
      duration_s: 5.0,
      extra_row: null,
      leads_present: [
        'I', 'II', 'III', 'aVR', 'aVL', 'aVF',
        'V1', 'V2', 'V3', 'V4', 'V5', 'V6',
      ],
      ...overrides.meta,
    },
    measurements: {
      hr_bpm: 74,
      rr_cv: 0.02,
      regular: true,
      n_beats: 7,
      qrs_beats_used: 6,
      qrs_ms: 92,
      pr_ms: 162,
      p_ms: 96,
      p_amp_ii_mm: 1.4,
      p_axis_deg: 50,
      p_waves_per_qrs: 1,
      qt_ms: 380,
      qtc_bazett_ms: 422,
      qtc_fridericia_ms: 408,
      axis_deg: 35,
      st_late_point: 'J+60ms',
      st_j60_mm: {
        I: 0.0, II: 0.1, III: 0.0, aVR: -0.1, aVL: 0.0, aVF: 0.1,
        V1: 0.1, V2: 0.2, V3: 0.2, V4: 0.1, V5: 0.0, V6: 0.0,
      },
      t_amp_mm: {
        I: 2.0, II: 2.6, III: 1.0, aVR: -2.0, aVL: 1.2, aVF: 1.8,
        V1: 0.5, V2: 3.1, V3: 3.5, V4: 3.0, V5: 2.4, V6: 2.0,
      },
      ...overrides.measurements,
    },
    conduction: {
      verdict: 'QRS צר (92 ms) — אין חסם צרור מלא ואין חלקי.',
      verdict_key: 'normal',
      qrs_ms: 92,
      qrs_band_ms: [75, 109],
      width_class: 'narrow',
      lead_features: {
        I: makeFeature(),
        aVL: makeFeature(),
        V1: makeFeature({ net_mv: -15, qs_or_rs: true }),
        V2: makeFeature({ net_mv: -8, qs_or_rs: true }),
        V5: makeFeature(),
        V6: makeFeature(),
      },
      ...overrides.conduction,
    },
    trace: overrides.trace ?? {
      lead: 'II',
      fs: 200,
      t0_s: 0,
      mv: [0, 0.2, 1.0, 0],
      beats_s: [0.6, 1.4, 2.2, 3.0, 3.8, 4.6],
      qrs_s: [[0.55, 0.65], [1.35, 1.45]],
    },
    flags: overrides.flags ?? [],
    notes: overrides.notes ?? [],
    disclaimer: 'כלי הוראה ולמידה בלבד.',
  };
}

describe('circular angle math', () => {
  it('computes shortest angular difference across +-180 wraparound', () => {
    expect(circularDiffDeg(-175, 175)).toBeCloseTo(10, 5);
    expect(circularDiffDeg(10, -10)).toBeCloseTo(20, 5);
    expect(circularDiffDeg(-90, 90)).toBeCloseTo(180, 5);
  });

  it('computes circular weighted mean without averaging +-175 to 0', () => {
    const mean = circularWeightedMeanDeg([
      { deg: -175, weight: 1 },
      { deg: 175, weight: 1 },
    ]);
    expect(Math.abs(mean)).toBeCloseTo(180, 1);
  });
});

describe('combineEcgAnalyses', () => {
  it('combines a 6x1 limb photo and a 6x1V chest photo into a complete 12-lead RBBB verdict', () => {
    const limbPhoto: PhotoAnalysisInput = {
      photoId: 'p1',
      photoIndex: 1,
      name: 'limb-half.jpg',
      result: makeAnalysis({
        meta: {
          layout: '6x1',
          scale_from: 'grid',
          leads_present: ['I', 'II', 'III', 'aVR', 'aVL', 'aVF'],
        },
        measurements: {
          hr_bpm: 72,
          regular: true,
          n_beats: 6,
          qrs_ms: 142,
          pr_ms: 168,
          qt_ms: 410,
          qtc_bazett_ms: 449,
          qtc_fridericia_ms: 436,
          axis_deg: 25,
          st_late_point: 'J+60ms',
          st_j60_mm: { I: 0, II: 0.1, III: 0, aVR: -0.1, aVL: 0, aVF: 0.1 },
          t_amp_mm: { I: 1.5, II: 2.0, III: 0.8, aVR: -1.6, aVL: 1.0, aVF: 1.4 },
        },
        conduction: {
          verdict: 'QRS רחב (142 ms)',
          verdict_key: 'ivcd',
          qrs_ms: 142,
          lead_features: {
            I: makeFeature({ dur_ms: 142, s_ms: 54, s_mv: 0.45 }),
            aVL: makeFeature({ dur_ms: 142 }),
          },
        },
      }),
    };

    const chestPhoto: PhotoAnalysisInput = {
      photoId: 'p2',
      photoIndex: 2,
      name: 'chest-half.jpg',
      result: makeAnalysis({
        meta: {
          layout: '6x1V',
          scale_from: 'grid',
          leads_present: ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'],
        },
        measurements: {
          hr_bpm: 74,
          regular: true,
          n_beats: 6,
          qrs_ms: 144,
          qt_ms: 412,
          qtc_bazett_ms: 458,
          qtc_fridericia_ms: 442,
          axis_deg: undefined,
          st_late_point: 'J+60ms',
          st_j60_mm: { V1: -0.3, V2: -0.2, V3: 0.1, V4: 0.1, V5: 0.0, V6: 0.0 },
          t_amp_mm: { V1: -1.8, V2: -1.2, V3: 1.5, V4: 2.4, V5: 2.1, V6: 1.8 },
        },
        conduction: {
          verdict: 'דפוס תואם RBBB',
          verdict_key: 'rbbb',
          qrs_ms: 144,
          lead_features: {
            V1: makeFeature({
              dur_ms: 144,
              terminal_positive: true,
              terminal_mv: 0.35,
              r_peak_ms: 78,
              r_last_ms: 92,
              qs_or_rs: false,
            }),
            V2: makeFeature({ dur_ms: 144, terminal_positive: true }),
            V5: makeFeature({ dur_ms: 144, s_ms: 48 }),
            V6: makeFeature({ dur_ms: 144, s_ms: 52, s_mv: 0.4 }),
          },
        },
      }),
    };

    const combined = combineEcgAnalyses([limbPhoto, chestPhoto]);
    expect(combined.photoCount).toBe(2);
    expect(combined.limbLeadsCovered).toBe(6);
    expect(combined.chestLeadsCovered).toBe(6);
    expect(combined.totalLeadsCovered).toBe(12);
    expect(combined.discrepancies).toHaveLength(0);
    expect(combined.qrsAgreementNarrowed).toBe(true);
    expect(combined.result.measurements?.axis_deg).toBe(25);
    expect(combined.result.conduction?.verdict_key).toBe('rbbb');
    const qrs = combined.result.measurements?.qrs_ms ?? 0;
    expect(qrs).toBe(142);
    expect(combined.result.conduction?.qrs_band_ms).toEqual([qrs - 12, qrs + 12]);
  });

  it('combines four 3-lead strip photos into 12/12 lead coverage', () => {
    const groups: Array<{ layout: string; leads: string[] }> = [
      { layout: '3x1-limb', leads: ['I', 'II', 'III'] },
      { layout: '3x1-aug', leads: ['aVR', 'aVL', 'aVF'] },
      { layout: '3x1-v13', leads: ['V1', 'V2', 'V3'] },
      { layout: '3x1-v46', leads: ['V4', 'V5', 'V6'] },
    ];
    const inputs: PhotoAnalysisInput[] = groups.map((g, idx) => ({
      photoId: `p${idx + 1}`,
      photoIndex: idx + 1,
      name: `strip-${idx + 1}.jpg`,
      result: makeAnalysis({
        meta: { layout: g.layout, scale_from: 'grid', leads_present: g.leads },
        measurements: {
          hr_bpm: 80 + idx,
          regular: true,
          n_beats: 4,
          qrs_ms: 88,
          st_late_point: 'J+60ms',
          st_j60_mm: Object.fromEntries(g.leads.map((l) => [l, 0.1])),
          t_amp_mm: Object.fromEntries(g.leads.map((l) => [l, 1.5])),
        },
        conduction: {
          verdict: 'תקין',
          verdict_key: 'normal',
          qrs_ms: 88,
          lead_features: Object.fromEntries(g.leads.map((l) => [l, makeFeature({ dur_ms: 88 })])),
        },
      }),
    }));

    const combined = combineEcgAnalyses(inputs);
    expect(combined.photoCount).toBe(4);
    expect(combined.totalLeadsCovered).toBe(12);
    expect(combined.limbLeadsCovered).toBe(6);
    expect(combined.chestLeadsCovered).toBe(6);
    expect(combined.coverage.every((c) => c.sources.length === 1)).toBe(true);
  });

  it('ignores an unusable lead from photo 1 when photo 2 reads that lead cleanly', () => {
    const p1: PhotoAnalysisInput = {
      photoId: 'p1',
      photoIndex: 1,
      name: 'creased.jpg',
      result: makeAnalysis({
        measurements: {
          hr_bpm: 75,
          qrs_ms: 90,
          st_late_point: 'J+60ms',
          st_j60_mm: { I: 0, II: 0.1, V5: 0.0, V6: 3.8 },
          t_amp_mm: { I: 2, II: 2, V5: 2.0, V6: -4.2 },
          leads_unusable: { V6: 5.9 },
        },
      }),
    };

    const p2: PhotoAnalysisInput = {
      photoId: 'p2',
      photoIndex: 2,
      name: 'clean.jpg',
      result: makeAnalysis({
        measurements: {
          hr_bpm: 75,
          qrs_ms: 90,
          st_late_point: 'J+60ms',
          st_j60_mm: { I: 0, II: 0.1, V5: 0.0, V6: 0.1 },
          t_amp_mm: { I: 2, II: 2, V5: 2.0, V6: 2.1 },
        },
      }),
    };

    const combined = combineEcgAnalyses([p1, p2]);
    const v6Cov = combined.coverage.find((c) => c.lead === 'V6');
    expect(v6Cov?.sources).toEqual([2]);
    expect(v6Cov?.unusableIn).toEqual([1]);
    expect(combined.result.measurements?.st_j60_mm?.V6).toBeCloseTo(0.1, 2);
    expect(combined.result.measurements?.t_amp_mm?.V6).toBeCloseTo(2.1, 2);
    expect(combined.result.measurements?.leads_unusable).toBeUndefined();
  });

  it('surfaces explicit discrepancy alerts and keeps wide QRS error band when photos disagree', () => {
    const p1: PhotoAnalysisInput = {
      photoId: 'p1',
      photoIndex: 1,
      name: 'shot1.jpg',
      result: makeAnalysis({
        measurements: { hr_bpm: 64, qrs_ms: 96, pr_ms: 150, axis_deg: 20 },
      }),
    };
    const p2: PhotoAnalysisInput = {
      photoId: 'p2',
      photoIndex: 2,
      name: 'shot2.jpg',
      result: makeAnalysis({
        measurements: { hr_bpm: 92, qrs_ms: 132, pr_ms: 210, axis_deg: -45 },
      }),
    };

    const combined = combineEcgAnalyses([p1, p2]);
    const metrics = combined.discrepancies.map((d) => d.metric);
    expect(metrics).toContain('hr_bpm');
    expect(metrics).toContain('qrs_ms');
    expect(metrics).toContain('pr_ms');
    expect(metrics).toContain('axis_deg');
    expect(combined.qrsAgreementNarrowed).toBe(false);
    // QRS median ~114 -> wide +-17 ms band crosses 120 ms -> uncertain
    expect(combined.result.conduction?.qrs_band_ms).toEqual([97, 131]);
  });

  it('does not flag false axis disagreement across +-180 wraparound', () => {
    const p1: PhotoAnalysisInput = {
      photoId: 'p1',
      photoIndex: 1,
      name: 'a.jpg',
      result: makeAnalysis({ measurements: { hr_bpm: 75, qrs_ms: 90, axis_deg: -175 } }),
    };
    const p2: PhotoAnalysisInput = {
      photoId: 'p2',
      photoIndex: 2,
      name: 'b.jpg',
      result: makeAnalysis({ measurements: { hr_bpm: 76, qrs_ms: 92, axis_deg: 175 } }),
    };

    const combined = combineEcgAnalyses([p1, p2]);
    expect(combined.discrepancies.some((d) => d.metric === 'axis_deg')).toBe(false);
    expect(Math.abs(combined.result.measurements?.axis_deg ?? 0)).toBeGreaterThanOrEqual(178);
  });

  it('selects the highest quality rhythm trace for 3D Heart sync', () => {
    const p1: PhotoAnalysisInput = {
      photoId: 'p1',
      photoIndex: 1,
      name: 'short.jpg',
      result: makeAnalysis({
        meta: { layout: '3x4', scale_from: 'calibration pulse', extra_row: null },
        measurements: { hr_bpm: 75, qrs_ms: 90, n_beats: 3 },
        trace: { lead: 'II', fs: 200, mv: [0, 1], beats_s: [0.5, 1.3, 2.1] },
      }),
    };
    const p2: PhotoAnalysisInput = {
      photoId: 'p2',
      photoIndex: 2,
      name: 'rhythm.jpg',
      result: makeAnalysis({
        meta: { layout: '3x4+1', scale_from: 'grid', extra_row: 'rhythm' },
        measurements: { hr_bpm: 75, qrs_ms: 90, n_beats: 12 },
        trace: {
          lead: 'II (רצועת קצב)',
          fs: 200,
          mv: [0, 1, 0, 1],
          beats_s: [0.5, 1.3, 2.1, 2.9, 3.7, 4.5, 5.3, 6.1, 6.9, 7.7],
        },
      }),
    };

    expect(computePhotoQualityWeight(p2.result)).toBeGreaterThan(
      computePhotoQualityWeight(p1.result)
    );
    const combined = combineEcgAnalyses([p1, p2]);
    expect(combined.bestTracePhotoId).toBe('p2');
    expect(combined.bestTracePhotoIndex).toBe(2);
    expect(combined.result.trace?.lead).toBe('II (רצועת קצב)');
  });

  it('ignores failed photos (ok: false) and combines the remaining valid photos', () => {
    const failed: PhotoAnalysisInput = {
      photoId: 'p1',
      photoIndex: 1,
      name: 'blurry.jpg',
      result: { ok: false, error: 'לא זוהו שורות לידים בתמונה', kind: 'digitize' },
    };
    const ok2: PhotoAnalysisInput = {
      photoId: 'p2',
      photoIndex: 2,
      name: 'good1.jpg',
      result: makeAnalysis({ measurements: { hr_bpm: 78, qrs_ms: 90 } }),
    };
    const ok3: PhotoAnalysisInput = {
      photoId: 'p3',
      photoIndex: 3,
      name: 'good2.jpg',
      result: makeAnalysis({ measurements: { hr_bpm: 80, qrs_ms: 92 } }),
    };

    const combined = combineEcgAnalyses([failed, ok2, ok3]);
    expect(combined.photoCount).toBe(2);
    expect(combined.perPhoto.map((p) => p.photoIndex)).toEqual([2, 3]);
    expect(combined.result.measurements?.hr_bpm).toBe(79);
  });
});
