import React, {useEffect, useRef, useState} from 'react';
import {NumericInput} from './NumericInput';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  BatteryCharging,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Cpu,
  Home,
  Minus,
  MoreVertical,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  SquarePen,
  Target,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  ConnectionMode,
  ConnectionState,
  DEFAULT_SERVO_SLEW_SPEEDS,
  EdmMode,
  normalizeServoSlewSpeeds,
  PrismPreset,
  S5Telemetry,
  ServoSlewSpeeds,
  StationSetup,
  TrackingMode,
} from '../types/survey';
import {
  FtJoystickConfig,
  FtJoystickPresetId,
  TrimbleS5Driver,
} from '../services/trimbleS5Driver';
import {
  calcPPM,
  DEFAULT_POINT_PREFIX_PRESETS,
  degToRad,
  formatDMS,
  normalizeRad,
  PRISM_PRESETS,
  splitPointName,
} from '../utils/surveyMath';
import {fmtDist, fmtHeight} from '../utils/rounding';
import {calcMagneticToGridCorrection} from '../utils/japanGeo';
import {isTiltExceeded} from './ElectronicLevelModal';
import {
  composeFeatureCode,
  getBuiltInFeatureCodeDetailPresets,
  getFeatureCodeDetailPresets,
  parseFeatureCode,
} from '../utils/featureCodeDetails';
import {
  DockIconBluetooth,
  DockIconLaser,
  DockIconNonPrism,
  DockIconPrism,
  DockIconSheet,
  DockIconTracklight,
  HwIconAutoLock,
  HwIconEdmMode,
  HwIconInstrument,
  HwIconObsSettings,
  HwIconRemoteDial,
} from './SokurimoIcons';

export function formatTargetShortLabel(prism: PrismPreset): {
  kindLabel: string;
  constLabel: string;
} {
  const constLabel = `${prism.constantMm > 0 ? '+' : ''}${prism.constantMm}mm`;
  let kindLabel = 'プリズム';
  if (prism.kind === 'nonprism') kindLabel = 'ノンプリ';
  else if (prism.kind === 'sheet') kindLabel = 'シート';
  else if (prism.id === 'trimble_360') kindLabel = '360°';
  else if (prism.id === 'mt1000') kindLabel = 'MT1000';
  else if (prism.id === 'mini_30') kindLabel = '小型';
  else if (prism.id === 'zero_prism') kindLabel = '標準';
  return {kindLabel, constLabel};
}

interface TargetBadgeButtonProps {
  selectedPrism: PrismPreset;
  onClick?: () => void;
  variant?: 'light' | 'dark';
  showFullName?: boolean;
  compact?: boolean;
}

export const TargetBadgeButton: React.FC<TargetBadgeButtonProps> = ({
  selectedPrism,
  onClick,
  variant = 'light',
  showFullName = false,
  compact = false,
}) => {
  const {kindLabel, constLabel} = formatTargetShortLabel(selectedPrism);
  const IconComp =
    selectedPrism.kind === 'nonprism'
      ? DockIconNonPrism
      : selectedPrism.kind === 'sheet'
      ? DockIconSheet
      : DockIconPrism;

  const toneClass =
    variant === 'dark'
      ? selectedPrism.kind === 'nonprism'
        ? 'bg-red-950/90 hover:bg-red-900 border-red-500/70 text-red-100'
        : selectedPrism.kind === 'sheet'
        ? 'bg-amber-950/90 hover:bg-amber-900 border-amber-500/70 text-amber-100'
        : 'bg-slate-800 hover:bg-slate-700 border-slate-600 text-amber-200'
      : selectedPrism.kind === 'nonprism'
      ? 'bg-red-50 hover:bg-red-100 border-red-400 text-red-900'
      : selectedPrism.kind === 'sheet'
      ? 'bg-amber-100 hover:bg-amber-200 border-amber-500 text-slate-950'
      : 'bg-amber-50 hover:bg-amber-100 border-amber-400 text-slate-950';

  return (
    <button
      type="button"
      onClick={onClick}
      title={`${selectedPrism.name} (タップしてターゲット種別・プリズム定数を変更)`}
      className={`min-h-[36px] sm:min-h-[40px] ${
        compact ? 'px-2 py-1 text-[11.5px] sm:text-xs' : 'px-2.5 py-1 text-xs'
      } rounded-lg border font-extrabold flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${toneClass}`}
    >
      <IconComp className="w-[18px] h-[18px] sm:w-5 sm:h-5 shrink-0" />
      {showFullName ? (
        <span>{selectedPrism.name}</span>
      ) : compact ? (
        <>
          <span className="hidden sm:inline">{kindLabel}</span>
          {selectedPrism.kind === 'nonprism' ? (
            <span className="font-mono font-extrabold tabular-nums">
              <span className="sm:hidden">DR</span>
              <span className="hidden sm:inline">{constLabel}</span>
            </span>
          ) : (
            <span className="font-mono font-extrabold tabular-nums">{constLabel}</span>
          )}
        </>
      ) : (
        <>
          <span>{kindLabel}</span>
          <span className="font-mono font-extrabold tabular-nums">{constLabel}</span>
        </>
      )}
    </button>
  );
};

interface TargetPrismModalProps {
  selectedPrism: PrismPreset;
  ht: number;
  htUnset?: boolean;
  prismPresets?: PrismPreset[];
  onSelectPrism: (preset: PrismPreset) => void;
  onApplyCustom: (
    constantMm: number,
    newHt: number,
    kind?: PrismPreset['kind'],
    htUnset?: boolean
  ) => void;
  onClose: () => void;
}

export const TargetPrismModal: React.FC<TargetPrismModalProps> = ({
  selectedPrism,
  ht,
  htUnset = true,
  prismPresets,
  onSelectPrism,
  onApplyCustom,
  onClose,
}) => {
  const effectivePresets = prismPresets && prismPresets.length > 0 ? prismPresets : PRISM_PRESETS;
  const quickConstants = Array.from(
    new Set([-30, -17.5, 0, 2, 10, 34.4, ...effectivePresets.map((p) => p.constantMm)])
  ).sort((a, b) => a - b);
  const [kind, setKind] = useState<PrismPreset['kind']>(selectedPrism.kind);
  const [constInput, setConstInput] = useState<string>(String(selectedPrism.constantMm));
  const [htInput, setHtInput] = useState<string>(fmtHeight(htUnset || ht <= 0 ? 1.5 : ht));
  const [localHtUnset, setLocalHtUnset] = useState<boolean>(htUnset);

  const parsedConst = Number.isFinite(parseFloat(constInput))
    ? parseFloat(constInput)
    : 0;
  const parsedHt = localHtUnset ? 0 : Math.max(0, parseFloat(htInput) || 0);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-sm md:max-w-xl rounded-t-2xl sm:rounded-xl bg-white text-slate-900 border border-slate-200 shadow-2xl overflow-hidden pb-safe max-h-[90dvh] flex flex-col"
      >
        <div className="bg-[#FEF9C3] text-slate-950 border-b-2 border-[#CA8A04] px-4 py-3 flex items-center justify-between shrink-0">
          <div>
            <div className="text-sm font-extrabold text-slate-950 tracking-tight">
              ターゲット種別・プリズム定数
            </div>
            <div className="text-xs font-semibold text-slate-800">
              現在: {selectedPrism.name} / {htUnset ? 'HT 設定なし' : `HT ${ht.toFixed(3)}m`}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-slate-800 hover:bg-amber-200 hover:text-slate-950 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs overflow-y-auto">
          {/* Preset Picker */}
          <div>
            <div className="text-slate-900 font-extrabold mb-1.5">ターゲットプリセット</div>
            <div className="grid grid-cols-2 gap-1.5">
              {effectivePresets.map((p) => {
                const isActive =
                  selectedPrism.id === p.id && parsedConst === p.constantMm && kind === p.kind;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      onSelectPrism(p);
                      setKind(p.kind);
                      setConstInput(String(p.constantMm));
                      if (p.kind === 'nonprism') {
                        setHtInput('0.000');
                        setLocalHtUnset(true);
                      } else if (localHtUnset) {
                        setHtInput(p.defaultHt.toFixed(3));
                      }
                    }}
                    className={`min-h-[44px] px-2.5 py-1.5 rounded-lg text-left font-bold border-2 flex items-center gap-1.5 ${
                      isActive
                        ? p.kind === 'nonprism'
                          ? 'bg-red-600 border-red-700 text-white'
                          : 'bg-[#FDE047] border-[#B45309] text-slate-950'
                        : 'bg-white hover:bg-amber-50 border-slate-300 text-slate-900'
                    }`}
                  >
                    {p.kind === 'nonprism' ? (
                      <DockIconNonPrism className="w-7 h-7 shrink-0" />
                    ) : p.kind === 'sheet' ? (
                      <DockIconSheet className="w-7 h-7 shrink-0" />
                    ) : (
                      <DockIconPrism className="w-7 h-7 shrink-0" />
                    )}
                    <div className="min-w-0 leading-tight">
                      <div className="truncate text-xs font-extrabold">{p.name}</div>
                      <div
                        className={`text-[10.5px] font-mono font-bold ${
                          isActive
                            ? p.kind === 'nonprism'
                              ? 'text-white'
                              : 'text-slate-900'
                            : 'text-slate-700'
                        }`}
                      >
                        HT {p.defaultHt.toFixed(1)}m
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Target Kind Override */}
          <div>
            <div className="text-slate-600 font-bold mb-1">ターゲット種別</div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  {id: 'prism', label: 'プリズム'},
                  {id: 'nonprism', label: 'ノンプリ(DR)'},
                  {id: 'sheet', label: '反射シート'},
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setKind(item.id);
                    if (item.id === 'nonprism') {
                      setConstInput('0');
                      setHtInput('0.000');
                      setLocalHtUnset(true);
                    }
                  }}
                  className={`min-h-[36px] rounded-lg font-bold border ${
                    kind === item.id
                      ? item.id === 'nonprism'
                        ? 'bg-red-600 border-red-600 text-white'
                        : 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                      : 'bg-slate-50 border-slate-300 text-slate-700'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Prism Constant + HT */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-slate-600 font-bold mb-1">プリズム定数 (mm)</label>
              <input
                type="number"
                step="0.5"
                value={constInput}
                onChange={(e) => setConstInput(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-300 font-mono text-sm font-bold text-slate-900 text-right"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-slate-600 font-bold">目標高 HT (m)</label>
                <button
                  type="button"
                  onClick={() => setLocalHtUnset((u) => !u)}
                  className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold transition-colors ${
                    localHtUnset
                      ? 'bg-slate-800 border-slate-900 text-white'
                      : 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-amber-50'
                  }`}
                >
                  設定なし
                </button>
              </div>
              {localHtUnset ? (
                <button
                  type="button"
                  onClick={() => setLocalHtUnset(false)}
                  className="w-full h-10 px-2.5 rounded-lg bg-slate-100 border border-slate-300 text-xs font-extrabold text-slate-700 text-center"
                >
                  設定なし (0.000m扱い · タップで入力)
                </button>
              ) : (
                <input
                  type="number"
                  step="0.01"
                  value={htInput}
                  onChange={(e) => setHtInput(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-300 font-mono text-sm font-bold text-slate-900 text-right"
                />
              )}
            </div>
          </div>

          {/* Quick Constant Chips */}
          <div>
            <div className="text-[10px] text-slate-500 font-bold mb-1">
              よく使うプリズム定数 (mm)
            </div>
            <div className="flex flex-wrap gap-1">
              {quickConstants.map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setConstInput(String(val))}
                  className={`min-h-[30px] px-2 rounded-lg border font-mono text-[10.5px] font-bold ${
                    parsedConst === val
                      ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                      : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-amber-50'
                  }`}
                >
                  {val > 0 ? `+${val}` : val}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold"
            >
              キャンセル
            </button>
            <button
              type="button"
              onClick={() => {
                onApplyCustom(parsedConst, parsedHt, kind, localHtUnset);
                onClose();
              }}
              className="min-h-[42px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
            >
              適用して閉じる
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export interface TopBarNotice {
  text: string;
  tone?: 'ok' | 'warn' | 'error';
}

interface FieldPocketTopBarProps {
  title: string;
  jobName?: string;
  leftIcon?: 'home' | 'back';
  onLeftClick: () => void;
  onLeftLongPress?: () => void;
  isScreenPinned?: boolean;
  station?: StationSetup;
  onStationClick?: () => void;
  rightBadge?: React.ReactNode;
  onMenuClick?: () => void;
  topNotice?: TopBarNotice | null;
  onDismissTopNotice?: () => void;
  subHeader?: {
    label: string;
    value: string;
    onEdit?: () => void;
    extraRight?: React.ReactNode;
  };
}

export const FieldPocketTopBar: React.FC<FieldPocketTopBarProps> = ({
  title,
  jobName,
  leftIcon = 'back',
  onLeftClick,
  onLeftLongPress,
  isScreenPinned = false,
  station,
  onStationClick,
  rightBadge,
  onMenuClick,
  topNotice,
  onDismissTopNotice,
  subHeader,
}) => {
  const longPressTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);
  const pressStartRef = useRef<{x: number; y: number} | null>(null);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressStartRef.current = null;
  };

  const handleLeftPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!onLeftLongPress) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    clearLongPress();
    longPressFiredRef.current = false;
    pressStartRef.current = {x: e.clientX, y: e.clientY};
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      pressStartRef.current = null;
      longPressFiredRef.current = true;
      try {
        navigator.vibrate?.(35);
      } catch {
        // ignore
      }
      onLeftLongPress();
    }, 550);
  };

  const handleLeftPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!pressStartRef.current) return;
    if (
      Math.hypot(e.clientX - pressStartRef.current.x, e.clientY - pressStartRef.current.y) > 12
    ) {
      clearLongPress();
    }
  };

  const handleLeftButtonClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (longPressFiredRef.current) {
      longPressFiredRef.current = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    onLeftClick();
  };

  return (
    <header className="relative bg-white text-slate-950 border-b-[3px] border-[#EAB308] shrink-0 select-none">
      <div className="relative min-h-[48px] px-1.5 sm:px-2.5 py-1 flex items-center justify-between gap-1.5">
        {topNotice && (
          <button
            type="button"
            role="status"
            aria-live="polite"
            onClick={() => onDismissTopNotice?.()}
            className={`absolute inset-0 z-20 px-2.5 sm:px-3 flex items-center justify-between gap-2 text-left text-xs sm:text-sm font-extrabold transition-colors ${
              topNotice.tone === 'error'
                ? 'bg-red-600 text-white'
                : topNotice.tone === 'warn'
                ? 'bg-[#FACC15] text-slate-950'
                : 'bg-emerald-600 text-white'
            }`}
          >
            <span className="flex items-center gap-1.5 min-w-0">
              {topNotice.tone === 'error' || topNotice.tone === 'warn' ? (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <span className="truncate">{topNotice.text}</span>
            </span>
            <span
              className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 ${
                topNotice.tone === 'warn' ? 'bg-black/10 text-slate-950' : 'bg-white/20 text-white'
              }`}
            >
              <X className="w-3.5 h-3.5" />
            </span>
          </button>
        )}
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={handleLeftButtonClick}
            onPointerDown={handleLeftPointerDown}
            onPointerMove={handleLeftPointerMove}
            onPointerUp={clearLongPress}
            onPointerCancel={clearLongPress}
            onPointerLeave={clearLongPress}
            onContextMenu={(e) => {
              if (onLeftLongPress) e.preventDefault();
            }}
            aria-label={leftIcon === 'home' ? 'ホームへ戻る（長押しで画面固定）' : '戻る'}
            title={
              onLeftLongPress
                ? isScreenPinned
                  ? `${title} · 画面固定中（長押しで解除 / タップでホーム）`
                  : `${title} · ホームへ戻る（長押しで画面固定）`
                : `${title} · ホームへ戻る`
            }
            className={`relative w-9 h-9 sm:w-10 sm:h-10 rounded-lg flex items-center justify-center shrink-0 transition-colors select-none touch-manipulation ${
              isScreenPinned
                ? 'bg-[#FACC15] border border-[#CA8A04] text-slate-950 shadow-2xs hover:bg-[#EAB308]'
                : 'text-slate-800 hover:bg-amber-100 hover:text-slate-950 active:bg-amber-200'
            }`}
          >
            {leftIcon === 'home' ? (
              <Home className="w-[22px] h-[22px] sm:w-6 sm:h-6" />
            ) : (
              <ArrowLeft className="w-[22px] h-[22px] sm:w-6 sm:h-6" />
            )}
            {isScreenPinned && (
              <Pin className="w-2.5 h-2.5 fill-slate-950 text-slate-950 absolute top-0.5 right-0.5 pointer-events-none" />
            )}
          </button>

          {station ? (
            <div className="flex flex-col justify-center min-w-0 flex-1 leading-tight">
              {jobName && (
                <div className="text-[13.5px] sm:text-[15px] font-extrabold text-slate-900 truncate leading-[1.15]">
                  {jobName}
                </div>
              )}
              <button
                type="button"
                onClick={onStationClick}
                title="タップして器械設置（器械点・後視点）を開く"
                className="flex flex-row items-center gap-1.5 w-full min-w-0 text-left hover:opacity-85 active:opacity-75 mt-0.5"
              >
                <span className="inline-flex items-center gap-1 min-w-0">
                  <span className="px-1 py-0.5 rounded bg-amber-100 border border-amber-300 text-[10px] sm:text-[11px] font-extrabold text-slate-900 shrink-0 leading-none">
                    器械点
                  </span>
                  <span className="text-[14.5px] sm:text-[17px] font-mono font-black tracking-tight text-slate-950 truncate leading-[1.15]">
                    {station.stationName || '未設定'}
                  </span>
                  {!station.isOriented && (
                    <span className="px-1 py-0.5 rounded text-[9.5px] font-extrabold shrink-0 leading-none bg-amber-100 text-amber-900 border border-amber-300">
                      未設置
                    </span>
                  )}
                </span>
                <span className="text-slate-300 font-bold text-xs shrink-0">/</span>
                <span className="inline-flex items-center gap-1 min-w-0">
                  <span className="px-1 py-0.5 rounded bg-slate-100 border border-slate-300 text-[10px] sm:text-[11px] font-extrabold text-slate-700 shrink-0 leading-none">
                    後視点
                  </span>
                  <span className="text-[14.5px] sm:text-[17px] font-mono font-black tracking-tight text-slate-900 truncate leading-[1.15]">
                    {station.method === 'resection'
                      ? station.backsightName || '後方交会'
                      : station.backsightName || '未設定'}
                  </span>
                </span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col justify-center min-w-0 flex-1 leading-tight">
              {jobName && (
                <div className="text-[12.5px] sm:text-[13.5px] font-bold text-slate-700 truncate text-center leading-[1.15]">
                  {jobName}
                </div>
              )}
              <h1 className="text-[15.5px] sm:text-[17px] font-extrabold tracking-tight text-slate-950 text-center truncate leading-[1.15]">
                {title}
              </h1>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {rightBadge}
          {onMenuClick && (
            <button
              type="button"
              onClick={onMenuClick}
              aria-label="条件・メニュー"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg flex items-center justify-center text-slate-800 hover:bg-amber-100 hover:text-slate-950 transition-colors shrink-0"
            >
              <MoreVertical className="w-5 h-5 sm:w-6 sm:h-6" />
            </button>
          )}
        </div>
      </div>

      {subHeader && (
        <div className="px-3 py-1 bg-[#FEF9C3] border-t border-amber-300 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 min-w-0 font-bold">
            <span className="text-slate-800 shrink-0">{subHeader.label}</span>
            <span className="font-mono font-extrabold text-slate-950 truncate">{subHeader.value}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {subHeader.extraRight}
            {subHeader.onEdit && (
              <button
                type="button"
                onClick={subHeader.onEdit}
                aria-label={`${subHeader.label}を編集`}
                className="min-w-[32px] min-h-[30px] rounded border border-amber-500 bg-white hover:bg-amber-100 flex items-center justify-center text-slate-900"
              >
                <SquarePen className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
};

interface FieldPocketHardwareBarProps {
  telemetry: S5Telemetry;
  connectionMode: ConnectionMode;
  connectionState: ConnectionState;
  connectionError: string | null;
  selectedPrism: PrismPreset;
  ht: number;
  htUnset?: boolean;
  prismPresets?: PrismPreset[];
  htPresets?: number[];
  onConnectSimulator: () => void;
  onConnectWebBle: () => void;
  onSetEdmMode: (mode: EdmMode) => void;
  onSetTrackingMode: (mode: TrackingMode) => void;
  onSelectPrism: (preset: PrismPreset) => void;
  onUpdateCustomPrismConst: (constantMm: number, newHt: number, nextKind?: PrismPreset['kind'], htUnset?: boolean) => void;
  onToggleLaserPointer: () => void;
  onToggleTracklight: () => void;
  onSearchPrism: () => void;
  onCancelSearch?: () => void;
  onReleaseTracking?: () => Promise<boolean | void> | void;
  onChangeFace: () => void;
  onJogServo: (dHaDeg: number, dVaDeg: number) => Promise<void> | void;
  onStartJog?: (haDegPerSec: number, vaDegPerSec: number, speedLevelOverride?: 1 | 2 | 3) => void;
  onStopServo?: () => void;
  onTurnToAngles: (haRad: number, vaRad: number) => Promise<boolean | void> | void;
  onObserveInRemote?: () => Promise<string | null> | void;
  onCancelMeasure?: () => void;
  remoteObserveLabel?: string;
  remotePointName?: string;
  remotePointNameDuplicate?: boolean;
  remotePointPrefixPresets?: string[];
  onChangeRemotePointName?: (name: string) => void;
  onSelectRemotePointPrefix?: (prefix: string) => void;
  onStepRemotePointName?: (delta: -1 | 1) => void;
  remoteFeatureCodes?: string[];
  remoteFeatureCodeDetails?: Record<string, string[]>;
  onUpdateRemoteFeatureCodeDetails?: (next: Record<string, string[]>) => void;
  remoteCode?: string;
  onChangeRemoteCode?: (code: string) => void;
  servoSpeeds?: ServoSlewSpeeds;
  onUpdateServoSpeeds?: (next: ServoSlewSpeeds) => void;
  backsightZeroOffsetRad?: number;
  stationOriented?: boolean;
  tiltToleranceSec?: number;
  zone?: number;
  station?: StationSetup;
  onOpenLevelModal?: () => void;
  tempC?: number;
  pressureHpa?: number;
  onSetAtmosphere?: (tempC: number, pressureHpa: number) => void;
  ftJoystickConfig?: FtJoystickConfig;
  onAutoCalibrateJoystick?: () => Promise<{ok: boolean; message: string}> | void;
  onSelectFtJoystickPreset?: (presetId: Exclude<FtJoystickPresetId, 'custom'>) => void;
  onUiClick?: () => void;
}

function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function wrapSignedDeg(deg: number): number {
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

function extractCompassHeading(
  e: DeviceOrientationEvent
): {heading: number; absolute: boolean} | null {
  const wk = (e as DeviceOrientationEvent & {webkitCompassHeading?: number})
    .webkitCompassHeading;
  if (typeof wk === 'number' && Number.isFinite(wk)) {
    return {heading: normalizeDeg(wk), absolute: true};
  }
  if (e.alpha === null || !Number.isFinite(e.alpha)) return null;
  const alpha = degToRad(e.alpha);
  const beta = degToRad(e.beta ?? 0);
  const gamma = degToRad(e.gamma ?? 0);

  // Rotate device +X and +Y in Earth frame via Rz(alpha)*Rx(beta)*Ry(gamma)
  const eastX = Math.cos(alpha) * Math.cos(gamma) - Math.sin(alpha) * Math.sin(beta) * Math.sin(gamma);
  const northX = Math.sin(alpha) * Math.cos(gamma) + Math.cos(alpha) * Math.sin(beta) * Math.sin(gamma);
  const eastY = -Math.sin(alpha) * Math.cos(beta);
  const northY = Math.cos(alpha) * Math.cos(beta);
  // Device back-camera (-Z_device) horizontal projection
  const eastBack = -Math.cos(alpha) * Math.sin(gamma) - Math.sin(alpha) * Math.sin(beta) * Math.cos(gamma);
  const northBack = -Math.sin(alpha) * Math.sin(gamma) + Math.cos(alpha) * Math.sin(beta) * Math.cos(gamma);

  // Up components (Z_world row of Rz(alpha)*Rx(beta)*Ry(gamma))
  const upX = -Math.cos(beta) * Math.sin(gamma);
  const upY = Math.sin(beta);

  // Account for screen orientation angle (portrait=0, landscape=90/270)
  const screenDeg =
    typeof window !== 'undefined' && typeof window.screen?.orientation?.angle === 'number'
      ? window.screen.orientation.angle
      : 0;
  const screenRad = degToRad(screenDeg);
  const topInDevX = Math.sin(screenRad);
  const topInDevY = Math.cos(screenRad);
  const eastTop = eastX * topInDevX + eastY * topInDevY;
  const northTop = northX * topInDevX + northY * topInDevY;
  const upTop = upX * topInDevX + upY * topInDevY;

  const topLen = Math.hypot(eastTop, northTop);
  const backLen = Math.hypot(eastBack, northBack);
  // Prefer back camera (-Z) when held tilted/upright so sideways wrist roll does not shift heading.
  // Prefer top edge (+Y) when held flat or tilted top-down (upTop <= 0.15).
  const backWeight =
    upTop <= 0.15 || backLen < 0.15
      ? 0
      : upTop >= 0.4 && backLen >= 0.25
      ? 1
      : Math.max(0, Math.min(1, (upTop - 0.15) / 0.25));
  const topE = topLen > 1e-4 ? eastTop / topLen : 0;
  const topN = topLen > 1e-4 ? northTop / topLen : 0;
  const backE = backLen > 1e-4 ? eastBack / backLen : 0;
  const backN = backLen > 1e-4 ? northBack / backLen : 0;
  const east = topE * (1 - backWeight) + backE * backWeight;
  const north = topN * (1 - backWeight) + backN * backWeight;
  if (Math.hypot(east, north) < 1e-4) return null;
  return {
    heading: normalizeDeg((Math.atan2(east, north) * 180) / Math.PI),
    absolute: Boolean(e.absolute),
  };
}

export const FieldPocketHardwareBar: React.FC<FieldPocketHardwareBarProps> = ({
  telemetry,
  connectionMode,
  connectionState,
  connectionError,
  selectedPrism,
  ht,
  htUnset = true,
  prismPresets,
  onConnectSimulator,
  onConnectWebBle,
  onSetEdmMode,
  onSetTrackingMode,
  onSelectPrism,
  onUpdateCustomPrismConst,
  onToggleLaserPointer,
  onToggleTracklight,
  onSearchPrism,
  onCancelSearch,
  onReleaseTracking,
  onChangeFace,
  onJogServo,
  onStartJog,
  onStopServo,
  onTurnToAngles,
  onObserveInRemote,
  onCancelMeasure,
  remoteObserveLabel,
  remotePointName,
  remotePointNameDuplicate = false,
  remotePointPrefixPresets,
  onChangeRemotePointName,
  onSelectRemotePointPrefix,
  onStepRemotePointName,
  remoteFeatureCodes,
  remoteFeatureCodeDetails,
  onUpdateRemoteFeatureCodeDetails,
  remoteCode,
  onChangeRemoteCode,
  servoSpeeds,
  onUpdateServoSpeeds,
  backsightZeroOffsetRad = 0,
  stationOriented = false,
  tiltToleranceSec = 30,
  zone,
  station,
  onOpenLevelModal,
  tempC,
  pressureHpa,
  onSetAtmosphere,
  ftJoystickConfig,
  onAutoCalibrateJoystick,
  onSelectFtJoystickPreset,
  onUiClick,
}) => {
  const effectivePrismPresets =
    prismPresets && prismPresets.length > 0 ? prismPresets : PRISM_PRESETS;
  const effectiveSpeeds = normalizeServoSlewSpeeds(servoSpeeds);
  const [modal, setModal] = useState<'remote' | 'obs_cfg' | 'connect' | 'edm' | null>(null);
  const [remoteSubSheet, setRemoteSubSheet] = useState<'prism' | 'edm' | 'point' | 'code' | null>(
    null
  );
  const [remoteCustomPrefix, setRemoteCustomPrefix] = useState('');
  const [remoteCustomDetail, setRemoteCustomDetail] = useState('');
  const [editingRemoteDetails, setEditingRemoteDetails] = useState(false);
  const [remoteNewDetailText, setRemoteNewDetailText] = useState('');
  const [remoteHtDraft, setRemoteHtDraft] = useState(htUnset ? '' : fmtHeight(ht));
  const [obsCfgReturnToRemote, setObsCfgReturnToRemote] = useState(false);
  const [speedDraft, setSpeedDraft] = useState<ServoSlewSpeeds>(effectiveSpeeds);
  const [htInput, setHtInput] = useState(fmtHeight(htUnset || ht <= 0 ? 1.5 : ht));
  const [localHtUnset, setLocalHtUnset] = useState<boolean>(htUnset);
  const [constInput, setConstInput] = useState(String(selectedPrism.constantMm));
  const [tempInput, setTempInput] = useState(String((tempC ?? telemetry.tempC).toFixed(1)));
  const [pressInput, setPressInput] = useState(String((pressureHpa ?? telemetry.pressureHpa).toFixed(1)));
  const [slewDeg, setSlewDeg] = useState('0');
  const [invertVa, setInvertVa] = useState<boolean>(() => {
    try {
      return localStorage.getItem('s5_slew_invert_va_v1') === '1';
    } catch {
      return false;
    }
  });
  const [slewPerspective, setSlewPerspective] = useState<'ts' | 'mirror'>(() => {
    try {
      return localStorage.getItem('s5_slew_perspective_v1') === 'mirror' ? 'mirror' : 'ts';
    } catch {
      return 'ts';
    }
  });
  const [remoteObserveMsg, setRemoteObserveMsg] = useState<string | null>(null);
  const remoteMsgTimerRef = useRef<number | null>(null);
  const [highSpeedEnabled, setHighSpeedEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('s5_slew_high_speed_v1') === '1';
    } catch {
      return false;
    }
  });
  const stepHaDeg = highSpeedEnabled
    ? effectiveSpeeds.highStepHaDeg
    : effectiveSpeeds.stepHaDeg;
  const stepVaDeg = highSpeedEnabled
    ? effectiveSpeeds.highStepVaDeg
    : effectiveSpeeds.stepVaDeg;
  const [activeJogStage, setActiveJogStage] = useState<'fine' | 'standard' | 'high' | null>(null);
  const [activeWedgeKey, setActiveWedgeKey] = useState<string | null>(null);
  const activeWedgeKeyRef = useRef<string | null>(null);
  const holdRef = useRef<{startedAt: number} | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const endWedgeHoldRef = useRef<(pointerId?: number) => void>(() => {});
  const tapReleaseTimerRef = useRef<number | null>(null);
  const stepSlewBusyRef = useRef(false);
  const stepSlewTimerRef = useRef<number | null>(null);
  const stepQueueRef = useRef<Array<{dir: 'up' | 'down' | 'left' | 'right'; ha: number; va: number; count: number}>>([]);
  const [stepPendingCounts, setStepPendingCounts] = useState<
    Record<'up' | 'down' | 'left' | 'right', number>
  >({up: 0, down: 0, left: 0, right: 0});
  const [justCaughtPrism, setJustCaughtPrism] = useState(false);
  const prevLockedRef = useRef<boolean>(
    Boolean(telemetry.prismLocked && telemetry.edmMode !== 'DR' && telemetry.trackingMode !== 'MANUAL')
  );
  const caughtTimerRef = useRef<number | null>(null);

  // Smartphone electronic compass slew (コンパス旋回)
  const [compassOpen, setCompassOpen] = useState(false);
  const [compassHeadingDeg, setCompassHeadingDeg] = useState<number | null>(null);
  const [compassAbsolute, setCompassAbsolute] = useState(false);
  const [compassPermState, setCompassPermState] = useState<
    'ready' | 'prompt' | 'granted' | 'denied'
  >('ready');
  const [compassAimMode, setCompassAimMode] = useState<'toward_ts' | 'same_dir'>(() => {
    try {
      return localStorage.getItem('s5_compass_aim_mode_v1') === 'same_dir'
        ? 'same_dir'
        : 'toward_ts';
    } catch {
      return 'toward_ts';
    }
  });
  const saveCompassAimMode = (next: 'toward_ts' | 'same_dir') => {
    setCompassAimMode(next);
    try {
      localStorage.setItem('s5_compass_aim_mode_v1', next);
    } catch {
      // ignore
    }
  };
  const [compassOffsetDeg, setCompassOffsetDeg] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('s5_compass_offset_deg_v1');
      const val = raw ? parseFloat(raw) : 0;
      return Number.isFinite(val) ? val : 0;
    } catch {
      return 0;
    }
  });
  const [autoNorthCorrEnabled, setAutoNorthCorrEnabled] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem('s5_compass_auto_north_v1');
      return raw === null ? true : raw === '1' || raw === 'true';
    } catch {
      return true;
    }
  });
  const saveAutoNorthCorrEnabled = (next: boolean) => {
    setAutoNorthCorrEnabled(next);
    try {
      localStorage.setItem('s5_compass_auto_north_v1', next ? '1' : '0');
    } catch {
      // ignore
    }
  };
  const northCorr =
    zone && station
      ? calcMagneticToGridCorrection(station.stationX, station.stationY, zone)
      : null;
  const activeAutoNorthDeg =
    autoNorthCorrEnabled && northCorr ? northCorr.totalCorrectionDeg : 0;
  const [compassKeepVa, setCompassKeepVa] = useState(true);
  const [compassSearchAfter, setCompassSearchAfter] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem('s5_compass_search_before_v1');
      if (raw === '0' || raw === 'false') return false;
      return true;
    } catch {
      return true;
    }
  });
  const saveCompassSearchAfter = (next: boolean) => {
    setCompassSearchAfter(next);
    try {
      localStorage.setItem('s5_compass_search_before_v1', next ? '1' : '0');
    } catch {
      // ignore
    }
  };
  const [compassCfgMsg, setCompassCfgMsg] = useState<string | null>(null);
  const [compassTestDeg, setCompassTestDeg] = useState(0);
  const [compassStatusMsg, setCompassStatusMsg] = useState<string | null>(null);
  const [compassSlewing, setCompassSlewing] = useState(false);
  const hasAbsoluteEventRef = useRef(false);
  const smoothedCompassVecRef = useRef<{e: number; n: number} | null>(null);
  const latestRawCompassDegRef = useRef<number | null>(null);
  const compassHeadingRef = useRef<number | null>(null);
  const compassAbsoluteRef = useRef(false);
  const compassStatusTimerRef = useRef<number | null>(null);
  const compassBtnLongPressTimerRef = useRef<number | null>(null);
  const compassBtnLongPressFiredRef = useRef(false);
  const searchTowardPhoneTokenRef = useRef(0);

  const showCompassStatus = (msg: string, ms = 2600) => {
    setCompassStatusMsg(msg);
    if (compassStatusTimerRef.current !== null) {
      window.clearTimeout(compassStatusTimerRef.current);
    }
    compassStatusTimerRef.current = window.setTimeout(() => {
      compassStatusTimerRef.current = null;
      setCompassStatusMsg(null);
    }, ms);
  };

  useEffect(() => {
    return () => {
      if (compassStatusTimerRef.current !== null) {
        window.clearTimeout(compassStatusTimerRef.current);
      }
      if (compassBtnLongPressTimerRef.current !== null) {
        window.clearTimeout(compassBtnLongPressTimerRef.current);
      }
    };
  }, []);

  const isConnected = connectionState === 'connected';
  const isFtConnect = connectionMode === 'android_ftconnect';
  const isRealConnected = isConnected && connectionMode !== 'simulator';
  const isAutoLock = telemetry.edmMode !== 'DR' && telemetry.trackingMode !== 'MANUAL';
  const isLocked = telemetry.prismLocked && isAutoLock;

  const readInstantCompassHeading = (): number | null => {
    try {
      const bridge = (
        window as unknown as {
          AndroidS5Bridge?: {getCompassHeadingJson?: () => string};
        }
      ).AndroidS5Bridge;
      if (bridge?.getCompassHeadingJson) {
        const raw = bridge.getCompassHeadingJson();
        if (raw) {
          const parsed = JSON.parse(raw) as {
            headingDeg?: number | null;
            ageMs?: number;
          };
          if (
            typeof parsed.headingDeg === 'number' &&
            Number.isFinite(parsed.headingDeg) &&
            (typeof parsed.ageMs !== 'number' || parsed.ageMs < 5000)
          ) {
            return normalizeDeg(parsed.headingDeg);
          }
        }
      }
    } catch {
      // fallback to ref
    }
    return latestRawCompassDegRef.current ?? compassHeadingRef.current;
  };

  const pushCompassSample = (headingDeg: number, isAbs: boolean) => {
    latestRawCompassDegRef.current = normalizeDeg(headingDeg);
    const rad = degToRad(headingDeg);
    const rawE = Math.sin(rad);
    const rawN = Math.cos(rad);
    const prev = smoothedCompassVecRef.current;
    let nextE = rawE;
    let nextN = rawN;
    if (prev) {
      const prevMag = Math.hypot(prev.e, prev.n);
      if (prevMag > 1e-4) {
        const dot = (prev.e * rawE + prev.n * rawN) / prevMag;
        const diffDeg = Math.acos(Math.max(-1, Math.min(1, dot))) * (180 / Math.PI);
        if (diffDeg <= 35) {
          const alpha = 0.75;
          nextE = prev.e * (1 - alpha) + rawE * alpha;
          nextN = prev.n * (1 - alpha) + rawN * alpha;
        }
      }
    }
    smoothedCompassVecRef.current = {e: nextE, n: nextN};
    const smoothedDeg = normalizeDeg((Math.atan2(nextE, nextN) * 180) / Math.PI);
    compassHeadingRef.current = smoothedDeg;
    compassAbsoluteRef.current = isAbs;
    setCompassHeadingDeg(smoothedDeg);
    setCompassAbsolute(isAbs);
  };

  useEffect(() => {
    if (modal !== 'remote' && modal !== 'obs_cfg') {
      hasAbsoluteEventRef.current = false;
      smoothedCompassVecRef.current = null;
      latestRawCompassDegRef.current = null;
      compassHeadingRef.current = null;
      compassAbsoluteRef.current = false;
      setCompassHeadingDeg(null);
      setCompassAbsolute(false);
      return;
    }

    const androidBridge = (
      window as unknown as {
        AndroidS5Bridge?: {
          startCompassSensor?: () => void;
          stopCompassSensor?: () => void;
          getCompassHeadingJson?: () => string;
        };
      }
    ).AndroidS5Bridge;

    if (androidBridge?.startCompassSensor && androidBridge?.getCompassHeadingJson) {
      androidBridge.startCompassSensor();
      setCompassPermState('granted');
      const poll = () => {
        try {
          const raw = androidBridge.getCompassHeadingJson?.();
          if (!raw) return;
          const parsed = JSON.parse(raw) as {
            headingDeg?: number | null;
            absolute?: boolean;
            ageMs?: number;
          };
          if (
            typeof parsed.headingDeg === 'number' &&
            Number.isFinite(parsed.headingDeg) &&
            (typeof parsed.ageMs !== 'number' || parsed.ageMs < 5000)
          ) {
            pushCompassSample(parsed.headingDeg, Boolean(parsed.absolute));
          }
        } catch {
          // ignore parse error
        }
      };
      poll();
      const id = window.setInterval(poll, 100);
      return () => {
        window.clearInterval(id);
        androidBridge.stopCompassSensor?.();
      };
    }

    const reqPermFn = (
      DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      }
    )?.requestPermission;
    if (typeof reqPermFn === 'function' && compassPermState !== 'granted') {
      setCompassPermState('prompt');
      return;
    }

    const handleOrientation = (e: DeviceOrientationEvent, isAbsoluteChannel: boolean) => {
      if (isAbsoluteChannel) {
        hasAbsoluteEventRef.current = true;
      } else if (hasAbsoluteEventRef.current && !e.absolute) {
        return;
      }
      const parsed = extractCompassHeading(e);
      if (!parsed) return;
      // Ignore relative events once an absolute compass heading is available
      if (compassAbsoluteRef.current && !(parsed.absolute || isAbsoluteChannel)) return;
      pushCompassSample(parsed.heading, parsed.absolute || isAbsoluteChannel);
    };

    const onAbs = (e: Event) => handleOrientation(e as DeviceOrientationEvent, true);
    const onRel = (e: Event) => handleOrientation(e as DeviceOrientationEvent, false);
    window.addEventListener('deviceorientationabsolute', onAbs);
    window.addEventListener('deviceorientation', onRel);
    return () => {
      window.removeEventListener('deviceorientationabsolute', onAbs);
      window.removeEventListener('deviceorientation', onRel);
    };
  }, [modal, compassPermState]);

  const handleRequestCompassPermission = async (): Promise<boolean> => {
    onUiClick?.();
    const reqPermFn = (
      DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      }
    )?.requestPermission;
    if (typeof reqPermFn !== 'function') {
      setCompassPermState('granted');
      return true;
    }
    try {
      const res = await reqPermFn();
      const granted = res === 'granted';
      setCompassPermState(granted ? 'granted' : 'denied');
      if (!granted) {
        showCompassStatus('コンパスセンサーの使用が拒否されました', 3000);
      }
      return granted;
    } catch {
      setCompassPermState('denied');
      showCompassStatus('コンパスセンサー許可に失敗しました', 3000);
      return false;
    }
  };

  const saveCompassOffset = (nextDeg: number) => {
    const wrapped = Number(wrapSignedDeg(nextDeg).toFixed(2));
    setCompassOffsetDeg(wrapped);
    try {
      localStorage.setItem('s5_compass_offset_deg_v1', String(wrapped));
    } catch {
      // ignore
    }
  };

  const computeCompassTarget = (phoneDeg: number) => {
    const rawAzDeg = normalizeDeg(phoneDeg + (compassAimMode === 'toward_ts' ? 180 : 0));
    const worldAzDeg = normalizeDeg(rawAzDeg + activeAutoNorthDeg + compassOffsetDeg);
    const haRad = normalizeRad(degToRad(worldAzDeg) - backsightZeroOffsetRad);
    const f1Va =
      telemetry.face === 1 ? telemetry.vaRad : normalizeRad(Math.PI * 2 - telemetry.vaRad);
    const vaRad = compassKeepVa ? f1Va : degToRad(90);
    return {rawAzDeg, worldAzDeg, haRad, vaRad};
  };

  const effectivePhoneHeadingDeg = compassHeadingDeg ?? compassTestDeg;
  const {
    rawAzDeg: rawTargetAzDeg,
    worldAzDeg: targetWorldAzDeg,
    haRad: targetCompassHaRad,
  } = computeCompassTarget(effectivePhoneHeadingDeg);
  const f1CurrentHaRad =
    telemetry.face === 1 ? telemetry.haRad : normalizeRad(telemetry.haRad - Math.PI);
  const f1CurrentVaRad =
    telemetry.face === 1 ? telemetry.vaRad : normalizeRad(Math.PI * 2 - telemetry.vaRad);
  const currentWorldAzDeg = normalizeDeg(
    (normalizeRad(f1CurrentHaRad + backsightZeroOffsetRad) * 180) / Math.PI
  );

  const handleCalibrateCompassOffset = (fromSettingsModal = false) => {
    onUiClick?.();
    const liveHeading = compassHeadingRef.current;
    if (liveHeading === null) {
      const msg = 'コンパス未受信です。スマホをTSに向けて少し動かしてください';
      if (fromSettingsModal) {
        setCompassCfgMsg(msg);
      } else {
        showCompassStatus(msg, 2800);
      }
      return;
    }
    const {rawAzDeg} = computeCompassTarget(liveHeading);
    const nextOff = wrapSignedDeg(currentWorldAzDeg - (rawAzDeg + activeAutoNorthDeg));
    saveCompassOffset(nextOff);
    const largeWarn =
      Math.abs(nextOff) > 120
        ? ' ※補正角が大きいです。ミラー側/TS側の設定とスマホ向きを確認してください'
        : '';
    const autoNote =
      activeAutoNorthDeg !== 0
        ? `（自動 ${activeAutoNorthDeg >= 0 ? '+' : ''}${activeAutoNorthDeg.toFixed(1)}° 適用済）`
        : '';
    const msg = `現在のTS向き (${currentWorldAzDeg.toFixed(1)}°) で補正しました ${autoNote}(手動微補正 ${nextOff >= 0 ? '+' : ''}${nextOff.toFixed(1)}°)${largeWarn}`;
    if (fromSettingsModal) {
      setCompassCfgMsg(msg);
    } else {
      showCompassStatus(msg, Math.abs(nextOff) > 120 ? 4500 : 2600);
    }
  };

  const waitForFreshCompassHeading = async (timeoutMs = 900): Promise<number | null> => {
    if (compassHeadingRef.current !== null) return compassHeadingRef.current;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 80));
      if (compassHeadingRef.current !== null) return compassHeadingRef.current;
    }
    return compassHeadingRef.current;
  };

  const handleExecuteCompassSlew = async (options?: {
    allowTestFallback?: boolean;
    searchAfter?: boolean;
  }) => {
    // Capture exact instantaneous heading at the moment the button is pressed.
    let phoneDeg = readInstantCompassHeading();
    onUiClick?.();
    clearStepQueue();
    endWedgeHold();
    setRemoteSubSheet(null);

    if (compassPermState === 'prompt') {
      const granted = await handleRequestCompassPermission();
      if (!granted) return;
      phoneDeg = readInstantCompassHeading() ?? (await waitForFreshCompassHeading(800));
    }

    if (phoneDeg === null && options?.allowTestFallback) {
      phoneDeg = compassTestDeg;
    }
    if (phoneDeg === null) {
      phoneDeg = readInstantCompassHeading() ?? (await waitForFreshCompassHeading(450));
    }
    if (phoneDeg === null) {
      showCompassStatus('コンパス取得待ち — スマホをTSに向けて少し動かしてください', 3200);
      return;
    }

    const {haRad, vaRad} = computeCompassTarget(phoneDeg);
    const modeLabel = compassAimMode === 'toward_ts' ? 'ミラー側' : 'TS側';
    setCompassSlewing(true);
    showCompassStatus(
      options?.searchAfter && telemetry.edmMode !== 'DR'
        ? `スマホ方向(${modeLabel})へ旋回中...`
        : `スマホ方向(${modeLabel} / ${formatDMS(haRad)}) へ旋回中...`,
      6000
    );
    try {
      const res = await onTurnToAngles(haRad, vaRad);
      if (res === false) {
        showCompassStatus('TSの旋回に失敗しました', 2800);
        return;
      }
      if (options?.searchAfter && telemetry.edmMode !== 'DR') {
        if (!isAutoLock) {
          onSetTrackingMode('AUTOLOCK');
        }
        onSearchPrism();
        showCompassStatus(`スマホ方向(${modeLabel})へ旋回後、プリズムをサーチします`, 2600);
      } else {
        showCompassStatus(`スマホ方向(${modeLabel} / HA ${formatDMS(haRad)}) へ旋回しました`, 2400);
      }
    } finally {
      setCompassSlewing(false);
    }
  };

  const handleSearchTowardPhone = async () => {
    const token = ++searchTowardPhoneTokenRef.current;
    const phoneDeg = readInstantCompassHeading();
    if (compassSearchAfter && phoneDeg !== null && telemetry.edmMode !== 'DR' && !isLocked) {
      const {haRad, vaRad} = computeCompassTarget(phoneDeg);
      const diffDeg = Math.abs(
        (((haRad - f1CurrentHaRad + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * (180 / Math.PI)
      );
      if (diffDeg > 10) {
        setCompassSlewing(true);
        showCompassStatus('スマホ方向へ旋回→サーチ...', 5000);
        try {
          const ok = await onTurnToAngles(haRad, vaRad);
          if (searchTowardPhoneTokenRef.current !== token) return;
          if (ok === false) {
            showCompassStatus('旋回に失敗したため現在位置でサーチします', 2200);
          } else {
            await new Promise((r) => setTimeout(r, 150));
          }
        } finally {
          setCompassSlewing(false);
        }
        if (searchTowardPhoneTokenRef.current !== token) return;
      }
      showCompassStatus('スマホ方向でサーチ開始...', 1800);
    }
    onSearchPrism();
  };

  const handleCancelSearchWithCompass = () => {
    const wasCompassSlewing = compassSlewing;
    searchTowardPhoneTokenRef.current += 1;
    setCompassSlewing(false);
    if (wasCompassSlewing) {
      onStopServo?.();
    }
    if (telemetry.isSearching || !wasCompassSlewing) {
      if (onCancelSearch) {
        onCancelSearch();
      } else {
        onStopServo?.();
      }
    }
    showCompassStatus('サーチを中止しました', 1800);
  };

  const fmtRate = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
  const dialRates = {
    outerHa: highSpeedEnabled ? effectiveSpeeds.highHaDegS : effectiveSpeeds.standardHaDegS,
    outerVa: highSpeedEnabled ? effectiveSpeeds.highVaDegS : effectiveSpeeds.standardVaDegS,
    outerStepHa: highSpeedEnabled ? 15 : 3,
    outerStepVa: highSpeedEnabled ? 10 : 2,
    fineHa: effectiveSpeeds.fineHaDegS,
    fineVa: effectiveSpeeds.fineVaDegS,
  };
  const STEP_ANGLE_PRESETS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 45, 90] as const;
  const fmtStepDeg = (v: number) =>
    Number.isInteger(v) ? String(v) : Number(v.toFixed(2)).toString();
  const syncStepPendingCounts = () => {
    const counts: Record<'up' | 'down' | 'left' | 'right', number> = {
      up: 0,
      down: 0,
      left: 0,
      right: 0,
    };
    for (const item of stepQueueRef.current) {
      counts[item.dir] += item.count;
    }
    setStepPendingCounts(counts);
  };

  const clearStepQueue = () => {
    if (stepSlewTimerRef.current !== null) {
      window.clearTimeout(stepSlewTimerRef.current);
      stepSlewTimerRef.current = null;
    }
    stepQueueRef.current = [];
    stepSlewBusyRef.current = false;
    setStepPendingCounts({up: 0, down: 0, left: 0, right: 0});
  };

  useEffect(() => {
    return () => {
      clearStepQueue();
    };
  }, []);

  const drainStepQueue = async () => {
    if (stepSlewBusyRef.current) return;
    const next = stepQueueRef.current.shift();
    if (!next) return;
    stepSlewBusyRef.current = true;
    syncStepPendingCounts();
    try {
      await Promise.resolve(onJogServo(next.ha, next.va));
    } catch {
      // errors surfaced via telemetry.lastWarning
    } finally {
      if (stepQueueRef.current.length > 0 && stepSlewBusyRef.current) {
        if (stepSlewTimerRef.current !== null) {
          window.clearTimeout(stepSlewTimerRef.current);
        }
        stepSlewTimerRef.current = window.setTimeout(() => {
          stepSlewTimerRef.current = null;
          stepSlewBusyRef.current = false;
          void drainStepQueue();
        }, 100);
      } else {
        stepSlewBusyRef.current = false;
      }
    }
  };

  const handleStepTurn = (dir: 'up' | 'down' | 'left' | 'right') => {
    onUiClick?.();
    const rawHa = dir === 'right' ? stepHaDeg : dir === 'left' ? -stepHaDeg : 0;
    const rawVa = dir === 'down' ? stepVaDeg : dir === 'up' ? -stepVaDeg : 0;
    const effHa = slewPerspective === 'mirror' ? -rawHa : rawHa;
    const effVa = invertVa ? -rawVa : rawVa;
    const queue = stepQueueRef.current;
    const tail = queue[queue.length - 1];
    // Coalesce consecutive taps in the same direction so N taps execute N x step angle
    if (tail && tail.dir === dir) {
      tail.ha += effHa;
      tail.va += effVa;
      tail.count += 1;
    } else {
      queue.push({dir, ha: effHa, va: effVa, count: 1});
    }
    syncStepPendingCounts();
    if (!stepSlewBusyRef.current) {
      void drainStepQueue();
    }
  };
  const selectedTargetLabel = formatTargetShortLabel(selectedPrism);
  const edmShortName =
    telemetry.edmMode === 'DR'
      ? 'ノンプリ'
      : telemetry.edmMode === 'TRK'
      ? '連続追尾'
      : telemetry.edmMode === 'FSTD'
      ? '高速'
      : '精密';

  const toggleHighSpeed = (checked: boolean) => {
    onUiClick?.();
    setHighSpeedEnabled(checked);
    try {
      localStorage.setItem('s5_slew_high_speed_v1', checked ? '1' : '0');
    } catch {
      // ignore
    }
  };

  const [remoteLayout, setRemoteLayout] = useState<'phone' | 'tablet-portrait' | 'tablet-landscape'>(() => {
    if (typeof window === 'undefined') return 'phone';
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w >= 600 && h >= 460) {
      return w >= h ? 'tablet-landscape' : 'tablet-portrait';
    }
    return 'phone';
  });

  useEffect(() => {
    const updateLayout = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (w >= 600 && h >= 460) {
        setRemoteLayout(w >= h ? 'tablet-landscape' : 'tablet-portrait');
      } else {
        setRemoteLayout('phone');
      }
    };
    updateLayout();
    window.addEventListener('resize', updateLayout);
    window.addEventListener('orientationchange', updateLayout);
    return () => {
      window.removeEventListener('resize', updateLayout);
      window.removeEventListener('orientationchange', updateLayout);
    };
  }, [modal]);

  const isTabletRemote = remoteLayout !== 'phone';
  const isTabletLandscape = remoteLayout === 'tablet-landscape';
  const isTabletPortrait = remoteLayout === 'tablet-portrait';

  const toggleInvertVa = () => {
    setInvertVa((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('s5_slew_invert_va_v1', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const selectSlewPerspective = (next: 'ts' | 'mirror') => {
    onUiClick?.();
    setSlewPerspective(next);
    saveCompassAimMode(next === 'mirror' ? 'toward_ts' : 'same_dir');
    try {
      localStorage.setItem('s5_slew_perspective_v1', next);
    } catch {
      // ignore
    }
  };

  const handleRemoteObservePress = async () => {
    onUiClick?.();
    if (telemetry.isMeasuring) {
      onCancelMeasure?.();
      return;
    }
    if (!onObserveInRemote) return;
    // Flush any pending tap-release stop timer so it cannot cancel the upcoming EDM shot
    const hadPendingServoStop =
      tapReleaseTimerRef.current !== null || holdRef.current !== null || telemetry.isSlewing;
    if (tapReleaseTimerRef.current !== null) {
      window.clearTimeout(tapReleaseTimerRef.current);
      tapReleaseTimerRef.current = null;
    }
    if (holdRef.current !== null || telemetry.isSlewing) {
      holdRef.current = null;
      activePointerIdRef.current = null;
      setActiveJogStage(null);
      setActiveWedgeKey(null);
      onStopServo?.();
    } else if (hadPendingServoStop) {
      onStopServo?.();
    }
    if (hadPendingServoStop) {
      await new Promise((r) => window.setTimeout(r, 180));
    }
    try {
      const msg = await onObserveInRemote();
      if (typeof msg === 'string' && msg) {
        setRemoteObserveMsg(msg);
        if (remoteMsgTimerRef.current !== null) {
          window.clearTimeout(remoteMsgTimerRef.current);
        }
        remoteMsgTimerRef.current = window.setTimeout(() => {
          setRemoteObserveMsg(null);
        }, 3200);
      }
    } catch {
      // errors surfaced via telemetry.lastMeasureError
    }
  };

  const annularWedgePath = (
    cx: number,
    cy: number,
    rIn: number,
    rOut: number,
    startDeg: number,
    endDeg: number
  ) => {
    const s = (startDeg * Math.PI) / 180;
    const e = (endDeg * Math.PI) / 180;
    const largeArc = endDeg - startDeg > 180 ? 1 : 0;
    const x1 = cx + rOut * Math.cos(s);
    const y1 = cy + rOut * Math.sin(s);
    const x2 = cx + rOut * Math.cos(e);
    const y2 = cy + rOut * Math.sin(e);
    const x3 = cx + rIn * Math.cos(e);
    const y3 = cy + rIn * Math.sin(e);
    const x4 = cx + rIn * Math.cos(s);
    const y4 = cy + rIn * Math.sin(s);
    return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${rOut} ${rOut} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} L ${x3.toFixed(2)} ${y3.toFixed(2)} A ${rIn} ${rIn} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)} Z`;
  };

  const startWedgeHold = (
    wedgeKey: string,
    stage: 'fine' | 'standard' | 'high',
    haRate: number,
    vaRate: number,
    fallbackStepHa: number,
    fallbackStepVa: number,
    pointerId?: number
  ) => {
    onUiClick?.();
    if (pointerId !== undefined) {
      activePointerIdRef.current = pointerId;
    }
    setActiveJogStage(stage);
    activeWedgeKeyRef.current = wedgeKey;
    setActiveWedgeKey(wedgeKey);
    const effHaRate = slewPerspective === 'mirror' ? -haRate : haRate;
    const effFallbackHa = slewPerspective === 'mirror' ? -fallbackStepHa : fallbackStepHa;
    const effVaRate = invertVa ? -vaRate : vaRate;
    const effFallbackVa = invertVa ? -fallbackStepVa : fallbackStepVa;
    const stageLevel: 1 | 2 | 3 = stage === 'high' ? 3 : stage === 'standard' ? 2 : 1;
    if (onStartJog) {
      if (tapReleaseTimerRef.current !== null) {
        window.clearTimeout(tapReleaseTimerRef.current);
        tapReleaseTimerRef.current = null;
      }
      holdRef.current = {startedAt: Date.now()};
      onStartJog(effHaRate, effVaRate, stageLevel);
    } else {
      onJogServo(effFallbackHa, effFallbackVa);
    }
  };

  const endWedgeHold = (pointerId?: number) => {
    if (
      pointerId !== undefined &&
      activePointerIdRef.current !== null &&
      pointerId !== activePointerIdRef.current
    ) {
      return;
    }
    activePointerIdRef.current = null;
    activeWedgeKeyRef.current = null;
    setActiveJogStage(null);
    setActiveWedgeKey(null);
    if (!holdRef.current) return;
    const elapsed = Date.now() - holdRef.current.startedAt;
    holdRef.current = null;
    if (!onStopServo) return;
    const minTapMs = 170;
    if (elapsed < minTapMs) {
      tapReleaseTimerRef.current = window.setTimeout(() => {
        tapReleaseTimerRef.current = null;
        onStopServo();
      }, minTapMs - elapsed);
    } else {
      onStopServo();
    }
  };
  endWedgeHoldRef.current = endWedgeHold;

  useEffect(() => {
    if (!activeWedgeKey) return;
    const handleGlobalUp = (e: PointerEvent) => {
      endWedgeHoldRef.current(e.pointerId);
    };
    const handleForceStop = () => {
      endWedgeHoldRef.current();
    };
    window.addEventListener('pointerup', handleGlobalUp);
    window.addEventListener('pointercancel', handleGlobalUp);
    window.addEventListener('blur', handleForceStop);
    return () => {
      window.removeEventListener('pointerup', handleGlobalUp);
      window.removeEventListener('pointercancel', handleGlobalUp);
      window.removeEventListener('blur', handleForceStop);
    };
  }, [activeWedgeKey]);

  const openModal = (
    m: 'remote' | 'obs_cfg' | 'connect' | 'edm' | null,
    fromRemote = false
  ) => {
    onUiClick?.();
    if (m === 'remote') {
      setRemoteSubSheet(null);
      setObsCfgReturnToRemote(false);
    }
    if (m === 'remote' || m === 'obs_cfg') {
      try {
        setInvertVa(localStorage.getItem('s5_slew_invert_va_v1') === '1');
        setSlewPerspective(
          localStorage.getItem('s5_slew_perspective_v1') === 'mirror' ? 'mirror' : 'ts'
        );
      } catch {
        // ignore
      }
    }
    if (m === 'obs_cfg') {
      setObsCfgReturnToRemote(fromRemote);
      setHtInput((htUnset || ht <= 0 ? 1.5 : ht).toFixed(3));
      setLocalHtUnset(htUnset);
      setConstInput(String(selectedPrism.constantMm));
      setTempInput((tempC ?? telemetry.tempC).toFixed(1));
      setPressInput((pressureHpa ?? telemetry.pressureHpa).toFixed(1));
      setSpeedDraft(normalizeServoSlewSpeeds(servoSpeeds));
    }
    setModal(m);
  };

  const closeObsCfg = () => {
    if (obsCfgReturnToRemote) {
      setObsCfgReturnToRemote(false);
      setModal('remote');
    } else {
      setModal(null);
    }
  };

  useEffect(() => {
    const handleCloseRemote = () => {
      clearStepQueue();
      endWedgeHoldRef.current();
      setRemoteSubSheet(null);
      setCompassOpen(false);
      setObsCfgReturnToRemote(false);
      setModal((prev) => (prev === 'remote' ? null : prev));
    };
    window.addEventListener('s5-close-remote', handleCloseRemote);
    return () => {
      window.removeEventListener('s5-close-remote', handleCloseRemote);
    };
  }, []);

  useEffect(() => {
    if (modal !== 'remote') {
      clearStepQueue();
    }
  }, [modal]);

  useEffect(() => {
    if (modal === null) return;
    const handleBack = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      onUiClick?.();
      if (modal === 'remote') {
        clearStepQueue();
        endWedgeHoldRef.current();
        if (remoteSubSheet !== null) {
          setRemoteSubSheet(null);
        } else if (compassOpen) {
          setCompassOpen(false);
        } else {
          setModal(null);
        }
        return;
      }
      if (modal === 'obs_cfg') {
        if (obsCfgReturnToRemote) {
          setObsCfgReturnToRemote(false);
          setModal('remote');
        } else {
          setModal(null);
        }
        return;
      }
      setModal(null);
    };
    window.addEventListener('s5-android-back', handleBack, {capture: true});
    return () => {
      window.removeEventListener('s5-android-back', handleBack, {capture: true});
    };
  }, [modal, remoteSubSheet, compassOpen, obsCfgReturnToRemote, onUiClick]);

  const trackLongPressTimerRef = useRef<number | null>(null);
  const trackLongPressFiredRef = useRef(false);
  const trackSuppressClickRef = useRef(false);
  const trackPointerStartRef = useRef<{x: number; y: number} | null>(null);

  const clearTrackLongPress = () => {
    if (trackLongPressTimerRef.current !== null) {
      window.clearTimeout(trackLongPressTimerRef.current);
      trackLongPressTimerRef.current = null;
    }
    trackPointerStartRef.current = null;
  };

  useEffect(() => clearTrackLongPress, []);

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    trackLongPressFiredRef.current = false;
    trackSuppressClickRef.current = false;
    trackPointerStartRef.current = {x: e.clientX, y: e.clientY};
    clearTrackLongPress();
    if (telemetry.isSearching) return;
    trackLongPressTimerRef.current = window.setTimeout(() => {
      trackLongPressTimerRef.current = null;
      trackLongPressFiredRef.current = true;
      trackSuppressClickRef.current = true;
      onUiClick?.();
      if (telemetry.edmMode === 'DR') {
        onSetTrackingMode('AUTOLOCK');
        return;
      }
      if (!isAutoLock) {
        onSetTrackingMode('AUTOLOCK');
      }
      void handleSearchTowardPhone();
    }, 450);
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!trackPointerStartRef.current || trackLongPressTimerRef.current === null) return;
    const dx = e.clientX - trackPointerStartRef.current.x;
    const dy = e.clientY - trackPointerStartRef.current.y;
    if (Math.hypot(dx, dy) > 12) {
      clearTrackLongPress();
    }
  };

  const edmCycleOrder: EdmMode[] = isFtConnect
    ? ['STD', 'FSTD']
    : ['STD', 'FSTD', 'TRK'];

  const cycleEdmMode = (openListIfDr?: () => void) => {
    if (telemetry.edmMode === 'DR') {
      if (openListIfDr) {
        openListIfDr();
        return;
      }
      onSetEdmMode('STD');
      return;
    }
    const idx = edmCycleOrder.indexOf(telemetry.edmMode);
    const next = edmCycleOrder[(idx + 1 + edmCycleOrder.length) % edmCycleOrder.length];
    onSetEdmMode(next);
  };

  const edmDockTimerRef = useRef<number | null>(null);
  const edmDockSuppressClickRef = useRef(false);
  const edmDockStartRef = useRef<{x: number; y: number} | null>(null);

  const clearEdmDockLongPress = () => {
    if (edmDockTimerRef.current !== null) {
      window.clearTimeout(edmDockTimerRef.current);
      edmDockTimerRef.current = null;
    }
    edmDockStartRef.current = null;
  };

  const edmRemoteTimerRef = useRef<number | null>(null);
  const edmRemoteSuppressClickRef = useRef(false);
  const edmRemoteStartRef = useRef<{x: number; y: number} | null>(null);

  const clearEdmRemoteLongPress = () => {
    if (edmRemoteTimerRef.current !== null) {
      window.clearTimeout(edmRemoteTimerRef.current);
      edmRemoteTimerRef.current = null;
    }
    edmRemoteStartRef.current = null;
  };

  useEffect(() => {
    return () => {
      clearEdmDockLongPress();
      clearEdmRemoteLongPress();
    };
  }, []);

  const handleEdmDockPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    edmDockSuppressClickRef.current = false;
    edmDockStartRef.current = {x: e.clientX, y: e.clientY};
    clearEdmDockLongPress();
    edmDockTimerRef.current = window.setTimeout(() => {
      edmDockTimerRef.current = null;
      edmDockSuppressClickRef.current = true;
      onUiClick?.();
      try {
        navigator.vibrate?.(35);
      } catch {
        // ignore
      }
      openModal('edm');
    }, 450);
  };

  const handleEdmDockPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!edmDockStartRef.current || edmDockTimerRef.current === null) return;
    const dx = e.clientX - edmDockStartRef.current.x;
    const dy = e.clientY - edmDockStartRef.current.y;
    if (Math.hypot(dx, dy) > 12) {
      clearEdmDockLongPress();
    }
  };

  const handleEdmRemotePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    edmRemoteSuppressClickRef.current = false;
    edmRemoteStartRef.current = {x: e.clientX, y: e.clientY};
    clearEdmRemoteLongPress();
    edmRemoteTimerRef.current = window.setTimeout(() => {
      edmRemoteTimerRef.current = null;
      edmRemoteSuppressClickRef.current = true;
      onUiClick?.();
      endWedgeHold();
      try {
        navigator.vibrate?.(35);
      } catch {
        // ignore
      }
      setRemoteSubSheet('edm');
    }, 450);
  };

  const handleEdmRemotePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!edmRemoteStartRef.current || edmRemoteTimerRef.current === null) return;
    const dx = e.clientX - edmRemoteStartRef.current.x;
    const dy = e.clientY - edmRemoteStartRef.current.y;
    if (Math.hypot(dx, dy) > 12) {
      clearEdmRemoteLongPress();
    }
  };

  useEffect(() => {
    const verifiedOk = connectionMode === 'simulator' || Boolean(telemetry.s5Verified);
    const lockedNow = Boolean(
      verifiedOk &&
        telemetry.prismLocked &&
        telemetry.edmMode !== 'DR' &&
        telemetry.trackingMode !== 'MANUAL'
    );
    const wasLocked = prevLockedRef.current;
    prevLockedRef.current = lockedNow;
    const isSilentRestore = Boolean(
      telemetry.silentLockRestoreUntil && Date.now() < telemetry.silentLockRestoreUntil
    );
    if (!wasLocked && lockedNow) {
      if (!isSilentRestore) {
        setJustCaughtPrism(true);
        if (caughtTimerRef.current !== null) {
          window.clearTimeout(caughtTimerRef.current);
        }
        caughtTimerRef.current = window.setTimeout(() => {
          setJustCaughtPrism(false);
          caughtTimerRef.current = null;
        }, 3400);
      }
    } else if (!lockedNow) {
      setJustCaughtPrism(false);
      if (caughtTimerRef.current !== null) {
        window.clearTimeout(caughtTimerRef.current);
        caughtTimerRef.current = null;
      }
    }
  }, [
    connectionMode,
    telemetry.s5Verified,
    telemetry.prismLocked,
    telemetry.edmMode,
    telemetry.trackingMode,
    telemetry.silentLockRestoreUntil,
  ]);

  return (
    <>
      {/* Trimble Yellow Instrument 6-Icon Hardware Bottom Bar */}
      <div
        aria-label="TS機器コントロールバー"
        className="bg-white text-slate-950 border-t-[3px] border-[#EAB308] px-1 sm:px-1.5 md:px-6 py-1 shrink-0 select-none pb-safe"
      >
        <div className="grid grid-cols-6 gap-0.5 sm:gap-1 md:gap-2 items-center md:max-w-5xl md:mx-auto">
        {/* 1. 観測設定 */}
        <button
          type="button"
          onClick={() => openModal('obs_cfg')}
          className="min-h-[52px] min-w-0 rounded-lg flex flex-col items-center justify-center gap-0.5 hover:bg-amber-100/70 active:bg-amber-200/70 transition-colors"
        >
          <HwIconObsSettings className="w-6 h-6" />
          <span className="text-[10px] sm:text-[11px] font-extrabold text-slate-950 leading-none whitespace-nowrap">
            観測設定
          </span>
        </button>

        {/* 2. 接続 */}
        <button
          type="button"
          onClick={() => openModal('connect')}
          className="min-h-[52px] rounded-lg flex flex-col items-center justify-center gap-0.5 hover:bg-amber-100/70 active:bg-amber-200/70 transition-colors"
        >
          <div className="relative">
            <HwIconInstrument className="w-6 h-6" />
            <span
              className={`absolute -right-1.5 -bottom-0.5 w-3.5 h-3.5 rounded text-[9px] font-black flex items-center justify-center border border-white ${
                isRealConnected
                  ? 'bg-emerald-600 text-white'
                  : connectionMode === 'simulator' && isConnected
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-red-600 text-white'
              }`}
            >
              {isRealConnected ? '○' : connectionMode === 'simulator' && isConnected ? 'D' : '×'}
            </span>
          </div>
          <span className="text-[10px] sm:text-[11px] font-extrabold text-slate-950 leading-none whitespace-nowrap">
            {isRealConnected ? '実機接続' : connectionMode === 'simulator' && isConnected ? 'DEMO' : '未接続'}
          </span>
        </button>

        {/* 3. 自動追尾 (タップ: 追尾ON/OFF / 長押し: プリズムサーチ) */}
        <button
          type="button"
          onPointerDown={handleTrackPointerDown}
          onPointerMove={handleTrackPointerMove}
          onPointerUp={clearTrackLongPress}
          onPointerCancel={clearTrackLongPress}
          onPointerLeave={clearTrackLongPress}
          onContextMenu={(e) => e.preventDefault()}
          onClick={() => {
            if (trackSuppressClickRef.current || trackLongPressFiredRef.current) {
              trackSuppressClickRef.current = false;
              trackLongPressFiredRef.current = false;
              return;
            }
            onUiClick?.();
            if (telemetry.isSearching) {
              if (onCancelSearch) {
                onCancelSearch();
              } else {
                onStopServo?.();
              }
              return;
            }
            if (telemetry.edmMode === 'DR') {
              onSetTrackingMode('AUTOLOCK');
              return;
            }
            if (isLocked || isAutoLock) {
              if (onReleaseTracking) {
                void onReleaseTracking();
              } else {
                onSetTrackingMode('MANUAL');
              }
              return;
            }
            onSetTrackingMode('AUTOLOCK');
          }}
          aria-pressed={isLocked || isAutoLock}
          title={
            telemetry.isSearching
              ? 'タップでプリズムサーチを中止'
              : 'タップ: 自動追尾 ON/OFF · 長押し: プリズムサーチ'
          }
          className={`min-h-[52px] rounded-lg flex flex-col items-center justify-center gap-0.5 transition-colors select-none touch-manipulation ${
            justCaughtPrism
              ? 'bg-emerald-100 ring-2 ring-emerald-500 animate-pulse'
              : telemetry.isSearching
              ? 'bg-amber-200/80 ring-2 ring-amber-500'
              : 'hover:bg-amber-100/70 active:bg-amber-200/70'
          }`}
        >
          <div className="relative">
            <HwIconAutoLock className={`w-6 h-6 ${isAutoLock ? '' : 'opacity-65'}`} />
            <span
              className={`absolute -right-1.5 -bottom-0.5 w-3.5 h-3.5 rounded text-[9px] font-black flex items-center justify-center border border-white ${
                isLocked ? 'bg-emerald-600 text-white' : isAutoLock ? 'bg-amber-500 text-slate-950' : 'bg-red-600 text-white'
              }`}
            >
              {isLocked ? '○' : isAutoLock ? '◎' : '×'}
            </span>
          </div>
          <span className="text-[10px] sm:text-[11px] font-extrabold text-slate-950 leading-none whitespace-nowrap">
            {telemetry.isSearching
              ? '探索中止'
              : justCaughtPrism
              ? 'ロック!'
              : isAutoLock
              ? '追尾ON'
              : '追尾OFF'}
          </span>
        </button>

        {/* 4. リモコン */}
        <button
          type="button"
          onClick={() => openModal('remote')}
          className="min-h-[52px] rounded-lg flex flex-col items-center justify-center gap-0.5 hover:bg-amber-100/70 active:bg-amber-200/70 transition-colors"
        >
          <HwIconRemoteDial className="w-6 h-6" />
          <span className="text-[10px] sm:text-[11px] font-extrabold text-slate-950 leading-none whitespace-nowrap">
            リモコン
          </span>
        </button>

        {/* 5. 測距モード */}
        <button
          type="button"
          onPointerDown={handleEdmDockPointerDown}
          onPointerMove={handleEdmDockPointerMove}
          onPointerUp={clearEdmDockLongPress}
          onPointerCancel={clearEdmDockLongPress}
          onPointerLeave={clearEdmDockLongPress}
          onContextMenu={(e) => e.preventDefault()}
          onClick={() => {
            if (edmDockSuppressClickRef.current) {
              edmDockSuppressClickRef.current = false;
              return;
            }
            onUiClick?.();
            if (modal === 'edm') {
              setModal(null);
              return;
            }
            cycleEdmMode(() => openModal('edm'));
          }}
          aria-label="測距モード切替（タップでプリズムモード切替・長押しでノンプリDR含む一覧）"
          title="タップ: プリズムモード切替 · 長押し: 一覧（ノンプリDR含む）"
          aria-expanded={modal === 'edm'}
          className={`min-h-[52px] rounded-lg flex flex-col items-center justify-center gap-0.5 transition-colors select-none touch-manipulation ${
            modal === 'edm'
              ? 'bg-amber-200/90'
              : telemetry.edmMode === 'DR'
              ? 'bg-red-50/70 hover:bg-red-100/70'
              : 'hover:bg-amber-100/70 active:bg-amber-200/70'
          }`}
        >
          <div className="relative">
            <HwIconEdmMode className="w-6 h-6" isNonPrism={telemetry.edmMode === 'DR'} />
            <span
              className={`absolute -right-2 -bottom-0.5 px-1 rounded text-[8.5px] font-mono font-black leading-tight border border-white ${
                telemetry.edmMode === 'DR'
                  ? 'bg-red-600 text-white'
                  : telemetry.edmMode === 'TRK'
                  ? 'bg-sky-600 text-white'
                  : telemetry.edmMode === 'FSTD'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-emerald-600 text-white'
              }`}
            >
              {telemetry.edmMode}
            </span>
          </div>
          <span className="text-[10px] sm:text-[11px] font-extrabold text-slate-950 leading-none whitespace-nowrap">
            測距モード
          </span>
        </button>

        {/* 6. Battery % */}
        <div className="min-h-[50px] flex flex-col items-center justify-center gap-1 text-slate-950">
          <BatteryCharging
            className={`w-5 h-5 ${
              !isConnected
                ? 'text-slate-400'
                : telemetry.batteryPct <= 5
                ? 'text-red-700 animate-pulse'
                : telemetry.batteryPct <= 15
                ? 'text-red-700'
                : telemetry.batteryPct <= 30
                ? 'text-amber-600'
                : 'text-emerald-700'
            }`}
          />
          <span
            className={`font-mono font-extrabold leading-none tabular-nums whitespace-nowrap ${
              !isConnected
                ? 'text-[10px] text-slate-500'
                : telemetry.batteryPct <= 5
                ? 'text-[11px] text-red-700 animate-pulse'
                : telemetry.batteryPct <= 15
                ? 'text-[11px] text-red-700'
                : telemetry.batteryPct <= 30
                ? 'text-[11px] text-amber-700'
                : 'text-[11px] text-slate-950'
            }`}
          >
            {isConnected ? `${telemetry.batteryPct}%` : '未接続'}
          </span>
        </div>
        </div>
      </div>

      {/* Modal 1: Trimble Yellow Servo Remote Control (リモコン) */}
      {modal === 'remote' && (
        <div
          className="fixed inset-0 h-[100dvh] z-50 bg-[#F6F5F0] text-slate-950 flex flex-col overflow-hidden"
          role="dialog"
          aria-label="リモコン"
        >
          {/* Remote Header */}
          <div
            className={`bg-white text-slate-950 border-b-2 border-[#EAB308] flex items-center justify-between shrink-0 ${
              isTabletRemote ? 'px-5 py-2 gap-2' : 'px-2 py-1 gap-1'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                onUiClick?.();
                endWedgeHold();
                setRemoteSubSheet(null);
                if (compassOpen) {
                  setCompassOpen(false);
                } else {
                  setModal(null);
                }
              }}
              className={`rounded-md bg-slate-100 hover:bg-slate-200 border border-slate-300 font-extrabold text-slate-950 flex items-center shrink-0 ${
                isTabletRemote ? 'h-9 px-3.5 text-sm gap-1.5 rounded-lg' : 'h-7 px-2 text-[11px] gap-0.5'
              }`}
            >
              {compassOpen ? (
                <>
                  <ArrowLeft className={isTabletRemote ? 'w-4 h-4 shrink-0' : 'w-3 h-3 shrink-0'} />
                  <span>戻る</span>
                </>
              ) : (
                <span>閉じる</span>
              )}
            </button>
            <span
              className={`font-extrabold text-slate-950 tracking-tight truncate ${
                isTabletRemote ? 'text-base' : 'text-xs'
              }`}
            >
              {compassOpen ? 'コンパス旋回' : 'サーボリモコン'}
            </span>
            <div className={`flex items-center shrink-0 ${isTabletRemote ? 'gap-2' : 'gap-1'}`}>
              {compassOpen ? (
                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    setCompassOpen(false);
                  }}
                  aria-label="リモコンに戻る"
                  className={`border font-extrabold flex items-center transition-colors bg-sky-600 border-sky-700 text-white ${
                    isTabletRemote
                      ? 'h-9 px-3.5 rounded-lg text-sm gap-1.5'
                      : 'h-7 px-2 rounded-md text-[10.5px] gap-1'
                  }`}
                >
                  <Compass className={isTabletRemote ? 'w-4 h-4 shrink-0' : 'w-3 h-3 shrink-0'} />
                  <span className="whitespace-nowrap">リモコン</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={compassSlewing || telemetry.isSlewing}
                  onPointerDown={() => {
                    compassBtnLongPressFiredRef.current = false;
                    if (compassBtnLongPressTimerRef.current !== null) {
                      window.clearTimeout(compassBtnLongPressTimerRef.current);
                    }
                    compassBtnLongPressTimerRef.current = window.setTimeout(() => {
                      compassBtnLongPressTimerRef.current = null;
                      compassBtnLongPressFiredRef.current = true;
                      onUiClick?.();
                      endWedgeHold();
                      setRemoteSubSheet(null);
                      setCompassOpen(true);
                    }, 550);
                  }}
                  onPointerUp={() => {
                    if (compassBtnLongPressTimerRef.current !== null) {
                      window.clearTimeout(compassBtnLongPressTimerRef.current);
                      compassBtnLongPressTimerRef.current = null;
                    }
                  }}
                  onPointerCancel={() => {
                    if (compassBtnLongPressTimerRef.current !== null) {
                      window.clearTimeout(compassBtnLongPressTimerRef.current);
                      compassBtnLongPressTimerRef.current = null;
                    }
                  }}
                  onPointerLeave={() => {
                    if (compassBtnLongPressTimerRef.current !== null) {
                      window.clearTimeout(compassBtnLongPressTimerRef.current);
                      compassBtnLongPressTimerRef.current = null;
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    if (compassBtnLongPressTimerRef.current !== null) {
                      window.clearTimeout(compassBtnLongPressTimerRef.current);
                      compassBtnLongPressTimerRef.current = null;
                    }
                  }}
                  onClick={() => {
                    if (compassBtnLongPressFiredRef.current) {
                      compassBtnLongPressFiredRef.current = false;
                      return;
                    }
                    void handleExecuteCompassSlew({searchAfter: false});
                  }}
                  aria-label="スマホへ旋回（長押しで方位補正設定）"
                  title="タップでスマホ方向へ旋回 / 長押しで補正設定"
                  className={`border font-extrabold flex items-center transition-colors disabled:opacity-60 select-none touch-manipulation ${
                    isTabletRemote
                      ? 'h-9 px-3.5 rounded-lg text-sm gap-1.5'
                      : 'h-7 px-2 rounded-md text-[10.5px] gap-1'
                  } ${
                    compassSlewing
                      ? 'bg-sky-600 border-sky-700 text-white'
                      : compassHeadingDeg !== null
                      ? 'bg-sky-50 hover:bg-sky-100 active:bg-sky-200 border-sky-400 text-sky-950'
                      : 'bg-slate-50 hover:bg-sky-50 border-slate-300 text-slate-700'
                  }`}
                >
                  <Compass
                    className={`${isTabletRemote ? 'w-4 h-4' : 'w-3 h-3'} shrink-0 ${
                      compassSlewing ? 'animate-spin' : ''
                    }`}
                  />
                  <span className="whitespace-nowrap">
                    {compassSlewing ? '旋回中...' : 'スマホへ旋回'}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onUiClick?.();
                  onChangeFace();
                }}
                className={`bg-[#FEF08A] hover:bg-[#FDE047] border border-[#B45309] font-mono font-extrabold text-slate-950 flex items-center ${
                  isTabletRemote
                    ? 'h-9 px-3.5 rounded-lg text-sm gap-1.5'
                    : 'h-7 px-1.5 rounded-md text-[11px] gap-0.5'
                }`}
              >
                <RefreshCw className={isTabletRemote ? 'w-4 h-4' : 'w-3 h-3'} />
                <span>F{telemetry.face}</span>
              </button>
            </div>
          </div>

          {/* Top Pinned Angle + Distance + Measurement Record Status Box (always visible above slew dial) */}
          {!compassOpen && (
            <div
              className={`bg-[#F6F5F0] shrink-0 ${
                isTabletLandscape
                  ? 'px-6 pt-2.5 pb-1'
                  : isTabletPortrait
                  ? 'px-5 pt-3 pb-1.5'
                  : 'px-2.5 pt-1.5 pb-0.5'
              }`}
            >
              <div
                className={`w-full mx-auto rounded-xl border-2 border-slate-500 bg-white overflow-hidden font-mono tabular-nums shadow-sm ${
                  isTabletLandscape ? 'max-w-6xl' : isTabletPortrait ? 'max-w-3xl' : 'max-w-sm'
                }`}
              >
                <div
                  className={
                    isTabletLandscape
                      ? 'grid grid-cols-4 divide-x divide-slate-300 border-b-2 border-slate-300'
                      : ''
                  }
                >
                  <div
                    className={
                      isTabletLandscape
                        ? 'contents'
                        : 'grid grid-cols-2 border-b border-slate-300 divide-x divide-slate-300'
                    }
                  >
                    <div
                      className={`flex items-center justify-between gap-1 bg-white ${
                        isTabletPortrait
                          ? 'px-5 py-2.5'
                          : isTabletLandscape
                          ? 'px-4 py-2'
                          : 'px-2 py-0.5'
                      }`}
                    >
                      <span
                        className={`font-sans font-extrabold text-slate-700 ${
                          isTabletRemote ? 'text-sm' : 'text-[11px]'
                        }`}
                      >
                        HA
                      </span>
                      <span
                        className={`font-black text-slate-950 tracking-tight ${
                          isTabletPortrait
                            ? 'text-2xl'
                            : isTabletLandscape
                            ? 'text-lg lg:text-2xl'
                            : 'text-[14px] sm:text-base'
                        }`}
                      >
                        {formatDMS(normalizeRad(telemetry.haRad))}
                      </span>
                    </div>
                    <div
                      className={`flex items-center justify-between gap-1 bg-white ${
                        isTabletPortrait
                          ? 'px-5 py-2.5'
                          : isTabletLandscape
                          ? 'px-4 py-2'
                          : 'px-2 py-0.5'
                      }`}
                    >
                      <span
                        className={`font-sans font-extrabold text-slate-700 ${
                          isTabletRemote ? 'text-sm' : 'text-[11px]'
                        }`}
                      >
                        VA
                      </span>
                      <span
                        className={`font-black text-slate-950 tracking-tight ${
                          isTabletPortrait
                            ? 'text-2xl'
                            : isTabletLandscape
                            ? 'text-lg lg:text-2xl'
                            : 'text-[14px] sm:text-base'
                        }`}
                      >
                        {formatDMS(normalizeRad(telemetry.vaRad))}
                      </span>
                    </div>
                  </div>
                  <div
                    className={
                      isTabletLandscape
                        ? 'contents'
                        : 'grid grid-cols-2 border-b-2 border-slate-300 divide-x divide-slate-300 bg-sky-50/50'
                    }
                  >
                    <div
                      className={`flex items-center justify-between gap-1 bg-sky-50/50 ${
                        isTabletPortrait
                          ? 'px-5 py-2.5'
                          : isTabletLandscape
                          ? 'px-4 py-2'
                          : 'px-2 py-0.5'
                      }`}
                    >
                      <span
                        className={`font-sans font-extrabold text-sky-900 ${
                          isTabletRemote ? 'text-sm' : 'text-[11px]'
                        }`}
                      >
                        SD
                      </span>
                      <span
                        className={`font-black text-sky-950 tracking-tight ${
                          isTabletPortrait
                            ? 'text-2xl'
                            : isTabletLandscape
                            ? 'text-lg lg:text-2xl'
                            : 'text-[14.5px] sm:text-[17px]'
                        }`}
                      >
                        {telemetry.sd > 0 ? `${fmtDist(telemetry.sd)}m` : '---'}
                      </span>
                    </div>
                    <div
                      className={`flex items-center justify-between gap-1 bg-sky-50/50 ${
                        isTabletPortrait
                          ? 'px-5 py-2.5'
                          : isTabletLandscape
                          ? 'px-4 py-2'
                          : 'px-2 py-0.5'
                      }`}
                    >
                      <span
                        className={`font-sans font-extrabold text-sky-900 ${
                          isTabletRemote ? 'text-sm' : 'text-[11px]'
                        }`}
                      >
                        HD
                      </span>
                      <span
                        className={`font-black text-sky-950 tracking-tight ${
                          isTabletPortrait
                            ? 'text-2xl'
                            : isTabletLandscape
                            ? 'text-lg lg:text-2xl'
                            : 'text-[14.5px] sm:text-[17px]'
                        }`}
                      >
                        {telemetry.hd > 0 ? `${fmtDist(telemetry.hd)}m` : '---'}
                      </span>
                    </div>
                  </div>
                </div>
                <div
                  className={`px-2 flex items-center justify-between gap-1.5 text-center font-sans font-extrabold leading-tight transition-colors overflow-hidden ${
                    isTabletRemote
                      ? 'min-h-[36px] py-1 text-sm'
                      : 'min-h-[22px] py-0.5 text-[11px]'
                  } ${
                    (telemetry.lastWarning && !TrimbleS5Driver.isFtNoResponseOrTimeout(telemetry.lastWarning)) ||
                    (telemetry.lastMeasureError && !TrimbleS5Driver.isFtNoResponseOrTimeout(telemetry.lastMeasureError))
                      ? 'bg-red-100 text-red-900'
                      : telemetry.isMeasuring
                      ? 'bg-amber-100 text-amber-950'
                      : justCaughtPrism
                      ? 'bg-emerald-600 text-white'
                      : remoteObserveMsg
                      ? 'bg-emerald-100 text-emerald-950'
                      : isLocked
                      ? 'bg-emerald-50 text-emerald-950'
                      : 'bg-slate-100 text-slate-900'
                  }`}
                >
                  <div className="flex-1 min-w-0 flex items-center justify-center gap-1.5">
                    {isLocked && !telemetry.isSearching && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-black shrink-0 leading-none">
                        キャッチ中
                      </span>
                    )}
                    {telemetry.isMeasuring ? (
                      <span className="text-amber-950 truncate">測距中...（右下の「中止」で中断可）</span>
                    ) : telemetry.lastWarning && !TrimbleS5Driver.isFtNoResponseOrTimeout(telemetry.lastWarning) ? (
                      <span className="text-red-900 truncate">{telemetry.lastWarning}</span>
                    ) : telemetry.lastMeasureError && !TrimbleS5Driver.isFtNoResponseOrTimeout(telemetry.lastMeasureError) ? (
                      <span className="text-red-900 truncate">{telemetry.lastMeasureError}</span>
                    ) : remoteObserveMsg ? (
                      <span className={`truncate ${justCaughtPrism ? 'text-white' : 'text-emerald-950'}`}>
                        {remoteObserveMsg}
                      </span>
                    ) : telemetry.isSearching ? (
                      <span className="text-red-900 truncate">プリズム探索中...（中央タップで中止）</span>
                    ) : justCaughtPrism ? (
                      <span className="truncate">★ プリズムをキャッチしました！</span>
                    ) : isLocked ? (
                      <span className="text-emerald-950 truncate">自動追尾ロック中</span>
                    ) : (
                      <span className="text-amber-900 truncate">
                        {telemetry.trackingMode === 'MANUAL' ? '手動視準モード' : 'プリズム未ロック'}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Center Machined Encoder D-Pad / Compass Slew View */}
          <div
            className={
              compassOpen
                ? `flex-1 min-h-0 flex flex-col items-center justify-start overflow-y-auto overscroll-contain select-none ${
                    isTabletRemote ? 'px-6 py-4 gap-3' : 'px-2.5 py-1 gap-1'
                  }`
                : isTabletLandscape
                ? 'flex-1 min-h-0 w-full max-w-6xl mx-auto px-6 py-3 grid grid-cols-[minmax(300px,1fr)_minmax(280px,46%)] grid-rows-[auto_auto] content-center gap-x-6 gap-y-3 overflow-y-auto overscroll-contain select-none'
                : isTabletPortrait
                ? 'flex-1 min-h-0 w-full max-w-3xl mx-auto px-5 py-2.5 flex flex-col items-stretch justify-between gap-3 overflow-y-auto overscroll-contain select-none'
                : 'flex-1 min-h-0 w-full flex flex-col items-center justify-between px-0.5 py-0 gap-0.5 overflow-hidden select-none'
            }
          >
            {/* Top Controls Group (left-upper column in tablet landscape) */}
            <div
              className={
                compassOpen
                  ? `w-full flex flex-col shrink-0 ${isTabletRemote ? 'max-w-xl gap-2.5' : 'max-w-sm gap-1'}`
                  : isTabletLandscape
                  ? 'w-full flex flex-col gap-3 col-start-1 row-start-1 self-end shrink-0 bg-white/80 rounded-2xl border border-amber-200/90 p-3.5 shadow-2xs'
                  : isTabletPortrait
                  ? 'w-full flex flex-col gap-2.5 shrink-0 bg-white/80 rounded-2xl border border-amber-200/90 p-3.5 shadow-2xs'
                  : 'w-full max-w-md flex flex-col gap-0.5 shrink-0 px-0.5'
              }
            >
            {/* Compact 1-row controls on phone: Point name + tilt alert + TS/Mirror + Invert */}
            {!isTabletRemote && !compassOpen ? (
              <div className="w-full flex flex-nowrap items-center gap-1 overflow-hidden text-[9.5px] font-bold shrink-0">
                {onChangeRemotePointName ? (
                  <div className="flex-1 min-w-0 flex items-center gap-0.5 bg-white border border-slate-300 rounded-md px-0.5 py-0.5 shadow-2xs">
                    {onStepRemotePointName && (
                      <button
                        type="button"
                        aria-label="前の点名"
                        onClick={() => {
                          onUiClick?.();
                          onStepRemotePointName(-1);
                        }}
                        className="w-6 h-6 rounded bg-slate-100 hover:bg-slate-200 active:bg-amber-200 border border-slate-300 flex items-center justify-center text-slate-900 shrink-0"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="観測点名・接頭語を選択"
                      onClick={() => {
                        onUiClick?.();
                        endWedgeHold();
                        setRemoteCustomPrefix(splitPointName(remotePointName ?? '').prefix);
                        setRemoteSubSheet('point');
                      }}
                      className={`flex-1 min-w-[44px] h-6 px-1 rounded border font-mono font-extrabold text-center text-[11px] tabular-nums flex items-center justify-center gap-0.5 truncate focus:outline-none focus:ring-2 focus:ring-[#CA8A04] ${
                        remotePointNameDuplicate
                          ? 'bg-amber-50 border-amber-500 text-amber-950'
                          : 'bg-slate-50 hover:bg-amber-50 border-slate-300 text-slate-950'
                      }`}
                    >
                      <span className="truncate">{remotePointName || '点名'}</span>
                    </button>
                    {remotePointNameDuplicate && (
                      <span className="font-extrabold text-amber-800 bg-amber-100 border border-amber-400 rounded text-[8.5px] px-1 py-0.5 whitespace-nowrap shrink-0 leading-none">
                        重
                      </span>
                    )}
                    {onStepRemotePointName && (
                      <button
                        type="button"
                        aria-label="次の点名"
                        onClick={() => {
                          onUiClick?.();
                          onStepRemotePointName(1);
                        }}
                        className="w-6 h-6 rounded bg-slate-100 hover:bg-slate-200 active:bg-amber-200 border border-slate-300 flex items-center justify-center text-slate-900 shrink-0"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ) : !TrimbleS5Driver.isAndroidNative() && connectionMode === 'simulator' ? (
                  <button
                    type="button"
                    onClick={() => setModal('connect')}
                    className="h-7 px-1.5 rounded bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100 whitespace-nowrap shrink-0"
                  >
                    DEMO
                  </button>
                ) : isRealConnected ? (
                  <span
                    className={`h-7 px-1.5 rounded border inline-flex items-center whitespace-nowrap min-w-0 max-w-[96px] overflow-hidden ${
                      telemetry.s5Verified
                        ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                        : 'bg-amber-50 text-amber-900 border-amber-300'
                    }`}
                  >
                    <span className="truncate">
                      {telemetry.s5Verified
                        ? `実機:${telemetry.instrumentModel || 'S5'}`
                        : 'BT接続·待機'}
                    </span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setModal('connect')}
                    className="h-7 px-1.5 rounded bg-red-50 text-red-800 border border-red-300 whitespace-nowrap shrink-0"
                  >
                    未接続
                  </button>
                )}
                {isTiltExceeded(telemetry, tiltToleranceSec, connectionMode) && (
                  <button
                    type="button"
                    onClick={() => {
                      onUiClick?.();
                      onOpenLevelModal?.();
                    }}
                    className="h-7 px-1.5 rounded bg-red-600 text-white border border-red-800 inline-flex items-center gap-0.5 whitespace-nowrap shrink-0 font-black animate-pulse text-[9px]"
                  >
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span>整準</span>
                  </button>
                )}
                <div
                  role="group"
                  aria-label="旋回の向き"
                  className="h-7 inline-flex rounded border border-amber-300 bg-white overflow-hidden font-extrabold text-[9.5px] shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => selectSlewPerspective('ts')}
                    className={`px-1.5 transition-colors whitespace-nowrap ${
                      slewPerspective === 'ts'
                        ? 'bg-[#FACC15] text-slate-950'
                        : 'bg-white text-slate-600 hover:bg-amber-50'
                    }`}
                  >
                    TS側
                  </button>
                  <button
                    type="button"
                    onClick={() => selectSlewPerspective('mirror')}
                    className={`px-1.5 border-l border-amber-200 transition-colors whitespace-nowrap ${
                      slewPerspective === 'mirror'
                        ? 'bg-[#FACC15] text-slate-950'
                        : 'bg-white text-slate-600 hover:bg-amber-50'
                    }`}
                  >
                    ミラー側
                  </button>
                </div>
                <button
                  type="button"
                  onClick={toggleInvertVa}
                  className={`h-7 px-1.5 rounded border font-bold text-[9.5px] flex items-center justify-center gap-0.5 whitespace-nowrap shrink-0 ${
                    invertVa
                      ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                      : 'bg-white border-amber-200 text-slate-700 hover:bg-amber-50'
                  }`}
                >
                  <ArrowUpDown className="w-2.5 h-2.5 shrink-0" />
                  <span>反転{invertVa ? 'ON' : 'OFF'}</span>
                </button>
              </div>
            ) : (
              <>
                {/* Live BT / S5 verification status readout */}
                <div
                  className={
                    isTabletRemote
                      ? 'w-full flex flex-wrap items-center justify-between gap-2 text-xs font-bold shrink-0'
                      : 'w-full flex flex-nowrap items-center justify-between gap-1 overflow-hidden text-[9.5px] font-bold shrink-0'
                  }
                >
                  {!TrimbleS5Driver.isAndroidNative() && connectionMode === 'simulator' ? (
                    <button
                      type="button"
                      onClick={() => setModal('connect')}
                      className={`rounded bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100 whitespace-nowrap shrink-0 ${
                        isTabletRemote ? 'h-9 px-3 rounded-lg' : 'h-6 px-1.5'
                      }`}
                    >
                      {isTabletRemote ? 'DEMO (接続)' : 'DEMO'}
                    </button>
                  ) : isRealConnected ? (
                    <span
                      className={`rounded border inline-flex items-center whitespace-nowrap min-w-0 ${
                        isTabletRemote ? 'h-9 px-3 rounded-lg shrink-0' : 'h-6 px-1.5 max-w-[92px] truncate'
                      } ${
                        telemetry.s5Verified
                          ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                          : 'bg-amber-50 text-amber-900 border-amber-300'
                      }`}
                    >
                      {telemetry.s5Verified
                        ? `実機:${telemetry.instrumentModel || 'S5'}`
                        : 'BT接続·待機'}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setModal('connect')}
                      className={`rounded bg-red-50 text-red-800 border border-red-300 whitespace-nowrap shrink-0 ${
                        isTabletRemote ? 'h-9 px-3 rounded-lg' : 'h-6 px-1.5'
                      }`}
                    >
                      {isTabletRemote ? '未接続 (接続)' : '未接続'}
                    </button>
                  )}
                  {isTiltExceeded(telemetry, tiltToleranceSec, connectionMode) && (
                    <button
                      type="button"
                      onClick={() => {
                        onUiClick?.();
                        onOpenLevelModal?.();
                      }}
                      className={`rounded bg-red-600 text-white border border-red-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0 font-black animate-pulse ${
                        isTabletRemote ? 'h-9 px-3 rounded-lg text-xs' : 'h-6 px-1.5 text-[9.5px]'
                      }`}
                    >
                      <AlertTriangle className={isTabletRemote ? 'w-4 h-4 shrink-0' : 'w-3 h-3 shrink-0'} />
                      <span>要整準</span>
                    </button>
                  )}
                  {!compassOpen && (
                    <>
                      <div
                        role="group"
                        aria-label="旋回の向き"
                        className={`inline-flex border border-amber-300 bg-white overflow-hidden font-extrabold shrink-0 ${
                          isTabletRemote ? 'h-9 rounded-lg text-xs' : 'h-6 rounded text-[9.5px]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => selectSlewPerspective('ts')}
                          className={`transition-colors whitespace-nowrap ${
                            isTabletRemote ? 'px-3.5' : 'px-1.5'
                          } ${
                            slewPerspective === 'ts'
                              ? 'bg-[#FACC15] text-slate-950'
                              : 'bg-white text-slate-600 hover:bg-amber-50'
                          }`}
                        >
                          TS側
                        </button>
                        <button
                          type="button"
                          onClick={() => selectSlewPerspective('mirror')}
                          className={`border-l border-amber-200 transition-colors whitespace-nowrap ${
                            isTabletRemote ? 'px-3.5' : 'px-1.5'
                          } ${
                            slewPerspective === 'mirror'
                              ? 'bg-[#FACC15] text-slate-950'
                              : 'bg-white text-slate-600 hover:bg-amber-50'
                          }`}
                        >
                          ミラー側
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={toggleInvertVa}
                        className={`border font-bold flex items-center justify-center whitespace-nowrap shrink-0 ${
                          isTabletRemote
                            ? 'h-9 min-w-[86px] px-3 rounded-lg text-xs gap-1.5'
                            : 'h-6 px-1.5 rounded text-[9.5px] gap-0.5'
                        } ${
                          invertVa
                            ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                            : 'bg-white border-amber-200 text-slate-700 hover:bg-amber-50'
                        }`}
                      >
                        <ArrowUpDown className={isTabletRemote ? 'w-3.5 h-3.5' : 'w-2.5 h-2.5'} />
                        <span>反転{invertVa ? 'ON' : 'OFF'}</span>
                      </button>
                    </>
                  )}
                </div>

                {/* Point Name Quick Input Row (tablet) */}
                {!compassOpen && onChangeRemotePointName && (
                  <div className="w-full flex items-center bg-white border border-slate-300 shadow-2xs shrink-0 gap-2.5 rounded-xl px-3 py-2">
                    <span className="font-extrabold text-slate-700 whitespace-nowrap shrink-0 text-sm">
                      点名
                    </span>
                    {onStepRemotePointName && (
                      <button
                        type="button"
                        aria-label="前の点名"
                        onClick={() => {
                          onUiClick?.();
                          onStepRemotePointName(-1);
                        }}
                        className="bg-slate-100 hover:bg-slate-200 active:bg-amber-200 border border-slate-300 flex items-center justify-center text-slate-900 shrink-0 w-11 h-11 rounded-lg"
                      >
                        <Minus className="w-5 h-5" />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="観測点名・接頭語を選択"
                      onClick={() => {
                        onUiClick?.();
                        endWedgeHold();
                        setRemoteCustomPrefix(splitPointName(remotePointName ?? '').prefix);
                        setRemoteSubSheet('point');
                      }}
                      className={`flex-1 min-w-0 border font-mono font-extrabold text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-[#CA8A04] h-11 px-3 rounded-lg text-lg flex items-center justify-center gap-2 ${
                        remotePointNameDuplicate
                          ? 'bg-amber-50 border-amber-500 text-amber-950'
                          : 'bg-slate-50 hover:bg-amber-50 border-slate-300 text-slate-950'
                      }`}
                    >
                      <span className="truncate">{remotePointName || 'P101'}</span>
                      <span className="text-[11px] font-sans font-bold text-slate-500 shrink-0">
                        接頭語
                      </span>
                    </button>
                    {remotePointNameDuplicate && (
                      <span className="font-extrabold text-amber-800 bg-amber-100 border border-amber-400 rounded whitespace-nowrap shrink-0 text-xs px-2 py-1">
                        重複
                      </span>
                    )}
                    {onStepRemotePointName && (
                      <button
                        type="button"
                        aria-label="次の点名"
                        onClick={() => {
                          onUiClick?.();
                          onStepRemotePointName(1);
                        }}
                        className="bg-slate-100 hover:bg-slate-200 active:bg-amber-200 border border-slate-300 flex items-center justify-center text-slate-900 shrink-0 w-11 h-11 rounded-lg"
                      >
                        <Plus className="w-5 h-5" />
                      </button>
                    )}
                  </div>
                )}
              </>
            )}

            {/* Point Code & Detail Quick Selector (phone & tablet) */}
            {!compassOpen && onChangeRemoteCode && (
              <button
                type="button"
                aria-label="点コード・詳細を選択"
                aria-expanded={remoteSubSheet === 'code'}
                onClick={() => {
                  onUiClick?.();
                  endWedgeHold();
                  const parsed = parseFeatureCode(
                    remoteCode ?? '',
                    remoteFeatureCodes ?? [],
                    remoteFeatureCodeDetails
                  );
                  setRemoteCustomDetail(parsed.detail);
                  setEditingRemoteDetails(false);
                  setRemoteNewDetailText('');
                  setRemoteSubSheet((s) => (s === 'code' ? null : 'code'));
                }}
                className={`w-full flex items-center justify-between gap-2 border shadow-2xs shrink-0 transition-colors ${
                  isTabletRemote
                    ? 'min-h-[46px] px-3.5 py-2 rounded-xl text-sm'
                    : 'h-7 px-2 rounded-lg text-[10.5px]'
                } ${
                  remoteSubSheet === 'code'
                    ? 'bg-[#FEF08A] border-[#CA8A04] text-slate-950'
                    : 'bg-white hover:bg-amber-50 border-amber-300 text-slate-900'
                }`}
              >
                <span className="font-extrabold text-[#92400E] shrink-0 whitespace-nowrap">
                  点コード
                </span>
                <span className="font-extrabold truncate flex-1 text-center text-slate-950">
                  {remoteCode?.trim() || '未設定'}
                </span>
                <span className="text-[10px] font-bold text-slate-500 shrink-0 whitespace-nowrap">
                  選択
                </span>
              </button>
            )}

            {/* Quick Instrument Controls: プリズム切替 · 自動追尾 · 測距モード */}
            <div className={`w-full grid grid-cols-3 shrink-0 ${isTabletRemote ? 'gap-2.5' : 'gap-1'}`}>
              {/* 1. プリズム切替 */}
              <button
                type="button"
                onClick={() => {
                  onUiClick?.();
                  endWedgeHold();
                  setRemoteHtDraft(htUnset ? '' : fmtHeight(ht));
                  setRemoteSubSheet((s) => (s === 'prism' ? null : 'prism'));
                }}
                aria-expanded={remoteSubSheet === 'prism'}
                className={`border flex items-center justify-center transition-colors shadow-2xs ${
                  isTabletRemote
                    ? 'min-h-[64px] px-2.5 py-2 rounded-xl gap-2'
                    : 'min-h-[34px] px-1 py-0.5 rounded-lg gap-1'
                } ${
                  selectedPrism.kind === 'nonprism'
                    ? 'bg-red-50 border-red-400 text-red-950'
                    : remoteSubSheet === 'prism'
                    ? 'bg-[#FEF08A] border-[#CA8A04] text-slate-950'
                    : 'bg-white hover:bg-amber-50 border-slate-300 text-slate-950'
                }`}
              >
                {selectedPrism.kind === 'nonprism' ? (
                  <DockIconNonPrism className={isTabletRemote ? 'w-5 h-5 shrink-0' : 'w-3 h-3 shrink-0'} />
                ) : selectedPrism.kind === 'sheet' ? (
                  <DockIconSheet className={isTabletRemote ? 'w-5 h-5 shrink-0' : 'w-3 h-3 shrink-0'} />
                ) : (
                  <DockIconPrism className={isTabletRemote ? 'w-5 h-5 shrink-0' : 'w-3 h-3 shrink-0'} />
                )}
                <div className="min-w-0 text-left leading-tight">
                  <div className={`font-extrabold truncate ${isTabletRemote ? 'text-[13px]' : 'text-[10px]'}`}>
                    {selectedTargetLabel.kindLabel}
                  </div>
                  <div
                    className={`font-mono font-bold text-slate-600 truncate tabular-nums ${
                      isTabletRemote ? 'text-[11px] mt-0.5' : 'text-[8.5px]'
                    }`}
                  >
                    {selectedTargetLabel.constLabel}·{htUnset ? '--' : `${fmtHeight(ht)}m`}
                  </div>
                </div>
              </button>

              {/* 2. 自動追尾 ON / 解除トグル */}
              <button
                type="button"
                onClick={() => {
                  onUiClick?.();
                  setRemoteSubSheet(null);
                  if (telemetry.edmMode === 'DR') {
                    onSetTrackingMode('AUTOLOCK');
                    return;
                  }
                  if (isLocked || isAutoLock) {
                    if (onReleaseTracking) {
                      void onReleaseTracking();
                    } else {
                      onSetTrackingMode('MANUAL');
                    }
                    return;
                  }
                  onSetTrackingMode('AUTOLOCK');
                  void handleSearchTowardPhone();
                }}
                className={`border flex items-center justify-center transition-colors shadow-2xs ${
                  isTabletRemote
                    ? 'min-h-[64px] px-2.5 py-2 rounded-xl gap-2'
                    : 'min-h-[34px] px-1 py-0.5 rounded-lg gap-1'
                } ${
                  isLocked
                    ? 'bg-emerald-50 border-emerald-500 text-emerald-950 hover:bg-emerald-100'
                    : isAutoLock
                    ? 'bg-[#FEF9C3] border-[#CA8A04] text-slate-950 hover:bg-[#FEF08A]'
                    : 'bg-white hover:bg-slate-50 border-slate-300 text-slate-700'
                }`}
              >
                <div className="relative shrink-0">
                  <HwIconAutoLock
                    className={`${isTabletRemote ? 'w-5 h-5' : 'w-3 h-3'} ${isAutoLock ? '' : 'opacity-60'}`}
                  />
                  <span
                    className={`absolute -right-0.5 -bottom-0.5 rounded-full border border-white ${
                      isTabletRemote ? 'w-2.5 h-2.5' : 'w-1.5 h-1.5'
                    } ${
                      isLocked
                        ? 'bg-emerald-500'
                        : isAutoLock
                        ? 'bg-amber-500'
                        : 'bg-slate-400'
                    }`}
                  />
                </div>
                <div className="min-w-0 text-left leading-tight">
                  <div className={`font-extrabold truncate ${isTabletRemote ? 'text-[13px]' : 'text-[10px]'}`}>
                    {isAutoLock ? '追尾ON' : '追尾OFF'}
                  </div>
                  <div
                    className={`font-extrabold truncate ${
                      isTabletRemote ? 'text-[11px] mt-0.5' : 'text-[8.5px]'
                    }`}
                  >
                    {isLocked ? 'ロック中·解除' : isAutoLock ? '未ロック·解除' : '手動·ONにする'}
                  </div>
                </div>
              </button>

              {/* 3. 測距モード切替 */}
              <button
                type="button"
                onPointerDown={handleEdmRemotePointerDown}
                onPointerMove={handleEdmRemotePointerMove}
                onPointerUp={clearEdmRemoteLongPress}
                onPointerCancel={clearEdmRemoteLongPress}
                onPointerLeave={clearEdmRemoteLongPress}
                onContextMenu={(e) => e.preventDefault()}
                onClick={() => {
                  if (edmRemoteSuppressClickRef.current) {
                    edmRemoteSuppressClickRef.current = false;
                    return;
                  }
                  onUiClick?.();
                  endWedgeHold();
                  if (remoteSubSheet === 'edm') {
                    setRemoteSubSheet(null);
                    return;
                  }
                  cycleEdmMode(() => setRemoteSubSheet('edm'));
                }}
                aria-label="測距モード切替（タップでプリズムモード切替・長押しでノンプリDR含む一覧）"
                title="タップ: プリズムモード切替 · 長押し: 一覧（ノンプリDR含む）"
                aria-expanded={remoteSubSheet === 'edm'}
                className={`border flex items-center justify-center transition-colors shadow-2xs select-none touch-manipulation ${
                  isTabletRemote
                    ? 'min-h-[64px] px-2.5 py-2 rounded-xl gap-2'
                    : 'min-h-[34px] px-1 py-0.5 rounded-lg gap-1'
                } ${
                  telemetry.edmMode === 'DR'
                    ? 'bg-red-50 border-red-400 text-red-950'
                    : remoteSubSheet === 'edm'
                    ? 'bg-[#FEF08A] border-[#CA8A04] text-slate-950'
                    : 'bg-white hover:bg-amber-50 border-slate-300 text-slate-950'
                }`}
              >
                <HwIconEdmMode
                  className={isTabletRemote ? 'w-5 h-5 shrink-0' : 'w-3 h-3 shrink-0'}
                  isNonPrism={telemetry.edmMode === 'DR'}
                />
                <div className="min-w-0 text-left leading-tight">
                  <div className={`font-extrabold truncate ${isTabletRemote ? 'text-[13px]' : 'text-[10px]'}`}>
                    {edmShortName}
                  </div>
                  <div
                    className={`font-mono font-black truncate ${
                      isTabletRemote ? 'text-[11px] mt-0.5' : 'text-[8.5px]'
                    }`}
                  >
                    <span
                      className={`px-1 rounded ${
                        telemetry.edmMode === 'DR'
                          ? 'bg-red-600 text-white'
                          : telemetry.edmMode === 'TRK'
                          ? 'bg-sky-600 text-white'
                          : telemetry.edmMode === 'FSTD'
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-emerald-600 text-white'
                      }`}
                    >
                      {telemetry.edmMode}
                    </span>
                  </div>
                </div>
              </button>
            </div>
            </div>

            {compassOpen ? (
              <div
                className={`w-full rounded-2xl bg-white border-2 border-[#EAB308] space-y-2.5 shadow-sm text-xs ${
                  isTabletRemote ? 'max-w-xl p-5' : 'max-w-sm p-3'
                }`}
              >
                {compassPermState === 'prompt' && (
                  <button
                    type="button"
                    onClick={handleRequestCompassPermission}
                    className="w-full min-h-[44px] rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-extrabold text-xs flex items-center justify-center gap-1.5"
                  >
                    <Compass className="w-4 h-4" />
                    <span>スマホのコンパスセンサーを許可する</span>
                  </button>
                )}

                {/* Visual Compass Dial */}
                <div className="flex items-center gap-3">
                  <div className="relative w-[132px] h-[132px] shrink-0">
                    <svg viewBox="0 0 140 140" className="w-full h-full">
                      <circle cx="70" cy="70" r="64" fill="#FFFBEB" stroke="#CA8A04" strokeWidth="2.5" />
                      <circle cx="70" cy="70" r="48" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1.2" />
                      {/* Cardinal marks */}
                      <text x="70" y="17" textAnchor="middle" fontSize="11" fontWeight="900" fill="#DC2626">
                        N
                      </text>
                      <text x="125" y="74" textAnchor="middle" fontSize="10" fontWeight="800" fill="#475569">
                        E
                      </text>
                      <text x="70" y="131" textAnchor="middle" fontSize="10" fontWeight="800" fill="#475569">
                        S
                      </text>
                      <text x="15" y="74" textAnchor="middle" fontSize="10" fontWeight="800" fill="#475569">
                        W
                      </text>

                      {/* Current TS Direction (amber dashed line + prism icon) */}
                      <g transform={`rotate(${currentWorldAzDeg} 70 70)`}>
                        <line
                          x1="70"
                          y1="70"
                          x2="70"
                          y2="24"
                          stroke="#D97706"
                          strokeWidth="2.5"
                          strokeDasharray="4 2.5"
                          strokeLinecap="round"
                        />
                        <circle cx="70" cy="24" r="4" fill="#FACC15" stroke="#92400E" strokeWidth="1.5" />
                      </g>

                      {/* Target TS Slew Azimuth (solid red/orange arrow) */}
                      <g transform={`rotate(${targetWorldAzDeg} 70 70)`}>
                        <line
                          x1="70"
                          y1="70"
                          x2="70"
                          y2="22"
                          stroke="#DC2626"
                          strokeWidth="3"
                          strokeLinecap="round"
                        />
                        <polygon points="70,14 75.5,25 64.5,25" fill="#DC2626" />
                      </g>

                      {/* Phone Heading Arrow (sky-blue needle) */}
                      <g transform={`rotate(${effectivePhoneHeadingDeg} 70 70)`}>
                        <line
                          x1="70"
                          y1="70"
                          x2="70"
                          y2="34"
                          stroke="#0284C7"
                          strokeWidth="3"
                          strokeLinecap="round"
                        />
                        <polygon points="70,27 74.5,36 65.5,36" fill="#0284C7" />
                      </g>
                      <circle cx="70" cy="70" r="5" fill="#0F172A" stroke="#FFFFFF" strokeWidth="1.5" />
                    </svg>
                  </div>

                  <div className="flex-1 min-w-0 space-y-1.5 font-mono tabular-nums text-[11px]">
                    <div className="flex items-center justify-between border-b border-amber-100 pb-1">
                      <span className="font-sans font-bold text-sky-800">スマホ方位</span>
                      <span className="text-sm font-extrabold text-sky-900">
                        {effectivePhoneHeadingDeg.toFixed(1)}°
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-b border-amber-100 pb-1">
                      <span className="font-sans font-bold text-red-700">旋回目標HA</span>
                      <span className="text-sm font-extrabold text-red-700">
                        {((targetCompassHaRad * 180) / Math.PI).toFixed(1)}°
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="font-sans font-bold text-amber-800">現在TS方位</span>
                      <span className="font-extrabold text-slate-800">
                        {currentWorldAzDeg.toFixed(1)}°
                      </span>
                    </div>
                    <div className="text-[10px] font-sans font-bold text-slate-500 flex flex-wrap gap-x-2">
                      <span className="text-sky-700">
                        {compassAimMode === 'toward_ts' ? '■スマホ(→TS)' : '■スマホ'}
                      </span>
                      <span className="text-red-600">
                        {compassAimMode === 'toward_ts' ? '▲旋回先(→ミラー)' : '▲旋回先'}
                      </span>
                      <span className="text-amber-700">●現在TS</span>
                    </div>
                  </div>
                </div>

                {/* Aiming Mode: Mirror side vs TS side */}
                <div className="space-y-1">
                  <div className="text-[10.5px] font-bold text-slate-600">スマホの向け方</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onUiClick?.();
                        saveCompassAimMode('toward_ts');
                      }}
                      className={`min-h-[38px] px-2 rounded-lg border text-[11px] font-extrabold ${
                        compassAimMode === 'toward_ts'
                          ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                          : 'bg-slate-50 border-slate-300 text-slate-700'
                      }`}
                    >
                      ミラー側 (+180°)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUiClick?.();
                        saveCompassAimMode('same_dir');
                      }}
                      className={`min-h-[38px] px-2 rounded-lg border text-[11px] font-extrabold ${
                        compassAimMode === 'same_dir'
                          ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                          : 'bg-slate-50 border-slate-300 text-slate-700'
                      }`}
                    >
                      TS側 (0°)
                    </button>
                  </div>
                </div>

                {/* Automatic Magnetic-to-Grid North Correction + Manual Residual Offset */}
                <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[10.5px]">
                    <label className="flex items-center gap-1.5 font-extrabold text-slate-800 cursor-pointer min-w-0">
                      <input
                        type="checkbox"
                        checked={autoNorthCorrEnabled}
                        onChange={(e) => {
                          onUiClick?.();
                          saveAutoNorthCorrEnabled(e.target.checked);
                        }}
                        className="w-4 h-4 accent-[#CA8A04] shrink-0"
                      />
                      <span className="truncate">偏角＋真北角 自動補正</span>
                    </label>
                    <span className="font-mono font-extrabold text-sky-800 whitespace-nowrap shrink-0">
                      {northCorr
                        ? `${activeAutoNorthDeg >= 0 ? '+' : ''}${activeAutoNorthDeg.toFixed(2)}°`
                        : '座標系未設定'}
                    </span>
                  </div>
                  {northCorr ? (
                    <div className="text-[10px] font-mono text-slate-600 bg-white/80 border border-amber-200/80 rounded px-2 py-0.5 flex flex-wrap items-center justify-between gap-x-2">
                      <span>磁気偏角 {northCorr.declinationWestDeg.toFixed(2)}°W</span>
                      <span>
                        真北角 {northCorr.convergenceDeg >= 0 ? '+' : ''}
                        {northCorr.convergenceDeg.toFixed(2)}°
                      </span>
                    </div>
                  ) : (
                    <div className="text-[10px] text-slate-500">
                      平面直角座標の系番号・器械点座標が設定されると自動で磁北→座標北を補正します
                    </div>
                  )}
                  <div className="flex items-center justify-between text-[10.5px] pt-0.5">
                    <span className="font-bold text-slate-700">
                      手動微補正 ({stationOriented ? '座標北基準' : '任意基準'})
                    </span>
                    <span className="font-mono font-extrabold text-[#92400E]">
                      {compassOffsetDeg >= 0
                        ? `+${compassOffsetDeg.toFixed(1)}°`
                        : `${compassOffsetDeg.toFixed(1)}°`}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCalibrateCompassOffset(false)}
                      className="flex-1 min-h-[34px] px-2 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-[11px] font-extrabold text-slate-900"
                    >
                      {isLocked ? 'プリズム捕捉方向で補正' : '現在TS向きで基準補正'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUiClick?.();
                        saveCompassOffset(0);
                      }}
                      aria-label="手動微補正を0にリセット"
                      className="min-h-[34px] px-2.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-[11px] font-bold text-slate-700 flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>0°</span>
                    </button>
                  </div>
                  {Math.abs(compassOffsetDeg) > 120 && (
                    <div className="text-[10.5px] font-bold text-amber-900 bg-amber-100 border border-amber-300 rounded px-2 py-1">
                      ※補正角が大きいため向きが反転している可能性があります。「0°」でリセットして確認してください
                    </div>
                  )}
                </div>

                {/* VA & Search Options */}
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <label className="flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={compassKeepVa}
                      onChange={(e) => setCompassKeepVa(e.target.checked)}
                      className="w-4 h-4 accent-[#CA8A04]"
                    />
                    <span>現在鉛直角を維持</span>
                  </label>
                  {telemetry.edmMode !== 'DR' && (
                    <label className="flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={compassSearchAfter}
                        onChange={(e) => saveCompassSearchAfter(e.target.checked)}
                        className="w-4 h-4 accent-[#CA8A04]"
                      />
                      <span>サーチ時にスマホへ旋回</span>
                    </label>
                  )}
                </div>

                {/* Manual fallback slider shown only when no live hardware compass event has arrived */}
                {compassHeadingDeg === null ? (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-2 space-y-1">
                    <div className="flex items-center justify-between text-[10.5px] font-bold text-slate-600">
                      <span>コンパス待機中 (テスト方位入力可)</span>
                      <span className="font-mono text-slate-900">{compassTestDeg}°</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={359}
                      value={compassTestDeg}
                      onChange={(e) => setCompassTestDeg(Number(e.target.value))}
                      className="w-full accent-[#CA8A04]"
                    />
                  </div>
                ) : (
                  <div className="text-[10.5px] font-bold text-emerald-700 text-center">
                    電子コンパス受信中 ({compassAbsolute ? '真北/磁北絶対角' : '相対角'})
                  </div>
                )}

                {compassStatusMsg && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-300 text-[11px] font-bold text-emerald-900 text-center">
                    {compassStatusMsg}
                  </div>
                )}

                <button
                  type="button"
                  disabled={compassSlewing || telemetry.isSlewing}
                  onClick={() =>
                    void handleExecuteCompassSlew({
                      allowTestFallback: compassHeadingDeg === null,
                      searchAfter: compassSearchAfter,
                    })
                  }
                  className="w-full min-h-[46px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] active:bg-[#CA8A04] disabled:opacity-55 border-2 border-[#CA8A04] text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-sm"
                >
                  <Compass className="w-5 h-5" />
                  <span>
                    {compassSlewing || telemetry.isSlewing
                      ? '旋回中...'
                      : compassSearchAfter && telemetry.edmMode !== 'DR'
                      ? 'スマホ方向へ旋回＋サーチ'
                      : 'TSをスマホ方向へ旋回'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    setCompassOpen(false);
                  }}
                  className="w-full min-h-[38px] rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-extrabold text-xs flex items-center justify-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>リモコンに戻る</span>
                </button>
              </div>
            ) : (
            <>
            <div
              className={
                isTabletLandscape
                  ? 'w-full h-[min(76dvh,580px)] min-h-[320px] flex items-center justify-center touch-none select-none col-start-2 row-start-1 row-span-2'
                  : isTabletPortrait
                  ? 'flex-1 min-h-[320px] w-full flex items-center justify-center touch-none select-none py-0.5'
                  : 'flex-1 min-h-0 w-full max-w-[520px] flex items-center justify-center touch-none select-none overflow-hidden py-0'
              }
              onContextMenu={(e) => e.preventDefault()}
            >
            <div
              className={`relative flex items-center justify-center w-full h-full select-none touch-none ${
                isTabletRemote ? 'max-w-[640px] max-h-[640px] shrink-0' : 'max-w-[520px] max-h-[640px] min-h-0'
              }`}
            >
              {compassStatusMsg ? (
                <div
                  role="status"
                  className={`pointer-events-none absolute top-0.5 left-1/2 -translate-x-1/2 z-20 px-2 py-0.5 rounded-full bg-sky-700 text-white border border-sky-900 shadow-md flex items-center gap-1 text-[10px] font-black overflow-hidden ${
                    isTabletRemote ? 'max-w-[58%]' : 'max-w-[48%]'
                  }`}
                >
                  <Compass className={`w-3 h-3 shrink-0 ${compassSlewing ? 'animate-spin' : ''}`} />
                  <span className="truncate">{compassStatusMsg}</span>
                </div>
              ) : justCaughtPrism ? (
                <div
                  role="status"
                  className={`pointer-events-none absolute top-0.5 left-1/2 -translate-x-1/2 z-20 px-2 py-0.5 rounded-full bg-emerald-600 text-white border border-emerald-800 shadow-md flex items-center gap-1 text-[10px] font-black overflow-hidden ${
                    isTabletRemote ? 'max-w-[58%]' : 'max-w-[48%]'
                  }`}
                >
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                  <span className="truncate">プリズム捕捉（ロック中）</span>
                </div>
              ) : null}

              <div className="w-full h-full min-w-0 min-h-0 [container-type:size] flex items-center justify-center">
              <div className="relative w-full h-full flex items-center justify-center">
                {/* Corner Arrow-Shaped Step Slew Buttons pushed to outer edges: 左上=左, 右上=上, 左下=下, 右下=右 */}
                <button
                  type="button"
                  aria-label={`左へ${fmtStepDeg(stepHaDeg)}度旋回`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => handleStepTurn('left')}
                  className={`group absolute z-10 p-0 bg-transparent border-0 touch-manipulation select-none transition-transform cursor-pointer active:scale-95 focus-visible:outline-none ${
                    isTabletRemote
                      ? 'top-0 left-0 w-[21%] h-[12%] max-w-[116px] max-h-[62px]'
                      : 'top-0 left-0 w-[22.5%] h-[12.5%] max-w-[96px] max-h-[52px]'
                  }`}
                >
                  <svg
                    viewBox="0 0 88 56"
                    className="w-full h-full drop-shadow-sm overflow-visible"
                    aria-hidden="true"
                  >
                    <path
                      d="M4 28 L34 4 L34 14 L84 14 L84 42 L34 42 L34 52 Z"
                      strokeLinejoin="round"
                      strokeWidth="3.5"
                      className="fill-[#FEF9C3] stroke-[#B45309] group-hover:fill-[#FEF08A] group-active:fill-[#F59E0B] transition-colors"
                    />
                    <text
                      x="51"
                      y="28.5"
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={fmtStepDeg(stepHaDeg).length >= 4 ? '15' : '18'}
                      fontWeight="900"
                      fill="#0F172A"
                      className="font-mono tabular-nums pointer-events-none"
                    >
                      {fmtStepDeg(stepHaDeg)}°
                    </text>
                  </svg>
                  {stepPendingCounts.left > 0 && (
                    <span className="pointer-events-none absolute -top-1 -right-1 rounded bg-slate-900 text-amber-300 font-mono text-[9px] font-black leading-none px-1 py-0.5 shadow">
                      +{stepPendingCounts.left}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  aria-label={`上へ${fmtStepDeg(stepVaDeg)}度旋回`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => handleStepTurn('up')}
                  className={`group absolute z-10 p-0 bg-transparent border-0 touch-manipulation select-none transition-transform cursor-pointer active:scale-95 focus-visible:outline-none ${
                    isTabletRemote
                      ? 'top-0 right-0 w-[13.5%] h-[17.5%] max-w-[74px] max-h-[96px]'
                      : 'top-0 right-0 w-[14%] h-[18%] max-w-[60px] max-h-[76px]'
                  }`}
                >
                  <svg
                    viewBox="0 0 64 78"
                    className="w-full h-full drop-shadow-sm overflow-visible"
                    aria-hidden="true"
                  >
                    <path
                      d="M32 4 L60 34 L53 34 L53 74 L11 74 L11 34 L4 34 Z"
                      strokeLinejoin="round"
                      strokeWidth="3.5"
                      className="fill-[#FEF9C3] stroke-[#B45309] group-hover:fill-[#FEF08A] group-active:fill-[#F59E0B] transition-colors"
                    />
                    <text
                      x="32"
                      y="49"
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={fmtStepDeg(stepVaDeg).length >= 4 ? '15' : '17.5'}
                      fontWeight="900"
                      fill="#0F172A"
                      className="font-mono tabular-nums pointer-events-none"
                    >
                      {fmtStepDeg(stepVaDeg)}°
                    </text>
                  </svg>
                  {stepPendingCounts.up > 0 && (
                    <span className="pointer-events-none absolute -top-1 -left-1 rounded bg-slate-900 text-amber-300 font-mono text-[9px] font-black leading-none px-1 py-0.5 shadow">
                      +{stepPendingCounts.up}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  aria-label={`下へ${fmtStepDeg(stepVaDeg)}度旋回`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => handleStepTurn('down')}
                  className={`group absolute z-10 p-0 bg-transparent border-0 touch-manipulation select-none transition-transform cursor-pointer active:scale-95 focus-visible:outline-none ${
                    isTabletRemote
                      ? 'bottom-0 left-0 w-[13.5%] h-[17.5%] max-w-[74px] max-h-[96px]'
                      : 'bottom-0 left-0 w-[14%] h-[18%] max-w-[60px] max-h-[76px]'
                  }`}
                >
                  <svg
                    viewBox="0 0 64 78"
                    className="w-full h-full drop-shadow-sm overflow-visible"
                    aria-hidden="true"
                  >
                    <path
                      d="M11 4 L53 4 L53 44 L60 44 L32 74 L4 44 L11 44 Z"
                      strokeLinejoin="round"
                      strokeWidth="3.5"
                      className="fill-[#FEF9C3] stroke-[#B45309] group-hover:fill-[#FEF08A] group-active:fill-[#F59E0B] transition-colors"
                    />
                    <text
                      x="32"
                      y="29"
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={fmtStepDeg(stepVaDeg).length >= 4 ? '15' : '17.5'}
                      fontWeight="900"
                      fill="#0F172A"
                      className="font-mono tabular-nums pointer-events-none"
                    >
                      {fmtStepDeg(stepVaDeg)}°
                    </text>
                  </svg>
                  {stepPendingCounts.down > 0 && (
                    <span className="pointer-events-none absolute -bottom-1 -right-1 rounded bg-slate-900 text-amber-300 font-mono text-[9px] font-black leading-none px-1 py-0.5 shadow">
                      +{stepPendingCounts.down}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  aria-label={`右へ${fmtStepDeg(stepHaDeg)}度旋回`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => handleStepTurn('right')}
                  className={`group absolute z-10 p-0 bg-transparent border-0 touch-manipulation select-none transition-transform cursor-pointer active:scale-95 focus-visible:outline-none ${
                    isTabletRemote
                      ? 'bottom-0 right-0 w-[21%] h-[12%] max-w-[116px] max-h-[62px]'
                      : 'bottom-0 right-0 w-[22.5%] h-[12.5%] max-w-[96px] max-h-[52px]'
                  }`}
                >
                  <svg
                    viewBox="0 0 88 56"
                    className="w-full h-full drop-shadow-sm overflow-visible"
                    aria-hidden="true"
                  >
                    <path
                      d="M4 14 L54 14 L54 4 L84 28 L54 52 L54 42 L4 42 Z"
                      strokeLinejoin="round"
                      strokeWidth="3.5"
                      className="fill-[#FEF9C3] stroke-[#B45309] group-hover:fill-[#FEF08A] group-active:fill-[#F59E0B] transition-colors"
                    />
                    <text
                      x="37"
                      y="28.5"
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={fmtStepDeg(stepHaDeg).length >= 4 ? '15' : '18'}
                      fontWeight="900"
                      fill="#0F172A"
                      className="font-mono tabular-nums pointer-events-none"
                    >
                      {fmtStepDeg(stepHaDeg)}°
                    </text>
                  </svg>
                  {stepPendingCounts.right > 0 && (
                    <span className="pointer-events-none absolute -bottom-1 -left-1 rounded bg-slate-900 text-amber-300 font-mono text-[9px] font-black leading-none px-1 py-0.5 shadow">
                      +{stepPendingCounts.right}
                    </span>
                  )}
                </button>
              <svg
                viewBox="0 0 300 300"
                className="drop-shadow-md touch-none select-none w-[min(99cqw,99cqh)] h-[min(99cqw,99cqh)]"
                onPointerUp={(e) => endWedgeHold(e.pointerId)}
                onPointerCancel={(e) => endWedgeHold(e.pointerId)}
                onContextMenu={(e) => e.preventDefault()}
              >
                <defs>
                  <linearGradient id="dialOuterGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={highSpeedEnabled ? '#FBBF24' : '#FDE047'} />
                    <stop offset="100%" stopColor={highSpeedEnabled ? '#F59E0B' : '#FACC15'} />
                  </linearGradient>
                  <linearGradient id="dialInnerGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#FFFFFF" />
                    <stop offset="100%" stopColor="#FEF9C3" />
                  </linearGradient>
                </defs>

                {/* Bright Trimble Yellow Outer Bezel with Compass Tick Marks */}
                <circle cx="150" cy="150" r="148" fill="#FFFFFF" stroke="#CA8A04" strokeWidth="2.4" />
                {Array.from({length: 24}).map((_, idx) => {
                  const ang = (idx * 15 * Math.PI) / 180;
                  const r1 = idx % 6 === 0 ? 144 : 145.5;
                  const r2 = 147.5;
                  return (
                    <line
                      key={idx}
                      x1={150 + Math.cos(ang) * r1}
                      y1={150 + Math.sin(ang) * r1}
                      x2={150 + Math.cos(ang) * r2}
                      y2={150 + Math.sin(ang) * r2}
                      stroke={idx % 6 === 0 ? '#78350F' : '#94A3B8'}
                      strokeWidth={idx % 6 === 0 ? '2' : '1'}
                    />
                  );
                })}

                {/* 2-Type Concentric Annular Wedges: Outer (標準 / 高速: 96..144), Inner (微動: 44..96) with 12-unit moat to Search (r=32) */}
                {(
                  [
                    {
                      dir: 'up',
                      startDeg: 225,
                      endDeg: 315,
                      outer: {ha: 0, va: -dialRates.outerVa, sHa: 0, sVa: -dialRates.outerStepVa},
                      fine: {ha: 0, va: -dialRates.fineVa, sHa: 0, sVa: -0.2},
                    },
                    {
                      dir: 'right',
                      startDeg: -45,
                      endDeg: 45,
                      outer: {ha: dialRates.outerHa, va: 0, sHa: dialRates.outerStepHa, sVa: 0},
                      fine: {ha: dialRates.fineHa, va: 0, sHa: 0.2, sVa: 0},
                    },
                    {
                      dir: 'down',
                      startDeg: 45,
                      endDeg: 135,
                      outer: {ha: 0, va: dialRates.outerVa, sHa: 0, sVa: dialRates.outerStepVa},
                      fine: {ha: 0, va: dialRates.fineVa, sHa: 0, sVa: 0.2},
                    },
                    {
                      dir: 'left',
                      startDeg: 135,
                      endDeg: 225,
                      outer: {ha: -dialRates.outerHa, va: 0, sHa: -dialRates.outerStepHa, sVa: 0},
                      fine: {ha: -dialRates.fineHa, va: 0, sHa: -0.2, sVa: 0},
                    },
                  ] as const
                ).map((sector) => {
                  const outerKey = `${sector.dir}-outer`;
                  const fineKey = `${sector.dir}-fine`;
                  const outerStage = highSpeedEnabled ? 'high' : 'standard';
                  return (
                    <g key={sector.dir}>
                      {/* Outer Ring: 標準 (高速チェック時は高速) */}
                      <path
                        d={annularWedgePath(150, 150, 96, 144, sector.startDeg, sector.endDeg)}
                        fill={activeWedgeKey === outerKey ? '#F59E0B' : 'url(#dialOuterGrad)'}
                        stroke={highSpeedEnabled ? '#78350F' : '#92400E'}
                        strokeWidth={highSpeedEnabled ? '2.6' : '2.1'}
                        className="cursor-pointer hover:opacity-95 touch-none select-none"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          try {
                            e.currentTarget.setPointerCapture?.(e.pointerId);
                          } catch {
                            // ignore on WebViews that reject SVGElement pointer capture
                          }
                          startWedgeHold(
                            outerKey,
                            outerStage,
                            sector.outer.ha,
                            sector.outer.va,
                            sector.outer.sHa,
                            sector.outer.sVa,
                            e.pointerId
                          );
                        }}
                        onPointerUp={(e) => endWedgeHold(e.pointerId)}
                        onPointerCancel={(e) => endWedgeHold(e.pointerId)}
                        onContextMenu={(e) => e.preventDefault()}
                      />
                      {/* Inner Ring: 微動 (expanded for easier pressing, separated from center search) */}
                      <path
                        d={annularWedgePath(150, 150, 44, 96, sector.startDeg, sector.endDeg)}
                        fill={activeWedgeKey === fineKey ? '#FEF08A' : 'url(#dialInnerGrad)'}
                        stroke="#CA8A04"
                        strokeWidth="2.1"
                        className="cursor-pointer hover:opacity-95 touch-none select-none"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          try {
                            e.currentTarget.setPointerCapture?.(e.pointerId);
                          } catch {
                            // ignore on WebViews that reject SVGElement pointer capture
                          }
                          startWedgeHold(
                            fineKey,
                            'fine',
                            sector.fine.ha,
                            sector.fine.va,
                            sector.fine.sHa,
                            sector.fine.sVa,
                            e.pointerId
                          );
                        }}
                        onPointerUp={(e) => endWedgeHold(e.pointerId)}
                        onPointerCancel={(e) => endWedgeHold(e.pointerId)}
                        onContextMenu={(e) => e.preventDefault()}
                      />
                    </g>
                  );
                })}

                {/* High-Contrast 2-Stage Chevrons: Outer(標準 2本 / 高速チェック時 3本) · Inner(微動 1本) */}
                <g
                  fill="none"
                  stroke="#0F172A"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="pointer-events-none"
                >
                  {/* Up: Outer (2 or 3), Inner (1, centered in 44..96) */}
                  {highSpeedEnabled && <polyline points="139,20 150,12 161,20" />}
                  <polyline points="139,30 150,22 161,30" />
                  <polyline points="139,40 150,32 161,40" />
                  <polyline points="139,84 150,72 161,84" strokeWidth="3.2" />

                  {/* Down: Outer (2 or 3), Inner (1) */}
                  {highSpeedEnabled && <polyline points="139,280 150,288 161,280" />}
                  <polyline points="139,270 150,278 161,270" />
                  <polyline points="139,260 150,268 161,260" />
                  <polyline points="139,216 150,228 161,216" strokeWidth="3.2" />

                  {/* Left: Outer (2 or 3), Inner (1) */}
                  {highSpeedEnabled && <polyline points="20,139 12,150 20,161" />}
                  <polyline points="30,139 22,150 30,161" />
                  <polyline points="40,139 32,150 40,161" />
                  <polyline points="84,139 72,150 84,161" strokeWidth="3.2" />

                  {/* Right: Outer (2 or 3), Inner (1) */}
                  {highSpeedEnabled && <polyline points="280,139 288,150 280,161" />}
                  <polyline points="270,139 278,150 270,161" />
                  <polyline points="260,139 268,150 260,161" />
                  <polyline points="216,139 228,150 216,161" strokeWidth="3.2" />
                </g>

                {/* Center Circle: サーチ / 探索中(タップで中止) / プリズムキャッチ状態 (with 12-unit gap from 微動) */}
                <circle
                  cx="150"
                  cy="150"
                  r="32"
                  fill={
                    telemetry.isSearching || compassSlewing
                      ? '#DC2626'
                      : justCaughtPrism
                      ? '#10B981'
                      : isLocked
                      ? '#ECFDF5'
                      : '#FFFFFF'
                  }
                  stroke={
                    telemetry.isSearching || compassSlewing
                      ? '#7F1D1D'
                      : isLocked
                      ? '#059669'
                      : '#B45309'
                  }
                  strokeWidth={
                    justCaughtPrism || telemetry.isSearching || compassSlewing ? '3.6' : '2.8'
                  }
                  className="cursor-pointer hover:opacity-95 active:opacity-85"
                  onClick={() => {
                    onUiClick?.();
                    if (telemetry.isSearching || compassSlewing) {
                      handleCancelSearchWithCompass();
                    } else if (!isLocked) {
                      void handleSearchTowardPhone();
                    }
                  }}
                />
                <circle
                  cx="150"
                  cy="150"
                  r="27"
                  fill="none"
                  stroke={
                    telemetry.isSearching || compassSlewing || justCaughtPrism
                      ? '#FFFFFF'
                      : isLocked
                      ? '#10B981'
                      : '#CA8A04'
                  }
                  strokeOpacity={
                    telemetry.isSearching || compassSlewing || justCaughtPrism ? '0.8' : '0.45'
                  }
                  strokeWidth={
                    telemetry.isSearching || compassSlewing || justCaughtPrism ? '1.8' : '1.1'
                  }
                  className="pointer-events-none"
                />
                {telemetry.isSearching || compassSlewing ? (
                  <>
                    <text
                      x="150"
                      y="147"
                      textAnchor="middle"
                      fontSize="12"
                      fontWeight="900"
                      fill="#FFFFFF"
                      className="pointer-events-none"
                    >
                      中止
                    </text>
                    <text
                      x="150"
                      y="160"
                      textAnchor="middle"
                      fontSize="8.5"
                      fontWeight="800"
                      fill="#FEE2E2"
                      className="pointer-events-none"
                    >
                      {telemetry.isSearching ? '探索中...' : '旋回中...'}
                    </text>
                  </>
                ) : isLocked ? (
                  <>
                    <text
                      x="150"
                      y="147"
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight="900"
                      fill={justCaughtPrism ? '#FFFFFF' : '#065F46'}
                      className="pointer-events-none"
                    >
                      {justCaughtPrism ? 'キャッチ!' : 'キャッチ中'}
                    </text>
                    <text
                      x="150"
                      y="160"
                      textAnchor="middle"
                      fontSize="8"
                      fontWeight="800"
                      fill={justCaughtPrism ? '#D1FAE5' : '#047857'}
                      className="pointer-events-none"
                    >
                      ロック維持
                    </text>
                  </>
                ) : (
                  <text
                    x="150"
                    y="154.5"
                    textAnchor="middle"
                    fontSize="13.5"
                    fontWeight="900"
                    fill="#0F172A"
                    className="pointer-events-none"
                  >
                    サーチ
                  </text>
                )}
              </svg>
              </div>
              </div>
            </div>
            </div>

            {/* Speed & Quick Step Controls Group (left-lower column in tablet landscape) */}
            <div
              className={
                isTabletLandscape
                  ? 'w-full flex flex-col gap-2.5 col-start-1 row-start-2 self-start shrink-0 bg-white/80 rounded-2xl border border-amber-200/90 p-3.5 shadow-2xs'
                  : isTabletPortrait
                  ? 'w-full flex flex-col gap-2.5 shrink-0'
                  : 'w-full max-w-sm flex flex-col gap-1 shrink-0'
              }
            >
            {/* Combined 高速モード Toggle + Active Jog Indicator + Stop/Cancel Button */}
            <div className={`w-full flex items-center shrink-0 ${isTabletRemote ? 'gap-2.5' : 'gap-1 pt-0.5'}`}>
              {activeJogStage ? (
                <span
                  className={`flex-1 min-w-0 border font-extrabold inline-flex items-center justify-center truncate ${
                    isTabletRemote ? 'h-12 px-3 rounded-xl text-sm' : 'h-7 px-2 rounded-lg text-[10.5px]'
                  } ${
                    activeJogStage === 'high'
                      ? 'bg-orange-500 border-orange-700 text-white'
                      : 'bg-[#FACC15] border-[#B45309] text-slate-950'
                  }`}
                >
                  {activeJogStage === 'high'
                    ? `高速旋回中 (${fmtRate(dialRates.outerHa)}°/s)`
                    : activeJogStage === 'standard'
                    ? `標準旋回中 (${fmtRate(dialRates.outerHa)}°/s)`
                    : `微動旋回中 (${fmtRate(dialRates.fineHa)}°/s)`}
                </span>
              ) : (
                <button
                  type="button"
                  aria-pressed={highSpeedEnabled}
                  onClick={() => toggleHighSpeed(!highSpeedEnabled)}
                  className={`flex-1 min-w-0 border font-extrabold flex items-center justify-center cursor-pointer select-none transition-colors ${
                    isTabletRemote
                      ? 'h-12 px-4 rounded-xl text-sm gap-1.5'
                      : 'h-7 px-2 rounded-lg text-[10.5px] gap-1'
                  } ${
                    highSpeedEnabled
                      ? 'bg-orange-600 border-orange-800 text-white shadow-2xs'
                      : 'bg-white border-slate-300 text-slate-800 hover:bg-orange-50'
                  }`}
                >
                  <Zap
                    className={`${isTabletRemote ? 'w-4 h-4' : 'w-3 h-3'} shrink-0 ${
                      highSpeedEnabled ? 'fill-current' : ''
                    }`}
                  />
                  <span className="whitespace-nowrap">
                    高速 {highSpeedEnabled ? 'ON' : 'OFF'}
                  </span>
                  <span
                    className={`font-mono opacity-85 tabular-nums truncate ${
                      isTabletRemote ? 'text-xs' : 'text-[9.5px]'
                    }`}
                  >
                    (外:{fmtRate(dialRates.outerHa)}° 内:{fmtRate(dialRates.fineHa)}°)
                  </span>
                </button>
              )}
              {(onStopServo || ((telemetry.isSearching || compassSlewing) && onCancelSearch)) && (
                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    if (telemetry.isSearching || compassSlewing) {
                      handleCancelSearchWithCompass();
                      return;
                    }
                    searchTowardPhoneTokenRef.current += 1;
                    setCompassSlewing(false);
                    clearStepQueue();
                    endWedgeHold();
                    onStopServo?.();
                  }}
                  className={`bg-red-600 hover:bg-red-700 text-white font-extrabold shrink-0 whitespace-nowrap ${
                    isTabletRemote ? 'h-12 px-5 rounded-xl text-sm' : 'h-7 px-2.5 rounded-lg text-[10.5px]'
                  }`}
                >
                  {telemetry.isSearching || compassSlewing ? 'サーチ中止' : '旋回停止'}
                </button>
              )}
            </div>
            </div>
            </>
            )}
          </div>

          {/* Compact Bottom Remote Bar (設定 · 小型ガイド · 小型レーザー · ワイド観測/中止) */}
          <div
            className={`bg-white border-t-2 border-[#EAB308] pb-safe shrink-0 ${
              isTabletLandscape ? 'px-6 py-2' : isTabletPortrait ? 'px-5 py-2.5' : 'px-2 py-1'
            }`}
          >
            <div
              className={`w-full mx-auto flex items-center ${
                isTabletLandscape
                  ? 'max-w-6xl gap-3'
                  : isTabletPortrait
                  ? 'max-w-3xl gap-3'
                  : 'max-w-sm gap-1'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setRemoteSubSheet(null);
                  openModal('obs_cfg', true);
                }}
                className={`bg-white hover:bg-amber-50 border border-slate-300 text-slate-900 flex flex-col items-center justify-center gap-0.5 shrink-0 ${
                  isTabletRemote ? 'w-24 h-14 rounded-xl' : 'w-10 h-10 rounded-lg'
                }`}
              >
                <HwIconObsSettings className={isTabletRemote ? 'w-5 h-5' : 'w-3.5 h-3.5'} />
                <span className={`font-extrabold leading-none ${isTabletRemote ? 'text-[11px]' : 'text-[8.5px]'}`}>
                  設定
                </span>
              </button>
              {(telemetry.edmMode === 'STD' || telemetry.edmMode === 'FSTD') && (
                <button
                  type="button"
                  aria-pressed={telemetry.tracklight}
                  onClick={() => {
                    onUiClick?.();
                    onToggleTracklight();
                  }}
                  className={`flex flex-col items-center justify-center gap-0.5 border shrink-0 transition-colors ${
                    isTabletRemote ? 'w-24 h-14 rounded-xl' : 'w-12 h-10 rounded-lg'
                  } ${
                    telemetry.tracklight
                      ? 'bg-emerald-100 border-emerald-600 text-emerald-950'
                      : 'bg-slate-50 hover:bg-amber-50 border-slate-300 text-slate-700'
                  }`}
                >
                  <DockIconTracklight className={isTabletRemote ? 'w-4 h-4' : 'w-3 h-3'} />
                  <span
                    className={`font-extrabold leading-none whitespace-nowrap ${
                      isTabletRemote ? 'text-[11px]' : 'text-[8px]'
                    }`}
                  >
                    ガイド
                  </span>
                  <span
                    className={`font-mono font-black leading-none ${
                      isTabletRemote ? 'text-[10px]' : 'text-[7.5px]'
                    } ${
                      telemetry.tracklight ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    {telemetry.tracklight ? 'ON' : 'OFF'}
                  </span>
                </button>
              )}
              {telemetry.edmMode === 'DR' && (
                <button
                  type="button"
                  aria-pressed={telemetry.laserPointer}
                  onClick={() => {
                    onUiClick?.();
                    onToggleLaserPointer();
                  }}
                  className={`flex flex-col items-center justify-center gap-0.5 border shrink-0 transition-colors ${
                    isTabletRemote ? 'w-24 h-14 rounded-xl' : 'w-12 h-10 rounded-lg'
                  } ${
                    telemetry.laserPointer
                      ? 'bg-red-100 border-red-600 text-red-950'
                      : 'bg-slate-50 hover:bg-amber-50 border-slate-300 text-slate-700'
                  }`}
                >
                  <DockIconLaser className={isTabletRemote ? 'w-4 h-4' : 'w-3 h-3'} />
                  <span
                    className={`font-extrabold leading-none whitespace-nowrap ${
                      isTabletRemote ? 'text-[11px]' : 'text-[8px]'
                    }`}
                  >
                    レーザー
                  </span>
                  <span
                    className={`font-mono font-black leading-none ${
                      isTabletRemote ? 'text-[10px]' : 'text-[7.5px]'
                    } ${
                      telemetry.laserPointer ? 'text-red-700' : 'text-slate-500'
                    }`}
                  >
                    {telemetry.laserPointer ? 'ON' : 'OFF'}
                  </span>
                </button>
              )}
              {telemetry.isMeasuring ? (
                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    onCancelMeasure?.();
                  }}
                  className={`flex-1 bg-red-600 hover:bg-red-700 active:bg-red-800 border border-red-800 text-white flex items-center justify-center shadow-xs ${
                    isTabletRemote ? 'h-14 rounded-xl gap-2' : 'h-10 rounded-lg gap-1'
                  }`}
                >
                  <X className={isTabletRemote ? 'w-5 h-5' : 'w-4 h-4'} />
                  <span className={`font-extrabold ${isTabletRemote ? 'text-base' : 'text-xs'}`}>中止</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!onObserveInRemote}
                  onClick={handleRemoteObservePress}
                  className={`flex-1 bg-[#FACC15] hover:bg-[#EAB308] active:bg-[#CA8A04] disabled:opacity-50 border-2 border-[#CA8A04] text-slate-950 flex items-center justify-center shadow-xs ${
                    isTabletRemote ? 'h-14 rounded-xl gap-2' : 'h-10 rounded-lg gap-1'
                  }`}
                >
                  <Target className={isTabletRemote ? 'w-5 h-5' : 'w-4 h-4'} />
                  <span className={`font-extrabold ${isTabletRemote ? 'text-base' : 'text-xs'}`}>
                    {remoteObserveLabel || '観測'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Inline Remote Sub-Sheet: プリズム / 測距モード クイック切替 */}
          {remoteSubSheet && (
            <div
              className={`absolute inset-0 z-30 bg-slate-900/40 flex items-end justify-center p-2 ${
                isTabletRemote ? 'pb-[80px]' : 'pb-[56px]'
              }`}
              onClick={() => setRemoteSubSheet(null)}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md md:max-w-xl rounded-2xl bg-white text-slate-950 border-2 border-[#EAB308] shadow-2xl overflow-hidden"
              >
                {remoteSubSheet === 'prism' ? (
                  <>
                    <div className="bg-[#FEF9C3] border-b border-amber-300 px-3.5 py-2 flex items-center justify-between">
                      <span className="text-xs font-extrabold text-slate-950">
                        プリズム・ターゲット切替
                      </span>
                      <button
                        type="button"
                        onClick={() => setRemoteSubSheet(null)}
                        aria-label="閉じる"
                        className="p-1 rounded hover:bg-amber-200 text-slate-800"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="p-2.5 space-y-2.5 text-xs max-h-[60dvh] overflow-y-auto">
                      <div className="grid grid-cols-2 gap-1.5">
                        {effectivePrismPresets.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              onUiClick?.();
                              onSelectPrism(p);
                              if (p.kind === 'nonprism') {
                                setRemoteHtDraft('');
                              } else if (!htUnset) {
                                setRemoteHtDraft(ht.toFixed(3));
                              } else {
                                setRemoteHtDraft('');
                              }
                              setRemoteSubSheet(null);
                            }}
                            className={`min-h-[46px] px-2.5 py-1.5 rounded-xl text-left font-bold border-2 flex items-center gap-2 transition-colors ${
                              selectedPrism.id === p.id
                                ? p.kind === 'nonprism'
                                  ? 'bg-red-600 border-red-700 text-white'
                                  : 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                                : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-amber-50'
                            }`}
                          >
                            {p.kind === 'nonprism' ? (
                              <DockIconNonPrism className="w-5 h-5 shrink-0" />
                            ) : p.kind === 'sheet' ? (
                              <DockIconSheet className="w-5 h-5 shrink-0" />
                            ) : (
                              <DockIconPrism className="w-5 h-5 shrink-0" />
                            )}
                            <div className="min-w-0 leading-tight">
                              <div className="text-[11px] font-extrabold truncate">{p.name}</div>
                              <div
                                className={`text-[10px] font-mono ${
                                  selectedPrism.id === p.id && p.kind === 'nonprism'
                                    ? 'text-red-100'
                                    : 'text-slate-600'
                                }`}
                              >
                                {p.constantMm > 0 ? `+${p.constantMm}` : p.constantMm}mm / HT{' '}
                                {p.kind === 'nonprism' ? '設定なし' : `${p.defaultHt.toFixed(2)}m`}
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-1.5 pt-1.5 border-t border-slate-200">
                        <span className="text-[11px] font-extrabold text-slate-700 whitespace-nowrap">
                          目標高 HT (m)
                        </span>
                        <input
                          type="number"
                          step="0.01"
                          value={remoteHtDraft}
                          placeholder={htUnset ? '設定なし' : '1.500'}
                          onChange={(e) => setRemoteHtDraft(e.target.value)}
                          className="flex-1 min-w-0 h-9 px-2 rounded-lg border border-slate-300 font-mono font-bold text-right text-sm placeholder:text-slate-400"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            onUiClick?.();
                            onUpdateCustomPrismConst(selectedPrism.constantMm, 0, undefined, true);
                            setRemoteHtDraft('');
                            setRemoteSubSheet(null);
                          }}
                          className={`h-9 px-2.5 rounded-lg border text-xs font-extrabold whitespace-nowrap ${
                            htUnset
                              ? 'bg-slate-800 border-slate-900 text-white'
                              : 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
                          }`}
                        >
                          設定なし
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onUiClick?.();
                            const trimmed = remoteHtDraft.trim();
                            if (!trimmed) {
                              onUpdateCustomPrismConst(selectedPrism.constantMm, 0, undefined, true);
                            } else {
                              const nextHt = Math.max(0, parseFloat(trimmed) || 0);
                              onUpdateCustomPrismConst(selectedPrism.constantMm, nextHt, undefined, false);
                            }
                            setRemoteSubSheet(null);
                          }}
                          className="h-9 px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold text-xs whitespace-nowrap"
                        >
                          HT適用
                        </button>
                      </div>
                    </div>
                  </>
                ) : remoteSubSheet === 'point' ? (
                  <>
                    <div className="bg-[#FEF9C3] border-b border-amber-300 px-3.5 py-2 flex items-center justify-between">
                      <span className="text-xs font-extrabold text-slate-950">
                        点名・接頭語の選択
                      </span>
                      <button
                        type="button"
                        onClick={() => setRemoteSubSheet(null)}
                        aria-label="閉じる"
                        className="p-1 rounded hover:bg-amber-200 text-slate-800"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="p-3 space-y-3 text-xs max-h-[60dvh] overflow-y-auto">
                      <div className="flex items-center gap-1.5">
                        {onStepRemotePointName && (
                          <button
                            type="button"
                            aria-label="前の点名"
                            onClick={() => {
                              onUiClick?.();
                              onStepRemotePointName(-1);
                            }}
                            className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 flex items-center justify-center text-slate-900 shrink-0"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                        )}
                        <input
                          type="text"
                          aria-label="観測点名"
                          value={remotePointName ?? ''}
                          onChange={(e) => onChangeRemotePointName?.(e.target.value)}
                          placeholder="P101"
                          className={`flex-1 min-w-0 h-10 px-3 rounded-xl border font-mono text-base font-extrabold text-center focus:outline-none focus:ring-2 focus:ring-[#CA8A04] ${
                            remotePointNameDuplicate
                              ? 'bg-amber-50 border-amber-500 text-amber-950'
                              : 'bg-slate-50 border-slate-300 text-slate-950'
                          }`}
                        />
                        {onStepRemotePointName && (
                          <button
                            type="button"
                            aria-label="次の点名"
                            onClick={() => {
                              onUiClick?.();
                              onStepRemotePointName(1);
                            }}
                            className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 flex items-center justify-center text-slate-900 shrink-0"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                      {remotePointNameDuplicate && (
                        <div className="px-2.5 py-1 rounded-lg bg-amber-100 border border-amber-400 text-[11px] font-bold text-amber-900 text-center">
                          同じ点名がすでに存在します（重複注意）
                        </div>
                      )}
                      {(() => {
                        const basePresets =
                          remotePointPrefixPresets && remotePointPrefixPresets.length > 0
                            ? remotePointPrefixPresets
                            : DEFAULT_POINT_PREFIX_PRESETS;
                        const {prefix: curPrefix, numStr: curNumStr} = splitPointName(
                          remotePointName ?? ''
                        );
                        const choices = basePresets.includes(curPrefix)
                          ? basePresets
                          : [curPrefix, ...basePresets];
                        const applyPrefix = (pref: string) => {
                          onUiClick?.();
                          if (onSelectRemotePointPrefix) {
                            onSelectRemotePointPrefix(pref);
                          } else {
                            onChangeRemotePointName?.(`${pref}${curNumStr || '1'}`);
                          }
                          setRemoteCustomPrefix(pref);
                        };
                        return (
                          <div className="space-y-2">
                            <div className="text-[11px] font-extrabold text-slate-700">
                              点の接頭語を選択
                            </div>
                            <div className="grid grid-cols-4 sm:grid-cols-5 gap-1.5">
                              {choices.map((pref) => (
                                <button
                                  key={pref === '' ? '__EMPTY__' : pref}
                                  type="button"
                                  onClick={() => applyPrefix(pref)}
                                  className={`min-h-[38px] px-2 rounded-xl border font-mono text-xs font-extrabold transition-colors ${
                                    curPrefix === pref
                                      ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-sm'
                                      : 'bg-slate-50 hover:bg-amber-50 border-slate-300 text-slate-800'
                                  }`}
                                >
                                  {pref === '' ? '(無)' : pref}
                                </button>
                              ))}
                            </div>
                            <div className="flex items-center gap-1.5 pt-1 border-t border-slate-200">
                              <input
                                type="text"
                                value={remoteCustomPrefix}
                                onChange={(e) => setRemoteCustomPrefix(e.target.value)}
                                placeholder="任意接頭語 (例: K, ST-)"
                                className="flex-1 min-w-0 h-9 px-2.5 rounded-lg border border-slate-300 bg-slate-50 font-mono text-xs font-bold"
                              />
                              <button
                                type="button"
                                onClick={() => applyPrefix(remoteCustomPrefix.trim())}
                                className="h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold shrink-0 whitespace-nowrap"
                              >
                                接頭語適用
                              </button>
                            </div>
                          </div>
                        );
                      })()}
                      <button
                        type="button"
                        onClick={() => setRemoteSubSheet(null)}
                        className="w-full min-h-[40px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-xs font-extrabold"
                      >
                        完了
                      </button>
                    </div>
                  </>
                ) : remoteSubSheet === 'code' ? (
                  <>
                    <div className="bg-[#FEF9C3] border-b border-amber-300 px-3.5 py-2 flex items-center justify-between">
                      <span className="text-xs font-extrabold text-slate-950">
                        点コード・詳細規格の選択
                      </span>
                      <button
                        type="button"
                        onClick={() => setRemoteSubSheet(null)}
                        aria-label="閉じる"
                        className="p-1 rounded hover:bg-amber-200 text-slate-800"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    {(() => {
                      const baseCodes = (
                        remoteFeatureCodes && remoteFeatureCodes.length > 0
                          ? remoteFeatureCodes
                          : ['境界', 'マンホール', '側溝', '電柱', '構造物', '道路端', '現況']
                      ).filter((c) => c && c !== '任意');
                      const parsed = parseFeatureCode(
                        remoteCode ?? '',
                        baseCodes,
                        remoteFeatureCodeDetails
                      );
                      const detailPresets = getFeatureCodeDetailPresets(
                        parsed.base,
                        remoteFeatureCodeDetails
                      );
                      const builtInDefaults = getBuiltInFeatureCodeDetailPresets(parsed.base);
                      const customMap = remoteFeatureCodeDetails ?? {};
                      const hasCustomEntry =
                        Boolean(parsed.base) &&
                        Object.prototype.hasOwnProperty.call(customMap, parsed.base);
                      const updateDetailsForBase = (items: string[]) => {
                        if (!parsed.base || !onUpdateRemoteFeatureCodeDetails) return;
                        onUpdateRemoteFeatureCodeDetails({
                          ...customMap,
                          [parsed.base]: items,
                        });
                      };
                      const commitRemoteDetailRename = (idx: number, el: HTMLInputElement) => {
                        const oldVal = detailPresets[idx];
                        const nextVal = el.value.trim();
                        if (!nextVal || nextVal === oldVal) {
                          el.value = oldVal;
                          return;
                        }
                        if (detailPresets.some((item, i) => i !== idx && item === nextVal)) {
                          el.value = oldVal;
                          return;
                        }
                        const nextItems = detailPresets.map((item, i) =>
                          i === idx ? nextVal : item
                        );
                        updateDetailsForBase(nextItems);
                        if (parsed.detail === oldVal) {
                          onChangeRemoteCode?.(composeFeatureCode(parsed.base, nextVal));
                          setRemoteCustomDetail(nextVal);
                        }
                        onUiClick?.();
                      };
                      const addRemoteDetailItem = () => {
                        const d = remoteNewDetailText.trim();
                        if (!d || detailPresets.includes(d)) return;
                        updateDetailsForBase([...detailPresets, d]);
                        setRemoteNewDetailText('');
                        onUiClick?.();
                      };
                      const moveRemoteDetail = (idx: number, delta: -1 | 1) => {
                        const target = idx + delta;
                        if (target < 0 || target >= detailPresets.length) return;
                        const nextItems = [...detailPresets];
                        const [moved] = nextItems.splice(idx, 1);
                        nextItems.splice(target, 0, moved);
                        updateDetailsForBase(nextItems);
                        onUiClick?.();
                      };
                      return (
                        <div className="p-3 space-y-3 text-xs max-h-[65dvh] overflow-y-auto">
                          <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-300 flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-[#92400E] shrink-0">
                              選択中
                            </span>
                            <span className="text-sm font-extrabold text-slate-950 truncate">
                              {remoteCode?.trim() || '未設定'}
                            </span>
                          </div>
                          <div className="space-y-1.5">
                            <div className="text-[11px] font-extrabold text-slate-700">
                              点コード
                            </div>
                            <div className="grid grid-cols-3 gap-1.5">
                              {baseCodes.map((fc) => {
                                const active = parsed.base === fc;
                                return (
                                  <button
                                    key={fc}
                                    type="button"
                                    onClick={() => {
                                      onUiClick?.();
                                      setRemoteCustomDetail('');
                                      setRemoteNewDetailText('');
                                      onChangeRemoteCode?.(fc);
                                    }}
                                    className={`min-h-[40px] px-2 rounded-xl border text-xs font-extrabold transition-colors ${
                                      active
                                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-sm'
                                        : 'bg-slate-50 hover:bg-amber-50 border-slate-300 text-slate-800'
                                    }`}
                                  >
                                    {fc}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                          {(detailPresets.length > 0 ||
                            (Boolean(parsed.base) && Boolean(onUpdateRemoteFeatureCodeDetails))) && (
                            <div className="space-y-1.5 pt-2 border-t border-slate-200">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-extrabold text-slate-700">
                                  {parsed.base} の詳細・規格
                                  <span className="ml-1 text-[10px] font-bold text-slate-500">
                                    ({detailPresets.length})
                                  </span>
                                </span>
                                <div className="flex items-center gap-1 shrink-0">
                                  {!editingRemoteDetails && parsed.detail && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onUiClick?.();
                                        setRemoteCustomDetail('');
                                        onChangeRemoteCode?.(parsed.base);
                                      }}
                                      className="px-2 py-0.5 rounded border border-slate-300 bg-white text-[10px] font-bold text-slate-600"
                                    >
                                      詳細なし
                                    </button>
                                  )}
                                  {onUpdateRemoteFeatureCodeDetails && parsed.base && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onUiClick?.();
                                        setEditingRemoteDetails((v) => !v);
                                        setRemoteNewDetailText('');
                                      }}
                                      className={`px-2 py-0.5 rounded border text-[10px] font-extrabold flex items-center gap-0.5 ${
                                        editingRemoteDetails
                                          ? 'bg-sky-600 border-sky-700 text-white'
                                          : 'bg-white hover:bg-sky-50 border-sky-300 text-sky-700'
                                      }`}
                                    >
                                      <SquarePen className="w-3 h-3" />
                                      <span>{editingRemoteDetails ? '編集完了' : '編集'}</span>
                                    </button>
                                  )}
                                </div>
                              </div>

                              {editingRemoteDetails ? (
                                <div className="space-y-1.5 rounded-xl bg-sky-50/70 border border-sky-200 p-2">
                                  {detailPresets.length === 0 ? (
                                    <div className="text-[11px] text-slate-500 font-bold text-center py-2">
                                      詳細・規格が未登録です。下から追加できます。
                                    </div>
                                  ) : (
                                    <div className="space-y-1 max-h-[32vh] overflow-y-auto">
                                      {detailPresets.map((d, idx) => (
                                        <div
                                          key={`${parsed.base}_rd_${idx}_${d}`}
                                          className="flex items-center gap-1"
                                        >
                                          <button
                                            type="button"
                                            disabled={idx === 0}
                                            onClick={() => moveRemoteDetail(idx, -1)}
                                            aria-label="上へ移動"
                                            className="h-8 w-7 rounded border border-slate-300 bg-white disabled:opacity-30 flex items-center justify-center text-slate-700 shrink-0"
                                          >
                                            <ChevronUp className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            disabled={idx === detailPresets.length - 1}
                                            onClick={() => moveRemoteDetail(idx, 1)}
                                            aria-label="下へ移動"
                                            className="h-8 w-7 rounded border border-slate-300 bg-white disabled:opacity-30 flex items-center justify-center text-slate-700 shrink-0"
                                          >
                                            <ChevronDown className="w-3.5 h-3.5" />
                                          </button>
                                          <input
                                            type="text"
                                            defaultValue={d}
                                            onBlur={(e) =>
                                              commitRemoteDetailRename(idx, e.currentTarget)
                                            }
                                            onKeyDown={(e) => {
                                              if (
                                                e.key === 'Enter' &&
                                                !e.nativeEvent.isComposing
                                              ) {
                                                (e.currentTarget as HTMLInputElement).blur();
                                              }
                                            }}
                                            aria-label={`詳細 ${d}`}
                                            className="flex-1 min-w-0 h-8 px-2 rounded border border-sky-300 bg-white text-xs font-bold text-slate-900"
                                          />
                                          <button
                                            type="button"
                                            onClick={() => {
                                              const nextItems = detailPresets.filter(
                                                (_, i) => i !== idx
                                              );
                                              updateDetailsForBase(nextItems);
                                              if (parsed.detail === d) {
                                                onChangeRemoteCode?.(parsed.base);
                                                setRemoteCustomDetail('');
                                              }
                                              onUiClick?.();
                                            }}
                                            aria-label={`${d}を削除`}
                                            className="h-8 w-8 rounded border border-red-200 bg-white text-red-600 flex items-center justify-center shrink-0"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                  <div className="flex items-center gap-1 pt-1 border-t border-sky-200">
                                    <input
                                      type="text"
                                      value={remoteNewDetailText}
                                      onChange={(e) => setRemoteNewDetailText(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                          e.preventDefault();
                                          addRemoteDetailItem();
                                        }
                                      }}
                                      placeholder="新しい詳細・規格を追加"
                                      className="flex-1 min-w-0 h-8 px-2 rounded-lg border border-sky-300 bg-white text-xs font-bold text-slate-900"
                                    />
                                    <button
                                      type="button"
                                      onClick={addRemoteDetailItem}
                                      className="h-8 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-extrabold flex items-center gap-0.5 shrink-0 whitespace-nowrap"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                      <span>追加</span>
                                    </button>
                                  </div>
                                  {builtInDefaults.length > 0 && hasCustomEntry && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (!onUpdateRemoteFeatureCodeDetails) return;
                                        const nextMap = {...customMap};
                                        delete nextMap[parsed.base];
                                        onUpdateRemoteFeatureCodeDetails(nextMap);
                                        onUiClick?.();
                                      }}
                                      className="w-full h-7 rounded-lg border border-slate-300 bg-white text-[10px] font-bold text-slate-700 flex items-center justify-center gap-1"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                      <span>「{parsed.base}」の詳細を初期値に戻す</span>
                                    </button>
                                  )}
                                </div>
                              ) : detailPresets.length > 0 ? (
                                <div className="grid grid-cols-2 gap-1.5">
                                  {detailPresets.map((d) => {
                                    const active = parsed.detail === d;
                                    return (
                                      <button
                                        key={d}
                                        type="button"
                                        onClick={() => {
                                          onUiClick?.();
                                          setRemoteCustomDetail(d);
                                          onChangeRemoteCode?.(composeFeatureCode(parsed.base, d));
                                        }}
                                        className={`min-h-[40px] px-2 rounded-xl border text-xs font-extrabold transition-colors ${
                                          active
                                            ? 'bg-sky-600 border-sky-700 text-white shadow-sm'
                                            : 'bg-white hover:bg-sky-50 border-slate-300 text-slate-900'
                                        }`}
                                      >
                                        {d}
                                      </button>
                                    );
                                  })}
                                </div>
                              ) : (
                                <div className="text-[11px] text-slate-500 font-bold">
                                  未登録（「編集」から追加できます）
                                </div>
                              )}
                            </div>
                          )}
                          {!editingRemoteDetails && (
                            <div className="flex items-center gap-1.5 pt-2 border-t border-slate-200">
                              <input
                                type="text"
                                value={remoteCustomDetail}
                                onChange={(e) => setRemoteCustomDetail(e.target.value)}
                                placeholder={
                                  parsed.base
                                    ? `任意詳細（例: ${parsed.base === '側溝' ? '350×350内側' : 'φ800'}）`
                                    : '任意の点コード'
                                }
                                className="flex-1 min-w-0 h-9 px-2.5 rounded-lg border border-slate-300 bg-slate-50 text-xs font-bold"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  onUiClick?.();
                                  const d = remoteCustomDetail.trim();
                                  onChangeRemoteCode?.(
                                    parsed.base ? composeFeatureCode(parsed.base, d) : d
                                  );
                                }}
                                className="h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold shrink-0 whitespace-nowrap"
                              >
                                適用
                              </button>
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingRemoteDetails(false);
                              setRemoteSubSheet(null);
                            }}
                            className="w-full min-h-[42px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-xs font-extrabold"
                          >
                            完了
                          </button>
                        </div>
                      );
                    })()}
                  </>
                ) : (
                  <>
                    <div className="bg-[#FEF9C3] border-b border-amber-300 px-3.5 py-2 flex items-center justify-between">
                      <span className="text-xs font-extrabold text-slate-950">
                        測距モード (EDM) 切替
                      </span>
                      <span className="text-[11px] font-mono font-extrabold text-[#92400E]">
                        現在:{' '}
                        {telemetry.edmMode === 'DR'
                          ? 'ノンプリ (DR)'
                          : telemetry.edmMode === 'FSTD'
                          ? 'プリズム高速 (FSTD)'
                          : telemetry.edmMode === 'TRK'
                          ? '連続追尾 (TRK)'
                          : 'プリズム精密 (STD)'}
                      </span>
                    </div>
                    <div className={`p-2.5 grid gap-1.5 text-xs ${isFtConnect ? 'grid-cols-3' : 'grid-cols-4'}`}>
                      {(
                        isFtConnect
                          ? ([
                              {id: 'STD', label: 'プリズム精密', sub: 'STD'},
                              {id: 'FSTD', label: 'プリズム高速', sub: 'FSTD'},
                              {id: 'DR', label: 'ノンプリ', sub: 'DR'},
                            ] as Array<{id: EdmMode; label: string; sub: string}>)
                          : ([
                              {id: 'STD', label: '精密', sub: 'STD'},
                              {id: 'FSTD', label: '高速', sub: 'FSTD'},
                              {id: 'TRK', label: '連続追尾', sub: 'TRK'},
                              {id: 'DR', label: 'ノンプリ', sub: 'DR'},
                            ] as Array<{id: EdmMode; label: string; sub: string}>)
                      ).map((item) => {
                        const active = telemetry.edmMode === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              onUiClick?.();
                              onSetEdmMode(item.id);
                              setRemoteSubSheet(null);
                            }}
                            className={`min-h-[54px] px-1.5 py-1.5 rounded-xl border-2 flex flex-col items-center justify-center gap-0.5 transition-colors ${
                              active
                                ? item.id === 'DR'
                                  ? 'bg-red-600 border-red-700 text-white'
                                  : 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                                : 'bg-slate-50 hover:bg-amber-50 border-slate-200 text-slate-800'
                            }`}
                          >
                            <span className="text-xs font-extrabold whitespace-nowrap leading-tight">
                              {item.label}
                            </span>
                            <span
                              className={`text-[10px] font-mono font-bold leading-none ${
                                active
                                  ? item.id === 'DR'
                                    ? 'text-red-100'
                                    : 'text-slate-800'
                                  : 'text-slate-500'
                              }`}
                            >
                              {item.sub}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal 2: 観測設定 (EDM / 追尾方式 / プリズム定数 / 旋回) */}
      {modal === 'obs_cfg' && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={closeObsCfg}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm md:max-w-xl rounded-t-2xl sm:rounded-xl bg-white text-slate-950 border border-slate-300 shadow-2xl overflow-hidden pb-safe max-h-[90dvh] flex flex-col"
          >
            <div className="bg-[#FEF9C3] text-slate-950 border-b-2 border-[#CA8A04] px-4 py-3 flex items-center justify-between">
              <span className="text-sm font-extrabold text-slate-950 tracking-tight">観測設定 (TS条件)</span>
              <button
                type="button"
                onClick={closeObsCfg}
                aria-label="閉じる"
                className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-slate-800 hover:bg-amber-200 hover:text-slate-950 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs overflow-y-auto">
              <div>
                <div className="text-slate-900 font-extrabold mb-1.5">測距モード (EDM)</div>
                <div className={`grid gap-1.5 ${isFtConnect ? 'grid-cols-3' : 'grid-cols-4'}`}>
                  {(isFtConnect
                    ? (['STD', 'FSTD', 'DR'] as EdmMode[])
                    : (['STD', 'FSTD', 'TRK', 'DR'] as EdmMode[])
                  ).map((m) => {
                    const isActive = telemetry.edmMode === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => onSetEdmMode(m)}
                        className={`min-h-[40px] rounded-lg font-bold border ${
                          isActive
                            ? m === 'DR'
                              ? 'bg-red-600 border-red-700 text-white'
                              : 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                            : 'bg-slate-100 border-slate-300 text-slate-700'
                        }`}
                      >
                        {m === 'DR'
                          ? 'ノンプリ'
                          : isFtConnect
                          ? m === 'FSTD'
                            ? 'プリズム高速'
                            : 'プリズム精密'
                          : m === 'STD'
                          ? '精密 STD'
                          : m === 'FSTD'
                          ? '高速 FSTD'
                          : m}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="text-slate-600 font-bold mb-1.5">視準・追尾方式</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSetTrackingMode('AUTOLOCK')}
                    className={`min-h-[40px] rounded-lg font-bold border ${
                      isAutoLock
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                        : 'bg-slate-100 border-slate-300 text-slate-700'
                    }`}
                  >
                    自動追尾 (AUTOLOCK)
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetTrackingMode('MANUAL')}
                    className={`min-h-[40px] rounded-lg font-bold border ${
                      !isAutoLock
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                        : 'bg-slate-100 border-slate-300 text-slate-700'
                    }`}
                  >
                    手動視準 (MANUAL)
                  </button>
                </div>
              </div>

              <div>
                <div className="text-slate-600 font-bold mb-1.5">ターゲット種別・プリズム定数</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {effectivePrismPresets.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        onSelectPrism(p);
                        setConstInput(String(p.constantMm));
                        if (p.kind === 'nonprism') {
                          setHtInput(fmtHeight(0));
                          setLocalHtUnset(true);
                        } else if (localHtUnset) {
                          setHtInput(fmtHeight(p.defaultHt));
                        }
                      }}
                      className={`min-h-[42px] px-2 rounded-lg text-left font-bold border flex items-center gap-1.5 ${
                        selectedPrism.id === p.id
                          ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                          : 'bg-slate-50 border-slate-300 text-slate-800 hover:bg-amber-50'
                      }`}
                    >
                      {p.kind === 'nonprism' ? (
                        <DockIconNonPrism className="w-6 h-6 shrink-0" />
                      ) : p.kind === 'sheet' ? (
                        <DockIconSheet className="w-6 h-6 shrink-0" />
                      ) : (
                        <DockIconPrism className="w-6 h-6 shrink-0" />
                      )}
                      <span className="truncate">{p.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-600 font-bold mb-1">プリズム定数 (mm)</label>
                  <input
                    type="number"
                    step="0.5"
                    value={constInput}
                    onChange={(e) => setConstInput(e.target.value)}
                    className="w-full h-10 px-2 rounded-lg bg-slate-50 border border-slate-300 font-mono text-slate-900 font-bold text-right"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-slate-600 font-bold">目標高 HT (m)</label>
                    <button
                      type="button"
                      onClick={() => setLocalHtUnset((u) => !u)}
                      className={`px-1.5 py-0.5 rounded border text-[10px] font-extrabold ${
                        localHtUnset
                          ? 'bg-slate-800 border-slate-900 text-white'
                          : 'bg-slate-100 border-slate-300 text-slate-700'
                      }`}
                    >
                      設定なし
                    </button>
                  </div>
                  {localHtUnset ? (
                    <button
                      type="button"
                      onClick={() => setLocalHtUnset(false)}
                      className="w-full h-10 px-2 rounded-lg bg-slate-100 border border-slate-300 text-[11px] font-extrabold text-slate-700 text-center"
                    >
                      設定なし (0.000m扱い)
                    </button>
                  ) : (
                    <input
                      type="number"
                      step="0.01"
                      value={htInput}
                      onChange={(e) => setHtInput(e.target.value)}
                      className="w-full h-10 px-2 rounded-lg bg-slate-50 border border-slate-300 font-mono text-slate-900 font-bold text-right"
                    />
                  )}
                </div>
              </div>

              <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-slate-800 font-extrabold">気象・大気補正 (PPM)</span>
                  <span className="font-mono font-extrabold text-[#92400E]">
                    PPM:{' '}
                    {(() => {
                      const p = calcPPM(
                        Number.isFinite(parseFloat(tempInput)) ? parseFloat(tempInput) : 20,
                        Number.isFinite(parseFloat(pressInput)) ? parseFloat(pressInput) : 1013.2
                      );
                      return p >= 0 ? `+${p.toFixed(1)}` : p.toFixed(1);
                    })()}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-slate-600 font-bold mb-1">気温 (°C)</label>
                    <input
                      type="number"
                      step="0.5"
                      value={tempInput}
                      onChange={(e) => setTempInput(e.target.value)}
                      className="w-full h-9 px-2 rounded-lg bg-white border border-slate-300 font-mono text-slate-900 font-bold text-right"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-bold mb-1">気圧 (hPa)</label>
                    <input
                      type="number"
                      step="0.5"
                      value={pressInput}
                      onChange={(e) => setPressInput(e.target.value)}
                      className="w-full h-9 px-2 rounded-lg bg-white border border-slate-300 font-mono text-slate-900 font-bold text-right"
                    />
                  </div>
                </div>
              </div>

              {onUpdateServoSpeeds && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-800 font-extrabold">リモコン旋回設定</span>
                    <button
                      type="button"
                      onClick={() => setSpeedDraft({...DEFAULT_SERVO_SLEW_SPEEDS})}
                      className="text-[10.5px] font-bold text-slate-600 hover:text-slate-900 underline"
                    >
                      初期値
                    </button>
                  </div>

                  {/* Step slew angles (Horizontal vs Vertical separated, normal & high-speed) */}
                  <div className="bg-amber-50/80 border border-amber-200 rounded-lg p-2 space-y-2">
                    <div className="text-[11px] font-extrabold text-amber-950">
                      ステップ旋回角 (°)（上下・左右ボタン）
                    </div>
                    {(
                      [
                        {title: '通常（高速OFF）', haKey: 'stepHaDeg', vaKey: 'stepVaDeg'},
                        {title: '高速ON', haKey: 'highStepHaDeg', vaKey: 'highStepVaDeg'},
                      ] as const
                    ).map((grp) => (
                      <div key={grp.title} className="space-y-1">
                        <div className="text-[10px] font-extrabold text-amber-900/90">
                          {grp.title}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          {(
                            [
                              {label: '左右 HA', key: grp.haKey},
                              {label: '上下 VA', key: grp.vaKey},
                            ] as const
                          ).map((item) => {
                            const curVal = speedDraft[item.key];
                            const isPreset = (STEP_ANGLE_PRESETS as readonly number[]).includes(curVal);
                            return (
                              <div key={item.key} className="space-y-1">
                                <label className="block text-[10.5px] font-bold text-slate-700">
                                  {item.label}
                                </label>
                                <div className="flex items-center gap-1">
                                  <select
                                    aria-label={`${grp.title} ${item.label} 旋回角プリセット`}
                                    value={isPreset ? String(curVal) : 'custom'}
                                    onChange={(e) => {
                                      if (e.target.value !== 'custom') {
                                        const next = parseFloat(e.target.value);
                                        if (Number.isFinite(next)) {
                                          setSpeedDraft((prev) => ({...prev, [item.key]: next}));
                                        }
                                      }
                                    }}
                                    className="h-8 px-1 rounded bg-white border border-amber-300 font-mono text-[10.5px] font-bold text-slate-900 shrink-0"
                                  >
                                    {STEP_ANGLE_PRESETS.map((v) => (
                                      <option key={v} value={String(v)}>
                                        {v}°
                                      </option>
                                    ))}
                                    {!isPreset && <option value="custom">任意</option>}
                                  </select>
                                  <NumericInput
                                    min={0.1}
                                    max={180}
                                    allowNegative={false}
                                    fallback={DEFAULT_SERVO_SLEW_SPEEDS[item.key]}
                                    value={curVal}
                                    aria-label={`${grp.title} ${item.label} ステップ旋回角`}
                                    onLiveChange={(next) =>
                                      setSpeedDraft((prev) => ({...prev, [item.key]: next}))
                                    }
                                    onCommit={(next) =>
                                      setSpeedDraft((prev) => ({...prev, [item.key]: next}))
                                    }
                                    className="w-full min-w-0 h-8 px-1.5 rounded bg-white border border-amber-400 font-mono text-right font-extrabold text-slate-950"
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Continuous jog speeds */}
                  <div className="space-y-1.5 pt-0.5">
                    <div className="text-[11px] font-extrabold text-slate-700">
                      旋回速度 (°/s)
                    </div>
                    <div className="grid grid-cols-[52px_1fr_1fr] gap-1.5 items-center text-[10.5px] font-bold text-slate-500">
                      <span />
                      <span className="text-center">水平 HA</span>
                      <span className="text-center">鉛直 VA</span>
                    </div>
                    {(
                      [
                        {label: '微動', haKey: 'fineHaDegS', vaKey: 'fineVaDegS', step: 0.1, maxHa: 30, maxVa: 25},
                        {label: '標準', haKey: 'standardHaDegS', vaKey: 'standardVaDegS', step: 0.5, maxHa: 90, maxVa: 60},
                        {label: '高速', haKey: 'highHaDegS', vaKey: 'highVaDegS', step: 1, maxHa: 115, maxVa: 90},
                      ] as const
                    ).map((row) => (
                      <div key={row.label} className="grid grid-cols-[52px_1fr_1fr] gap-1.5 items-center">
                        <span className="text-[11px] font-extrabold text-slate-800">{row.label}</span>
                        <NumericInput
                          min={0.1}
                          max={row.maxHa}
                          allowNegative={false}
                          fallback={DEFAULT_SERVO_SLEW_SPEEDS[row.haKey]}
                          value={speedDraft[row.haKey]}
                          onLiveChange={(next) =>
                            setSpeedDraft((prev) => ({...prev, [row.haKey]: next}))
                          }
                          onCommit={(next) =>
                            setSpeedDraft((prev) => ({...prev, [row.haKey]: next}))
                          }
                          className="w-full h-8 px-2 rounded bg-white border border-slate-300 font-mono text-right font-bold text-slate-900"
                        />
                        <NumericInput
                          min={0.1}
                          max={row.maxVa}
                          allowNegative={false}
                          fallback={DEFAULT_SERVO_SLEW_SPEEDS[row.vaKey]}
                          value={speedDraft[row.vaKey]}
                          onLiveChange={(next) =>
                            setSpeedDraft((prev) => ({...prev, [row.vaKey]: next}))
                          }
                          onCommit={(next) =>
                            setSpeedDraft((prev) => ({...prev, [row.vaKey]: next}))
                          }
                          className="w-full h-8 px-2 rounded bg-white border border-slate-300 font-mono text-right font-bold text-slate-900"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Compass slew & search-toward-phone settings */}
              <div className="bg-sky-50/80 border border-sky-200 rounded-lg p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-900 font-extrabold flex items-center gap-1.5">
                    <Compass className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                    <span>コンパス旋回・スマホ方向サーチ</span>
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-extrabold whitespace-nowrap ${
                      compassHeadingDeg !== null
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                        : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {compassHeadingDeg !== null
                      ? `受信 ${compassHeadingDeg.toFixed(1)}°`
                      : '未受信'}
                  </span>
                </div>

                {compassPermState === 'prompt' && (
                  <button
                    type="button"
                    onClick={() => void handleRequestCompassPermission()}
                    className="w-full min-h-[38px] rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-extrabold text-[11px] flex items-center justify-center gap-1.5"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    <span>スマホのコンパスセンサーを許可する</span>
                  </button>
                )}

                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-extrabold text-slate-800">
                      プリズムサーチ時にスマホ方向へ旋回
                    </div>
                    <div className="text-[10px] text-slate-600">
                      ON時はコンパス受信中なら先にスマホの方へ向けてからサーチ
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onUiClick?.();
                        saveCompassSearchAfter(true);
                      }}
                      className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-extrabold ${
                        compassSearchAfter
                          ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                          : 'bg-white border-slate-300 text-slate-600'
                      }`}
                    >
                      ON
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUiClick?.();
                        saveCompassSearchAfter(false);
                      }}
                      className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-extrabold ${
                        !compassSearchAfter
                          ? 'bg-slate-800 border-slate-900 text-white'
                          : 'bg-white border-slate-300 text-slate-600'
                      }`}
                    >
                      OFF
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="text-[10.5px] font-bold text-slate-700">スマホの向け方</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onUiClick?.();
                        saveCompassAimMode('toward_ts');
                        setCompassCfgMsg('コンパス基準を「ミラー側 (+180°)」に設定しました');
                      }}
                      className={`min-h-[36px] px-2 rounded-lg border text-[11px] font-extrabold ${
                        compassAimMode === 'toward_ts'
                          ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                          : 'bg-white border-slate-300 text-slate-700'
                      }`}
                    >
                      ミラー側 (+180°)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUiClick?.();
                        saveCompassAimMode('same_dir');
                        setCompassCfgMsg('コンパス基準を「TS側 (0°)」に設定しました');
                      }}
                      className={`min-h-[36px] px-2 rounded-lg border text-[11px] font-extrabold ${
                        compassAimMode === 'same_dir'
                          ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                          : 'bg-white border-slate-300 text-slate-700'
                      }`}
                    >
                      TS側 (0°)
                    </button>
                  </div>
                </div>

                <div className="rounded-lg bg-amber-50/90 border border-amber-200 p-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[10.5px]">
                    <label className="flex items-center gap-1.5 font-extrabold text-slate-800 cursor-pointer min-w-0">
                      <input
                        type="checkbox"
                        checked={autoNorthCorrEnabled}
                        onChange={(e) => {
                          onUiClick?.();
                          saveAutoNorthCorrEnabled(e.target.checked);
                        }}
                        className="w-4 h-4 accent-[#CA8A04] shrink-0"
                      />
                      <span className="truncate">偏角＋真北角 自動補正</span>
                    </label>
                    <span className="font-mono font-extrabold text-sky-800 whitespace-nowrap shrink-0">
                      {northCorr
                        ? `${activeAutoNorthDeg >= 0 ? '+' : ''}${activeAutoNorthDeg.toFixed(2)}°`
                        : '座標系未設定'}
                    </span>
                  </div>
                  {northCorr && (
                    <div className="text-[10px] font-mono text-slate-600 bg-white/80 border border-amber-200/80 rounded px-2 py-0.5 flex flex-wrap items-center justify-between gap-x-2">
                      <span>磁気偏角 {northCorr.declinationWestDeg.toFixed(2)}°W</span>
                      <span>
                        真北角 {northCorr.convergenceDeg >= 0 ? '+' : ''}
                        {northCorr.convergenceDeg.toFixed(2)}°
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-[10.5px] gap-2">
                    <span className="font-bold text-slate-700">
                      手動微補正 ({stationOriented ? '座標北基準' : '任意基準'}) / TS現在{' '}
                      <span className="font-mono">{currentWorldAzDeg.toFixed(1)}°</span>
                    </span>
                    <span className="font-mono font-extrabold text-[#92400E] whitespace-nowrap">
                      {compassOffsetDeg >= 0
                        ? `+${compassOffsetDeg.toFixed(1)}°`
                        : `${compassOffsetDeg.toFixed(1)}°`}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCalibrateCompassOffset(true)}
                      className="flex-1 min-h-[36px] px-2 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-[11px] font-extrabold text-slate-900"
                    >
                      {isLocked ? 'プリズム捕捉方向で補正' : '現在TS向きで基準補正'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUiClick?.();
                        saveCompassOffset(0);
                        setCompassCfgMsg('手動微補正を 0° にリセットしました');
                      }}
                      aria-label="手動微補正を0にリセット"
                      className="min-h-[36px] px-2.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-[11px] font-bold text-slate-700 flex items-center gap-1 shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>0°</span>
                    </button>
                  </div>
                  {Math.abs(compassOffsetDeg) > 120 && (
                    <div className="text-[10.5px] font-bold text-amber-900 bg-amber-100 border border-amber-300 rounded px-2 py-1">
                      ※補正角が大きいです。ミラー側/TS側の設定とスマホ向きを確認してください
                    </div>
                  )}
                  {compassCfgMsg && (
                    <div className="text-[10.5px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2 py-1">
                      {compassCfgMsg}
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-slate-600 font-bold mb-1">水平角指定旋回 (°)</label>
                <div className="flex gap-1">
                  <input
                    type="number"
                    step="0.1"
                    value={slewDeg}
                    onChange={(e) => setSlewDeg(e.target.value)}
                    className="w-full h-10 px-2 rounded-lg bg-slate-50 border border-slate-300 font-mono text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      onTurnToAngles(degToRad(parseFloat(slewDeg) || 0), f1CurrentVaRad);
                    }}
                    className="px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-bold whitespace-nowrap"
                  >
                    旋回
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onUpdateCustomPrismConst(
                    parseFloat(constInput) || 0,
                    localHtUnset ? 0 : Math.max(0, parseFloat(htInput) || 0),
                    undefined,
                    localHtUnset
                  );
                  const nextT = parseFloat(tempInput);
                  const nextP = parseFloat(pressInput);
                  if (onSetAtmosphere && Number.isFinite(nextT) && Number.isFinite(nextP)) {
                    onSetAtmosphere(nextT, nextP);
                  }
                  if (onUpdateServoSpeeds) {
                    onUpdateServoSpeeds(normalizeServoSlewSpeeds(speedDraft));
                  }
                  closeObsCfg();
                }}
                className="w-full min-h-[44px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 3: 接続 (DEMO / Bluetooth) */}
      {modal === 'connect' && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm md:max-w-xl rounded-t-2xl sm:rounded-xl bg-white text-slate-900 border border-slate-200 shadow-2xl overflow-hidden pb-safe"
          >
            <div className="bg-gradient-to-r from-[#FEF9C3] via-[#FFFDF2] to-white text-slate-900 border-b-2 border-[#EAB308] px-4 py-3 flex items-center justify-between">
              <span className="text-sm font-extrabold text-slate-900 tracking-tight">TS接続 (Trimble S5)</span>
              <button
                type="button"
                onClick={() => setModal(null)}
                aria-label="閉じる"
                className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-slate-600 hover:bg-amber-100 hover:text-slate-900 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2.5 text-xs">
              {!TrimbleS5Driver.isAndroidNative() && (
                <button
                  type="button"
                  onClick={() => {
                    onConnectSimulator();
                    setModal(null);
                  }}
                  className={`w-full min-h-[52px] px-3 rounded-lg border text-left flex items-center gap-3 ${
                    connectionMode === 'simulator'
                      ? 'bg-amber-50 border-amber-400 text-amber-900 font-bold'
                      : 'bg-slate-50 border-slate-300 text-slate-800'
                  }`}
                >
                  <Cpu className="w-5 h-5 text-amber-600 shrink-0" />
                  <div>
                    <div className="font-bold">DEMO・練習専用シミュレータ</div>
                    <div className="text-[11px] text-slate-500">仮想Trimble S5で全機能を練習</div>
                  </div>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onConnectWebBle();
                  setModal(null);
                }}
                className={`w-full min-h-[52px] px-3 rounded-lg border text-left flex items-center gap-3 ${
                  (connectionMode === 'web_ble' ||
                    connectionMode === 'android_bt' ||
                    connectionMode === 'android_ftconnect') &&
                  isConnected
                    ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-bold'
                    : 'bg-slate-50 border-slate-300 text-slate-800'
                }`}
              >
                <DockIconBluetooth className="w-6 h-6 shrink-0" />
                <div>
                  <div className="font-bold">
                    {connectionMode === 'android_ftconnect'
                      ? 'Bluetooth (FTConnect 連携中)'
                      : TrimbleS5Driver.isAndroidNative()
                      ? 'Bluetooth 接続 (SPP / BLE / FTConnect)'
                      : 'Bluetooth / BLE ブリッジ'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {TrimbleS5Driver.isAndroidNative()
                      ? TrimbleS5Driver.isFtConnectAvailable()
                        ? 'FTConnectサービス経由または直接SPP/BLEを選択'
                        : 'ペアリング済 / スキャンからS5を選択'
                      : TrimbleS5Driver.isWebBluetoothSupported()
                      ? '無線シリアルアダプタ接続'
                      : 'Bluetooth非対応ブラウザ'}
                  </div>
                </div>
              </button>

              {connectionError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-300 text-red-700 text-[11px]">
                  {connectionError}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal 4: 測距モード (EDM) クイック切替 */}
      {modal === 'edm' && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/35 flex items-end justify-center p-2 pb-[68px]"
          onClick={() => setModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="測距モード切替"
            className="w-full max-w-md md:max-w-xl rounded-2xl bg-white text-slate-950 border-2 border-[#EAB308] shadow-2xl overflow-hidden"
          >
            <div className="bg-[#FEF9C3] border-b border-amber-300 px-3.5 py-2 flex items-center justify-between">
              <span className="text-xs font-extrabold text-slate-950">
                測距モード (EDM) 切替
              </span>
              <span className="text-[11px] font-mono font-extrabold text-[#92400E]">
                現在:{' '}
                {telemetry.edmMode === 'DR'
                  ? 'ノンプリ (DR)'
                  : telemetry.edmMode === 'FSTD'
                  ? 'プリズム高速 (FSTD)'
                  : telemetry.edmMode === 'TRK'
                  ? '連続追尾 (TRK)'
                  : 'プリズム精密 (STD)'}
              </span>
            </div>
            <div className={`p-2.5 grid gap-1.5 text-xs ${isFtConnect ? 'grid-cols-3' : 'grid-cols-4'}`}>
              {(
                isFtConnect
                  ? ([
                      {id: 'STD', label: 'プリズム精密', sub: 'STD'},
                      {id: 'FSTD', label: 'プリズム高速', sub: 'FSTD'},
                      {id: 'DR', label: 'ノンプリ', sub: 'DR'},
                    ] as Array<{id: EdmMode; label: string; sub: string}>)
                  : ([
                      {id: 'STD', label: '精密', sub: 'STD'},
                      {id: 'FSTD', label: '高速', sub: 'FSTD'},
                      {id: 'TRK', label: '連続追尾', sub: 'TRK'},
                      {id: 'DR', label: 'ノンプリ', sub: 'DR'},
                    ] as Array<{id: EdmMode; label: string; sub: string}>)
              ).map((item) => {
                const active = telemetry.edmMode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onUiClick?.();
                      onSetEdmMode(item.id);
                      setModal(null);
                    }}
                    className={`min-h-[54px] px-1.5 py-1.5 rounded-xl border-2 flex flex-col items-center justify-center gap-0.5 transition-colors ${
                      active
                        ? item.id === 'DR'
                          ? 'bg-red-600 border-red-700 text-white'
                          : 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                        : 'bg-slate-50 hover:bg-amber-50 border-slate-200 text-slate-800'
                    }`}
                  >
                    <span className="text-xs font-extrabold whitespace-nowrap leading-tight">
                      {item.label}
                    </span>
                    <span
                      className={`text-[10px] font-mono font-bold leading-none ${
                        active
                          ? item.id === 'DR'
                            ? 'text-red-100'
                            : 'text-slate-800'
                          : 'text-slate-500'
                      }`}
                    >
                      {item.sub}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

    </>
  );
};
