import {
  CrossSectionRecord,
  InspectionRecord,
  JobPhoto,
  RawObservation,
  RoundObservationRecord,
  StationSetup,
  SurveyJob,
  SurveyPoint,
  TieDistanceRecord,
} from '../types/survey';

export const UNKNOWN_OBS_DATE_KEY = 'unknown';

const ISO_DATE_RE = /(\d{4})[-/](\d{1,2})[-/](\d{1,2})/;
const JP_DATE_RE = /(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isValidYmd(y: number, m: number, d: number): boolean {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

/**
 * Returns local calendar date key in `YYYY-MM-DD` format.
 */
export function getTodayDateKey(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/**
 * Extracts a normalized local `YYYY-MM-DD` key from ISO strings,
 * `YYYY/MM/DD ...`, `YYYY-MM-DD ...`, or `YYYY年M月D日`.
 */
export function extractDateKey(value?: string | null): string | null {
  if (!value) return null;
  const s = value.trim();
  if (!s) return null;

  // ISO timestamp with time zone (convert to local calendar day)
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const dt = new Date(s);
    if (!Number.isNaN(dt.getTime())) {
      return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
    }
  }

  const mIso = s.match(ISO_DATE_RE);
  if (mIso) {
    const y = Number(mIso[1]);
    const m = Number(mIso[2]);
    const d = Number(mIso[3]);
    if (isValidYmd(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  const mJp = s.match(JP_DATE_RE);
  if (mJp) {
    const y = Number(mJp[1]);
    const m = Number(mJp[2]);
    const d = Number(mJp[3]);
    if (isValidYmd(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  return null;
}

export function formatDateKeyLabel(dateKey: string): string {
  if (!dateKey || dateKey === UNKNOWN_OBS_DATE_KEY) return '日付未記録';
  const m = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dateKey;
  return `${m[1]}/${m[2]}/${m[3]}`;
}

export function formatDateKeyShortLabel(dateKey: string): string {
  if (!dateKey || dateKey === UNKNOWN_OBS_DATE_KEY) return '未記録';
  const m = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dateKey;
  return `${Number(m[2])}/${Number(m[3])}`;
}

export interface ObsDateResolverContext {
  pointDateById: Map<string, string>;
  sessionDateById: Map<string, string>;
  fallbackDateKey: string;
}

export function createObsDateContext(job: SurveyJob): ObsDateResolverContext {
  const jobFallback =
    extractDateKey(job.obsDate) ?? extractDateKey(job.createdAt) ?? UNKNOWN_OBS_DATE_KEY;

  const pointDateById = new Map<string, string>();
  for (const pt of job.points) {
    const dk = extractDateKey(pt.createdAt);
    if (dk) pointDateById.set(pt.id, dk);
  }

  const sessionDateById = new Map<string, string>();
  const registerStation = (st?: StationSetup | null) => {
    if (!st?.sessionId) return;
    const dk = extractDateKey(st.setupAt);
    if (dk && !sessionDateById.has(st.sessionId)) {
      sessionDateById.set(st.sessionId, dk);
    }
  };
  registerStation(job.station);
  for (const h of job.stationHistory ?? []) {
    registerStation(h);
  }

  // Also backfill session dates from linked observations/points when available
  for (const obs of job.observations) {
    if (!obs.stationSessionId || sessionDateById.has(obs.stationSessionId)) continue;
    const dk =
      extractDateKey(obs.obsDate) ??
      extractDateKey(obs.timestamp) ??
      (obs.pointId ? pointDateById.get(obs.pointId) ?? null : null);
    if (dk) sessionDateById.set(obs.stationSessionId, dk);
  }

  return {
    pointDateById,
    sessionDateById,
    fallbackDateKey: jobFallback,
  };
}

export function getPointDateKey(pt: SurveyPoint, ctx: ObsDateResolverContext): string {
  const fromSession = pt.stationSessionId
    ? ctx.sessionDateById.get(pt.stationSessionId)
    : undefined;
  return extractDateKey(pt.createdAt) ?? fromSession ?? ctx.fallbackDateKey;
}

export function getObservationDateKey(obs: RawObservation, ctx: ObsDateResolverContext): string {
  const fromPoint = obs.pointId ? ctx.pointDateById.get(obs.pointId) : undefined;
  const fromSession = obs.stationSessionId
    ? ctx.sessionDateById.get(obs.stationSessionId)
    : undefined;
  return (
    extractDateKey(obs.obsDate) ??
    extractDateKey(obs.timestamp) ??
    fromPoint ??
    fromSession ??
    ctx.fallbackDateKey
  );
}

export function getRoundDateKey(rec: RoundObservationRecord, ctx: ObsDateResolverContext): string {
  const fromSession = rec.stationSessionId
    ? ctx.sessionDateById.get(rec.stationSessionId)
    : undefined;
  return extractDateKey(rec.createdAt) ?? fromSession ?? ctx.fallbackDateKey;
}

export function getCrossSectionDateKey(
  rec: CrossSectionRecord,
  ctx: ObsDateResolverContext
): string {
  const fromSession = rec.stationSessionId
    ? ctx.sessionDateById.get(rec.stationSessionId)
    : undefined;
  return extractDateKey(rec.createdAt) ?? fromSession ?? ctx.fallbackDateKey;
}

export function getInspectionDateKey(
  rec: InspectionRecord,
  ctx: ObsDateResolverContext
): string {
  return extractDateKey(rec.obsDate) ?? extractDateKey(rec.timestamp) ?? ctx.fallbackDateKey;
}

export function getTieDateKey(rec: TieDistanceRecord, ctx: ObsDateResolverContext): string {
  return extractDateKey(rec.createdAt) ?? ctx.fallbackDateKey;
}

export function getPhotoDateKey(ph: JobPhoto, ctx: ObsDateResolverContext): string {
  return extractDateKey(ph.createdAt) ?? ctx.fallbackDateKey;
}

export interface ObsDateSummary {
  dateKey: string;
  label: string;
  points: number;
  observations: number;
  rounds: number;
  crossSections: number;
  inspections: number;
  ties: number;
  photos: number;
  total: number;
}

export function sortDateKeysDesc(keys: Iterable<string>): string[] {
  return Array.from(new Set(keys)).sort((a, b) => {
    if (a === UNKNOWN_OBS_DATE_KEY && b === UNKNOWN_OBS_DATE_KEY) return 0;
    if (a === UNKNOWN_OBS_DATE_KEY) return 1;
    if (b === UNKNOWN_OBS_DATE_KEY) return -1;
    return b.localeCompare(a);
  });
}

export function buildObsDateSummaries(job: SurveyJob, ctx: ObsDateResolverContext): ObsDateSummary[] {
  const map = new Map<string, ObsDateSummary>();
  const ensure = (dateKey: string): ObsDateSummary => {
    let s = map.get(dateKey);
    if (!s) {
      s = {
        dateKey,
        label: formatDateKeyLabel(dateKey),
        points: 0,
        observations: 0,
        rounds: 0,
        crossSections: 0,
        inspections: 0,
        ties: 0,
        photos: 0,
        total: 0,
      };
      map.set(dateKey, s);
    }
    return s;
  };

  for (const pt of job.points) {
    const s = ensure(getPointDateKey(pt, ctx));
    s.points += 1;
    s.total += 1;
  }
  for (const obs of job.observations) {
    const s = ensure(getObservationDateKey(obs, ctx));
    s.observations += 1;
    s.total += 1;
  }
  for (const r of job.rounds ?? []) {
    const s = ensure(getRoundDateKey(r, ctx));
    s.rounds += 1;
    s.total += 1;
  }
  for (const cs of job.crossSections ?? []) {
    const s = ensure(getCrossSectionDateKey(cs, ctx));
    s.crossSections += 1;
    s.total += 1;
  }
  for (const insp of job.inspections) {
    const s = ensure(getInspectionDateKey(insp, ctx));
    s.inspections += 1;
    s.total += 1;
  }
  for (const tie of job.tieHistory) {
    const s = ensure(getTieDateKey(tie, ctx));
    s.ties += 1;
    s.total += 1;
  }
  for (const ph of job.photos) {
    const s = ensure(getPhotoDateKey(ph, ctx));
    s.photos += 1;
    s.total += 1;
  }

  return sortDateKeysDesc(map.keys()).map((k) => map.get(k)!);
}
