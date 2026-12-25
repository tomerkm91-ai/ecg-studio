import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ClipboardPaste,
  Download,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Loader2,
  Play,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { LAYOUT_OPTIONS } from '../lib/layoutLabels';
import { MAX_ECG_PHOTOS, type EcgPhotoSlot } from '../types/ecg';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

interface PhotoEntryBarProps {
  photos: EcgPhotoSlot[];
  activeReviewPhotoId: string | null;
  statusMessage: string;
  isBusy: boolean;
  onAddFiles: (files: File[]) => void;
  onRemovePhoto: (photoId: string) => void;
  onChangePhotoLayout: (photoId: string, layout: string) => void;
  onInspectPhoto: (photoId: string) => void;
  onAnalyzeAll: () => void;
  onStopAnalyze: () => void;
  onOpenManualMark: () => void;
  onClearAll: () => void;
}

const STATUS_BADGE: Record<EcgPhotoSlot['status'], { label: string; cls: string }> = {
  idle: { label: 'ממתין', cls: 'slot-idle' },
  inspecting: { label: 'קורא שורות…', cls: 'slot-busy' },
  inspected: { label: 'שורות מוכנות', cls: 'slot-inspected' },
  running: { label: 'מנתח…', cls: 'slot-busy' },
  done: { label: 'נותח', cls: 'slot-done' },
  error: { label: 'נדרש תיקון', cls: 'slot-error' },
};

export const PhotoEntryBar: React.FC<PhotoEntryBarProps> = ({
  photos,
  activeReviewPhotoId,
  statusMessage,
  isBusy,
  onAddFiles,
  onRemovePhoto,
  onChangePhotoLayout,
  onInspectPhoto,
  onAnalyzeAll,
  onStopAnalyze,
  onOpenManualMark,
  onClearAll,
}) => {
  const [dragActive, setDragActive] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installTip, setInstallTip] = useState<string | null>(null);
  const [pasteError, setPasteError] = useState<string | null>(null);

  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const isFull = photos.length >= MAX_ECG_PHOTOS;
  const remainingSlots = Math.max(0, MAX_ECG_PHOTOS - photos.length);
  const doneCount = photos.filter((p) => p.status === 'done' && p.analysisResult?.ok).length;

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onPaste = (e: ClipboardEvent) => {
      const items = Array.from(e.clipboardData?.items || []);
      const files = items
        .filter((i) => i.type.startsWith('image/'))
        .map((i) => i.getAsFile())
        .filter((f): f is File => Boolean(f));
      if (files.length > 0) {
        e.preventDefault();
        setPasteError(null);
        onAddFiles(files);
      }
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('paste', onPaste);
    };
  }, [onAddFiles]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files || []);
    e.target.value = '';
    if (list.length > 0) {
      setPasteError(null);
      onAddFiles(list);
    }
  };

  const handlePasteClick = async () => {
    setPasteError(null);
    try {
      const list = await navigator.clipboard.read();
      const collected: File[] = [];
      for (const item of list) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (type) {
          const blob = await item.getType(type);
          const ext = type.split('/')[1] || 'png';
          collected.push(new File([blob], `clipboard-${collected.length + 1}.${ext}`, { type }));
        }
      }
      if (collected.length > 0) {
        onAddFiles(collected);
        return;
      }
      setPasteError('לא נמצאה תמונה בלוח. העתיקו תמונה ונסו שוב.');
    } catch {
      setPasteError('אפשר להדביק עם Ctrl+V / ⌘V או לבחור תמונות ישירות מהגלריה.');
    }
  };

  const handleInstall = async () => {
    if (installPrompt) {
      await installPrompt.prompt();
      setInstallPrompt(null);
      return;
    }
    setInstallTip(
      window.location.protocol === 'file:'
        ? 'התקנה למסך הבית זמינה דרך כתובת HTTPS של היישום.'
        : 'באייפון (Safari): שיתוף ← הוספה למסך הבית. באנדרואיד (Chrome): תפריט ← התקנת אפליקציה.'
    );
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const list = Array.from(e.dataTransfer.files || []);
    if (list.length > 0) {
      setPasteError(null);
      onAddFiles(list);
    }
  };

  return (
    <section
      className={`card photo-bar ${dragActive ? 'drop-active' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={handleDrop}
      aria-label="טעינת צילומי אק״ג (עד 4 תמונות למטופל)"
    >
      <div className="btn-row">
        <button
          type="button"
          className="btn primary"
          disabled={isFull || isBusy}
          onClick={() => cameraRef.current?.click()}
        >
          <Camera size={16} />
          {photos.length === 0 ? 'צילום אק״ג' : 'הוסף צילום'}
        </button>
        <input
          ref={cameraRef}
          type="file"
          accept="image/*,.heic,.heif"
          capture="environment"
          hidden
          onChange={handleFileChange}
        />

        <button
          type="button"
          className="btn secondary"
          disabled={isFull || isBusy}
          onClick={() => galleryRef.current?.click()}
        >
          <ImageIcon size={16} />
          גלריה (עד {MAX_ECG_PHOTOS})
        </button>
        <input
          ref={galleryRef}
          type="file"
          accept="image/*,.heic,.heif"
          multiple
          hidden
          onChange={handleFileChange}
        />

        <button
          type="button"
          className="btn secondary"
          disabled={isFull || isBusy}
          onClick={() => fileRef.current?.click()}
        >
          <FolderOpen size={16} />
          קבצים
        </button>
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          onChange={handleFileChange}
        />

        <button
          type="button"
          className="btn ghost"
          disabled={isFull || isBusy}
          onClick={handlePasteClick}
        >
          <ClipboardPaste size={16} />
          הדבקה
        </button>

        <span className="photo-counter num">
          {photos.length}/{MAX_ECG_PHOTOS} תמונות
        </span>

        <button
          type="button"
          className="btn ghost push-end"
          onClick={handleInstall}
        >
          <Download size={16} />
          התקנה בטלפון
        </button>
      </div>

      {photos.length === 0 && (
        <p className="muted hint-line">
          אפשר להעלות תמונה אחת או עד <strong>{MAX_ECG_PHOTOS} תמונות אק״ג של אותו מטופל</strong> (למשל חצי גפיים I–aVF + חצי חזה V1–V6, או כמה צילומים של אותו תרשים לשיפור הדיוק). המערכת מנתחת כל תמונה בנפרד ומאחדת לתמונה אחת מדויקת — הכול מקומית במכשיר.
        </p>
      )}

      {isFull && (
        <p className="muted small" style={{ marginTop: 6 }}>
          הגעתם למקסימום {MAX_ECG_PHOTOS} תמונות למטופל. ניתן להסיר תמונה כדי להעלות אחרת במקומה.
        </p>
      )}

      {installTip && (
        <div className="info-banner">
          <span>{installTip}</span>
          <button
            type="button"
            className="icon-btn"
            aria-label="סגור הודעה"
            onClick={() => setInstallTip(null)}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {pasteError && <p className="status-warn">{pasteError}</p>}

      {statusMessage && (
        <p className="status-line" role="status">
          {statusMessage}
        </p>
      )}

      {photos.length > 0 && (
        <div className="photo-actions">
          <div className="photo-slots-grid">
            {photos.map((slot) => {
              const badge = STATUS_BADGE[slot.status];
              const isReviewing = activeReviewPhotoId === slot.id;
              const isSlotBusy = slot.status === 'inspecting' || slot.status === 'running';
              return (
                <div
                  key={slot.id}
                  className={`photo-slot-card ${isReviewing ? 'active' : ''} status-${slot.status}`}
                >
                  <div className="photo-slot-head">
                    <strong className="photo-slot-title">תמונה {slot.index}</strong>
                    <span className={`slot-badge ${badge.cls}`}>
                      {isSlotBusy && <Loader2 size={12} className="spin-icon" />}
                      {slot.status === 'done' && <CheckCircle2 size={12} />}
                      {slot.status === 'error' && <AlertCircle size={12} />}
                      {badge.label}
                    </span>
                    <button
                      type="button"
                      className="icon-btn"
                      disabled={isBusy}
                      aria-label={`הסר תמונה ${slot.index}`}
                      title="הסר תמונה"
                      onClick={() => onRemovePhoto(slot.id)}
                    >
                      <X size={14} />
                    </button>
                  </div>

                  {slot.previewUrl && (
                    <div className="slot-thumb-box">
                      <img
                        src={slot.previewUrl}
                        alt={`תצוגה מקדימה של תמונה ${slot.index}`}
                        className="slot-thumb-img"
                      />
                    </div>
                  )}

                  <div className="slot-meta muted small">
                    <span className="truncate-name" title={slot.name}>
                      {slot.name}
                    </span>
                    <span className="num">
                      {(slot.sizeBytes / 1_048_576).toFixed(1)} MiB
                    </span>
                  </div>

                  <label className="slot-layout-field">
                    <span className="muted small">פריסת צילום</span>
                    <select
                      value={slot.layoutOpt}
                      disabled={isBusy}
                      onChange={(e) => onChangePhotoLayout(slot.id, e.target.value)}
                    >
                      {LAYOUT_OPTIONS.map((opt) => (
                        <option key={opt.value || 'auto'} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  {slot.errorMsg && (
                    <div className="slot-error-hint" title={slot.errorMsg}>
                      {slot.errorMsg}
                    </div>
                  )}

                  <div className="slot-card-actions">
                    <button
                      type="button"
                      className="btn ghost sm"
                      disabled={isBusy}
                      onClick={() => onInspectPhoto(slot.id)}
                    >
                      בדיקת שורות
                    </button>
                  </div>
                </div>
              );
            })}

            {remainingSlots > 0 && !isBusy && (
              <button
                type="button"
                className="photo-slot-add"
                onClick={() => galleryRef.current?.click()}
              >
                <ImageIcon size={22} />
                <span>הוסף תמונה ({photos.length + 1}/{MAX_ECG_PHOTOS})</span>
                <span className="muted small">למשל חצי גפיים / חזה נוסף</span>
              </button>
            )}
          </div>

          <div className="btn-row" style={{ marginTop: 12 }}>
            {photos.length === 1 ? (
              <>
                <button
                  type="button"
                  className="btn accent"
                  disabled={isBusy}
                  onClick={() => onInspectPhoto(photos[0].id)}
                >
                  <Play size={16} />
                  בדיקת שורות וניתוח
                </button>
                <button
                  type="button"
                  className="btn primary"
                  disabled={isBusy}
                  onClick={onAnalyzeAll}
                >
                  <Play size={16} />
                  ניתוח מהיר
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn accent"
                disabled={isBusy}
                onClick={onAnalyzeAll}
              >
                <Layers size={16} />
                {doneCount === photos.length
                  ? `נתח מחדש את כל ${photos.length} התמונות ואיחד`
                  : `נתח את כל ${photos.length} התמונות ואיחד ל־12 לידים`}
              </button>
            )}

            {isBusy && (
              <button
                type="button"
                className="btn danger"
                onClick={onStopAnalyze}
              >
                <Square size={15} />
                עצירה
              </button>
            )}

            <button
              type="button"
              className="btn secondary"
              onClick={onOpenManualMark}
            >
              <SlidersHorizontal size={16} />
              סימון פעימות ידני (אופליין)
            </button>

            <button
              type="button"
              className="btn ghost push-end"
              onClick={onClearAll}
            >
              <Trash2 size={15} />
              {photos.length > 1 ? 'נקה את כל התמונות' : 'נקה צילום'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
