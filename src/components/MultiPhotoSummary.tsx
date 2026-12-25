import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Heart,
  Layers,
  Sparkles,
} from 'lucide-react';
import { formatLayoutLabel } from '../lib/layoutLabels';
import type { CombinedAnalysisResult, EcgPhotoSlot } from '../types/ecg';

interface MultiPhotoSummaryProps {
  combined: CombinedAnalysisResult;
  photos: EcgPhotoSlot[];
  activeTracePhotoId: string | null;
  onSelectPhotoResult: (photoId: string) => void;
  onSelectTracePhoto: (photoId: string) => void;
}

function fmt(v: number | undefined, unit = ''): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return '—';
  return unit ? `${v} ${unit}` : String(v);
}

export const MultiPhotoSummary: React.FC<MultiPhotoSummaryProps> = ({
  combined,
  photos,
  activeTracePhotoId,
  onSelectPhotoResult,
  onSelectTracePhoto,
}) => {
  const limbCoverage = combined.coverage.filter((c) => c.group === 'limb');
  const chestCoverage = combined.coverage.filter((c) => c.group === 'chest');
  const effectiveTraceId = activeTracePhotoId || combined.bestTracePhotoId;

  const exportCombinedPackage = () => {
    const payload = {
      combined: combined.result,
      coverage: combined.coverage,
      discrepancies: combined.discrepancies,
      perPhotoSummary: combined.perPhoto,
      individualResults: photos
        .filter((p) => p.analysisResult?.ok)
        .map((p) => ({
          photoIndex: p.index,
          name: p.name,
          layoutOpt: p.layoutOpt,
          result: p.analysisResult,
        })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ecg-combined-${combined.photoCount}photos-${new Date()
      .toISOString()
      .slice(0, 19)
      .replace(/:/g, '-')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  return (
    <div className="multi-summary-stack">
      <div className="card combined-hero">
        <div className="card-header-row">
          <div>
            <h3>
              <Layers size={18} />
              תמונה מאוחדת מתוך {combined.photoCount} צילומי אק״ג
            </h3>
            <p className="muted">
              כל צילום נותח בנפרד על ציר הזמן שלו, ולאחר מכן אוחדו כל 12 הלידים (גפיים + חזה), המדדים וקריטריוני ההולכה לקבלת תמונה מלאה ומדויקת יותר.
            </p>
          </div>

          <div className="combined-badges">
            <span
              className={`coverage-badge ${
                combined.totalLeadsCovered === 12 ? 'full' : 'partial'
              }`}
            >
              <CheckCircle2 size={14} />
              כיסוי {combined.totalLeadsCovered}/12 לידים
            </span>
            {combined.qrsAgreementNarrowed && (
              <span className="coverage-badge agreed" title="הסכמה קרובה ברוחב QRS בין הצילומים">
                <Sparkles size={14} />
                דיוק QRS משופר (±12 ms)
              </span>
            )}
            <button
              type="button"
              className="btn ghost sm"
              onClick={exportCombinedPackage}
            >
              <Download size={14} />
              ייצוא מאוחד + פרטני
            </button>
          </div>
        </div>

        {/* 12-Lead Coverage Map: Limb (Einthoven) + Chest (V1-V6) */}
        <div className="lead-coverage-groups">
          <div className="lead-group-box">
            <div className="lead-group-title">
              <strong>לידי גפיים (משולש איינטהובן · I–aVF)</strong>
              <span className="muted num">{combined.limbLeadsCovered}/6</span>
            </div>
            <div className="lead-chip-row">
              {limbCoverage.map((item) => {
                const state =
                  item.sources.length > 0
                    ? 'covered'
                    : item.unusableIn.length > 0
                      ? 'unusable'
                      : 'missing';
                return (
                  <div
                    key={item.lead}
                    className={`lead-chip state-${state}`}
                    title={
                      item.sources.length > 0
                        ? `נקרא נקי מתמונה ${item.sources.join(', ')}${
                            item.unusableIn.length
                              ? ` (רועש בתמונה ${item.unusableIn.join(', ')})`
                              : ''
                          }`
                        : item.unusableIn.length > 0
                          ? `רועש/לא תקין בתמונה ${item.unusableIn.join(', ')}`
                          : 'לא נכלל בצילומים שהועלו'
                    }
                  >
                    <span className="lead-chip-name">{item.lead}</span>
                    <span className="lead-chip-src num">
                      {item.sources.length > 0
                        ? `#${item.sources.join(',')}`
                        : item.unusableIn.length > 0
                          ? 'רועש'
                          : 'חסר'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lead-group-box">
            <div className="lead-group-title">
              <strong>לידי חזה (V1–V6)</strong>
              <span className="muted num">{combined.chestLeadsCovered}/6</span>
            </div>
            <div className="lead-chip-row">
              {chestCoverage.map((item) => {
                const state =
                  item.sources.length > 0
                    ? 'covered'
                    : item.unusableIn.length > 0
                      ? 'unusable'
                      : 'missing';
                return (
                  <div
                    key={item.lead}
                    className={`lead-chip state-${state}`}
                    title={
                      item.sources.length > 0
                        ? `נקרא נקי מתמונה ${item.sources.join(', ')}${
                            item.unusableIn.length
                              ? ` (רועש בתמונה ${item.unusableIn.join(', ')})`
                              : ''
                          }`
                        : item.unusableIn.length > 0
                          ? `רועש/לא תקין בתמונה ${item.unusableIn.join(', ')}`
                          : 'לא נכלל בצילומים שהועלו'
                    }
                  >
                    <span className="lead-chip-name">{item.lead}</span>
                    <span className="lead-chip-src num">
                      {item.sources.length > 0
                        ? `#${item.sources.join(',')}`
                        : item.unusableIn.length > 0
                          ? 'רועש'
                          : 'חסר'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Discrepancy alerts */}
        {combined.discrepancies.length > 0 && (
          <div className="discrepancy-box" role="alert">
            <div className="discrepancy-title">
              <AlertTriangle size={16} />
              <strong>זוהו פערים בין הצילומים — מומלץ לבדוק כל תמונה בנפרד</strong>
            </div>
            <ul className="discrepancy-list">
              {combined.discrepancies.map((d) => (
                <li key={d.metric}>{d.message}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Per-photo comparison table + 3D heart source switcher */}
      <div className="card">
        <div className="card-header-row">
          <div>
            <h3>השוואה בין {combined.perPhoto.length} הצילומים שנותחו</h3>
            <p className="muted">
              לחצו על צילום כדי לראות את הפענוח המלא שלו בנפרד, או בחרו מאיזה צילום להזין את הלב התלת־ממדי.
            </p>
          </div>
        </div>

        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>צילום</th>
                <th>פריסה</th>
                <th>לידים</th>
                <th>דופק</th>
                <th>PR</th>
                <th>QRS</th>
                <th>QTc</th>
                <th>ציר</th>
                <th>פעולות</th>
              </tr>
            </thead>
            <tbody>
              {combined.perPhoto.map((row) => {
                const isTrace = row.photoId === effectiveTraceId;
                return (
                  <tr key={row.photoId}>
                    <td>
                      <strong>תמונה {row.photoIndex}</strong>
                      <div className="muted small truncate-name">{row.name}</div>
                    </td>
                    <td className="num">{formatLayoutLabel(row.layout)}</td>
                    <td className="num">{row.leadsRead}</td>
                    <td className="num">{fmt(row.hrBpm, 'bpm')}</td>
                    <td className="num">{fmt(row.prMs, 'ms')}</td>
                    <td className="num">{fmt(row.qrsMs, 'ms')}</td>
                    <td className="num">{fmt(row.qtcBazettMs, 'ms')}</td>
                    <td className="num">{row.axisDeg !== undefined ? `${row.axisDeg}°` : '—'}</td>
                    <td>
                      <div className="btn-row">
                        <button
                          type="button"
                          className="btn ghost sm"
                          onClick={() => onSelectPhotoResult(row.photoId)}
                        >
                          פענוח נפרד
                        </button>
                        <button
                          type="button"
                          className={`btn sm ${isTrace ? 'accent' : 'secondary'}`}
                          onClick={() => onSelectTracePhoto(row.photoId)}
                          title="סנכרן את הלב התלת־ממדי והשוואת הפעימות מצילום זה"
                        >
                          <Heart size={13} />
                          {isTrace ? 'מקור ללב 3D' : 'השתמש ללב 3D'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
