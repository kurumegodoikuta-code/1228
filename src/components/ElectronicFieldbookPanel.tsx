import React, {useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Crosshair,
  MapPin,
  Minus,
  Plus,
  RefreshCw,
  SquarePen,
  X,
} from 'lucide-react';
import {
  BackgroundMapType,
  BOUNDARY_MARKER_PRESETS,
  MapOverlayConfig,
  PrismPreset,
  RawObservation,
  RoundObservationEntry,
  RoundObservationRecord,
  S5Telemetry,
  StationSetup,
  SurveyLine,
  SurveyPoint,
} from '../types/survey';
import {
  calcPointFromPolar,
  DEFAULT_POINT_PREFIX_PRESETS,
  FEATURE_CODES,
  formatDMS,
  normalizeRad,
  radToArcSec,
  signedAngleDiffRad,
} from '../utils/surveyMath';
import {PreviewMeasureResult, VerifyBacksightInfo} from './MeasureTopoPanel';
import {applyRule, fmtCoord, fmtDist, fmtHeight, getActiveCalc} from '../utils/rounding';
import {buildStationGroups, formatStationChipLabel} from '../utils/stationGroups';
import {SurveyPlanMap} from './SurveyPlanMap';
import {
  IconMoveStationIllust,
  IconRoundObsIllust,
  IconSingleObsIllust,
  IconStationSetupIllust,
} from './SokurimoIcons';
import {getOffsetMethodLabel, OffsetDetailBody} from './OffsetDetailViewer';
import {VoiceMemoInput} from './VoiceMemoInput';
import {
  composeFeatureCode,
  getFeatureCodeDetailPresets,
  parseFeatureCode,
} from '../utils/featureCodeDetails';

function splitPointName(name: string): {prefix: string; numStr: string} {
  const m = name.match(/^(.*?)(\d+)$/);
  if (m) return {prefix: m[1], numStr: m[2]};
  return {prefix: name, numStr: ''};
}

function stepNamePreview(name: string, delta: number): string {
  const {prefix, numStr} = splitPointName(name);
  if (numStr) {
    const next = Math.max(1, parseInt(numStr, 10) + delta);
    const padded =
      numStr.length > 1 && numStr.startsWith('0')
        ? String(next).padStart(numStr.length, '0')
        : String(next);
    return `${prefix}${padded}`;
  }
  return delta > 0 ? `${name}1` : name;
}

function formatKnownPointNameWithHash(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return trimmed;
  return trimmed.endsWith('#') ? trimmed : `${trimmed}#`;
}

function readRoundDraftEntries(key: string): RoundObservationEntry[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

interface ElectronicFieldbookPanelProps {
  jobId?: string;
  points: SurveyPoint[];
  lines: SurveyLine[];
  station: StationSetup;
  stationHistory?: StationSetup[];
  telemetry: S5Telemetry;
  simPrism: {x: number; y: number; z: number};
  rounds: RoundObservationRecord[];
  scaleFactor: number;
  selectedPrism: PrismPreset;
  ht: number;
  htUnset?: boolean;
  twoFaceToleranceSec: number;
  obsResultAutoClose1s?: boolean;
  isSimulator: boolean;
  zone: number;
  curvatureRefraction?: boolean;
  backgroundMap: BackgroundMapType;
  onChangeBackgroundMap: (bg: BackgroundMapType) => void;
  mapOverlay?: MapOverlayConfig | null;
  onMeasureSingle: () => Promise<S5Telemetry>;
  onCancelMeasure?: () => void;
  onChangeFace: () => Promise<boolean | void>;
  getLatestTelemetry?: () => S5Telemetry;
  onOpenStationSetup: () => void;
  onSaveRoundRecord: (rec: RoundObservationRecord) => void;
  onPreviewSinglePoint?: (params: {
    pointName: string;
    code: string;
    twoFace: boolean;
    dimension: '2D' | '3D';
    obsMode?: 'HV' | 'HD' | 'SD';
    offsetOut?: number;
    offsetRight?: number;
  }) => Promise<PreviewMeasureResult>;
  onStoreSinglePoint: (params: {
    pointName: string;
    code: string;
    boundaryMarker?: string;
    note?: string;
    twoFace: boolean;
    decrementName: boolean;
    dimension: '2D' | '3D';
    pattern: string;
    obsMode: 'HV' | 'HD' | 'SD';
    preMeasured?: {meas1: S5Telemetry; meas2?: S5Telemetry};
  }) => Promise<RawObservation | undefined>;
  onUpdateObservation?: (
    obsId: string,
    patch: {targetName: string; code: string; boundaryMarker?: string; note?: string}
  ) => void;
  onUpdatePointMeta?: (
    pointId: string,
    patch: {name: string; code: string; boundaryMarker?: string; note?: string}
  ) => void;
  onMoveSimPrism: (x: number, y: number) => void;
  observations?: RawObservation[];
  onTurnToPoint?: (pt: SurveyPoint) => void;
  pointPrefixPresets?: string[];
  featureCodes?: string[];
  featureCodeDetails?: Record<string, string[]>;
  boundaryMarkerPresets?: string[];
  defaultTargetName?: string;
  verifyBacksight?: VerifyBacksightInfo | null;
  onCompleteVerifyBacksight?: () => void;
  onSkipVerifyBacksight?: () => void;
  obsAbortSeq?: number;
  onObservingChange?: (active: boolean) => void;
  onRequestInternalNav?: (label: string, action: () => void) => void;
  onShowTopNotice?: (text: string | null, tone?: 'ok' | 'warn' | 'error', durationMs?: number) => void;
}

type GradeType = RoundObservationRecord['grade'];

const GRADE_ROUND_COUNTS: Record<GradeType, number> = {
  '2級基準点': 3,
  '3級基準点': 2,
  '4級基準点': 1,
  '応用測量': 1,
};

export const ElectronicFieldbookPanel: React.FC<ElectronicFieldbookPanelProps> = ({
  jobId,
  points,
  lines,
  station,
  stationHistory = [],
  telemetry,
  simPrism,
  rounds,
  scaleFactor,
  selectedPrism,
  ht,
  htUnset = true,
  twoFaceToleranceSec,
  obsResultAutoClose1s = false,
  isSimulator,
  zone,
  curvatureRefraction = true,
  backgroundMap,
  onChangeBackgroundMap,
  mapOverlay,
  onMeasureSingle,
  onCancelMeasure,
  onChangeFace,
  getLatestTelemetry,
  onOpenStationSetup,
  onSaveRoundRecord,
  onPreviewSinglePoint,
  onStoreSinglePoint,
  onUpdateObservation,
  onUpdatePointMeta,
  onMoveSimPrism,
  observations = [],
  onTurnToPoint,
  pointPrefixPresets,
  featureCodes,
  featureCodeDetails,
  boundaryMarkerPresets,
  defaultTargetName = 'T-1',
  verifyBacksight = null,
  onCompleteVerifyBacksight,
  onSkipVerifyBacksight,
  obsAbortSeq = 0,
  onObservingChange,
  onRequestInternalNav,
  onShowTopNotice,
}) => {
  const activeFeatureCodes =
    featureCodes && featureCodes.length > 0 ? featureCodes : FEATURE_CODES;
  const activeBoundaryMarkerPresets =
    boundaryMarkerPresets && boundaryMarkerPresets.length > 0
      ? boundaryMarkerPresets
      : [...BOUNDARY_MARKER_PRESETS];
  const telemetryRef = useRef(telemetry);
  telemetryRef.current = telemetry;
  const obsAbortEpochRef = useRef(0);
  const [isObsBusy, setIsObsBusy] = useState(false);
  const onObservingChangeRef = useRef(onObservingChange);
  onObservingChangeRef.current = onObservingChange;
  useEffect(() => {
    if (!obsAbortSeq) return;
    obsAbortEpochRef.current += 1;
    setIsObsBusy(false);
  }, [obsAbortSeq]);
  useEffect(() => {
    onObservingChangeRef.current?.(isObsBusy);
    return () => {
      onObservingChangeRef.current?.(false);
    };
  }, [isObsBusy]);
  const [screen, setScreen] = useState<'hub' | 'observe'>('hub');
  const [obsMode, setObsMode] = useState<'round' | 'single'>('round');
  const [viewMode, setViewMode] = useState<'hvs' | 'book' | 'plan'>('hvs');
  const [mapFocusRequest, setMapFocusRequest] = useState<{
    seq: number;
    mode: 'point';
    pointId: string;
  } | null>(null);
  const focusMapOnPoint = (pointId: string) => {
    setMapFocusRequest((prev) => ({
      seq: Math.max(Date.now(), (prev?.seq ?? 0) + 1),
      mode: 'point',
      pointId,
    }));
    setViewMode('plan');
  };
  const [grade, setGrade] = useState<GradeType>('4級基準点');
  const [targetName, setTargetName] = useState<string>(
    defaultTargetName || points.find((p) => p.name !== station.stationName)?.name || 'T-1'
  );
  const [note, setNote] = useState<string>('基準点観測');
  const [autoIncrementName, setAutoIncrementName] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('s5_fieldbook_auto_inc_v1');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [decrementName, setDecrementName] = useState<boolean>(false);
  const [roundStepTiming, setRoundStepTiming] = useState<'complete' | 'every'>('complete');
  const [showTargetModal, setShowTargetModal] = useState(false);
  const draftStorageKey = jobId
    ? `s5_fieldbook_round_draft_${jobId}`
    : 's5_fieldbook_round_draft_default';
  const [currentEntries, setCurrentEntries] = useState<RoundObservationEntry[]>(() =>
    readRoundDraftEntries(draftStorageKey)
  );
  const [expandedSavedRoundId, setExpandedSavedRoundId] = useState<string | null>(null);
  const [stationFilterKey, setStationFilterKey] = useState<string>('all');
  const [collapsedStationKeys, setCollapsedStationKeys] = useState<string[]>([]);
  const toggleStationCollapse = (key: string) => {
    setCollapsedStationKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };
  const regularObservations = useMemo(
    () => observations.filter((o) => o.source !== 'cross_section'),
    [observations]
  );
  const specialObservations = useMemo(
    () => regularObservations.filter((o) => Boolean(o.offsetDetail)),
    [regularObservations]
  );
  const stationGroups = useMemo(
    () =>
      buildStationGroups({
        station,
        stationHistory,
        observations: regularObservations,
        rounds,
      }),
    [station, stationHistory, regularObservations, rounds]
  );
  const obsStationGroups = useMemo(
    () =>
      stationGroups.filter((g) =>
        obsMode === 'round' ? g.rounds.length > 0 : g.observations.length > 0
      ),
    [stationGroups, obsMode]
  );
  const activeStationFilterKey =
    stationFilterKey === 'special' && obsMode === 'single' && specialObservations.length > 0
      ? 'special'
      : obsStationGroups.some((g) => g.key === stationFilterKey)
      ? stationFilterKey
      : 'all';
  const prevDraftKeyRef = useRef(draftStorageKey);
  useEffect(() => {
    if (prevDraftKeyRef.current !== draftStorageKey) {
      prevDraftKeyRef.current = draftStorageKey;
      setCurrentEntries(readRoundDraftEntries(draftStorageKey));
      return;
    }
    try {
      if (currentEntries.length === 0) {
        localStorage.removeItem(draftStorageKey);
      } else {
        localStorage.setItem(draftStorageKey, JSON.stringify(currentEntries));
      }
    } catch {
      // ignore storage quota errors
    }
  }, [currentEntries, draftStorageKey]);
  const [pendingEntry, setPendingEntry] = useState<{
    entry: RoundObservationEntry;
    mode: 'confirm' | 'auto1s';
    pausedAuto?: boolean;
    savedEntryRef?: RoundObservationEntry;
  } | null>(null);
  const [singleResultModal, setSingleResultModal] = useState<{
    preview: PreviewMeasureResult;
    mode: 'confirm' | 'auto1s';
    storedObsId?: string;
    storedPointId?: string;
    pausedAuto?: boolean;
    pointName: string;
    code: string;
    boundaryMarker?: string;
    note?: string;
  } | null>(null);
  const [singleCodeCustom, setSingleCodeCustom] = useState(false);
  const [singleBoundaryCustom, setSingleBoundaryCustom] = useState(false);
  const [roundCodeCustom, setRoundCodeCustom] = useState(false);
  const [roundBoundaryCustom, setRoundBoundaryCustom] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const autoCloseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!onShowTopNotice || !notice) return;
    if (/タイムアウト|timeout|応答しませんでした|応答なし|10500.*応答/i.test(notice)) return;
    const isErr =
      notice.includes('エラー') || notice.includes('失敗') || notice.includes('中止');
    onShowTopNotice(notice, isErr ? 'error' : 'ok', isErr ? 3500 : 2600);
  }, [notice, onShowTopNotice]);

  useEffect(() => {
    try {
      localStorage.setItem('s5_fieldbook_auto_inc_v1', String(autoIncrementName));
    } catch {
      // ignore
    }
  }, [autoIncrementName]);

  const clearAutoCloseTimer = () => {
    if (autoCloseTimerRef.current !== null) {
      window.clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = null;
    }
  };

  const pauseSingleAutoClose = () => {
    clearAutoCloseTimer();
    setSingleResultModal((prev) =>
      prev && prev.mode === 'auto1s' && !prev.pausedAuto ? {...prev, pausedAuto: true} : prev
    );
  };

  const pauseRoundAutoClose = () => {
    clearAutoCloseTimer();
    setPendingEntry((prev) =>
      prev && prev.mode === 'auto1s' && !prev.pausedAuto ? {...prev, pausedAuto: true} : prev
    );
  };

  const handleSaveAutoSingleResult = () => {
    if (!singleResultModal) return;
    const finalName = singleResultModal.pointName.trim() || singleResultModal.preview.pointName;
    const finalCode = singleResultModal.code.trim() || '単回観測';
    const finalBoundary = singleResultModal.boundaryMarker?.trim() || undefined;
    const finalNote = singleResultModal.note?.trim() || undefined;
    clearAutoCloseTimer();
    if (singleResultModal.storedObsId && onUpdateObservation) {
      onUpdateObservation(singleResultModal.storedObsId, {
        targetName: finalName,
        code: finalCode,
        boundaryMarker: finalBoundary,
        note: finalNote,
      });
    } else if (singleResultModal.storedPointId && onUpdatePointMeta) {
      onUpdatePointMeta(singleResultModal.storedPointId, {
        name: finalName,
        code: finalCode,
        boundaryMarker: finalBoundary,
        note: finalNote,
      });
    }
    setSingleResultModal(null);
    setNotice(`${finalName} を更新しました`);
  };

  const handleSaveAutoRoundEntry = () => {
    if (!pendingEntry) return;
    const targetRef = pendingEntry.savedEntryRef;
    const updatedEntry: RoundObservationEntry = {
      ...pendingEntry.entry,
      targetName: pendingEntry.entry.targetName.trim() || targetName.trim() || 'T-1',
      code: pendingEntry.entry.code?.trim() || undefined,
      boundaryMarker: pendingEntry.entry.boundaryMarker?.trim() || undefined,
    };
    clearAutoCloseTimer();
    if (targetRef) {
      setCurrentEntries((prev) => prev.map((item) => (item === targetRef ? updatedEntry : item)));
    }
    setPendingEntry(null);
    setNotice(`${updatedEntry.targetName} を更新しました`);
  };

  useEffect(() => {
    return () => clearAutoCloseTimer();
  }, []);

  const requiredRounds = GRADE_ROUND_COUNTS[grade];
  const currentRoundIdx =
    Math.floor(currentEntries.filter((e) => e.targetName === targetName).length) + 1;

  const targetCoord = useMemo(() => {
    const exact = points.find((p) => p.name === targetName);
    if (exact) return exact;
    const trimmed = targetName.trim();
    if (trimmed.endsWith('#')) {
      const base = trimmed.slice(0, -1);
      return points.find((p) => p.name === base) ?? null;
    }
    return null;
  }, [points, targetName]);

  const activePrefixPresets =
    pointPrefixPresets && pointPrefixPresets.length > 0
      ? pointPrefixPresets
      : DEFAULT_POINT_PREFIX_PRESETS;
  const strippedTargetForPrefix = targetName.trim().endsWith('#')
    ? targetName.trim().slice(0, -1)
    : targetName;
  const {prefix: currentPrefix} = splitPointName(strippedTargetForPrefix);
  const prefixChoices = activePrefixPresets.includes(currentPrefix)
    ? activePrefixPresets
    : [currentPrefix, ...activePrefixPresets];

  const handlePrefixSelect = (nextPrefix: string) => {
    const {numStr} = splitPointName(strippedTargetForPrefix);
    const num = numStr || '1';
    setTargetName(`${nextPrefix}${num}`);
  };

  const isStationReady = Boolean(station.isOriented && station.setupConfirmed);
  const preVerifyTargetNameRef = useRef<string | null>(null);
  const appliedVerifyKeyRef = useRef<string | null>(null);
  const verifyTargetName = verifyBacksight
    ? formatKnownPointNameWithHash(verifyBacksight.backsightName)
    : '';
  const isVerifyBacksightActive = Boolean(verifyBacksight && isStationReady && verifyTargetName);

  useEffect(() => {
    if (!verifyBacksight || !isStationReady) {
      appliedVerifyKeyRef.current = null;
      return;
    }
    const formatted = formatKnownPointNameWithHash(verifyBacksight.backsightName);
    if (!formatted) return;
    const key = `${verifyBacksight.stationSessionId ?? ''}:${formatted}`;
    if (appliedVerifyKeyRef.current === key) return;
    appliedVerifyKeyRef.current = key;
    setTargetName((curr) => {
      const trimmed = curr.trim();
      if (trimmed && !trimmed.endsWith('#')) {
        preVerifyTargetNameRef.current = trimmed;
      } else if (!preVerifyTargetNameRef.current) {
        preVerifyTargetNameRef.current = defaultTargetName || 'T-1';
      }
      return formatted;
    });
  }, [verifyBacksight, isStationReady, defaultTargetName]);

  const restoreTargetNameAfterVerify = (): string => {
    const restored = preVerifyTargetNameRef.current || defaultTargetName || 'T-1';
    preVerifyTargetNameRef.current = null;
    setTargetName(restored);
    return restored;
  };

  const handleSkipVerify = () => {
    if (targetName.trim() === verifyTargetName) {
      restoreTargetNameAfterVerify();
    }
    onSkipVerifyBacksight?.();
  };

  const formatVerifyResidualFromCoord = (
    targetLabel: string,
    x?: number,
    y?: number,
    z?: number
  ): string | null => {
    if (
      !isVerifyBacksightActive ||
      targetLabel.trim() !== verifyTargetName ||
      x === undefined ||
      y === undefined ||
      verifyBacksight?.backsightX === undefined ||
      verifyBacksight?.backsightY === undefined
    ) {
      return null;
    }
    const dHdMm =
      Math.round(
        Math.hypot(x - verifyBacksight.backsightX, y - verifyBacksight.backsightY) * 1000 * 10
      ) / 10;
    void z;
    return `確認後視較差: 水平 ${dHdMm.toFixed(1)}mm`;
  };

  const formatVerifyResidualFromAngles = (
    targetLabel: string,
    haRad: number,
    vaRad: number,
    sd: number,
    face: 1 | 2,
    ppm: number
  ): string | null => {
    if (!isVerifyBacksightActive || targetLabel.trim() !== verifyTargetName) return null;
    const pos = calcPointFromPolar({
      stationX: station.stationX,
      stationY: station.stationY,
      stationZ: station.stationZ,
      hi: station.hiUnset ? 0 : station.hi,
      ht: htUnset ? 0 : ht,
      haRad,
      vaRad,
      sd,
      zeroOffsetRad: station.backsightZeroOffsetRad,
      scaleFactor,
      prismConstMm: selectedPrism.constantMm,
      ppm,
      face,
      curvatureRefraction,
    });
    return formatVerifyResidualFromCoord(targetLabel, pos.x, pos.y, pos.z);
  };

  const advanceTargetNameAfterSingle = (recordedName: string): string | null => {
    if (isVerifyBacksightActive && recordedName.trim() === verifyTargetName) {
      const restored = restoreTargetNameAfterVerify();
      onCompleteVerifyBacksight?.();
      return restored;
    }
    if (!autoIncrementName) return null;
    const nextName = stepNamePreview(recordedName, decrementName ? -1 : 1);
    setTargetName(nextName);
    return nextName;
  };

  const advanceTargetNameAfterRound = (entry: RoundObservationEntry): string | null => {
    if (isVerifyBacksightActive && entry.targetName.trim() === verifyTargetName) {
      if (entry.roundNumber < requiredRounds) {
        return null;
      }
      const restored = restoreTargetNameAfterVerify();
      onCompleteVerifyBacksight?.();
      return restored;
    }
    if (!autoIncrementName) return null;
    if (roundStepTiming === 'complete' && entry.roundNumber < requiredRounds) {
      return null;
    }
    const nextName = stepNamePreview(entry.targetName, decrementName ? -1 : 1);
    setTargetName(nextName);
    return nextName;
  };

  const handleObserveAction = async () => {
    if (!isStationReady) {
      setNotice('器械点が未設置のため観測できません。先に器械設置を行ってください');
      return;
    }
    clearAutoCloseTimer();
    const resolvedName = targetName.trim() || 'T-1';
    const startEpoch = obsAbortEpochRef.current;
    setIsObsBusy(true);
    try {
      if (obsMode === 'single') {
        if (obsResultAutoClose1s) {
          const stored = await onStoreSinglePoint({
            pointName: resolvedName,
            code: note || '単回観測',
            twoFace: false,
            decrementName: false,
            dimension: '3D',
            pattern: '単回',
            obsMode: 'SD',
          });
          if (obsAbortEpochRef.current !== startEpoch) return;
          if (!stored) {
            const latestTel = getLatestTelemetry?.() ?? telemetryRef.current;
            setNotice(
              `測距エラー: ${latestTel.lastMeasureError || latestTel.lastWarning || '記録できませんでした'}`
            );
            return;
          }
          const verifyRes = formatVerifyResidualFromCoord(
            stored.targetName,
            stored.x,
            stored.y,
            stored.z
          );
          const nextName = advanceTargetNameAfterSingle(resolvedName);
          const latestTel = getLatestTelemetry?.() ?? telemetryRef.current;
          const initSingleCode = stored.code || '単回観測';
          const parsedSingleCode = parseFeatureCode(
            initSingleCode,
            activeFeatureCodes,
            featureCodeDetails
          );
          setSingleCodeCustom(
            Boolean(initSingleCode && !parsedSingleCode.isPresetBase) || initSingleCode === '任意'
          );
          setSingleBoundaryCustom(
            Boolean(
              stored.boundaryMarker &&
                !activeBoundaryMarkerPresets.includes(stored.boundaryMarker)
            ) || stored.boundaryMarker === 'その他'
          );
          setSingleResultModal({
            preview: {
              pointName: stored.targetName,
              haRad: stored.haRad,
              vaRad: stored.vaRad,
              sd: stored.sd,
              hd: stored.hd,
              meas1: latestTel,
            },
            mode: 'auto1s',
            storedObsId: stored.id,
            storedPointId: stored.pointId,
            pausedAuto: false,
            pointName: stored.targetName,
            code: initSingleCode,
            boundaryMarker: stored.boundaryMarker,
            note: stored.note,
          });
          autoCloseTimerRef.current = window.setTimeout(() => {
            setSingleResultModal(null);
            autoCloseTimerRef.current = null;
          }, 2000);
          setNotice(
            verifyRes
              ? `単回観測: ${resolvedName} を記録 (${verifyRes})${nextName ? ` → 次点 ${nextName}` : ''}`
              : nextName
              ? `単回観測: ${resolvedName} を記録しました → 次点 ${nextName}`
              : `単回観測: ${resolvedName} を記録しました`
          );
          return;
        }

        if (onPreviewSinglePoint) {
          const preview = await onPreviewSinglePoint({
            pointName: resolvedName,
            code: note || '単回観測',
            twoFace: false,
            dimension: '3D',
            obsMode: 'SD',
          });
          if (obsAbortEpochRef.current !== startEpoch) return;
          if (preview.meas1.lastMeasureError || preview.meas2?.lastMeasureError) {
            setNotice(
              `測距エラー: ${preview.meas1.lastMeasureError || preview.meas2?.lastMeasureError}`
            );
            return;
          }
          const initCode = note || '単回観測';
          setSingleCodeCustom(
            Boolean(initCode && !activeFeatureCodes.includes(initCode)) || initCode === '任意'
          );
          setSingleBoundaryCustom(false);
          setSingleResultModal({
            preview,
            mode: 'confirm',
            pointName: preview.pointName,
            code: initCode,
            boundaryMarker: undefined,
          });
        } else {
          const stored = await onStoreSinglePoint({
            pointName: resolvedName,
            code: note || '単回観測',
            twoFace: false,
            decrementName: false,
            dimension: '3D',
            pattern: '単回',
            obsMode: 'SD',
          });
          if (obsAbortEpochRef.current !== startEpoch) return;
          if (!stored) {
            const latestTel = getLatestTelemetry?.() ?? telemetryRef.current;
            setNotice(
              `測距エラー: ${latestTel.lastMeasureError || latestTel.lastWarning || '記録できませんでした'}`
            );
            return;
          }
          const verifyRes = formatVerifyResidualFromCoord(
            stored.targetName,
            stored.x,
            stored.y,
            stored.z
          );
          const nextName = advanceTargetNameAfterSingle(resolvedName);
          setNotice(
            verifyRes
              ? `単回観測: ${resolvedName} を記録 (${verifyRes})${nextName ? ` → 次点 ${nextName}` : ''}`
              : nextName
              ? `単回観測: ${resolvedName} を記録しました → 次点 ${nextName}`
              : `単回観測: ${resolvedName} を記録しました`
          );
        }
        return;
      }

      // Round observation (F1 -> change face -> F2)
      const m1 = await onMeasureSingle();
      if (obsAbortEpochRef.current !== startEpoch) return;
      if (m1.lastMeasureError) {
        setNotice(
          m1.lastMeasureError.includes('中止')
            ? m1.lastMeasureError
            : `測距エラー (正): ${m1.lastMeasureError}`
        );
        return;
      }
      const flippedToF2 = await onChangeFace();
      if (obsAbortEpochRef.current !== startEpoch) return;
      if (flippedToF2 === false) {
        setNotice('反転旋回エラー: 反対面(F2)へ旋回できませんでした');
        return;
      }
      await new Promise((r) => setTimeout(r, 250));
      if (obsAbortEpochRef.current !== startEpoch) return;
      const m2 = await onMeasureSingle();
      if (obsAbortEpochRef.current !== startEpoch) return;
      if (!m2.lastMeasureError?.includes('中止')) {
        await onChangeFace();
      }
      if (obsAbortEpochRef.current !== startEpoch) return;
      if (m2.lastMeasureError) {
        setNotice(
          m2.lastMeasureError.includes('中止')
            ? m2.lastMeasureError
            : `測距エラー (反): ${m2.lastMeasureError}`
        );
        return;
      }

      const f1Ha = m1.face === 1 ? normalizeRad(m1.haRad) : normalizeRad(m1.haRad - Math.PI);
      const f2Ha = m2.face === 2 ? normalizeRad(m2.haRad - Math.PI) : normalizeRad(m2.haRad);
      const f1Va = m1.face === 1 ? normalizeRad(m1.vaRad) : normalizeRad(Math.PI * 2 - m1.vaRad);
      const f2Va = m2.face === 2 ? normalizeRad(Math.PI * 2 - m2.vaRad) : normalizeRad(m2.vaRad);

      const dHzSec = Math.round(Math.abs(radToArcSec(signedAngleDiffRad(f1Ha, f2Ha))) * 10) / 10;
      const meanHaRad = normalizeRad(f1Ha + signedAngleDiffRad(f2Ha, f1Ha) / 2);
      const meanVaRad = normalizeRad(f1Va + signedAngleDiffRad(f2Va, f1Va) / 2);
      const meanSd = (m1.sd + m2.sd) / 2;

      const c1 = calcPointFromPolar({
        stationX: station.stationX,
        stationY: station.stationY,
        stationZ: station.stationZ,
        hi: station.hiUnset ? 0 : station.hi,
        ht: htUnset ? 0 : ht,
        haRad: f1Ha,
        vaRad: f1Va,
        sd: m1.sd,
        zeroOffsetRad: station.backsightZeroOffsetRad,
        scaleFactor,
        prismConstMm: selectedPrism.constantMm,
        ppm: m1.ppm,
        face: 1,
        curvatureRefraction,
      });
      const c2 = calcPointFromPolar({
        stationX: station.stationX,
        stationY: station.stationY,
        stationZ: station.stationZ,
        hi: station.hiUnset ? 0 : station.hi,
        ht: htUnset ? 0 : ht,
        haRad: f2Ha,
        vaRad: f2Va,
        sd: m2.sd,
        zeroOffsetRad: station.backsightZeroOffsetRad,
        scaleFactor,
        prismConstMm: selectedPrism.constantMm,
        ppm: m2.ppm,
        face: 1,
        curvatureRefraction,
      });

      const calc = getActiveCalc();
      const saveCoord = (v: number) =>
        calc.coordMode === 'round' ? applyRule(v, calc.coord, calc) : Number(v.toFixed(4));
      const saveHeight = (v: number) =>
        calc.coordMode === 'round' ? applyRule(v, calc.height, calc) : Number(v.toFixed(4));
      const entry: RoundObservationEntry = {
        targetName: resolvedName,
        targetX: saveCoord((c1.x + c2.x) / 2),
        targetY: saveCoord((c1.y + c2.y) / 2),
        targetZ: saveHeight((c1.z + c2.z) / 2),
        roundNumber: currentRoundIdx,
        f1HaRad: m1.haRad,
        f1VaRad: m1.vaRad,
        f1Sd: m1.sd,
        f2HaRad: m2.haRad,
        f2VaRad: m2.vaRad,
        f2Sd: m2.sd,
        meanHaRad,
        meanVaRad,
        meanSd,
        dHzSec,
        dHdMm: Math.round(Math.abs(c1.hd - c2.hd) * 1000 * 10) / 10,
        ht,
        htUnset: htUnset || undefined,
        prismConstMm: selectedPrism.constantMm,
        ppm: (m1.ppm + m2.ppm) / 2,
      };

      if (obsResultAutoClose1s) {
        const initRoundCode = note || '対回観測';
        const savedEntry: RoundObservationEntry = {
          ...entry,
          code: initRoundCode,
        };
        const verifyRes = formatVerifyResidualFromCoord(
          savedEntry.targetName,
          savedEntry.targetX,
          savedEntry.targetY,
          savedEntry.targetZ
        );
        setCurrentEntries((prev) => [...prev, savedEntry]);
        const nextName = advanceTargetNameAfterRound(savedEntry);
        setNotice(
          verifyRes
            ? `${savedEntry.targetName} 第${savedEntry.roundNumber}対回を記録 (${verifyRes})${nextName ? ` → 次点 ${nextName}` : ''}`
            : nextName
            ? `${savedEntry.targetName} 第${savedEntry.roundNumber}対回を記録しました (較差 ${savedEntry.dHzSec}″) → 次点 ${nextName}`
            : `${savedEntry.targetName} 第${savedEntry.roundNumber}/${requiredRounds}対回を記録しました (較差 ${savedEntry.dHzSec}″)`
        );
        setRoundCodeCustom(
          Boolean(initRoundCode && !activeFeatureCodes.includes(initRoundCode)) ||
            initRoundCode === '任意'
        );
        setRoundBoundaryCustom(false);
        setPendingEntry({
          entry: savedEntry,
          mode: 'auto1s',
          pausedAuto: false,
          savedEntryRef: savedEntry,
        });
        autoCloseTimerRef.current = window.setTimeout(() => {
          setPendingEntry(null);
          autoCloseTimerRef.current = null;
        }, 2000);
        return;
      }

      const initRoundCode = note || '対回観測';
      setRoundCodeCustom(
        Boolean(initRoundCode && !activeFeatureCodes.includes(initRoundCode)) ||
          initRoundCode === '任意'
      );
      setRoundBoundaryCustom(false);
      setPendingEntry({
        entry: {
          ...entry,
          code: initRoundCode,
        },
        mode: 'confirm',
      });
    } finally {
      setIsObsBusy(false);
    }
  };

  const handleConfirmSingleResult = async () => {
    if (!singleResultModal) return;
    const {preview} = singleResultModal;
    const finalName = singleResultModal.pointName.trim() || preview.pointName;
    const finalCode = singleResultModal.code.trim() || '単回観測';
    const finalBoundary = singleResultModal.boundaryMarker?.trim() || undefined;
    const finalNote = singleResultModal.note?.trim() || undefined;
    const stored = await onStoreSinglePoint({
      pointName: finalName,
      code: finalCode,
      boundaryMarker: finalBoundary,
      note: finalNote,
      twoFace: false,
      decrementName: false,
      dimension: '3D',
      pattern: '単回',
      obsMode: 'SD',
      preMeasured: {meas1: preview.meas1, meas2: preview.meas2},
    });
    setSingleResultModal(null);
    if (!stored) {
      const latestTel = getLatestTelemetry?.() ?? telemetryRef.current;
      setNotice(
        `測距エラー: ${latestTel.lastMeasureError || latestTel.lastWarning || '記録に失敗しました'}`
      );
      return;
    }
    const verifyRes = formatVerifyResidualFromCoord(
      stored.targetName,
      stored.x,
      stored.y,
      stored.z
    );
    const nextName = advanceTargetNameAfterSingle(finalName);
    setNotice(
      verifyRes
        ? `単回観測: ${finalName} を記録 (${verifyRes})${nextName ? ` → 次点 ${nextName}` : ''}`
        : nextName
        ? `単回観測: ${finalName} を記録しました → 次点 ${nextName}`
        : `単回観測: ${finalName} を記録しました`
    );
  };

  const handleConfirmPendingEntry = () => {
    if (!pendingEntry) return;
    const finalEntry: RoundObservationEntry = {
      ...pendingEntry.entry,
      targetName: pendingEntry.entry.targetName.trim() || targetName.trim() || 'T-1',
      code: pendingEntry.entry.code?.trim() || undefined,
      boundaryMarker: pendingEntry.entry.boundaryMarker?.trim() || undefined,
    };
    const verifyRes = formatVerifyResidualFromCoord(
      finalEntry.targetName,
      finalEntry.targetX,
      finalEntry.targetY,
      finalEntry.targetZ
    );
    setCurrentEntries((prev) => [...prev, finalEntry]);
    setPendingEntry(null);
    const nextName = advanceTargetNameAfterRound(finalEntry);
    setNotice(
      verifyRes
        ? `${finalEntry.targetName} 第${finalEntry.roundNumber}対回を記録 (${verifyRes})${nextName ? ` → 次点 ${nextName}` : ''}`
        : nextName
        ? `${finalEntry.targetName} 第${finalEntry.roundNumber}対回を記録しました (較差 ${finalEntry.dHzSec}″) → 次点 ${nextName}`
        : `${finalEntry.targetName} 第${finalEntry.roundNumber}/${requiredRounds}対回を記録しました (較差 ${finalEntry.dHzSec}″)`
    );
  };

  const handleCommitRoundBook = () => {
    if (currentEntries.length === 0) return;
    onSaveRoundRecord({
      id: `rnd_${Date.now()}`,
      grade,
      stationName: station.stationName,
      stationSessionId: station.sessionId,
      backsightName: station.backsightName,
      roundCount: requiredRounds,
      entries: currentEntries,
      createdAt: new Date().toLocaleTimeString('ja-JP', {hour12: false}),
    });
    setNotice(`対回野帳 (${grade} / ${currentEntries.length}観測) を保存しました`);
    setCurrentEntries([]);
  };

  if (screen === 'hub') {
    return (
      <div className="h-full flex flex-col bg-[#F8FAFC] text-slate-900 p-3 space-y-3 overflow-y-auto">
        {!isStationReady && (
          <div className="rounded-xl bg-amber-100 border-2 border-amber-400 px-3 py-2.5 flex items-center justify-between gap-2 text-xs text-amber-950 shrink-0">
            <div className="flex items-center gap-1.5 font-extrabold min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>器械点が設定されていません。観測前に器械設置を行ってください</span>
            </div>
            <button
              type="button"
              onClick={onOpenStationSetup}
              className="min-h-[32px] px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-xs font-extrabold shrink-0 whitespace-nowrap"
            >
              器械設置へ
            </button>
          </div>
        )}
        {isVerifyBacksightActive && (
          <div className="rounded-xl bg-emerald-50 border-2 border-emerald-400 px-3 py-2.5 space-y-2 text-xs text-emerald-950 shrink-0 shadow-2xs">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-1.5 min-w-0">
                <Compass className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="font-extrabold">
                    確認用後視観測: 後視点「{verifyBacksight!.backsightName}」→ 点名{' '}
                    <span className="font-mono text-emerald-900">{verifyTargetName}</span>
                  </div>
                  <div className="text-[11px] text-emerald-800 font-medium">
                    設置確認のため後視点を点名「{verifyTargetName}」として観測できます
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSkipVerify}
                className="min-h-[28px] px-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-bold shrink-0 whitespace-nowrap"
              >
                スキップ
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setTargetName(verifyTargetName);
                  setObsMode('single');
                  setScreen('observe');
                }}
                className="flex-1 min-w-[110px] min-h-[34px] px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold whitespace-nowrap"
              >
                単回で確認観測
              </button>
              <button
                type="button"
                onClick={() => {
                  setTargetName(verifyTargetName);
                  setObsMode('round');
                  setScreen('observe');
                }}
                className="flex-1 min-w-[110px] min-h-[34px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold whitespace-nowrap"
              >
                対回で確認観測
              </button>
            </div>
          </div>
        )}
        {/* 機器カード */}
        <div className="rounded-xl bg-white border border-slate-200 p-3 flex items-center gap-3 shadow-2xs">
          <div className="w-12 text-xs font-bold text-slate-500 shrink-0 text-center">機器</div>
          <div className="flex-1 grid grid-cols-1 gap-2">
            <button
              type="button"
              onClick={onOpenStationSetup}
              className="min-h-[60px] px-3 rounded-xl bg-white hover:bg-[#FEFCE8] border-2 border-slate-200 hover:border-[#CA8A04] flex items-center gap-3 text-left transition-colors shadow-2xs"
            >
              {isStationReady ? (
                <IconMoveStationIllust className="w-10 h-10 shrink-0" />
              ) : (
                <IconStationSetupIllust className="w-10 h-10 shrink-0" />
              )}
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-slate-900">
                  {isStationReady ? '器械点移動' : '器械設置'}
                </div>
                <div className="text-[11px] font-mono text-slate-500 truncate">
                  ST:{station.stationName} · {isStationReady ? '設置済' : '未確定'}
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* 観測カード (対回観測 / 単回観測) */}
        <div className="rounded-xl bg-white border border-slate-200 p-3 flex items-stretch gap-3 shadow-2xs">
          <div className="w-12 text-xs font-bold text-slate-500 shrink-0 flex items-center justify-center">
            観測
          </div>
          <div className="flex-1 space-y-2.5">
            <button
              type="button"
              onClick={() => {
                setObsMode('round');
                setScreen('observe');
              }}
              className="w-full min-h-[68px] px-3 rounded-xl bg-white hover:bg-[#FEFCE8] border-2 border-slate-200 hover:border-[#CA8A04] flex items-center gap-3 text-left transition-colors shadow-2xs"
            >
              <IconRoundObsIllust className="w-10 h-10 shrink-0" />
              <div>
                <div className="text-sm font-extrabold text-slate-900">対回観測</div>
                <div className="text-[11px] text-slate-500">
                  2〜4級基準点・正反(F1/F2)自動対回・倍角差点検
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setObsMode('single');
                setScreen('observe');
              }}
              className="w-full min-h-[68px] px-3 rounded-xl bg-white hover:bg-[#FEFCE8] border-2 border-slate-200 hover:border-[#CA8A04] flex items-center gap-3 text-left transition-colors shadow-2xs"
            >
              <IconSingleObsIllust className="w-10 h-10 shrink-0" />
              <div>
                <div className="text-sm font-extrabold text-slate-900">単回観測</div>
                <div className="text-[11px] text-slate-500">単点観測データを電子野帳に記録</div>
              </div>
            </button>
          </div>
        </div>

        {rounds.length > 0 && (
          <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-2 text-xs shadow-2xs">
            <div className="font-bold text-slate-700">保存済み対回野帳 ({rounds.length}件)</div>
            <div className="divide-y divide-slate-200">
              {rounds.slice(0, 4).map((r) => (
                <div key={r.id} className="py-1.5 flex justify-between font-mono">
                  <span className="text-slate-900">
                    {r.stationName} · {r.grade}
                  </span>
                  <span className="text-[#92400E] font-bold">
                    {r.entries.length}方向 ({r.createdAt})
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-[#F8FAFC] text-slate-900">
      {/* Inline Target Name + Prefix + Stepper Sub-header */}
      <div className="bg-white border-b border-slate-200 px-2.5 py-1.5 flex items-center justify-between gap-1.5 shrink-0">
        <div className="flex items-center gap-1 min-w-0 flex-1 text-xs">
          <button
            type="button"
            onClick={() =>
              onRequestInternalNav
                ? onRequestInternalNav('電子野帳メニュー', () => setScreen('hub'))
                : setScreen('hub')
            }
            className="px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold shrink-0"
          >
            メニュー
          </button>
          <select
            value={currentPrefix}
            onChange={(e) => handlePrefixSelect(e.target.value)}
            aria-label="接頭語選択"
            className="h-8 px-1.5 rounded-lg border border-slate-300 bg-slate-50 font-mono text-xs font-bold text-slate-900 shrink-0"
          >
            {prefixChoices.map((p) => (
              <option key={p || '__none__'} value={p}>
                {p === '' ? '(無)' : p}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setTargetName(stepNamePreview(targetName, -1))}
            aria-label="点番を戻す"
            className="w-7 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 flex items-center justify-center shrink-0"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <input
            type="text"
            value={targetName}
            onChange={(e) => setTargetName(e.target.value)}
            aria-label="目標点名"
            className="min-w-0 flex-1 h-8 px-1.5 rounded-lg border border-slate-300 bg-slate-50 font-mono font-extrabold text-sm text-slate-900 text-center"
          />
          <button
            type="button"
            onClick={() => setTargetName(stepNamePreview(targetName, 1))}
            aria-label="点番を進める"
            className="w-7 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 flex items-center justify-center shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => setShowTargetModal(true)}
          aria-label="点名リスト・備考"
          className="min-w-[34px] min-h-[32px] rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 flex items-center justify-center text-slate-700 shrink-0"
        >
          <SquarePen className="w-4 h-4" />
        </button>
      </div>

      {/* Mode & View Pill Strip */}
      <div className="bg-slate-50 border-b border-slate-200 px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0">
        <div className="flex rounded-lg overflow-hidden border border-slate-300 text-xs font-bold">
          <button
            type="button"
            onClick={() => setObsMode('round')}
            className={`px-3 py-1.5 ${
              obsMode === 'round' ? 'bg-[#FACC15] text-slate-950' : 'bg-white text-slate-700'
            }`}
          >
            対回
          </button>
          <button
            type="button"
            onClick={() => setObsMode('single')}
            className={`px-3 py-1.5 ${
              obsMode === 'single' ? 'bg-[#FACC15] text-slate-950' : 'bg-white text-slate-700'
            }`}
          >
            単回
          </button>
        </div>

        <div className="flex rounded-lg overflow-hidden border border-slate-300 bg-white text-xs font-bold">
          {(
            [
              {id: 'hvs', label: 'HVS'},
              {id: 'book', label: '野帳'},
              {id: 'plan', label: '平面'},
            ] as const
          ).map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setViewMode(v.id)}
              className={`px-2.5 py-1.5 ${
                viewMode === v.id
                  ? 'bg-[#F59E0B] text-slate-950'
                  : 'bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>

      {!isStationReady && (
        <div className="bg-amber-100 border-b-2 border-amber-400 px-3 py-1.5 flex items-center justify-between gap-2 text-xs text-amber-950 shrink-0">
          <div className="flex items-center gap-1.5 font-extrabold min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span className="truncate">
              器械点が設定されていません。観測前に器械設置を行ってください
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenStationSetup}
            className="min-h-[28px] px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold shrink-0 whitespace-nowrap"
          >
            器械設置へ
          </button>
        </div>
      )}

      {isVerifyBacksightActive && (
        <div className="bg-emerald-50 border-b-2 border-emerald-400 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-1.5 text-xs text-emerald-950 shrink-0">
          <div className="flex items-center gap-1.5 font-extrabold min-w-0">
            <Compass className="w-4 h-4 text-emerald-700 shrink-0" />
            <span className="truncate">
              確認用後視観測: 後視点「{verifyBacksight!.backsightName}」→ 点名{' '}
              <span className="font-mono text-emerald-900">{verifyTargetName}</span>
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {targetName.trim() !== verifyTargetName && (
              <button
                type="button"
                onClick={() => setTargetName(verifyTargetName)}
                className="min-h-[28px] px-2 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold whitespace-nowrap"
              >
                点名セット
              </button>
            )}
            <button
              type="button"
              onClick={handleSkipVerify}
              className="min-h-[28px] px-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-bold whitespace-nowrap"
            >
              スキップ
            </button>
          </div>
        </div>
      )}

      {/* Round Pattern & Auto-Increment Info Row */}
      <div className="bg-white border-b border-slate-200 px-3 py-1.5 flex items-center justify-between gap-2 text-xs shrink-0">
        <span className="font-mono font-bold text-[#92400E] shrink-0">
          {obsMode === 'round'
            ? `${telemetry.face === 1 ? '正' : '反'} ${currentRoundIdx}/${requiredRounds}対回`
            : `単回 · ${telemetry.face === 1 ? '正' : '反'}`}
        </span>
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => setAutoIncrementName((v) => !v)}
            title="記録後に点名を自動で進めます"
            className={`px-2 py-1 rounded-lg border text-[11px] font-bold whitespace-nowrap transition-colors ${
              autoIncrementName
                ? 'bg-[#FEF9C3] border-[#CA8A04] text-[#92400E]'
                : 'bg-slate-100 border-slate-300 text-slate-500'
            }`}
          >
            自動連番 {autoIncrementName ? (decrementName ? '(-1)' : 'ON') : 'OFF'}
          </button>
          {obsMode === 'round' && (
            <select
              value={grade}
              onChange={(e) => setGrade(e.target.value as GradeType)}
              className="bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold text-slate-900"
            >
              <option value="2級基準点">2級基準点 (3対回)</option>
              <option value="3級基準点">3級基準点 (2対回)</option>
              <option value="4級基準点">4級基準点 (1対回)</option>
              <option value="応用測量">応用測量 (1対回)</option>
            </select>
          )}
        </div>
      </div>

      {/* Main Display */}
      {viewMode === 'plan' ? (
        <div className="relative flex-1 min-h-0 flex flex-col bg-white">
          <div className="flex-1 min-h-0 bg-white">
            <SurveyPlanMap
              points={points}
              lines={lines}
              observations={regularObservations}
              station={station}
              stationHistory={stationHistory}
              telemetry={telemetry}
              simPrism={simPrism}
              stakeoutTargetId={targetCoord?.id ?? null}
              isSimulator={isSimulator}
              zone={zone}
              backgroundMap={backgroundMap}
              onChangeBackgroundMap={onChangeBackgroundMap}
              mapOverlay={mapOverlay}
              focusRequest={mapFocusRequest}
              onSelectPoint={(pt) => {
                const hashed = formatKnownPointNameWithHash(pt.name);
                setTargetName(hashed);
                setNotice(`既知点「${pt.name}」を選択 → 点名 ${hashed}`);
                window.setTimeout(() => setNotice(null), 2000);
              }}
              onTurnToPoint={onTurnToPoint}
              onMoveSimPrism={onMoveSimPrism}
              onAddLine={() => {}}
              className="h-full border-x-0 rounded-none"
            />
          </div>
          {!onShowTopNotice &&
            notice &&
            !/タイムアウト|timeout|応答しませんでした|応答なし|10500.*応答/i.test(notice) && (
            <div className="absolute bottom-2 left-3 right-24 z-30 px-3 py-1.5 rounded-xl bg-emerald-50/95 border border-emerald-300 text-emerald-800 text-xs font-bold flex items-center gap-1.5 shadow-md pointer-events-none">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span className="truncate">{notice}</span>
            </div>
          )}
        </div>
      ) : viewMode === 'book' ? (
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
          {obsStationGroups.length > 0 && (
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setStationFilterKey('all')}
                className={`min-h-[28px] px-2.5 rounded-md text-[10.5px] font-bold whitespace-nowrap border shrink-0 ${
                  activeStationFilterKey === 'all'
                    ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                    : 'bg-white border-slate-200 text-slate-700'
                }`}
              >
                全器械点 ({obsMode === 'round' ? rounds.length : regularObservations.length})
              </button>
              {obsStationGroups.map((g) => {
                const count = obsMode === 'round' ? g.rounds.length : g.observations.length;
                return (
                  <button
                    key={g.key}
                    type="button"
                    onClick={() => setStationFilterKey(g.key)}
                    className={`min-h-[28px] px-2 rounded-md text-[10.5px] font-bold whitespace-nowrap border flex items-center gap-1 shrink-0 ${
                      activeStationFilterKey === g.key
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    {g.isCurrent && (
                      <span className="px-1 rounded bg-emerald-600 text-white text-[9px] font-extrabold leading-tight">
                        現
                      </span>
                    )}
                    <span className="font-mono">{formatStationChipLabel(g)}</span>
                    <span className="text-[10px] opacity-80">({count})</span>
                  </button>
                );
              })}
              {obsMode === 'single' && specialObservations.length > 0 && (
                <button
                  type="button"
                  onClick={() => setStationFilterKey('special')}
                  className={`min-h-[28px] px-2.5 rounded-md text-[10.5px] font-extrabold whitespace-nowrap border shrink-0 ${
                    activeStationFilterKey === 'special'
                      ? 'bg-amber-500 border-amber-700 text-slate-950'
                      : 'bg-amber-50 border-amber-300 text-[#92400E]'
                  }`}
                >
                  特殊観測 ({specialObservations.length})
                </button>
              )}
            </div>
          )}

          {obsMode === 'single' ? (
            activeStationFilterKey === 'special' ? (
              <div className="space-y-2">
                {specialObservations.map((o) => {
                  const matchedPt =
                    (o.pointId ? points.find((p) => p.id === o.pointId) : undefined) ??
                    points.find((p) => p.name === o.targetName);
                  return (
                    <div
                      key={`sp_fb_${o.id}`}
                      role={matchedPt ? 'button' : undefined}
                      tabIndex={matchedPt ? 0 : undefined}
                      onClick={matchedPt ? () => focusMapOnPoint(matchedPt.id) : undefined}
                      onKeyDown={
                        matchedPt
                          ? (e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                focusMapOnPoint(matchedPt.id);
                              }
                            }
                          : undefined
                      }
                      className={`rounded-xl bg-white border border-amber-300 p-2.5 shadow-2xs space-y-1.5 ${
                        matchedPt ? 'cursor-pointer hover:bg-amber-50/70 transition-colors' : ''
                      }`}
                    >
                      <div className="font-mono space-y-0.5">
                        <div className="flex flex-wrap items-center justify-between gap-1 font-bold text-slate-950">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{o.targetName}</span>
                            {o.offsetDetail && (
                              <span className="px-1.5 py-0.5 rounded bg-[#FEF9C3] border border-[#CA8A04] text-[#92400E] text-[9.5px] font-sans font-extrabold">
                                {getOffsetMethodLabel(o.offsetDetail.method)}
                              </span>
                            )}
                            {o.stationName && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-900 text-[9.5px] font-bold leading-none">
                                @{o.stationName}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {matchedPt && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-50 border border-sky-300 text-sky-900 font-sans text-[10px] font-extrabold shrink-0">
                                <MapPin className="w-3 h-3 shrink-0" />
                                <span>地図</span>
                              </span>
                            )}
                            <span className="text-[10px] text-slate-400 font-normal">
                              {o.timestamp}
                            </span>
                          </div>
                        </div>
                        <div className="text-[11px] text-[#B45309] font-bold tabular-nums">
                          記録座標: X {fmtCoord(o.x)} · Y {fmtCoord(o.y)} · Z {fmtHeight(o.z)}
                        </div>
                      </div>
                      {o.offsetDetail && <OffsetDetailBody detail={o.offsetDetail} />}
                    </div>
                  );
                })}
              </div>
            ) : (() => {
              const groupsToShow =
                activeStationFilterKey === 'all'
                  ? obsStationGroups
                  : obsStationGroups.filter((g) => g.key === activeStationFilterKey);
              return (
                <>
                  {currentEntries.length > 0 && (
                    <div className="rounded-xl bg-amber-50 border border-amber-300 px-3 py-2 flex items-center justify-between gap-2">
                      <span className="font-bold text-amber-950 truncate">
                        未保存の対回観測が {currentEntries.length}件 あります
                      </span>
                      <button
                        type="button"
                        onClick={() => setObsMode('round')}
                        className="px-2.5 py-1 rounded-lg bg-[#FACC15] border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold shrink-0"
                      >
                        対回を表示
                      </button>
                    </div>
                  )}
                  {groupsToShow.length === 0 ? (
                    <div className="rounded-xl bg-white border border-slate-200 px-3 py-5 text-center text-[11px] sm:text-xs text-slate-500">
                      単回観測データなし（下部「観測」で記録）
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {groupsToShow.map((grp) => {
                        const isCollapsed = collapsedStationKeys.includes(grp.key);
                        return (
                          <div
                            key={grp.key}
                            className="rounded-xl bg-white border border-slate-300 overflow-hidden shadow-2xs"
                          >
                            <button
                              type="button"
                              onClick={() => toggleStationCollapse(grp.key)}
                              className="w-full px-2.5 py-1.5 bg-[#FEFCE8] border-b border-amber-200 flex items-center justify-between gap-2 text-left"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 font-extrabold text-slate-950 text-xs">
                                  {isCollapsed ? (
                                    <ChevronDown className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                                  ) : (
                                    <ChevronUp className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                                  )}
                                  <span className="font-mono truncate">
                                    器械点: {grp.stationName}
                                  </span>
                                  {grp.isCurrent && (
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-100 border border-emerald-300 text-emerald-900 text-[9.5px] font-extrabold leading-none shrink-0">
                                      現
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] font-mono text-slate-600 mt-0.5 pl-5 truncate">
                                  後視点: {grp.backsightName || '未設定'}
                                  {grp.stationSetup
                                    ? ` · HI ${
                                        grp.stationSetup.hiUnset
                                          ? '設定なし'
                                          : `${fmtHeight(grp.stationSetup.hi)}m`
                                      }`
                                    : ''}
                                </div>
                              </div>
                              <span className="px-1.5 py-0.5 rounded bg-white border border-amber-300 font-mono text-[10.5px] font-extrabold text-amber-900 shrink-0">
                                {grp.observations.length}件
                              </span>
                            </button>
                            {!isCollapsed && (
                              <div className="divide-y divide-slate-200">
                                {grp.observations.map((o) => {
                                  const matchedPt =
                                    (o.pointId ? points.find((p) => p.id === o.pointId) : undefined) ??
                                    points.find((p) => p.name === o.targetName);
                                  return (
                                    <div
                                      key={o.id}
                                      role={matchedPt ? 'button' : undefined}
                                      tabIndex={matchedPt ? 0 : undefined}
                                      onClick={matchedPt ? () => focusMapOnPoint(matchedPt.id) : undefined}
                                      onKeyDown={
                                        matchedPt
                                          ? (e) => {
                                              if (e.key === 'Enter' || e.key === ' ') {
                                                e.preventDefault();
                                                focusMapOnPoint(matchedPt.id);
                                              }
                                            }
                                          : undefined
                                      }
                                      className={`p-2.5 font-mono space-y-0.5 ${
                                        matchedPt ? 'cursor-pointer hover:bg-amber-50/70 transition-colors' : ''
                                      }`}
                                    >
                                      <div className="flex flex-wrap items-center justify-between gap-1 font-bold text-slate-900">
                                        <span>
                                          {o.targetName} [F{o.face} / {o.code || '観測'}]
                                        </span>
                                        <div className="flex items-center gap-1.5">
                                          {matchedPt && (
                                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-50 border border-sky-300 text-sky-900 font-sans text-[10px] font-extrabold shrink-0">
                                              <MapPin className="w-3 h-3 shrink-0" />
                                              <span>地図</span>
                                            </span>
                                          )}
                                          <span className="text-[10.5px] text-slate-400 font-normal">
                                            {o.timestamp}
                                          </span>
                                        </div>
                                      </div>
                                      <div className="text-[11px] text-slate-600">
                                        HA {formatDMS(normalizeRad(o.haRad))} · VA{' '}
                                        {formatDMS(normalizeRad(o.vaRad))} · SD {fmtDist(o.sd)}m · HT{' '}
                                        {o.htUnset ? '設定なし' : `${fmtHeight(o.ht)}m`}
                                      </div>
                                      <div className="text-[11px] text-[#B45309]">
                                        HD {fmtDist(o.hd)}m · X {fmtCoord(o.x)} · Y {fmtCoord(o.y)} · Z{' '}
                                        {fmtHeight(o.z)}
                                      </div>
                                      {o.offsetDetail && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setStationFilterKey('special');
                                          }}
                                          className="mt-1 min-h-[26px] px-2 py-0.5 rounded-md bg-amber-50 hover:bg-amber-100 border border-amber-300 text-[10px] font-sans font-extrabold text-[#92400E] inline-flex items-center gap-1 whitespace-nowrap"
                                        >
                                          <span>特殊観測 · {getOffsetMethodLabel(o.offsetDetail.method)} (元座標)</span>
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              );
            })()
          ) : (
            (() => {
              const groupsToShow =
                activeStationFilterKey === 'all'
                  ? obsStationGroups
                  : obsStationGroups.filter((g) => g.key === activeStationFilterKey);
              return (
                <>
                  {currentEntries.length > 0 && (
                    <>
                      <div className="text-[11px] font-bold text-amber-900 px-0.5">
                        未保存の対回観測 ({currentEntries.length}件)
                      </div>
                      <div className="rounded-xl bg-white border border-amber-300 divide-y divide-slate-200 shadow-2xs">
                        {currentEntries.map((e, i) => (
                          <div key={`${e.targetName}_${i}`} className="p-2.5 font-mono space-y-0.5">
                            <div className="flex justify-between font-bold text-slate-900">
                              <span>
                                {e.targetName} (第{e.roundNumber}対回)
                              </span>
                              <span
                                className={
                                  e.dHzSec > twoFaceToleranceSec
                                    ? 'text-red-600'
                                    : 'text-emerald-600'
                                }
                              >
                                較差 {e.dHzSec}″ / {e.dHdMm}mm
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-600">
                              平均HA {formatDMS(e.meanHaRad)} · VA {formatDMS(e.meanVaRad)} · SD{' '}
                              {fmtDist(e.meanSd)}m
                            </div>
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={handleCommitRoundBook}
                        className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                      >
                        対回野帳を確定保存 ({currentEntries.length}件)
                      </button>
                    </>
                  )}

                  {groupsToShow.length > 0 && (
                    <div className="space-y-2">
                      {groupsToShow.map((grp) => {
                        const isCollapsed = collapsedStationKeys.includes(grp.key);
                        return (
                          <div
                            key={grp.key}
                            className="rounded-xl bg-white border border-slate-300 overflow-hidden shadow-2xs"
                          >
                            <button
                              type="button"
                              onClick={() => toggleStationCollapse(grp.key)}
                              className="w-full px-2.5 py-1.5 bg-[#FEFCE8] border-b border-amber-200 flex items-center justify-between gap-2 text-left"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 font-extrabold text-slate-950 text-xs">
                                  {isCollapsed ? (
                                    <ChevronDown className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                                  ) : (
                                    <ChevronUp className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                                  )}
                                  <span className="font-mono truncate">
                                    器械点: {grp.stationName}
                                  </span>
                                  {grp.isCurrent && (
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-100 border border-emerald-300 text-emerald-900 text-[9.5px] font-extrabold leading-none shrink-0">
                                      現
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] font-mono text-slate-600 mt-0.5 pl-5 truncate">
                                  後視点: {grp.backsightName || '未設定'}
                                </div>
                              </div>
                              <span className="px-1.5 py-0.5 rounded bg-white border border-amber-300 font-mono text-[10.5px] font-extrabold text-amber-900 shrink-0">
                                {grp.rounds.length}件
                              </span>
                            </button>
                            {!isCollapsed && (
                              <div className="divide-y divide-slate-200">
                                {grp.rounds.map((r) => {
                                  const expanded = expandedSavedRoundId === r.id;
                                  return (
                                    <div key={r.id} className="p-2.5 space-y-1.5">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedSavedRoundId(expanded ? null : r.id)
                                        }
                                        className="w-full flex items-center justify-between gap-2 text-left"
                                      >
                                        <div className="min-w-0">
                                          <div className="font-bold text-slate-900 truncate">
                                            {r.grade} ({r.roundCount}対回)
                                          </div>
                                          <div className="text-[11px] font-mono text-[#92400E]">
                                            {r.entries.length}方向 · {r.createdAt}
                                          </div>
                                        </div>
                                        {expanded ? (
                                          <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                                        ) : (
                                          <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                                        )}
                                      </button>
                                      {expanded && (
                                        <div className="pt-1 border-t border-slate-100 divide-y divide-slate-100 font-mono text-[11px]">
                                          {r.entries.map((e, i) => (
                                            <div
                                              key={`${r.id}_${e.targetName}_${i}`}
                                              className="py-1 space-y-0.5"
                                            >
                                              <div className="flex justify-between font-bold text-slate-900">
                                                <span>
                                                  {e.targetName} (第{e.roundNumber}対回)
                                                </span>
                                                <span
                                                  className={
                                                    e.dHzSec > twoFaceToleranceSec
                                                      ? 'text-red-600'
                                                      : 'text-emerald-600'
                                                  }
                                                >
                                                  較差 {e.dHzSec}″ / {e.dHdMm}mm
                                                </span>
                                              </div>
                                              <div className="text-slate-600">
                                                平均HA {formatDMS(e.meanHaRad)} · VA{' '}
                                                {formatDMS(e.meanVaRad)} · SD {fmtDist(e.meanSd)}m
                                              </div>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {currentEntries.length === 0 && groupsToShow.length === 0 && (
                    <div className="rounded-xl bg-white border border-slate-200 px-3 py-5 text-center text-[11px] sm:text-xs text-slate-500">
                      対回観測データなし（下部「観測」で記録）
                    </div>
                  )}
                </>
              );
            })()
          )}
        </div>
      ) : (
        /* HVS Large Tabular Readout */
        <div className="relative flex-1 min-h-0 flex flex-col justify-center px-4 py-3 space-y-3 overflow-y-auto">
          <div className="rounded-xl bg-white border border-slate-200 divide-y divide-slate-200 font-mono tabular-nums shadow-2xs">
            <div className="px-4 py-3.5 flex items-baseline justify-between gap-2">
              <span className="font-sans text-sm font-bold text-slate-600">水平角 (HA)</span>
              <span className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                {formatDMS(normalizeRad(telemetry.haRad))}
              </span>
            </div>
            <div className="px-4 py-3.5 flex items-baseline justify-between gap-2">
              <span className="font-sans text-sm font-bold text-slate-600">鉛直角 (VA)</span>
              <span className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                {formatDMS(normalizeRad(telemetry.vaRad))}
              </span>
            </div>
            <div className="px-4 py-3.5 flex items-baseline justify-between gap-2">
              <span className="font-sans text-sm font-bold text-slate-600">斜距離 (SD)</span>
              <span className="text-2xl sm:text-3xl font-extrabold text-[#B45309]">
                {fmtDist(telemetry.sd)} m
              </span>
            </div>
          </div>

          {currentEntries.length > 0 && (
            <button
              type="button"
              onClick={handleCommitRoundBook}
              className="w-full min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
            >
              観測済み {currentEntries.length}方向 を対回野帳へ保存
            </button>
          )}

          {!onShowTopNotice &&
            notice &&
            !/タイムアウト|timeout|応答しませんでした|応答なし|10500.*応答/i.test(notice) && (
            <div className="absolute bottom-3 left-4 right-4 z-20 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-700 text-xs font-bold flex items-center gap-1.5 shadow-md pointer-events-none">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}
        </div>
      )}

      {/* Bottom Action Bar: [ 観 測 ] + [ 反転 ] */}
      <div className="bg-white border-t border-slate-200 px-2.5 py-2 flex items-center gap-2 shrink-0">
        {telemetry.isMeasuring ? (
          <button
            type="button"
            onClick={() => onCancelMeasure?.()}
            className="flex-1 min-h-[46px] rounded-xl bg-red-600 hover:bg-red-700 border border-red-800 text-white text-base font-extrabold flex items-center justify-center gap-2 shadow-sm"
          >
            <X className="w-5 h-5" />
            <span>観測中止</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={!isStationReady}
            onClick={handleObserveAction}
            className="flex-1 min-h-[46px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-45 disabled:cursor-not-allowed border border-[#CA8A04] text-slate-950 text-base font-extrabold flex items-center justify-center gap-2 shadow-sm"
          >
            <Crosshair className="w-5 h-5" />
            <span>観 測</span>
          </button>
        )}
        <button
          type="button"
          onClick={onChangeFace}
          className="min-h-[46px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-xs font-bold flex items-center gap-1"
        >
          <RefreshCw className="w-4 h-4" />
          <span>反転</span>
        </button>
      </div>

      {/* Point Info Edit Modal */}
      {showTargetModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowTargetModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-xl bg-white border border-slate-200 text-slate-900 shadow-2xl overflow-hidden pb-safe"
          >
            <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <span className="text-sm font-bold text-slate-900">点情報・リスト選択</span>
              <button
                type="button"
                onClick={() => setShowTargetModal(false)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div>
                <label className="block text-slate-600 font-bold mb-1">点名</label>
                <input
                  type="text"
                  value={targetName}
                  onChange={(e) => setTargetName(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-slate-50 text-slate-900 font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-slate-600 font-bold mb-1">座標点から選択</label>
                <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-200">
                  {points.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setTargetName(formatKnownPointNameWithHash(p.name));
                        setShowTargetModal(false);
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-amber-50 flex justify-between font-mono text-slate-900"
                    >
                      <span className="font-bold">{p.name}</span>
                      <span className="text-slate-500">{p.code}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-slate-600 font-bold mb-1">備考</label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-slate-50 text-slate-900"
                />
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 space-y-2">
                <label className="flex items-center justify-between font-bold text-slate-800 cursor-pointer">
                  <span>観測記録後に点名を自動更新する</span>
                  <input
                    type="checkbox"
                    checked={autoIncrementName}
                    onChange={(e) => setAutoIncrementName(e.target.checked)}
                    className="w-4 h-4 accent-[#CA8A04]"
                  />
                </label>
                {autoIncrementName && (
                  <>
                    <label className="flex items-center justify-between font-bold text-slate-700 cursor-pointer">
                      <span>点名デクリメント (降順 -1)</span>
                      <input
                        type="checkbox"
                        checked={decrementName}
                        onChange={(e) => setDecrementName(e.target.checked)}
                        className="w-4 h-4 accent-[#CA8A04]"
                      />
                    </label>
                    {obsMode === 'round' && requiredRounds > 1 && (
                      <div className="pt-1 border-t border-slate-200 space-y-1">
                        <div className="text-[11px] font-bold text-slate-600">
                          対回観測時の自動更新タイミング
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => setRoundStepTiming('complete')}
                            className={`py-1.5 px-2 rounded-md border text-[11px] font-bold ${
                              roundStepTiming === 'complete'
                                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                                : 'bg-white border-slate-300 text-slate-700'
                            }`}
                          >
                            規定対回完了後
                          </button>
                          <button
                            type="button"
                            onClick={() => setRoundStepTiming('every')}
                            className={`py-1.5 px-2 rounded-md border text-[11px] font-bold ${
                              roundStepTiming === 'every'
                                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                                : 'bg-white border-slate-300 text-slate-700'
                            }`}
                          >
                            1観測ごと
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowTargetModal(false)}
                className="w-full min-h-[44px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Single Observation Result Confirmation Modal (HA / VA / SD / HD only) */}
      {singleResultModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] bg-slate-900/50 flex items-center justify-center p-3 pt-safe pb-safe"
            onClick={() => {
              if (singleResultModal.mode === 'auto1s' && !singleResultModal.pausedAuto) {
                clearAutoCloseTimer();
                setSingleResultModal(null);
              }
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm md:max-w-lg max-h-[min(88dvh,760px)] flex flex-col rounded-xl bg-white border border-slate-200 text-slate-900 shadow-2xl overflow-hidden"
            >
              <div className="shrink-0 bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
                <span className="font-bold text-sm text-slate-900 flex items-center gap-1.5 min-w-0">
                  <span className="truncate">観測結果確認</span>
                  {singleResultModal.mode === 'auto1s' && !singleResultModal.pausedAuto && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-100 border border-[#CA8A04] text-[10px] font-bold text-[#78350F] whitespace-nowrap">
                      2秒で自動消去
                    </span>
                  )}
                  {singleResultModal.pausedAuto && (
                    <span className="px-1.5 py-0.5 rounded bg-sky-100 border border-sky-300 text-[10px] font-bold text-sky-900 whitespace-nowrap">
                      編集中
                    </span>
                  )}
                </span>
                <span className="font-mono font-extrabold text-sm text-[#92400E] shrink-0">
                  {singleResultModal.pointName}
                </span>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y p-3.5 space-y-2.5 text-xs">
              <div className="rounded-lg bg-slate-50 border border-slate-200 divide-y divide-slate-200 font-mono tabular-nums">
                <div className="px-3 py-1.5 flex items-center justify-between">
                  <span className="font-sans font-bold text-slate-600">水平角 (HA)</span>
                  <span className="text-base font-extrabold text-slate-900">
                    {formatDMS(normalizeRad(singleResultModal.preview.haRad))}
                  </span>
                </div>
                <div className="px-3 py-1.5 flex items-center justify-between">
                  <span className="font-sans font-bold text-slate-600">鉛直角 (VA)</span>
                  <span className="text-base font-extrabold text-slate-900">
                    {formatDMS(normalizeRad(singleResultModal.preview.vaRad))}
                  </span>
                </div>
                <div className="px-3 py-1.5 flex items-center justify-between">
                  <span className="font-sans font-bold text-slate-600">斜距離 (SD)</span>
                  <span className="text-base font-extrabold text-[#B45309]">
                    {fmtDist(singleResultModal.preview.sd)} m
                  </span>
                </div>
                <div className="px-3 py-1.5 flex items-center justify-between">
                  <span className="font-sans font-bold text-slate-600">水平距離 (HD)</span>
                  <span className="text-base font-extrabold text-[#92400E]">
                    {fmtDist(singleResultModal.preview.hd)} m
                  </span>
                </div>
              </div>

              {(() => {
                const parsedCode = parseFeatureCode(
                  singleResultModal.code,
                  activeFeatureCodes,
                  featureCodeDetails
                );
                const codePresetMatch = !singleCodeCustom && parsedCode.isPresetBase;
                const codeSelectVal = codePresetMatch ? parsedCode.base : '任意';
                const detailPresets = codePresetMatch
                  ? getFeatureCodeDetailPresets(parsedCode.base, featureCodeDetails)
                  : [];
                const detailIsCustom = Boolean(
                  parsedCode.detail && !detailPresets.includes(parsedCode.detail)
                );
                const bmRaw = singleResultModal.boundaryMarker ?? '';
                const bmPresetMatch =
                  !singleBoundaryCustom &&
                  (!bmRaw || activeBoundaryMarkerPresets.includes(bmRaw));
                const bmSelectVal = bmPresetMatch ? bmRaw : 'その他';
                return (
                  <div
                    onMouseDownCapture={pauseSingleAutoClose}
                    onTouchStartCapture={pauseSingleAutoClose}
                    onPointerDownCapture={pauseSingleAutoClose}
                    onFocusCapture={pauseSingleAutoClose}
                    className="rounded-lg bg-amber-50/70 border border-amber-200 p-2.5 space-y-2"
                  >
                    {singleResultModal.mode === 'auto1s' && !singleResultModal.pausedAuto && (
                      <div className="text-[10px] font-bold text-[#92400E]">
                        入力欄をタップすると自動消去を停止して編集できます
                      </div>
                    )}
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                        点名
                      </label>
                      <input
                        type="text"
                        value={singleResultModal.pointName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSingleResultModal((prev) =>
                            prev ? {...prev, pointName: val} : prev
                          );
                        }}
                        placeholder="点名"
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-sm text-slate-900"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="block text-[10px] font-bold text-slate-600">
                          点コード
                        </label>
                        <select
                          aria-label="点コード"
                          value={codeSelectVal}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === '任意') {
                              setSingleCodeCustom(true);
                              setSingleResultModal((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      code:
                                        prev.code === '任意' ||
                                        parseFeatureCode(
                                          prev.code,
                                          activeFeatureCodes,
                                          featureCodeDetails
                                        )
                                          .isPresetBase
                                          ? ''
                                          : prev.code,
                                    }
                                  : prev
                              );
                            } else {
                              setSingleCodeCustom(false);
                              setSingleResultModal((prev) =>
                                prev ? {...prev, code: val} : prev
                              );
                            }
                          }}
                          className="w-full h-8 px-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900"
                        >
                          {activeFeatureCodes
                            .filter((fc) => fc !== '任意')
                            .map((fc) => (
                              <option key={fc} value={fc}>
                                {fc}
                              </option>
                            ))}
                          <option value="任意">任意 (手入力)</option>
                        </select>
                        {codeSelectVal === '任意' && (
                          <input
                            type="text"
                            value={singleResultModal.code}
                            onChange={(e) => {
                              const val = e.target.value;
                              setSingleResultModal((prev) =>
                                prev ? {...prev, code: val} : prev
                              );
                            }}
                            placeholder="点コードを入力"
                            className="w-full h-8 px-2 rounded-lg border border-amber-300 bg-white text-xs font-bold text-slate-900"
                          />
                        )}
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[10px] font-bold text-slate-600">
                          境界標
                        </label>
                        <select
                          aria-label="境界標"
                          value={bmSelectVal}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === 'その他') {
                              setSingleBoundaryCustom(true);
                              setSingleResultModal((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      boundaryMarker:
                                        !prev.boundaryMarker ||
                                        prev.boundaryMarker === 'その他' ||
                                        activeBoundaryMarkerPresets.includes(prev.boundaryMarker)
                                          ? ''
                                          : prev.boundaryMarker,
                                    }
                                  : prev
                              );
                            } else {
                              setSingleBoundaryCustom(false);
                              setSingleResultModal((prev) =>
                                prev ? {...prev, boundaryMarker: val || undefined} : prev
                              );
                            }
                          }}
                          className={`w-full h-8 px-1.5 rounded-lg border text-xs font-bold ${
                            bmSelectVal
                              ? 'bg-[#FEF9C3] border-[#CA8A04] text-[#92400E]'
                              : 'bg-white border-slate-300 text-slate-700'
                          }`}
                        >
                          <option value="">未指定</option>
                          {activeBoundaryMarkerPresets.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                        {bmSelectVal === 'その他' && (
                          <input
                            type="text"
                            value={bmRaw}
                            onChange={(e) => {
                              const val = e.target.value;
                              setSingleResultModal((prev) =>
                                prev ? {...prev, boundaryMarker: val || undefined} : prev
                              );
                            }}
                            placeholder="境界標を入力"
                            className="w-full h-8 px-2 rounded-lg border border-amber-300 bg-white text-xs font-bold text-slate-900"
                          />
                        )}
                      </div>
                    </div>
                    {detailPresets.length > 0 && (
                      <div className="space-y-1">
                        <label className="block text-[10px] font-bold text-slate-600">
                          詳細・規格（{parsedCode.base}）
                        </label>
                        <select
                          aria-label="詳細・規格"
                          value={detailIsCustom ? '__CUSTOM__' : parsedCode.detail}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === '__CUSTOM__') return;
                            setSingleResultModal((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    code: composeFeatureCode(parsedCode.base, val),
                                  }
                                : prev
                            );
                          }}
                          className={`w-full h-8 px-1.5 rounded-lg border text-xs font-bold ${
                            parsedCode.detail
                              ? 'bg-[#FEF9C3] border-[#CA8A04] text-[#92400E]'
                              : 'bg-white border-slate-300 text-slate-700'
                          }`}
                        >
                          <option value="">詳細なし（{parsedCode.base}）</option>
                          {detailPresets.map((d) => (
                            <option key={d} value={d}>
                              {d}
                            </option>
                          ))}
                          {detailIsCustom && (
                            <option value="__CUSTOM__">{parsedCode.detail}</option>
                          )}
                        </select>
                        <input
                          type="text"
                          value={parsedCode.detail}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSingleResultModal((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    code: composeFeatureCode(parsedCode.base, val),
                                  }
                                : prev
                            );
                          }}
                          placeholder="任意の詳細を入力（例: φ800, 350×350内側）"
                          className="w-full h-7 px-2 rounded-lg border border-slate-200 bg-white text-[11px] font-medium text-slate-900"
                        />
                      </div>
                    )}
                    <VoiceMemoInput
                      value={singleResultModal.note ?? ''}
                      onChange={(val) => {
                        setSingleResultModal((prev) =>
                          prev ? {...prev, note: val} : prev
                        );
                      }}
                    />
                  </div>
                );
              })()}

              {(() => {
                const verifyResText = formatVerifyResidualFromAngles(
                  singleResultModal.pointName,
                  singleResultModal.preview.haRad,
                  singleResultModal.preview.vaRad,
                  singleResultModal.preview.sd,
                  singleResultModal.preview.meas1.face,
                  singleResultModal.preview.meas1.ppm
                );
                if (!verifyResText) return null;
                return (
                  <div className="px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold border bg-emerald-50 border-emerald-300 text-emerald-800">
                    {verifyResText}
                  </div>
                );
              })()}

              </div>
              {singleResultModal.mode === 'auto1s' ? (
                <div
                  className={`shrink-0 border-t border-slate-200 bg-white px-3.5 py-2.5 grid gap-2 text-xs font-sans ${
                    singleResultModal.pausedAuto ? 'grid-cols-1' : 'grid-cols-2'
                  }`}
                >
                  {singleResultModal.pausedAuto ? (
                    <button
                      type="button"
                      onClick={handleSaveAutoSingleResult}
                      className="min-h-[42px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
                    >
                      保存
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={pauseSingleAutoClose}
                        className="min-h-[42px] rounded-lg bg-amber-50 hover:bg-amber-100 border border-[#CA8A04] text-[#92400E] font-bold"
                      >
                        編集して止める
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          clearAutoCloseTimer();
                          setSingleResultModal(null);
                        }}
                        className="min-h-[42px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
                      >
                        閉じる
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <div className="shrink-0 border-t border-slate-200 bg-white px-3.5 py-2.5 grid grid-cols-2 gap-2 text-xs font-sans">
                  <button
                    type="button"
                    disabled={telemetry.isMeasuring || !isStationReady}
                    onClick={async () => {
                      const edited = {
                        pointName:
                          singleResultModal.pointName.trim() ||
                          singleResultModal.preview.pointName,
                        code: singleResultModal.code,
                        boundaryMarker: singleResultModal.boundaryMarker,
                        note: singleResultModal.note,
                      };
                      const prevCodeCustom = singleCodeCustom;
                      const prevBmCustom = singleBoundaryCustom;
                      setSingleResultModal(null);
                      await handleObserveAction();
                      setSingleResultModal((prev) =>
                        prev && prev.mode === 'confirm'
                          ? {
                              ...prev,
                              pointName: edited.pointName,
                              code: edited.code,
                              boundaryMarker: edited.boundaryMarker,
                              note: edited.note,
                            }
                          : prev
                      );
                      setSingleCodeCustom(prevCodeCustom);
                      setSingleBoundaryCustom(prevBmCustom);
                    }}
                    className="min-h-[42px] rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold"
                  >
                    再観測
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmSingleResult}
                    className="min-h-[42px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
                  >
                    OK (記録)
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* Round Observation Result Confirmation Modal (HA / VA / SD / HD + 較差 + editable name/code/boundary) */}
      {pendingEntry &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] bg-slate-900/50 flex items-center justify-center p-3 pt-safe pb-safe"
            onClick={() => {
              if (pendingEntry.mode === 'auto1s' && !pendingEntry.pausedAuto) {
                clearAutoCloseTimer();
                setPendingEntry(null);
              }
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm md:max-w-lg max-h-[min(88dvh,760px)] flex flex-col rounded-xl bg-white border border-slate-200 text-slate-900 shadow-2xl overflow-hidden"
            >
              <div className="shrink-0 bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
                <span className="font-bold text-sm text-slate-900 flex items-center gap-1.5 min-w-0">
                  <span className="truncate">観測結果確認</span>
                  {pendingEntry.mode === 'auto1s' && !pendingEntry.pausedAuto && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-100 border border-[#CA8A04] text-[10px] font-bold text-[#78350F] whitespace-nowrap">
                      2秒で自動消去
                    </span>
                  )}
                  {pendingEntry.pausedAuto && (
                    <span className="px-1.5 py-0.5 rounded bg-sky-100 border border-sky-300 text-[10px] font-bold text-sky-900 whitespace-nowrap">
                      編集中
                    </span>
                  )}
                </span>
                <span className="font-mono font-extrabold text-sm text-[#92400E] shrink-0">
                  {pendingEntry.entry.targetName}
                </span>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y p-3.5 space-y-2.5 text-xs">
              <div className="rounded-lg bg-slate-50 border border-slate-200 divide-y divide-slate-200 font-mono tabular-nums">
                <div className="px-3 py-1.5 flex items-center justify-between">
                  <span className="font-sans font-bold text-slate-600">水平角 (HA)</span>
                  <span className="text-base font-extrabold text-slate-900">
                    {formatDMS(pendingEntry.entry.meanHaRad)}
                  </span>
                </div>
                <div className="px-3 py-1.5 flex items-center justify-between">
                  <span className="font-sans font-bold text-slate-600">鉛直角 (VA)</span>
                  <span className="text-base font-extrabold text-slate-900">
                    {formatDMS(pendingEntry.entry.meanVaRad)}
                  </span>
                </div>
                <div className="px-3 py-1.5 flex items-center justify-between">
                  <span className="font-sans font-bold text-slate-600">斜距離 (SD)</span>
                  <span className="text-base font-extrabold text-[#B45309]">
                    {fmtDist(pendingEntry.entry.meanSd)} m
                  </span>
                </div>
                <div className="px-3 py-1.5 flex items-center justify-between">
                  <span className="font-sans font-bold text-slate-600">水平距離 (HD)</span>
                  <span className="text-base font-extrabold text-[#92400E]">
                    {fmtDist(
                      calcPointFromPolar({
                        stationX: 0,
                        stationY: 0,
                        stationZ: 0,
                        hi: 0,
                        ht: 0,
                        haRad: 0,
                        vaRad: pendingEntry.entry.meanVaRad,
                        sd: pendingEntry.entry.meanSd,
                        zeroOffsetRad: 0,
                        scaleFactor,
                        prismConstMm: selectedPrism.constantMm,
                        ppm: telemetry.ppm,
                        face: 1,
                        curvatureRefraction,
                      }).hd
                    )}{' '}
                    m
                  </span>
                </div>
              </div>

              {(() => {
                const codeRaw = pendingEntry.entry.code ?? '';
                const codePresetMatch =
                  !roundCodeCustom && activeFeatureCodes.includes(codeRaw);
                const codeSelectVal = codePresetMatch ? codeRaw : '任意';
                const bmRaw = pendingEntry.entry.boundaryMarker ?? '';
                const bmPresetMatch =
                  !roundBoundaryCustom &&
                  (!bmRaw || activeBoundaryMarkerPresets.includes(bmRaw));
                const bmSelectVal = bmPresetMatch ? bmRaw : 'その他';
                return (
                  <div
                    onMouseDownCapture={pauseRoundAutoClose}
                    onTouchStartCapture={pauseRoundAutoClose}
                    onPointerDownCapture={pauseRoundAutoClose}
                    onFocusCapture={pauseRoundAutoClose}
                    className="rounded-lg bg-amber-50/70 border border-amber-200 p-2.5 space-y-2"
                  >
                    {pendingEntry.mode === 'auto1s' && !pendingEntry.pausedAuto && (
                      <div className="text-[10px] font-bold text-[#92400E]">
                        入力欄をタップすると自動消去を停止して編集できます
                      </div>
                    )}
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                        点名
                      </label>
                      <input
                        type="text"
                        value={pendingEntry.entry.targetName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setPendingEntry((prev) =>
                            prev ? {...prev, entry: {...prev.entry, targetName: val}} : prev
                          );
                        }}
                        placeholder="点名"
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-sm text-slate-900"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="block text-[10px] font-bold text-slate-600">
                          点コード
                        </label>
                        <select
                          aria-label="点コード"
                          value={codeSelectVal}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === '任意') {
                              setRoundCodeCustom(true);
                              setPendingEntry((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      entry: {
                                        ...prev.entry,
                                        code:
                                          prev.entry.code === '任意' ||
                                          (prev.entry.code &&
                                            activeFeatureCodes.includes(prev.entry.code))
                                            ? ''
                                            : prev.entry.code ?? '',
                                      },
                                    }
                                  : prev
                              );
                            } else {
                              setRoundCodeCustom(false);
                              setPendingEntry((prev) =>
                                prev ? {...prev, entry: {...prev.entry, code: val}} : prev
                              );
                            }
                          }}
                          className="w-full h-8 px-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900"
                        >
                          {activeFeatureCodes
                            .filter((fc) => fc !== '任意')
                            .map((fc) => (
                              <option key={fc} value={fc}>
                                {fc}
                              </option>
                            ))}
                          <option value="任意">任意 (手入力)</option>
                        </select>
                        {codeSelectVal === '任意' && (
                          <input
                            type="text"
                            value={codeRaw}
                            onChange={(e) => {
                              const val = e.target.value;
                              setPendingEntry((prev) =>
                                prev ? {...prev, entry: {...prev.entry, code: val}} : prev
                              );
                            }}
                            placeholder="点コードを入力"
                            className="w-full h-8 px-2 rounded-lg border border-amber-300 bg-white text-xs font-bold text-slate-900"
                          />
                        )}
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[10px] font-bold text-slate-600">
                          境界標
                        </label>
                        <select
                          aria-label="境界標"
                          value={bmSelectVal}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === 'その他') {
                              setRoundBoundaryCustom(true);
                              setPendingEntry((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      entry: {
                                        ...prev.entry,
                                        boundaryMarker:
                                          !prev.entry.boundaryMarker ||
                                          prev.entry.boundaryMarker === 'その他' ||
                                          activeBoundaryMarkerPresets.includes(
                                            prev.entry.boundaryMarker
                                          )
                                            ? ''
                                            : prev.entry.boundaryMarker,
                                      },
                                    }
                                  : prev
                              );
                            } else {
                              setRoundBoundaryCustom(false);
                              setPendingEntry((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      entry: {...prev.entry, boundaryMarker: val || undefined},
                                    }
                                  : prev
                              );
                            }
                          }}
                          className={`w-full h-8 px-1.5 rounded-lg border text-xs font-bold ${
                            bmSelectVal
                              ? 'bg-[#FEF9C3] border-[#CA8A04] text-[#92400E]'
                              : 'bg-white border-slate-300 text-slate-700'
                          }`}
                        >
                          <option value="">未指定</option>
                          {activeBoundaryMarkerPresets.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                        {bmSelectVal === 'その他' && (
                          <input
                            type="text"
                            value={bmRaw}
                            onChange={(e) => {
                              const val = e.target.value;
                              setPendingEntry((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      entry: {...prev.entry, boundaryMarker: val || undefined},
                                    }
                                  : prev
                              );
                            }}
                            placeholder="境界標を入力"
                            className="w-full h-8 px-2 rounded-lg border border-amber-300 bg-white text-xs font-bold text-slate-900"
                          />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold border ${
                  pendingEntry.entry.dHzSec > twoFaceToleranceSec
                    ? 'bg-red-50 border-red-300 text-red-700'
                    : 'bg-emerald-50 border-emerald-300 text-emerald-700'
                }`}
              >
                セット内較差: {pendingEntry.entry.dHzSec}″ / {pendingEntry.entry.dHdMm} mm
              </div>

              {(() => {
                const verifyResText = formatVerifyResidualFromCoord(
                  pendingEntry.entry.targetName,
                  pendingEntry.entry.targetX,
                  pendingEntry.entry.targetY,
                  pendingEntry.entry.targetZ
                );
                if (!verifyResText) return null;
                return (
                  <div className="px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold border bg-emerald-50 border-emerald-300 text-emerald-800">
                    {verifyResText}
                  </div>
                );
              })()}

              </div>
              {pendingEntry.mode === 'auto1s' ? (
                <div
                  className={`shrink-0 border-t border-slate-200 bg-white px-3.5 py-2.5 grid gap-2 text-xs font-sans ${
                    pendingEntry.pausedAuto ? 'grid-cols-1' : 'grid-cols-2'
                  }`}
                >
                  {pendingEntry.pausedAuto ? (
                    <button
                      type="button"
                      onClick={handleSaveAutoRoundEntry}
                      className="min-h-[42px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
                    >
                      保存
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={pauseRoundAutoClose}
                        className="min-h-[42px] rounded-lg bg-amber-50 hover:bg-amber-100 border border-[#CA8A04] text-[#92400E] font-bold"
                      >
                        編集して止める
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          clearAutoCloseTimer();
                          setPendingEntry(null);
                        }}
                        className="min-h-[42px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
                      >
                        閉じる
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <div className="shrink-0 border-t border-slate-200 bg-white px-3.5 py-2.5 grid grid-cols-2 gap-2 text-xs font-sans">
                  <button
                    type="button"
                    disabled={telemetry.isMeasuring || !isStationReady}
                    onClick={async () => {
                      const edited = {
                        targetName: pendingEntry.entry.targetName.trim() || targetName,
                        code: pendingEntry.entry.code,
                        boundaryMarker: pendingEntry.entry.boundaryMarker,
                      };
                      const prevCodeCustom = roundCodeCustom;
                      const prevBmCustom = roundBoundaryCustom;
                      setPendingEntry(null);
                      await handleObserveAction();
                      setPendingEntry((prev) =>
                        prev && prev.mode === 'confirm'
                          ? {
                              ...prev,
                              entry: {
                                ...prev.entry,
                                targetName: edited.targetName,
                                code: edited.code,
                                boundaryMarker: edited.boundaryMarker,
                              },
                            }
                          : prev
                      );
                      setRoundCodeCustom(prevCodeCustom);
                      setRoundBoundaryCustom(prevBmCustom);
                    }}
                    className="min-h-[42px] rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold"
                  >
                    再観測
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmPendingEntry}
                    className="min-h-[42px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
                  >
                    OK (記録)
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
