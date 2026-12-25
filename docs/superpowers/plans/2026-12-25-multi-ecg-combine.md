# Multi-Photo ECG Analysis & 12-Lead Fusion Implementation Plan

> **For agentic workers:** Implementing inline task-by-task using TDD (`test-driven-development`) and verifying before completion (`verification-before-completion`).

**Goal:** Enable uploading up to 4 ECG images of a single patient in `ecg-studio`, analyzing each photo independently, and combining them into one higher-accuracy 12-lead assessment with coverage tracking, disagreement alerts, and unified conduction/ST evaluation.

**Architecture:** Each uploaded photo (1..4) keeps its own file, per-photo layout/rotate/lead-order options, `InspectResult`, and `AnalysisResult`, analyzed sequentially by the existing Pyodide Web Worker (one `/tmp/in.img` buffer at a time for mobile memory safety). `digitize.py` gains explicit 3-lead strip layouts (`3x1-limb`, `3x1-aug`, `3x1-v13`, `3x1-v46`) and `core.py` returns compact `lead_features` inside `conduction`. A pure TypeScript fusion module (`src/lib/multiEcgCombine.ts`) merges all 12 leads, computes quality-weighted consensus metrics and circular-mean axes, flags inter-photo discrepancies, and re-evaluates AHA/Strauss conduction and ST/T territory flags.

**Tech Stack:** Vite, React 19, TypeScript 5.7, Vitest 4, Pyodide 0.28 (Python 3.13 + NumPy, SciPy, OpenCV).

**Spec:** `docs/superpowers/specs/2026-12-25-multi-ecg-combine-design.md`

## Global Constraints
- Max 4 photos per patient (`MAX_ECG_PHOTOS = 4`).
- All computation runs locally in browser/Pyodide; zero server upload.
- Preserve Hebrew RTL UI, dark/light themes, and educational disclaimer (`כלי הוראה ולמידה בלבד`).
- Single-photo upload continues to work cleanly without extra friction.
- `npm run typecheck`, `npm test`, and `npm run build` must all pass cleanly.

## Review Focus
1. **Partial failure resilience:** 1 of 4 photos fails digitization -> the other 3 still combine cleanly and the failed photo displays its own error without blocking the unified view.
2. **Split 12-lead combination (`6x1` limb + `6x1V` chest, or 4 × `3x1`):** Limb leads (`I–aVF`) + frontal axis from one photo merge with precordial leads (`V1–V6`) + conduction features from another to yield 12/12 lead coverage and a complete LBBB/RBBB/fascicular verdict.
3. **Unusable lead suppression:** A lead marked in `leads_unusable` in photo A is ignored in favor of a clean reading of the same lead in photo B.
4. **Disagreement detection:** Conflicting HR (>10 bpm), QRS (>15 ms), PR (>25 ms), or axis (>30° circular distance) across photos raises explicit Hebrew discrepancy warnings and does NOT narrow the QRS uncertainty band.
5. **Angle wraparound:** Frontal axis circular mean handles `-175°` and `+175°` correctly (yielding `±180°`, never `0°`), and switching between photos in the worker always passes that photo's bytes so `/tmp/in.img` is never stale.

---

### Task 1: Python Engine — 3-Lead Layouts, `lead_features`, & Worker Byte Isolation

**Files:**
- Modify: `public/py/digitize.py`
- Modify: `public/py/core.py`
- Modify: `public/ecg-worker.js`
- Modify: `src/lib/pyodideClient.ts`
- Modify: `src/types/ecg.ts`

**Interfaces:**
- Produces:
  - `digitize.LAYOUTS` keys: `'3x1-limb'`, `'3x1-aug'`, `'3x1-v13'`, `'3x1-v46'`
  - `core.run(...)` includes `conduction.lead_features: Record<string, LeadConductionFeature>`
  - `ecgClient.run(options: InspectOptions, bytes?: ArrayBuffer): Promise<AnalysisResult>`

- [ ] **Step 1:** Verify `digitize.py` `LAYOUTS` and `lead_grid` on synthetic/real test via Python script (testing `3x1-limb`, `3x1-aug`, `3x1-v13`, `3x1-v46`, `6x1`, `6x1V`, and `6x2` on `JPG.jpg` + left/right crops).
- [ ] **Step 2:** Add `3x1-limb`, `3x1-aug`, `3x1-v13`, `3x1-v46` to `LAYOUTS` and `lead_grid()` in `public/py/digitize.py`, and keep `conduction.lead_features` in `public/py/core.py` (rounding floats to 3 decimals to keep JSON compact).
- [ ] **Step 3:** Update `src/lib/pyodideClient.ts` so `run(options, bytes?)` accepts optional `bytes` (already handled by `public/ecg-worker.js` line 91!), preventing stale `/tmp/in.img` when switching between photos 1..4.
- [ ] **Step 4:** Add TypeScript types (`LeadConductionFeature`, `EcgPhotoSlot`, `LeadCoverageEntry`, `MetricDiscrepancy`, `CombinedAnalysisResult`, `MAX_ECG_PHOTOS`) in `src/types/ecg.ts`.
- [ ] **Step 5:** Run Python verification on `JPG.jpg` (full `6x2`, left limb crop `6x1`, right chest crop `6x1V`) and verify `npm run typecheck`.

---

### Task 2: Pure TypeScript 12-Lead Fusion Engine (TDD)

**Files:**
- Create: `src/lib/multiEcgCombine.ts`
- Create: `tests/multiEcgCombine.test.ts`

**Interfaces:**
- Consumes: `AnalysisResult`, `LeadConductionFeature`, `CombinedAnalysisResult` from `src/types/ecg.ts`
- Produces:
  - `combineEcgAnalyses(inputs: PhotoAnalysisInput[]): CombinedAnalysisResult`
  - `computePhotoQualityWeight(result: AnalysisResult): number`
  - `circularWeightedMeanDeg(values: Array<{ deg: number; weight: number }>): number`
  - `circularDiffDeg(a: number, b: number): number`

- [ ] **Step 1:** Write failing Vitest tests in `tests/multiEcgCombine.test.ts` covering:
  - Single photo passthrough
  - Combining `6x1` limb (`I–aVF`, axis, PR, HR) + `6x1V` chest (`V1–V6`, RBBB/LBBB features, ST/T) -> 12/12 coverage and complete conduction verdict
  - Combining 4 three-lead strips (`I–III`, `aVR–aVF`, `V1–V3`, `V4–V6`) -> 12/12 coverage
  - Combining 3 overlapping full 12-lead photos where photo 1 has `leads_unusable: { V6: 5.8 }` and photo 2 reads `V6` cleanly -> clean `V6` wins; agreeing QRS narrows uncertainty band from ±17 ms to ±12 ms
  - Discrepancy alerts when HR differs >10 bpm, QRS differs >15 ms, PR differs >25 ms, or axis differs >30° (and QRS band is NOT narrowed on conflict)
  - Circular axis wraparound (`-175°` and `+175°` -> `180°` / `-180°`, diff = `10°`, no false disagreement)
  - Best rhythm trace selection (highest quality/beat count) for 3D Heart & Beat Compare
- [ ] **Step 2:** Run `npm test` and confirm the new tests fail.
- [ ] **Step 3:** Implement `src/lib/multiEcgCombine.ts` cleanly (weighted median, circular mean/diff, 12-lead ST/T & `lead_features` merge, AHA/Strauss conduction reassessment, contiguous ST/T & interval flags, coverage map, comparison rows, discrepancy alerts).
- [ ] **Step 4:** Run `npm test` and confirm all tests pass.

---

### Task 3: Multi-Photo Upload, Per-Photo Queue, & Unified Results UI

**Files:**
- Modify: `src/components/PhotoEntryBar.tsx`
- Create: `src/components/MultiPhotoSummary.tsx`
- Modify: `src/components/AnalyzerTab.tsx`
- Modify: `src/App.tsx`
- Modify: `src/styles/app.css`

**Interfaces:**
- Consumes: `EcgPhotoSlot`, `CombinedAnalysisResult`, `MAX_ECG_PHOTOS`, `combineEcgAnalyses`
- Produces:
  - `PhotoEntryBar`: supports adding up to 4 images (`multiple` on gallery/files, incremental camera/paste/drop), displays slot cards (1..4) with thumbnail preview toggle, status badge, per-photo remove, and batch "נתח את כל התמונות" / "הוסף תמונה" controls.
  - `MultiPhotoSummary`: displays 12-lead coverage grid split into **לידי גפיים (`I–aVF`)** and **לידי חזה (`V1–V6`)**, discrepancy alerts banner, per-photo comparison table (HR, PR, QRS, QTc, axis, leads read, verdict), and 3D-heart trace source picker.
  - `AnalyzerTab`: lets user inspect/adjust rows (`RowReviewCanvas`) for any selected photo, switch result view between `תמונה מאוחדת` and individual `תמונה 1..N`, and choose 3-lead layouts in the layout dropdown.
  - `App.tsx`: manages `photos: EcgPhotoSlot[]` (max 4), sequential inspect/run queue with cancel support, automatic fusion whenever ≥2 photos have succeeded, and 3D Heart / Beat Compare sync.

- [ ] **Step 1:** Update `src/components/PhotoEntryBar.tsx` for 1–4 photo slots with Hebrew RTL labels, clear accessible slot cards, and preserved single-photo ergonomics.
- [ ] **Step 2:** Create `src/components/MultiPhotoSummary.tsx` with responsive 12-lead coverage chips (Limb vs Chest), per-photo comparison table, discrepancy warnings, and combined JSON export.
- [ ] **Step 3:** Update `src/components/AnalyzerTab.tsx` and `src/App.tsx` to wire up multi-photo state, sequential worker execution (passing per-photo bytes), per-photo `RowReviewCanvas` editing, result view tabs (`תמונה מאוחדת` / `תמונה 1..N`), and 3-lead layout options.
- [ ] **Step 4:** Add clean dark/light theme RTL styles in `src/styles/app.css` (responsive on mobile and desktop).

---

### Task 4: Verification, Real-Image End-to-End Test, & Push

- [ ] **Step 1:** Run `npm run typecheck`, `npm test`, and `npm run build` in `ecg-studio`.
- [ ] **Step 2:** Run end-to-end verification in Python + Node on the real uploaded `JPG.jpg` (split into left limb `6x1` + right chest `6x1V` and full `6x2`) confirming the pipeline digitizes both halves and fuses them into 12/12 leads cleanly.
- [ ] **Step 3:** Visual browser verification of the built `ecg-studio` app (uploading multiple photos / checking layout, dark & light themes, RTL alignment, console zero errors).
- [ ] **Step 4:** Commit changes cleanly in `ecg-studio`, push `ecg-studio` (to trigger GitHub Pages deploy) and push `radiology-academy-tcia` (`archive/` commit `be1ee30`).
