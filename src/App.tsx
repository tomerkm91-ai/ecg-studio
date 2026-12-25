import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Heart, Moon, ScanLine, Sun } from 'lucide-react';
import { AnalyzerTab } from './components/AnalyzerTab';
import { BeatCompareTab } from './components/BeatCompareTab';
import { HeartAtlasTab } from './components/HeartAtlasTab';
import { PhotoEntryBar } from './components/PhotoEntryBar';
import type { TeachingPreset } from './data/teachingCases';
import {
  buildBeatComparison,
  buildDemoBeatComparison,
} from './lib/beatAnalysis';
import { combineEcgAnalyses } from './lib/multiEcgCombine';
import { prepareEcgPhoto, validateRawPhoto } from './lib/photoPrepare';
import { ecgClient, type EngineStatus } from './lib/pyodideClient';
import { sanitizeBeats } from './lib/timing';
import {
  MAX_ECG_PHOTOS,
  type ActiveBeatSync,
  type AnalysisResult,
  type BeatComparisonState,
  type EcgPhotoSlot,
  type InspectOptions,
  type LeadOrder,
  type RotateOption,
} from './types/ecg';

type TabId = 'analyzer' | 'heart' | 'beats';
type ThemeMode = 'dark' | 'light';

function reindexSlots(list: EcgPhotoSlot[]): EcgPhotoSlot[] {
  return list.map((slot, i) => ({ ...slot, index: i + 1 }));
}

export const App: React.FC = () => {
  const [tab, setTab] = useState<TabId>('analyzer');
  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches) {
      return 'light';
    }
    return 'dark';
  });

  // Multi-photo patient queue (1..4 ECG photos)
  const [photos, setPhotos] = useState<EcgPhotoSlot[]>([]);
  const [activeReviewPhotoId, setActiveReviewPhotoId] = useState<string | null>(null);
  const [activeResultView, setActiveResultView] = useState<'combined' | string>('combined');
  const [traceSourcePhotoId, setTraceSourcePhotoId] = useState<string | null>(null);
  const [photoStatus, setPhotoStatus] = useState<string>('');

  const photosRef = useRef<EcgPhotoSlot[]>([]);
  photosRef.current = photos;

  const preparedMapRef = useRef<Map<string, Promise<File>>>(new Map());
  const previewUrlsRef = useRef<Set<string>>(new Set());
  const nextPhotoSeqRef = useRef<number>(1);
  const epochRef = useRef<number>(0);

  // Pyodide analyzer state
  const [engineStatus, setEngineStatus] = useState<EngineStatus>(() =>
    ecgClient.getStatus()
  );
  const [layoutOpt, setLayoutOpt] = useState<string>('');
  const [rotateOpt, setRotateOpt] = useState<RotateOption>('auto');
  const [orderOpt, setOrderOpt] = useState<LeadOrder>('standard');
  const [busyPhase, setBusyPhase] = useState<'inspect' | 'run' | null>(null);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Classroom teaching preset state
  const [activePreset, setActivePreset] = useState<TeachingPreset | null>(null);
  const [presetResult, setPresetResult] = useState<AnalysisResult | null>(null);
  const [classroomQuizMode, setClassroomQuizMode] = useState<boolean>(false);

  // Shared beat sync (drives 3D heart) & beat comparison state
  const [beatSync, setBeatSync] = useState<ActiveBeatSync | null>(null);
  const [beatComparison, setBeatComparison] = useState<BeatComparisonState>(() =>
    buildDemoBeatComparison()
  );
  const [openManualSignal, setOpenManualSignal] = useState<number>(0);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    return ecgClient.subscribe(setEngineStatus);
  }, []);

  useEffect(() => {
    const urls = previewUrlsRef.current;
    return () => {
      for (const u of urls) URL.revokeObjectURL(u);
      urls.clear();
    };
  }, []);

  // Automatically fuse whenever >=2 patient photos have valid analyses
  const combinedAnalysis = useMemo(() => {
    const done = photos
      .filter((p) => p.status === 'done' && p.analysisResult?.ok)
      .map((p) => ({
        photoId: p.id,
        photoIndex: p.index,
        name: p.name,
        result: p.analysisResult!,
      }));
    if (done.length < 2) return null;
    try {
      return combineEcgAnalyses(done);
    } catch {
      return null;
    }
  }, [photos]);

  const activeDisplayedAnalysis: AnalysisResult | null = useMemo(() => {
    if (activePreset) return presetResult;
    if (activeResultView === 'combined' && combinedAnalysis) {
      return combinedAnalysis.result;
    }
    const chosen = photos.find((p) => p.id === activeResultView);
    if (chosen?.analysisResult?.ok) return chosen.analysisResult;
    const firstOk = photos.find((p) => p.analysisResult?.ok);
    return firstOk?.analysisResult ?? null;
  }, [activePreset, presetResult, activeResultView, combinedAnalysis, photos]);

  // Sync 3D Heart & Beat Compare whenever analysis or chosen trace source changes
  const syncVisualizersFromResult = useCallback(
    (res: AnalysisResult | null, sourceLabel: string) => {
      if (!res?.ok || !res.trace) {
        setBeatSync(null);
        setBeatComparison(buildDemoBeatComparison());
        return;
      }
      const peaks = sanitizeBeats(res.trace.beats_s || []);
      const qrsOnsets = sanitizeBeats((res.trace.qrs_s || []).map((w) => w[0]));
      const syncBeats = peaks.length >= 2 ? peaks : qrsOnsets;
      if (syncBeats.length >= 2) {
        setBeatSync({
          beats: syncBeats,
          manual: false,
          lead: res.trace.lead,
          mv: res.trace.mv,
          fs: res.trace.fs,
        });
      } else {
        setBeatSync(null);
      }

      if (res.trace.mv && res.trace.fs) {
        const markers = qrsOnsets.length >= 3 ? qrsOnsets : peaks;
        const comp = buildBeatComparison(
          res.trace.mv,
          res.trace.fs,
          markers,
          `${sourceLabel} · ${res.trace.lead || 'רצועת קצב'}`
        );
        if (comp) setBeatComparison(comp);
      }
    },
    []
  );

  useEffect(() => {
    if (activePreset) return;
    if (photos.length === 0) return;

    const preferredId =
      traceSourcePhotoId && photos.some((p) => p.id === traceSourcePhotoId && p.analysisResult?.ok)
        ? traceSourcePhotoId
        : combinedAnalysis?.bestTracePhotoId ||
          photos.find((p) => p.analysisResult?.ok)?.id ||
          null;

    if (!preferredId) return;
    const slot = photos.find((p) => p.id === preferredId);
    if (slot?.analysisResult?.ok) {
      syncVisualizersFromResult(
        slot.analysisResult,
        photos.length > 1 ? `תמונה ${slot.index} (${slot.name})` : 'האות שחולץ מהצילום'
      );
    }
  }, [activePreset, photos, combinedAnalysis, traceSourcePhotoId, syncVisualizersFromResult]);

  const getPreparedPhoto = useCallback(async (slot: EcgPhotoSlot): Promise<File | null> => {
    const epoch = epochRef.current;
    let prom = preparedMapRef.current.get(slot.id);
    if (!prom) {
      prom = prepareEcgPhoto(slot.file);
      preparedMapRef.current.set(slot.id, prom);
    }
    try {
      const f = await prom;
      if (epoch !== epochRef.current) return null;
      // Lazily attach preview URL for HEIC files that couldn't render raw object URL
      setPhotos((prev) =>
        prev.map((p) => {
          if (p.id !== slot.id || p.previewUrl) return p;
          const url = URL.createObjectURL(f);
          previewUrlsRef.current.add(url);
          return { ...p, previewUrl: url };
        })
      );
      return f;
    } catch (err) {
      preparedMapRef.current.delete(slot.id);
      if (epoch === epochRef.current) {
        const msg = err instanceof Error ? err.message : String(err);
        setPhotos((prev) =>
          prev.map((p) =>
            p.id === slot.id ? { ...p, status: 'error', errorMsg: msg } : p
          )
        );
      }
      return null;
    }
  }, []);

  const handleAddFiles = useCallback(
    (incoming: File[]) => {
      if (incoming.length === 0) return;
      const current = photosRef.current;
      const space = MAX_ECG_PHOTOS - current.length;
      if (space <= 0) {
        setPhotoStatus(`ניתן להעלות עד ${MAX_ECG_PHOTOS} תמונות למטופל.`);
        return;
      }

      const errors: string[] = [];
      const accepted: EcgPhotoSlot[] = [];

      for (const file of incoming.slice(0, space)) {
        const err = validateRawPhoto(file);
        if (err) {
          errors.push(`${file.name || 'קובץ'}: ${err}`);
          continue;
        }
        const id = `photo-${nextPhotoSeqRef.current++}`;
        const isHeic = /\.(heic|heif)$/i.test(file.name) || /heic|heif/i.test(file.type);
        let previewUrl: string | null = null;
        if (!isHeic) {
          previewUrl = URL.createObjectURL(file);
          previewUrlsRef.current.add(previewUrl);
        }
        accepted.push({
          id,
          index: current.length + accepted.length + 1,
          file,
          name: file.name || `צילום ${current.length + accepted.length + 1}`,
          sizeBytes: file.size,
          previewUrl,
          layoutOpt,
          rotateOpt,
          orderOpt,
          customRows: null,
          status: 'idle',
          errorMsg: null,
          inspectResult: null,
          analysisResult: null,
        });
      }

      if (accepted.length === 0) {
        if (errors.length > 0) setPhotoStatus(errors[0]);
        return;
      }

      setActivePreset(null);
      setPresetResult(null);
      setErrorMsg(null);
      setPhotos((prev) => reindexSlots([...prev, ...accepted]));

      const totalAfter = current.length + accepted.length;
      const truncatedNote =
        incoming.length > space
          ? ` (נלקחו ${space} הראשונות עד למקסימום ${MAX_ECG_PHOTOS} תמונות)`
          : '';
      const errNote = errors.length > 0 ? ` · ${errors[0]}` : '';

      if (totalAfter === 1) {
        setPhotoStatus(
          `נבחר ${accepted[0].name} (${(accepted[0].sizeBytes / 1_048_576).toFixed(1)} MiB). אפשר להוסיף עד ${MAX_ECG_PHOTOS} תמונות של המטופל או להתחיל בניתוח.${errNote}`
        );
      } else {
        setPhotoStatus(
          `טעונות ${totalAfter} תמונות למטופל${truncatedNote}. לחצו ״נתח את כל ${totalAfter} התמונות ואיחד ל־12 לידים״.${errNote}`
        );
      }
    },
    [layoutOpt, rotateOpt, orderOpt]
  );

  // Register Service Worker & consume PWA Web Share Target if present
  useEffect(() => {
    if (
      !/^https?:$/.test(window.location.protocol) ||
      !('serviceWorker' in navigator)
    ) {
      return;
    }
    navigator.serviceWorker
      .register('./sw.js')
      .then(async () => {
        const token = new URL(window.location.href).searchParams.get('shared');
        if (!token || !/^[a-f0-9-]{36}$/.test(token)) return;
        const cache = await caches.open('stage21-inbox');
        const key = new URL('./share-item/' + token, window.location.href);
        const res = await cache.match(key);
        if (res) {
          await cache.delete(key);
          const blob = await res.blob();
          const ext = blob.type.split('/')[1] || 'jpg';
          handleAddFiles([new File([blob], `shared-ecg.${ext}`, { type: blob.type })]);
        } else {
          setPhotoStatus('התמונה המשותפת אינה זמינה עוד. ניתן לבחור אותה מהגלריה.');
        }
        window.history.replaceState({}, '', window.location.pathname);
      })
      .catch(() => {
        if (window.location.search.includes('shared=')) {
          setPhotoStatus('ניתן לבחור את הצילום ישירות מהגלריה.');
        }
      });
  }, [handleAddFiles]);

  const handleRemovePhoto = useCallback((photoId: string) => {
    const target = photosRef.current.find((p) => p.id === photoId);
    if (target?.previewUrl) {
      URL.revokeObjectURL(target.previewUrl);
      previewUrlsRef.current.delete(target.previewUrl);
    }
    preparedMapRef.current.delete(photoId);

    setPhotos((prev) => reindexSlots(prev.filter((p) => p.id !== photoId)));
    setActiveReviewPhotoId((curr) => (curr === photoId ? null : curr));
    setTraceSourcePhotoId((curr) => (curr === photoId ? null : curr));
    setActiveResultView((curr) => (curr === photoId ? 'combined' : curr));
    setErrorMsg(null);
  }, []);

  const handleChangePhotoLayout = useCallback((photoId: string, newLayout: string) => {
    setPhotos((prev) =>
      prev.map((p) =>
        p.id === photoId
          ? {
              ...p,
              layoutOpt: newLayout,
              customRows: null,
              status: p.status === 'done' || p.status === 'error' ? 'idle' : p.status,
              errorMsg: null,
            }
          : p
      )
    );
  }, []);

  const handleInspectPhoto = useCallback(
    async (photoId: string) => {
      if (busyPhase) return;
      const slot = photosRef.current.find((p) => p.id === photoId);
      if (!slot) return;

      const epoch = epochRef.current;
      setTab('analyzer');
      setActivePreset(null);
      setPresetResult(null);
      setActiveReviewPhotoId(photoId);
      setBusyPhase('inspect');
      setBusyMessage(`קורא את גאומטריית הדף של תמונה ${slot.index} (${slot.name})…`);
      setErrorMsg(null);
      setPhotoStatus(`קורא את גאומטריית הדף של תמונה ${slot.index}…`);
      setPhotos((prev) =>
        prev.map((p) => (p.id === photoId ? { ...p, status: 'inspecting', errorMsg: null } : p))
      );

      try {
        const prepared = await getPreparedPhoto(slot);
        if (!prepared || epoch !== epochRef.current) return;
        const bytes = await prepared.arrayBuffer();
        if (epoch !== epochRef.current) return;

        const res = await ecgClient.inspect(
          {
            layout: slot.layoutOpt || null,
            rotate: slot.rotateOpt,
            lead_order: slot.orderOpt,
          },
          bytes
        );
        if (epoch !== epochRef.current) return;

        if (res.kind === 'image' || (!res.ok && !res.preview)) {
          const msg = res.error || 'לא ניתן לפתוח את הקובץ כתמונה.';
          setPhotos((prev) =>
            prev.map((p) =>
              p.id === photoId
                ? { ...p, status: 'error', errorMsg: msg, inspectResult: null }
                : p
            )
          );
          setErrorMsg(msg);
          setPhotoStatus(`קריאת תמונה ${slot.index} נעצרה.`);
        } else {
          setPhotos((prev) =>
            prev.map((p) =>
              p.id === photoId
                ? {
                    ...p,
                    status: 'inspected',
                    errorMsg: res.ok ? null : res.error || null,
                    inspectResult: res,
                    layoutOpt: res.layout || p.layoutOpt,
                  }
                : p
            )
          );
          setPhotoStatus(
            res.ok
              ? `השורות בתמונה ${slot.index} זוהו. בדקו את הקווים ולחצו ״נתח תרשים״.`
              : `נדרש תיקון ידני של הפריסה והשורות בתמונה ${slot.index} לפני הניתוח.`
          );
        }
      } catch (err) {
        if (epoch === epochRef.current) {
          const msg = err instanceof Error ? err.message : String(err);
          setPhotos((prev) =>
            prev.map((p) => (p.id === photoId ? { ...p, status: 'error', errorMsg: msg } : p))
          );
          setErrorMsg(msg);
          setPhotoStatus('הבדיקה נעצרה.');
        }
      } finally {
        if (epoch === epochRef.current) {
          setBusyPhase(null);
          setBusyMessage(null);
        }
      }
    },
    [busyPhase, getPreparedPhoto]
  );

  const handleRelayout = useCallback(
    async (opts: InspectOptions) => {
      if (!activeReviewPhotoId) return;
      const slot = photosRef.current.find((p) => p.id === activeReviewPhotoId);
      if (!slot) return;

      const epoch = epochRef.current;
      setBusyPhase('inspect');
      setBusyMessage(`מזהה מחדש שורות בתמונה ${slot.index}…`);
      setErrorMsg(null);
      try {
        const prepared = await getPreparedPhoto(slot);
        if (!prepared || epoch !== epochRef.current) return;
        const bytes = await prepared.arrayBuffer();
        if (epoch !== epochRef.current) return;

        const res = await ecgClient.inspect(opts, bytes);
        if (epoch !== epochRef.current) return;
        if (res.kind === 'image' || (!res.ok && !res.preview)) {
          setErrorMsg(res.error || 'שגיאה בזיהוי הפריסה.');
        } else {
          setPhotos((prev) =>
            prev.map((p) =>
              p.id === activeReviewPhotoId
                ? {
                    ...p,
                    inspectResult: res,
                    layoutOpt: opts.layout ?? res.layout ?? '',
                    orderOpt: opts.lead_order || p.orderOpt,
                    status: 'inspected',
                    errorMsg: res.ok ? null : res.error || null,
                  }
                : p
            )
          );
        }
      } catch (err) {
        if (epoch === epochRef.current) {
          setErrorMsg(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (epoch === epochRef.current) {
          setBusyPhase(null);
          setBusyMessage(null);
        }
      }
    },
    [activeReviewPhotoId, getPreparedPhoto]
  );

  const handleAnalyzeReviewed = useCallback(
    async (opts: InspectOptions) => {
      if (!activeReviewPhotoId) return;
      const slot = photosRef.current.find((p) => p.id === activeReviewPhotoId);
      if (!slot) return;

      const epoch = epochRef.current;
      setBusyPhase('run');
      setBusyMessage(`מנתח את תמונה ${slot.index} (${slot.name}) מקומית…`);
      setErrorMsg(null);
      setPhotoStatus(`מנתח את תמונה ${slot.index} מקומית…`);
      setPhotos((prev) =>
        prev.map((p) => (p.id === activeReviewPhotoId ? { ...p, status: 'running', errorMsg: null } : p))
      );

      const t0 = performance.now();
      try {
        const prepared = await getPreparedPhoto(slot);
        if (!prepared || epoch !== epochRef.current) return;
        const bytes = await prepared.arrayBuffer();
        if (epoch !== epochRef.current) return;

        const res = await ecgClient.run(opts, bytes);
        if (epoch !== epochRef.current) return;

        if (!res.ok) {
          const msg =
            res.error ||
            'הכלי מסרב לנחש — תקנו את קווי השורות, בחרו פריסה אחרת או צלמו מלמעלה ומקביל לנייר.';
          setPhotos((prev) =>
            prev.map((p) =>
              p.id === activeReviewPhotoId ? { ...p, status: 'error', errorMsg: msg } : p
            )
          );
          setErrorMsg(msg);
          setPhotoStatus(`הניתוח של תמונה ${slot.index} נעצר.`);
          return;
        }

        const elapsedSec = (performance.now() - t0) / 1000;
        const enriched: AnalysisResult = { ...res, elapsedSec };
        setActivePreset(null);
        setPresetResult(null);

        const nextDoneCount =
          photosRef.current.filter((p) => p.id !== activeReviewPhotoId && p.status === 'done' && p.analysisResult?.ok)
            .length + 1;

        setPhotos((prev) =>
          prev.map((p) =>
            p.id === activeReviewPhotoId
              ? {
                  ...p,
                  status: 'done',
                  errorMsg: null,
                  layoutOpt: opts.layout ?? p.layoutOpt,
                  customRows: opts.rows ?? null,
                  analysisResult: enriched,
                }
              : p
          )
        );

        if (nextDoneCount >= 2) {
          setActiveResultView('combined');
          setPhotoStatus(
            `תמונה ${slot.index} נותחה (${elapsedSec.toFixed(1)} שנ׳) והתמונה המאוחדת עודכנה (${nextDoneCount} תמונות).`
          );
        } else {
          setActiveResultView(activeReviewPhotoId);
          setPhotoStatus(
            `הניתוח של תמונה ${slot.index} הושלם (${elapsedSec.toFixed(1)} שניות). הלב התלת־ממדי והשוואת הפעימות עודכנו.`
          );
        }
      } catch (err) {
        if (epoch === epochRef.current) {
          const msg = err instanceof Error ? err.message : String(err);
          setPhotos((prev) =>
            prev.map((p) =>
              p.id === activeReviewPhotoId ? { ...p, status: 'error', errorMsg: msg } : p
            )
          );
          setErrorMsg(msg);
          setPhotoStatus('הניתוח נכשל.');
        }
      } finally {
        if (epoch === epochRef.current) {
          setBusyPhase(null);
          setBusyMessage(null);
        }
      }
    },
    [activeReviewPhotoId, getPreparedPhoto]
  );

  const handleAnalyzeAll = useCallback(async () => {
    const queue = photosRef.current;
    if (queue.length === 0 || busyPhase) return;

    const epoch = epochRef.current;
    setTab('analyzer');
    setActivePreset(null);
    setPresetResult(null);
    setActiveReviewPhotoId(null);
    setErrorMsg(null);
    setBusyPhase('run');

    let succeeded = 0;
    let failed = 0;
    let firstFailedId: string | null = null;
    let lastSucceededId: string | null = null;

    for (let i = 0; i < queue.length; i++) {
      if (epoch !== epochRef.current) return;
      const slot = photosRef.current.find((p) => p.id === queue[i].id);
      if (!slot) continue;

      const label = `תמונה ${slot.index} מתוך ${queue.length} (${slot.name})`;
      setBusyMessage(`מנתח ${label}…`);
      setPhotoStatus(`מנתח ${label}…`);
      setPhotos((prev) =>
        prev.map((p) => (p.id === slot.id ? { ...p, status: 'running', errorMsg: null } : p))
      );

      const t0 = performance.now();
      try {
        const prepared = await getPreparedPhoto(slot);
        if (!prepared || epoch !== epochRef.current) {
          if (epoch !== epochRef.current) return;
          failed++;
          firstFailedId = firstFailedId || slot.id;
          continue;
        }
        const bytes = await prepared.arrayBuffer();
        if (epoch !== epochRef.current) return;

        // First inspect so preview/rows are available if user later wants to fine-tune
        const baseOpts: InspectOptions = {
          layout: slot.layoutOpt || null,
          rotate: slot.customRows ? String(slot.inspectResult?.rotate_deg ?? 0) : slot.rotateOpt,
          lead_order: slot.orderOpt,
          rows: slot.customRows,
        };

        const insp = await ecgClient.inspect(baseOpts, bytes.slice(0));
        if (epoch !== epochRef.current) return;

        if (!insp.ok) {
          const msg = insp.error || 'לא ניתן לזהות שורות אוטומטית בתמונה זו.';
          failed++;
          firstFailedId = firstFailedId || slot.id;
          setPhotos((prev) =>
            prev.map((p) =>
              p.id === slot.id
                ? {
                    ...p,
                    status: 'error',
                    errorMsg: msg,
                    inspectResult: insp.preview ? insp : null,
                  }
                : p
            )
          );
          continue;
        }

        const runOpts: InspectOptions = {
          layout: insp.layout || baseOpts.layout,
          rotate: String(insp.rotate_deg ?? 0),
          lead_order: insp.lead_order || baseOpts.lead_order,
          rows: insp.rows && insp.rows.length ? insp.rows : baseOpts.rows,
        };

        const res = await ecgClient.run(runOpts, bytes);
        if (epoch !== epochRef.current) return;

        if (!res.ok) {
          const msg = res.error || 'הניתוח נעצר עבור תמונה זו.';
          failed++;
          firstFailedId = firstFailedId || slot.id;
          setPhotos((prev) =>
            prev.map((p) =>
              p.id === slot.id
                ? {
                    ...p,
                    status: 'error',
                    errorMsg: msg,
                    inspectResult: insp,
                  }
                : p
            )
          );
          continue;
        }

        const elapsedSec = (performance.now() - t0) / 1000;
        const enriched: AnalysisResult = { ...res, elapsedSec };
        succeeded++;
        lastSucceededId = slot.id;
        setPhotos((prev) =>
          prev.map((p) =>
            p.id === slot.id
              ? {
                  ...p,
                  status: 'done',
                  errorMsg: null,
                  layoutOpt: insp.layout || p.layoutOpt,
                  inspectResult: insp,
                  analysisResult: enriched,
                }
              : p
          )
        );
      } catch (err) {
        if (epoch !== epochRef.current) return;
        const msg = err instanceof Error ? err.message : String(err);
        failed++;
        firstFailedId = firstFailedId || slot.id;
        setPhotos((prev) =>
          prev.map((p) => (p.id === slot.id ? { ...p, status: 'error', errorMsg: msg } : p))
        );
      }
    }

    if (epoch !== epochRef.current) return;
    setBusyPhase(null);
    setBusyMessage(null);

    if (succeeded >= 2) {
      setActiveResultView('combined');
      setPhotoStatus(
        failed === 0
          ? `נותחו ${succeeded} תמונות ואוחדו לתמונה מאוחדת אחת. אפשר לעבור בין הסיכום המאוחד לכל תמונה בנפרד.`
          : `נותחו ואוחדו ${succeeded} תמונות (${failed} תמונות דורשות תיקון שורות ידני).`
      );
    } else if (succeeded === 1 && lastSucceededId) {
      setActiveResultView(lastSucceededId);
      setPhotoStatus(
        failed === 0
          ? 'הניתוח הושלם. אפשר להוסיף עד 3 תמונות נוספות של המטופל לאיחוד מדויק יותר.'
          : `תמונה אחת נותחה בהצלחה, ו־${failed} דורשות תיקון שורות ידני (לחצו ״בדיקת שורות״ בכרטיס התמונה).`
      );
      if (firstFailedId) {
        setActiveReviewPhotoId(firstFailedId);
      }
    } else {
      setErrorMsg('לא ניתן היה לנתח אף תמונה אוטומטית. בחרו פריסה מתאימה או תקנו את השורות ידנית.');
      if (firstFailedId) {
        setActiveReviewPhotoId(firstFailedId);
      }
      setPhotoStatus('נדרש תיקון ידני של השורות או הפריסה.');
    }
  }, [busyPhase, getPreparedPhoto]);

  const handleCancel = useCallback(() => {
    epochRef.current++;
    ecgClient.cancel();
    setBusyPhase(null);
    setBusyMessage(null);
    setPhotos((prev) =>
      prev.map((p) =>
        p.status === 'inspecting' || p.status === 'running' ? { ...p, status: 'idle' } : p
      )
    );
    setPhotoStatus('הבדיקה הופסקה. הצילומים שמורים לבדיקה חוזרת או לסימון ידני.');
  }, []);

  const handleClearAll = useCallback(() => {
    epochRef.current++;
    if (busyPhase) ecgClient.cancel();
    for (const u of previewUrlsRef.current) URL.revokeObjectURL(u);
    previewUrlsRef.current.clear();
    preparedMapRef.current.clear();
    setPhotos([]);
    setActiveReviewPhotoId(null);
    setActiveResultView('combined');
    setTraceSourcePhotoId(null);
    setActivePreset(null);
    setPresetResult(null);
    setErrorMsg(null);
    setBusyPhase(null);
    setBusyMessage(null);
    setBeatSync(null);
    setBeatComparison(buildDemoBeatComparison());
    setPhotoStatus('');
  }, [busyPhase]);

  const handleApplyManualBeats = useCallback((beats: number[]) => {
    setBeatSync({
      beats,
      manual: true,
    });
    setPhotoStatus(`מודל הלב מסונכרן לפי ${beats.length} פעימות שסומנו ידנית.`);
  }, []);

  const handleLoadTeachingPreset = useCallback(
    (preset: TeachingPreset) => {
      epochRef.current++;
      setActivePreset(preset);
      setPresetResult(preset.result);
      setActiveReviewPhotoId(null);
      setErrorMsg(null);
      setBusyPhase(null);
      setBusyMessage(null);
      setPhotoStatus(
        `נטענה דוגמת ההוראה: ${preset.title}. גם הלב התלת־ממדי והשוואת הפעימות עודכנו.`
      );
      syncVisualizersFromResult(preset.result, `דוגמת הוראה · ${preset.title}`);
    },
    [syncVisualizersFromResult]
  );

  const handleBeatLabelChange = useCallback((beatIndex: number, label: string) => {
    setBeatComparison((prev) => ({
      ...prev,
      rows: prev.rows.map((r) => (r.index === beatIndex ? { ...r, label } : r)),
    }));
  }, []);

  const primaryPhotoFile = useMemo(() => {
    if (traceSourcePhotoId) {
      const found = photos.find((p) => p.id === traceSourcePhotoId);
      if (found) return found.file;
    }
    if (combinedAnalysis?.bestTracePhotoId) {
      const best = photos.find((p) => p.id === combinedAnalysis.bestTracePhotoId);
      if (best) return best.file;
    }
    return photos[0]?.file ?? null;
  }, [photos, traceSourcePhotoId, combinedAnalysis]);

  return (
    <div className="app-shell">
      <header className="app-header">
        <div>
          <span className="eyebrow">ECG STUDIO · אפליקציית הוראה ותרגול</span>
          <h1>לימוד אק״ג והלב בתנועה</h1>
        </div>
        <button
          type="button"
          className="btn ghost sm"
          onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          aria-label="החלפת ערכת נושא"
        >
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          {theme === 'dark' ? 'מצב בהיר' : 'מצב כהה'}
        </button>
      </header>

      <div className="teaching-banner">
        <b>סביבת הוראה ותרגול אק״ג</b> — מיועדת ללמידה, להדגמה בכיתה ולתרגול קריאת תרשימים, ואינה משמשת לאבחון רפואי.
      </div>

      <PhotoEntryBar
        photos={photos}
        activeReviewPhotoId={activeReviewPhotoId}
        statusMessage={photoStatus}
        isBusy={busyPhase !== null}
        onAddFiles={handleAddFiles}
        onRemovePhoto={handleRemovePhoto}
        onChangePhotoLayout={handleChangePhotoLayout}
        onInspectPhoto={handleInspectPhoto}
        onAnalyzeAll={handleAnalyzeAll}
        onStopAnalyze={handleCancel}
        onOpenManualMark={() => {
          setTab('heart');
          setOpenManualSignal((n) => n + 1);
        }}
        onClearAll={handleClearAll}
      />

      <nav className="tabs-nav" aria-label="מודולי עבודה">
        <button
          type="button"
          className={`tab-btn ${tab === 'analyzer' ? 'active' : ''}`}
          aria-pressed={tab === 'analyzer'}
          onClick={() => setTab('analyzer')}
        >
          <ScanLine size={16} />
          מנתח אק״ג והולכה
        </button>

        <button
          type="button"
          className={`tab-btn ${tab === 'heart' ? 'active' : ''}`}
          aria-pressed={tab === 'heart'}
          onClick={() => setTab('heart')}
        >
          <Heart size={16} />
          לב תלת־ממדי מסונכרן
          {beatSync && <span className="dot-live" title="מסונכרן לפעימות" />}
        </button>

        <button
          type="button"
          className={`tab-btn ${tab === 'beats' ? 'active' : ''}`}
          aria-pressed={tab === 'beats'}
          onClick={() => setTab('beats')}
        >
          <Activity size={16} />
          השוואת פעימות
        </button>
      </nav>

      <main className="app-main">
        <section hidden={tab !== 'analyzer'}>
          <AnalyzerTab
            engineStatus={engineStatus}
            layoutOpt={layoutOpt}
            rotateOpt={rotateOpt}
            orderOpt={orderOpt}
            onChangeLayoutOpt={setLayoutOpt}
            onChangeRotateOpt={setRotateOpt}
            onChangeOrderOpt={setOrderOpt}
            onPreloadEngine={() => {
              ecgClient.ensureReady().catch(() => {});
            }}
            busyPhase={busyPhase}
            busyMessage={busyMessage}
            errorMsg={errorMsg}
            photos={photos}
            activeReviewPhotoId={activeReviewPhotoId}
            activeResultView={activeResultView}
            combinedAnalysis={combinedAnalysis}
            activeTracePhotoId={traceSourcePhotoId}
            activePreset={activePreset}
            presetResult={presetResult}
            classroomQuizMode={classroomQuizMode}
            onToggleClassroomQuiz={() => setClassroomQuizMode((v) => !v)}
            onSelectPreset={handleLoadTeachingPreset}
            onSelectResultView={setActiveResultView}
            onSelectTracePhoto={(photoId) => {
              setTraceSourcePhotoId(photoId);
              const slot = photos.find((p) => p.id === photoId);
              if (slot) {
                setPhotoStatus(`הלב התלת־ממדי והשוואת הפעימות עודכנו לפי תמונה ${slot.index}.`);
              }
            }}
            onInspectPhoto={handleInspectPhoto}
            onRelayout={handleRelayout}
            onAnalyzeReviewed={handleAnalyzeReviewed}
            onCancel={handleCancel}
            onJumpToHeart={() => setTab('heart')}
            onJumpToBeats={() => setTab('beats')}
          />
        </section>

        <section hidden={tab !== 'heart'}>
          <HeartAtlasTab
            visible={tab === 'heart'}
            beatSync={beatSync}
            photoFile={primaryPhotoFile}
            openManualSignal={openManualSignal}
            onApplyManualBeats={handleApplyManualBeats}
            conductionVerdict={activeDisplayedAnalysis?.conduction?.verdict_key}
            prMs={activeDisplayedAnalysis?.measurements?.pr_ms}
            qrsMs={activeDisplayedAnalysis?.measurements?.qrs_ms}
            qtMs={activeDisplayedAnalysis?.measurements?.qt_ms}
          />
        </section>

        <section hidden={tab !== 'beats'}>
          <BeatCompareTab
            comparison={beatComparison}
            onLabelChange={handleBeatLabelChange}
          />
        </section>
      </main>
    </div>
  );
};

export default App;
