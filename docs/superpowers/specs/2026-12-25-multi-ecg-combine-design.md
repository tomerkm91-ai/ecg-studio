# Multi-Photo ECG Analysis & 12-Lead Fusion Design

**Date:** 2026-12-25  
**Target repo:** `tomerkm91-ai/ecg-studio` (embedded in `radiology-academy-tcia` via GitHub Pages)  
**Status:** Approved by user

## Intent & Why
Real 12-lead ECG printouts (6 limb leads `I, II, III, aVR, aVL, aVF` + 6 precordial chest leads `V1–V6`) are frequently photographed in 2–4 images: either split across halves/strips (e.g., limb `6x1` + chest `6x1V`, or four 3-lead groups `I–III`, `aVR–aVF`, `V1–V3`, `V4–V6`) or photographed multiple times to overcome creases, shadows, glare, or baseline wander. Allowing up to 4 ECG photos of one patient, analyzing each independently, and combining them produces a more complete and accurate 12-lead assessment.

## Goals, Non-Goals, Anti-Goals
- **Goals:**
  - Upload and manage 1 to 4 ECG photos of a patient (camera, gallery, file picker, drag-and-drop, clipboard paste).
  - Analyze each photo independently via the existing Pyodide Web Worker (`inspect` + optional `RowReviewCanvas` adjustment + `run`), keeping full individual results accessible.
  - Support partial 3-lead strip layouts (`3x1-limb`, `3x1-aug`, `3x1-v13`, `3x1-v46`) in `digitize.py` alongside `3x4`, `3x4+1`, `6x2`, `6x2+1`, `6x1`, `6x1V`, `12x1`, `12x1+1`.
  - Fuse 2–4 successful analyses into one unified 12-lead `CombinedAnalysisResult`:
    - Merge all 12 leads (`I–aVF` limb + `V1–V6` chest), preferring clean leads over `leads_unusable` and averaging/taking weighted median for overlapping clean leads.
    - Combine scalar intervals and axis (`hr_bpm`, `pr_ms`, `qrs_ms`, `qt_ms`, `qtc_bazett_ms`, `qtc_fridericia_ms`, `axis_deg`, `p_ms`, `p_amp_ii_mm`, `p_axis_deg`, `ptf_v1_mm_s`) using quality-weighted median/consensus.
    - Explicitly detect and surface disagreements (e.g., HR diff > 10 bpm, QRS diff > 15 ms, PR diff > 25 ms, axis diff > 30°).
    - Re-evaluate AHA/Strauss conduction criteria (LBBB/RBBB/fascicular) and contiguous-lead ST/T flags across the combined 12-lead dataset (using compact `lead_features` returned by `core.py`).
    - Show a 12-lead coverage map (limb vs. chest, which photos contributed each lead) and per-photo comparison table.
    - Feed the best extracted rhythm trace into 3D Heart Sync and Beat Comparison (with selector to switch source photo).
  - Keep single-photo workflow simple and frictionless.
- **Non-Goals:**
  - Sample-level raw waveform stitching across photos (separate photos do not share a synchronized time clock).
  - Server-side processing (all computation stays 100% local in the browser/Pyodide).
- **Anti-Goals:**
  - Silently averaging conflicting readings without warning the reader.
  - Failing the entire patient batch when 1 of 4 photos fails digitization.
  - Breaking mobile memory limits by keeping 4 uncompressed raw images inside Pyodide WASM simultaneously.

## Constraints
- Build/test stack: Vite + React + TypeScript + Vitest (`npm run typecheck`, `npm test`, `npm run build`), Python 3.12 / Pyodide 0.28 (`numpy`, `scipy`, `opencv-python`).
- Hebrew RTL UI matching existing `ecg-studio` design tokens and dark/light themes.
- Educational disclaimer preserved (`כלי הוראה ולמידה בלבד`).

## Approaches Considered
1. **Approach 1 (Chosen): Per-photo Python analysis + TypeScript 12-lead fusion (`src/lib/multiEcgCombine.ts`).**  
   Each photo runs independently in the Pyodide worker on its own time axis (one image buffer at a time), returning full measurements plus compact `lead_features`. TypeScript fuses measurements, 12-lead ST/T, conduction criteria, and flags instantaneously, with full Vitest unit test coverage and partial-failure resilience.
2. **Approach 2 (Rejected): Python-side raw signal stitching.**  
   Combining digitized leads from independent photos into one `d["leads"]` dict violates `measure.py`'s simultaneous-time-axis assumption (corrupting beat voting and QRS boundaries) and risks mobile WASM OOM.
3. **Approach 3 (Rejected): Side-by-side table without fusion.**  
   Does not combine partial limb+chest captures into a complete 12-lead reading or produce a unified higher-accuracy verdict.

## Key Design Decisions
- **Max photos:** 4 slots (`MAX_ECG_PHOTOS = 4`).
- **Python updates (`public/py/`):**
  - `digitize.py`: Add `3x1-limb` (`I, II, III`), `3x1-aug` (`aVR, aVL, aVF`), `3x1-v13` (`V1, V2, V3`), `3x1-v46` (`V4, V5, V6`) layouts (explicitly selectable; auto-detect stays on full layouts to avoid misclassifying `3x4` as 3-lead).
  - `core.py`: Return compact `lead_features` inside `conduction` (keeping existing keys intact) so multi-photo conduction fusion can evaluate AHA/Strauss LBBB/RBBB criteria across combined limb+chest leads.
  - `ecg-worker.js`: Keep sequential single-buffer processing (`bytes` written to `/tmp/in.img` per call) so memory stays flat across up to 4 photos; pass per-photo `bytes` on `run` when needed so switching between photos never reads stale `/tmp/in.img`.
- **Fusion engine (`src/lib/multiEcgCombine.ts`):**
  - Quality weight per photo based on usable lead count, beat count, scale source (`grid` > `calibration pulse`), absence of `axis_uncertain`, and rhythm strip presence.
  - Weighted median for scalar measurements; circular mean/median for angles (`axis_deg`, `p_axis_deg`).
  - Tighten QRS uncertainty half-width modestly when multiple independent photos agree closely (from ±17 ms down to ±12 ms when ≥2 photos agree within 10 ms), never narrowing when photos disagree.
  - Per-lead ST/T and `lead_features` merge across all 12 leads, excluding `leads_unusable` when clean readings exist.
  - Re-evaluate LBBB/RBBB/fascicular verdict and contiguous-territory ST/T/rhythm flags on the merged 12-lead result.
  - Discrepancy detector emits explicit warnings when photos diverge beyond clinical thresholds.
- **UI (`PhotoEntryBar`, `AnalyzerTab`, `MultiPhotoSummary`, `ResultsDashboard`):**
  - Multi-file `input[multiple]` + incremental adding up to 4 photos, with compact thumbnail cards, per-photo layout/rotate/order & row-review button, remove button, and batch "נתח את כל התמונות" action.
  - Result view switcher: `תמונה מאוחדת (N תמונות · X/12 לידים)` (default when ≥2 photos succeeded) + individual tabs `תמונה 1` .. `תמונה N`.
  - `MultiPhotoSummary` renders 12-lead coverage grid (Limb `I–aVF` + Chest `V1–V6`), per-photo comparison table, discrepancy alerts, and 3D-heart source selector above the unified `ResultsDashboard`.
