import React, {useEffect, useMemo, useState} from 'react';
import {
  Bluetooth,
  CalendarDays,
  CloudSun,
  Compass,
  FolderPlus,
  Gauge,
  MapPin,
  Thermometer,
  X,
} from 'lucide-react';
import {SurveyJob} from '../types/survey';
import {calcPPM} from '../utils/surveyMath';
import {getTodayDateKey} from '../utils/obsDates';
import {NumericInput} from './NumericInput';

const WEATHER_PRESETS = ['晴', '曇', '雨', '小雨', '強風', '雪'];

interface PostConnectSetupModalProps {
  isOpen: boolean;
  deviceLabel: string;
  jobs: SurveyJob[];
  activeJobId: string;
  tempC: number;
  pressureHpa: number;
  defaultZone: number;
  onCreateJob: (name: string, zone: number) => string;
  onConfirm: (payload: {
    jobId: string;
    tempC: number;
    pressureHpa: number;
    obsDate: string;
    weather: string;
    goToStationSetup: boolean;
  }) => void;
  onClose: () => void;
}

export const PostConnectSetupModal: React.FC<PostConnectSetupModalProps> = ({
  isOpen,
  deviceLabel,
  jobs,
  activeJobId,
  tempC,
  pressureHpa,
  defaultZone,
  onCreateJob,
  onConfirm,
  onClose,
}) => {
  const [selectedJobId, setSelectedJobId] = useState(activeJobId);
  const [tempVal, setTempVal] = useState<number>(Number.isFinite(tempC) ? tempC : 20);
  const [pressVal, setPressVal] = useState<number>(
    Number.isFinite(pressureHpa) && pressureHpa > 500 ? pressureHpa : 1013.2
  );
  const [obsDate, setObsDate] = useState(getTodayDateKey());
  const [weather, setWeather] = useState('');
  const [showCreateJob, setShowCreateJob] = useState(false);
  const [newJobName, setNewJobName] = useState('');
  const [newJobZone, setNewJobZone] = useState(defaultZone || 2);

  useEffect(() => {
    if (!isOpen) return;
    const currentJob = jobs.find((j) => j.id === activeJobId) ?? jobs[0];
    setSelectedJobId(currentJob?.id ?? activeJobId);
    setTempVal(Number.isFinite(tempC) ? tempC : 20);
    setPressVal(Number.isFinite(pressureHpa) && pressureHpa > 500 ? pressureHpa : 1013.2);
    setObsDate(getTodayDateKey());
    setWeather(currentJob?.weather ?? '');
    setShowCreateJob(false);
    setNewJobName('');
    setNewJobZone(currentJob?.zone ?? defaultZone ?? 2);
  }, [isOpen, activeJobId, tempC, pressureHpa, defaultZone, jobs]);

  const selectedJob = useMemo(
    () => jobs.find((j) => j.id === selectedJobId) ?? jobs[0],
    [jobs, selectedJobId]
  );

  const previewPpm = calcPPM(tempVal, pressVal);

  if (!isOpen) return null;

  const handleSelectJobChange = (nextId: string) => {
    setSelectedJobId(nextId);
    const j = jobs.find((item) => item.id === nextId);
    if (j) {
      setWeather(j.weather ?? '');
      setNewJobZone(j.zone ?? defaultZone ?? 2);
    }
  };

  const handleCreateQuickJob = () => {
    const trimmed = newJobName.trim();
    if (!trimmed) return;
    const createdId = onCreateJob(trimmed, newJobZone);
    setSelectedJobId(createdId);
    setNewJobName('');
    setShowCreateJob(false);
  };

  const submit = (goToStationSetup: boolean) => {
    onConfirm({
      jobId: selectedJob?.id ?? selectedJobId,
      tempC: tempVal,
      pressureHpa: pressVal,
      obsDate: obsDate.trim() || getTodayDateKey(),
      weather: weather.trim(),
      goToStationSetup,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="TS接続後の初期設定"
      className="fixed inset-0 z-[75] bg-slate-950/65 flex items-center justify-center p-3 sm:p-4"
    >
      <div className="w-full max-w-md max-h-[92vh] rounded-2xl bg-white text-slate-950 border-2 border-[#CA8A04] shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="bg-[#FEFCE8] border-b border-amber-300 px-4 py-3 flex items-start justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-slate-950 font-black text-sm sm:text-base">
              <Bluetooth className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="truncate">TS接続完了・現場と気象の入力</span>
            </div>
            <div className="text-[11px] font-bold text-[#92400E] mt-0.5 leading-snug">
              {deviceLabel} と接続しました。器械点は未設置の状態にリセットされています。
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる（器械点は後で設置）"
            className="w-8 h-8 rounded-lg bg-white border border-amber-300 flex items-center justify-center text-slate-600 hover:bg-amber-100 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 space-y-4 overflow-y-auto flex-1 min-h-0 text-xs sm:text-sm">
          {/* Job selection */}
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="post-connect-job"
                className="font-extrabold text-slate-900 flex items-center gap-1.5"
              >
                <MapPin className="w-4 h-4 text-[#B45309] shrink-0" />
                <span>現場（ジョブ）の選択</span>
              </label>
              <button
                type="button"
                onClick={() => setShowCreateJob((v) => !v)}
                className="min-h-[30px] px-2.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-[#CA8A04] text-[#92400E] text-[11px] font-extrabold flex items-center gap-1 shrink-0"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>{showCreateJob ? 'キャンセル' : '新規現場'}</span>
              </button>
            </div>

            {showCreateJob ? (
              <div className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-300 space-y-2">
                <input
                  type="text"
                  value={newJobName}
                  onChange={(e) => setNewJobName(e.target.value)}
                  placeholder="新しい現場名を入力"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-slate-950 font-bold text-xs sm:text-sm"
                />
                <div className="flex items-center gap-2">
                  <select
                    aria-label="座標系"
                    value={newJobZone}
                    onChange={(e) => setNewJobZone(Number(e.target.value))}
                    className="h-9 px-2 rounded-lg border border-slate-300 bg-white text-slate-900 font-bold text-xs flex-1"
                  >
                    {Array.from({length: 19}, (_, i) => i + 1).map((z) => (
                      <option key={z} value={z}>
                        第{z}系
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleCreateQuickJob}
                    disabled={!newJobName.trim()}
                    className="h-9 px-3.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-40 border border-[#CA8A04] text-slate-950 font-extrabold text-xs whitespace-nowrap"
                  >
                    作成して選択
                  </button>
                </div>
              </div>
            ) : (
              <select
                id="post-connect-job"
                value={selectedJob?.id ?? selectedJobId}
                onChange={(e) => handleSelectJobChange(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border-2 border-slate-300 focus:border-[#CA8A04] bg-white text-slate-950 font-extrabold text-sm"
              >
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.name}（第{j.zone}系・{j.points.length}点）
                  </option>
                ))}
              </select>
            )}
          </section>

          {/* Observation date & Weather */}
          <section className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label
                htmlFor="post-connect-date"
                className="text-xs font-extrabold text-slate-800 flex items-center gap-1"
              >
                <CalendarDays className="w-3.5 h-3.5 text-[#B45309]" />
                <span>観測日</span>
              </label>
              <input
                id="post-connect-date"
                type="date"
                value={obsDate}
                onChange={(e) => setObsDate(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-slate-950 text-xs sm:text-sm"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="post-connect-weather"
                className="text-xs font-extrabold text-slate-800 flex items-center gap-1"
              >
                <CloudSun className="w-3.5 h-3.5 text-[#B45309]" />
                <span>天候（任意）</span>
              </label>
              <input
                id="post-connect-weather"
                type="text"
                value={weather}
                onChange={(e) => setWeather(e.target.value)}
                placeholder="例: 晴 / 曇"
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-950 text-xs sm:text-sm"
              />
            </div>
            <div className="sm:col-span-2 flex flex-wrap gap-1.5">
              {WEATHER_PRESETS.map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWeather(w)}
                  className={`min-h-[28px] px-2.5 rounded-md border text-[11px] font-bold transition-colors ${
                    weather === w
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-slate-50 hover:bg-slate-100 border-slate-300 text-slate-700'
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>
          </section>

          {/* Atmosphere (Temperature / Pressure / PPM) */}
          <section className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                <Thermometer className="w-4 h-4 text-[#B45309]" />
                <span>気象補正（気温・気圧）</span>
              </span>
              <span className="px-2 py-0.5 rounded bg-amber-100 border border-amber-300 font-mono text-xs font-black text-amber-950 tabular-nums">
                {previewPpm >= 0 ? `+${previewPpm.toFixed(1)}` : previewPpm.toFixed(1)} ppm
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[11px] font-bold text-slate-600 flex items-center gap-1">
                  <Thermometer className="w-3 h-3" />
                  気温 (℃)
                </span>
                <NumericInput
                  value={tempVal}
                  onCommit={setTempVal}
                  onLiveChange={setTempVal}
                  min={-40}
                  max={60}
                  fallback={20}
                  placeholder="20.0"
                  className="w-full h-11 px-3 rounded-lg border-2 border-slate-300 focus:border-[#CA8A04] bg-white font-mono font-extrabold text-base text-slate-950 tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-bold text-slate-600 flex items-center gap-1">
                  <Gauge className="w-3 h-3" />
                  気圧 (hPa)
                </span>
                <NumericInput
                  value={pressVal}
                  onCommit={setPressVal}
                  onLiveChange={setPressVal}
                  min={500}
                  max={1100}
                  allowNegative={false}
                  fallback={1013.2}
                  placeholder="1013.2"
                  className="w-full h-11 px-3 rounded-lg border-2 border-slate-300 focus:border-[#CA8A04] bg-white font-mono font-extrabold text-base text-slate-950 tabular-nums"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-[10.5px] font-bold text-slate-500">標準値:</span>
              <button
                type="button"
                onClick={() => {
                  setTempVal(20);
                  setPressVal(1013.2);
                }}
                className="min-h-[26px] px-2 rounded bg-white border border-slate-300 text-[10.5px] font-bold text-slate-700 hover:bg-slate-100"
              >
                20℃ / 1013.2hPa
              </button>
              <button
                type="button"
                onClick={() => {
                  setTempVal(15);
                  setPressVal(1013.2);
                }}
                className="min-h-[26px] px-2 rounded bg-white border border-slate-300 text-[10.5px] font-bold text-slate-700 hover:bg-slate-100"
              >
                15℃ / 1013.2hPa
              </button>
            </div>
          </section>

          <p className="text-[11px] text-slate-600 font-semibold leading-relaxed">
            器械点はあとからホーム画面の「器械設置」ボタン、または上の器械点表示からいつでも設置できます。
          </p>
        </div>

        {/* Footer actions */}
        <div className="p-3 sm:p-4 bg-slate-50 border-t border-slate-200 space-y-2 shrink-0">
          <button
            type="button"
            onClick={() => submit(true)}
            className="w-full min-h-[48px] px-4 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] active:scale-[0.99] border-2 border-[#CA8A04] text-slate-950 font-black text-sm flex items-center justify-center gap-2 shadow-sm"
          >
            <Compass className="w-4 h-4 shrink-0" />
            <span>決定して器械点設置へ進む</span>
          </button>
          <button
            type="button"
            onClick={() => submit(false)}
            className="w-full min-h-[42px] px-4 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-extrabold text-xs sm:text-sm"
          >
            器械点は後で設置する
          </button>
        </div>
      </div>
    </div>
  );
};
