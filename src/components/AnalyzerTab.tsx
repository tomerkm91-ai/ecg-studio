import React from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Cpu,
  GraduationCap,
  Layers,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { TEACHING_PRESETS, type TeachingPreset } from '../data/teachingCases';
import { LAYOUT_OPTIONS } from '../lib/layoutLabels';
import type { EngineStatus } from '../lib/pyodideClient';
import type {
  AnalysisResult,
  CombinedAnalysisResult,
  EcgPhotoSlot,
  InspectOptions,
  LeadOrder,
  RotateOption,
} from '../types/ecg';
import { MultiPhotoSummary } from './MultiPhotoSummary';
import { ResultsDashboard } from './ResultsDashboard';
import { RowReviewCanvas } from './RowReviewCanvas';

interface AnalyzerTabProps {
  engineStatus: EngineStatus;
  layoutOpt: string;
  rotateOpt: RotateOption;
  orderOpt: LeadOrder;
  onChangeLayoutOpt: (v: string) => void;
  onChangeRotateOpt: (v: RotateOption) => void;
  onChangeOrderOpt: (v: LeadOrder) => void;
  onPreloadEngine: () => void;
  busyPhase: 'inspect' | 'run' | null;
  busyMessage: string | null;
  errorMsg: string | null;
  photos: EcgPhotoSlot[];
  activeReviewPhotoId: string | null;
  activeResultView: 'combined' | string;
  combinedAnalysis: CombinedAnalysisResult | null;
  activeTracePhotoId: string | null;
  activePreset: TeachingPreset | null;
  presetResult: AnalysisResult | null;
  classroomQuizMode: boolean;
  onToggleClassroomQuiz: () => void;
  onSelectPreset: (preset: TeachingPreset) => void;
  onSelectResultView: (view: 'combined' | string) => void;
  onSelectTracePhoto: (photoId: string) => void;
  onInspectPhoto: (photoId: string) => void;
  onRelayout: (opts: InspectOptions) => void;
  onAnalyzeReviewed: (opts: InspectOptions) => void;
  onCancel: () => void;
  onJumpToHeart: () => void;
  onJumpToBeats: () => void;
}

export const AnalyzerTab: React.FC<AnalyzerTabProps> = ({
  engineStatus,
  layoutOpt,
  rotateOpt,
  orderOpt,
  onChangeLayoutOpt,
  onChangeRotateOpt,
  onChangeOrderOpt,
  onPreloadEngine,
  busyPhase,
  busyMessage,
  errorMsg,
  photos,
  activeReviewPhotoId,
  activeResultView,
  combinedAnalysis,
  activeTracePhotoId,
  activePreset,
  presetResult,
  classroomQuizMode,
  onToggleClassroomQuiz,
  onSelectPreset,
  onSelectResultView,
  onSelectTracePhoto,
  onInspectPhoto,
  onRelayout,
  onAnalyzeReviewed,
  onCancel,
  onJumpToHeart,
  onJumpToBeats,
}) => {
  const isBooting =
    engineStatus.phase === 'pyodide' ||
    engineStatus.phase === 'packages' ||
    engineStatus.phase === 'modules';

  const reviewSlot = activeReviewPhotoId
    ? photos.find((p) => p.id === activeReviewPhotoId) || null
    : null;

  const donePhotos = photos.filter((p) => p.status === 'done' && p.analysisResult?.ok);
  const showResultSwitcher =
    !activePreset && (photos.length > 1 ? photos.some((p) => p.status === 'done' || p.status === 'error') : false);

  const selectedIndividualSlot =
    activeResultView !== 'combined'
      ? photos.find((p) => p.id === activeResultView) || donePhotos[0] || null
      : donePhotos.length === 1
        ? donePhotos[0]
        : null;

  const showingCombined =
    !activePreset && activeResultView === 'combined' && combinedAnalysis !== null;

  const displayedResult: AnalysisResult | null = activePreset
    ? presetResult
    : showingCombined
      ? combinedAnalysis.result
      : selectedIndividualSlot?.analysisResult?.ok
        ? selectedIndividualSlot.analysisResult
        : null;

  return (
    <div className="tab-stack">
      {/* Instant Classroom Teaching Presets */}
      <div className="card">
        <div className="card-header-row">
          <div>
            <h3>
              <GraduationCap size={18} />
              דוגמאות מוכנות לשיעור ולהדגמה מיידית
            </h3>
            <p className="muted">
              פתחו מקרה לימודי בלחיצה אחת כדי להדגים בכיתה קריאת מרווחים, קריטריוני הולכה, סנכרון לב 3D והשוואת פעימות — או העלו עד 4 צילומי אק״ג של מטופל למעלה.
            </p>
          </div>
        </div>

        <div className="preset-grid">
          {TEACHING_PRESETS.map((preset) => {
            const isActive = activePreset?.id === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                className={`preset-card ${isActive ? 'active' : ''}`}
                onClick={() => onSelectPreset(preset)}
              >
                <div className="preset-title">
                  <BookOpen size={15} />
                  <strong>{preset.title}</strong>
                </div>
                <span className="preset-sub num">{preset.subtitle}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Engine & Default Pre-scan Options for Uploaded Photos */}
      <div className="card">
        <div className="card-header-row">
          <div>
            <h2>ניתוח תרשים אק״ג מצילום (עד 4 תמונות למטופל)</h2>
            <p className="muted">
              עיבוד מקומי מלא במכשיר (OpenCV + SciPy ב־WebAssembly) עם עריכת שורות אינטראקטיבית ואיחוד חכם של עד 4 צילומים ל־12 לידים.
            </p>
          </div>
          <div className="engine-pill-wrap">
            <span className={`engine-badge phase-${engineStatus.phase}`}>
              <Cpu size={14} />
              {engineStatus.phase === 'ready'
                ? 'מנוע מוכן'
                : engineStatus.phase === 'error'
                  ? 'שגיאת מנוע'
                  : isBooting
                    ? `טוען (${engineStatus.pct}%)`
                    : 'טעינה לפי דרישה'}
            </span>
            {(engineStatus.phase === 'idle' || engineStatus.phase === 'error') && (
              <button type="button" className="btn ghost sm" onClick={onPreloadEngine}>
                <RefreshCw size={14} />
                טען מנוע מראש
              </button>
            )}
          </div>
        </div>

        {isBooting && (
          <div className="boot-progress">
            <div className="muted">{engineStatus.message}</div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${engineStatus.pct}%` }} />
            </div>
            <div className="muted small">
              בטעינה ראשונה יורדים numpy, scipy ו־OpenCV לדפדפן (נדרש חיבור אינטרנט ראשוני).
            </div>
          </div>
        )}

        {engineStatus.phase === 'error' && (
          <div className="error-box" style={{ marginTop: 10 }}>
            {engineStatus.message}
          </div>
        )}

        <div className="opts-bar">
          <label className="field-inline">
            <span>פריסת ברירת מחדל</span>
            <select value={layoutOpt} onChange={(e) => onChangeLayoutOpt(e.target.value)}>
              {LAYOUT_OPTIONS.map((opt) => (
                <option key={opt.value || 'auto'} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="field-inline">
            <span>סיבוב</span>
            <select
              value={rotateOpt}
              onChange={(e) => onChangeRotateOpt(e.target.value as RotateOption)}
            >
              <option value="auto">אוטומטי</option>
              <option value="0">0°</option>
              <option value="90">90°</option>
              <option value="180">180°</option>
              <option value="270">270°</option>
            </select>
          </label>

          <label className="field-inline">
            <span>סדר חיבורים</span>
            <select
              value={orderOpt}
              onChange={(e) => onChangeOrderOpt(e.target.value as LeadOrder)}
            >
              <option value="standard">תקני</option>
              <option value="norav">Norav</option>
            </select>
          </label>
        </div>
      </div>

      {/* Busy Indicator */}
      {busyPhase && (
        <div className="card busy-card">
          <Loader2 size={18} className="spin-icon" />
          <span>
            {busyMessage ||
              (busyPhase === 'inspect'
                ? 'קורא את גאומטריית הדף ומאתר שורות…'
                : 'מריץ דיגיטציה, מדידות והערכת הולכה על המכשיר…')}
          </span>
          <button type="button" className="btn ghost sm push-end" onClick={onCancel}>
            עצירת הבדיקה
          </button>
        </div>
      )}

      {/* Error Box */}
      {errorMsg && (
        <div className="error-box">
          <b>לא ניתן להשלים את הקריאה</b>
          <div style={{ marginTop: 4 }}>{errorMsg}</div>
        </div>
      )}

      {/* Interactive Row Review Editor for the selected photo */}
      {reviewSlot?.inspectResult?.preview && (
        <RowReviewCanvas
          data={reviewSlot.inspectResult}
          disabled={busyPhase !== null}
          photoLabel={
            photos.length > 1
              ? `תמונה ${reviewSlot.index} · ${reviewSlot.name}`
              : undefined
          }
          onRelayout={onRelayout}
          onAnalyze={onAnalyzeReviewed}
        />
      )}

      {/* Result View Switcher for Multi-Photo Analysis */}
      {showResultSwitcher && (
        <div className="card result-switcher-card">
          <div className="result-switcher-row" role="tablist" aria-label="מעבר בין תמונה מאוחדת לתמונות בודדות">
            {combinedAnalysis && (
              <button
                type="button"
                role="tab"
                aria-selected={activeResultView === 'combined'}
                className={`view-pill ${activeResultView === 'combined' ? 'active combined' : ''}`}
                onClick={() => onSelectResultView('combined')}
              >
                <Layers size={15} />
                תמונה מאוחדת ({combinedAnalysis.photoCount} תמונות · {combinedAnalysis.totalLeadsCovered}/12 לידים)
              </button>
            )}

            {photos.map((slot) => {
              const isSelected = activeResultView === slot.id;
              return (
                <button
                  key={slot.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={`view-pill ${isSelected ? 'active' : ''} status-${slot.status}`}
                  onClick={() => onSelectResultView(slot.id)}
                >
                  {slot.status === 'done' && <CheckCircle2 size={14} />}
                  {slot.status === 'error' && <AlertCircle size={14} />}
                  תמונה {slot.index}
                  {slot.analysisResult?.meta?.layout
                    ? ` (${slot.analysisResult.meta.layout})`
                    : ''}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Combined Multi-Photo Synthesis Banner & Comparison Table */}
      {showingCombined && combinedAnalysis && (
        <MultiPhotoSummary
          combined={combinedAnalysis}
          photos={photos}
          activeTracePhotoId={activeTracePhotoId}
          onSelectPhotoResult={(photoId) => onSelectResultView(photoId)}
          onSelectTracePhoto={onSelectTracePhoto}
        />
      )}

      {/* Selected individual photo error card with quick recovery */}
      {!activePreset &&
        !showingCombined &&
        selectedIndividualSlot &&
        selectedIndividualSlot.status === 'error' && (
          <div className="error-box">
            <b>תמונה {selectedIndividualSlot.index} ({selectedIndividualSlot.name}) לא נותחה:</b>
            <div style={{ marginTop: 4 }}>
              {selectedIndividualSlot.errorMsg || 'לא ניתן לקרוא את התרשים אוטומטית.'}
            </div>
            <div style={{ marginTop: 10 }}>
              <button
                type="button"
                className="btn secondary sm"
                disabled={busyPhase !== null}
                onClick={() => onInspectPhoto(selectedIndividualSlot.id)}
              >
                פתח בדיקת שורות ותקן ידנית
              </button>
            </div>
          </div>
        )}

      {/* Full Results Dashboard (Combined OR Individual Photo OR Teaching Preset) */}
      {displayedResult && displayedResult.ok && (
        <ResultsDashboard
          result={displayedResult}
          teachingGoal={activePreset?.teachingGoal}
          quizHidden={classroomQuizMode}
          onToggleQuizHidden={onToggleClassroomQuiz}
          onJumpToHeart={onJumpToHeart}
          onJumpToBeats={onJumpToBeats}
        />
      )}
    </div>
  );
};
