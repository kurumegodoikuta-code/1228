import {FetchSource, FileSource, PMTiles, TileType} from 'pmtiles';
import {VectorTile} from '@mapbox/vector-tile';
import {PbfReader} from 'pbf';
import {
  CsvCoordMode,
  GisFeatureCoord,
  GisFeatureItem,
  GisLayer,
  GisLayerBounds,
  PointType,
  SurveyPoint,
} from '../types/survey';
import {latLonToPlaneRect, planeRectToLatLon} from './japanGeo';

export const GIS_PALETTE = [
  '#0284C7', // Sky Blue
  '#059669', // Emerald
  '#D97706', // Amber
  '#7C3AED', // Violet
  '#DC2626', // Crimson
  '#0D9488', // Teal
  '#4F46E5', // Indigo
  '#DB2777', // Pink
];

export function pickNextGisColor(existingCount: number): string {
  return GIS_PALETTE[existingCount % GIS_PALETTE.length];
}

function splitCsvRow(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function toPropRecord(raw: unknown): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (
      typeof v === 'string' ||
      typeof v === 'number' ||
      typeof v === 'boolean' ||
      v === null
    ) {
      out[k] = v;
    } else if (v !== undefined) {
      out[k] = JSON.stringify(v);
    }
  }
  return out;
}

const GIS_POINT_NAME_KEYS = [
  '基準点等名称',
  '基準点名称',
  '基準点等名',
  '基準点名',
  '基準点番号',
  '街区点名称',
  '街区点名',
  '街区点番号',
  '街区三角点名称',
  '街区三角点名',
  '街区多角点名称',
  '街区多角点名',
  '街区節点名称',
  '街区節点名',
  '補助点名称',
  '補助点名',
  '補助点番号',
  '図根点名称',
  '図根点名',
  '図根点番号',
  '図根三角点名',
  '図根多角点名',
  '節点名称',
  '節点名',
  '節点番号',
  '境界点名称',
  '境界点名',
  '境界点番号',
  '筆界点名称',
  '筆界点番号',
  '筆界点名',
  '筆界点ID',
  '筆界点id',
  '点名称',
  '点名',
  '測点名称',
  '測点名',
  '測点番号',
  '点番号',
  'ポイント名称',
  'ポイント名',
  'point_name',
  'pointname',
  'pt_name',
  'ptname',
  'name_ja',
  'name:ja',
  'knj',
  'name',
  'Name',
  'NAME',
  '名称',
  '建物名',
  '注記',
  '地番ラベル',
  'label_text',
  'label',
  'LABEL',
  'lbl',
  'text',
  'txt',
  'annotation',
  'title',
  'TITLE',
  'No',
  'NO',
  'no',
  '番号',
  'id',
  'ID',
  'code',
  'CODE',
];

const SURVEY_POINT_NAME_KEY_RE =
  /^(基準点等?|街区(?:三角|多角|節)?点|補助点|図根(?:三角|多角)?点|筆界点|境界点|節点|測点|点)(名称|名|番号|label|name)$/i;

const GIS_LOT_KEYS = [
  '地番',
  '地番名',
  '番地',
  'chiban',
  'CHIBAN',
  'lot',
  'LOT',
  'lot_no',
  'lotNo',
  'parcel',
  'PARCEL',
  'parcel_no',
  'fude_no',
  'fude',
  '筆番号',
  '筆ID',
  '筆id',
  'fude_id',
];

const GIS_ADDRESS_PART_KEYS = [
  '都道府県名',
  'pref',
  '市区町村名',
  'shichoson',
  '大字名',
  '大字',
  'oaza',
  '丁目名',
  '丁目',
  'chome',
  '小字名',
  '小字',
  'koaza',
  '字名',
];

const GIS_FULL_ADDRESS_KEYS = [
  '所在地',
  '住所',
  '地番住所',
  'address',
  'ADDRESS',
  'addr',
];

const GIS_CODE_KEYS = [
  '基準点種別',
  '街区点種別',
  '補助点種別',
  '点種別',
  'code',
  'CODE',
  'コード',
  '種別',
  '地目',
  'land_use',
  'landuse',
  'ftCode',
  'category',
  'class',
  'type',
];

const GIS_PRIORITY_META_KEYS = [
  '基準点等名称',
  '基準点名称',
  '基準点名',
  '街区点名称',
  '街区点名',
  '補助点名称',
  '補助点名',
  '図根点名称',
  '図根点名',
  '節点名称',
  '節点名',
  '境界点名称',
  '境界点名',
  '筆界点名称',
  '筆界点番号',
  '筆界点名',
  '点名称',
  '点名',
  '測点名称',
  '測点名',
  '測点番号',
  '基準点番号',
  '点番号',
  '基準点種別',
  '点種別',
  '地番',
  '番地',
  'chiban',
  '都道府県名',
  '市区町村名',
  '大字名',
  '丁目名',
  '小字名',
  '所在地',
  '住所',
  '地目',
  '地積',
  '面積',
  '実測面積',
  '公簿面積',
  '種別',
  '備考',
  'name_ja',
  'name:ja',
  'knj',
  'name',
  'Name',
  '注記',
  'title',
  'label',
  'text',
  'code',
  'ftCode',
  'note',
];

function findFirstPropString(
  props: Record<string, string | number | boolean | null>,
  keys: string[]
): string {
  for (const k of keys) {
    const v = props[k];
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      return String(v).trim();
    }
  }
  const lowerMap = new Map<string, string>();
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    const s = String(v).trim();
    if (!s) continue;
    const lk = k.replace(/[\u3000\s_]+/g, '').toLowerCase();
    if (!lowerMap.has(lk)) lowerMap.set(lk, s);
  }
  for (const k of keys) {
    const lk = k.replace(/[\u3000\s_]+/g, '').toLowerCase();
    const hit = lowerMap.get(lk);
    if (hit) return hit;
  }
  return '';
}

export function extractGisLotInfo(
  props: Record<string, string | number | boolean | null>
): {lot: string; areaText: string; landUse: string; address: string} {
  const lot = findFirstPropString(props, GIS_LOT_KEYS);
  const fullAddr = findFirstPropString(props, GIS_FULL_ADDRESS_KEYS);
  const addrParts: string[] = [];
  if (!fullAddr) {
    for (const k of GIS_ADDRESS_PART_KEYS) {
      const v = props[k];
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        addrParts.push(String(v).trim());
      }
    }
  }
  const landUse = findFirstPropString(props, ['地目', 'land_use', 'landuse', '用途']);
  const areaText = findFirstPropString(props, ['地積', '公簿面積', '実測面積', '面積', 'area', 'AREA']);
  return {
    lot,
    address: fullAddr || addrParts.join(''),
    landUse,
    areaText,
  };
}

function isGenericFallbackName(
  name: string,
  props: Record<string, string | number | boolean | null>
): boolean {
  if (!name) return true;
  if (name.startsWith('GIS-') || name.startsWith('fude')) return true;
  const mvtLayer = typeof props._layer === 'string' ? props._layer : '';
  if (mvtLayer && new RegExp(`^${mvtLayer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}_\\d+(_\\d+)?$`).test(name)) {
    return true;
  }
  return false;
}

const featureLabelCache = new WeakMap<GisFeatureItem, string>();
const featureBBoxCache = new WeakMap<
  GisFeatureItem,
  {minX: number; maxX: number; minY: number; maxY: number}
>();

export function getGisFeatureBBox(feature: GisFeatureItem): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  const cached = featureBBoxCache.get(feature);
  if (cached) return cached;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const coords = feature.coords;
  for (let i = 0; i < coords.length; i++) {
    const c = coords[i];
    if (c.x < minX) minX = c.x;
    if (c.x > maxX) maxX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.y > maxY) maxY = c.y;
  }
  const bbox = {minX, maxX, minY, maxY};
  featureBBoxCache.set(feature, bbox);
  return bbox;
}

function readPropByField(
  props: Record<string, string | number | boolean | null>,
  field: string
): string {
  const exact = props[field];
  if (exact !== undefined && exact !== null && String(exact).trim() !== '') {
    return String(exact).trim();
  }
  const target = field.replace(/[\u3000\s_]+/g, '').toLowerCase();
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    const s = String(v).trim();
    if (!s) continue;
    if (k.replace(/[\u3000\s_]+/g, '').toLowerCase() === target) {
      return s;
    }
  }
  return '';
}

export function collectGisLayerPropertyKeys(
  layer: GisLayer,
  zone: number,
  sampleLimit = 250
): string[] {
  const source =
    layer.features.length > 0
      ? layer.features.slice(0, sampleLimit)
      : layer.kind === 'pmtiles' && layer.pmtilesMeta?.tileType === 'mvt'
      ? getCachedVectorFeaturesForLayer(layer.id, zone, sampleLimit)
      : [];
  const keySet = new Set<string>();
  for (let i = 0; i < source.length; i++) {
    const props = source[i].properties;
    for (const [k, v] of Object.entries(props)) {
      if (k === '_layer' || v === null || v === undefined) continue;
      if (String(v).trim() === '') continue;
      keySet.add(k);
    }
  }
  const rank = (k: string) => {
    const idx = GIS_PRIORITY_META_KEYS.indexOf(k);
    if (idx >= 0) return idx;
    const norm = k.toLowerCase();
    const pIdx = GIS_PRIORITY_META_KEYS.findIndex((pk) => pk.toLowerCase() === norm);
    return pIdx >= 0 ? pIdx : GIS_PRIORITY_META_KEYS.length + 10;
  };
  return Array.from(keySet).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'ja'));
}

export function formatGisFeatureLabel(
  feature: GisFeatureItem,
  preferredField?: string
): string {
  const field = preferredField?.trim();
  if (field) {
    const custom = readPropByField(feature.properties, field);
    if (custom) return custom;
  }
  const cached = featureLabelCache.get(feature);
  if (cached !== undefined) return cached;
  const {lot} = extractGisLotInfo(feature.properties);
  const generic = isGenericFallbackName(feature.name, feature.properties);
  let label = '';
  if (feature.geometryType === 'Polygon' && lot) {
    if (generic || feature.name === lot) {
      label = lot;
    } else if (!feature.name.includes(lot)) {
      label = `${feature.name} (${lot})`;
    } else {
      label = feature.name;
    }
  } else if (generic && lot) {
    label = lot;
  } else {
    label = feature.name || lot || feature.code || '';
  }
  featureLabelCache.set(feature, label);
  return label;
}

export function sortGisAttributeEntries(
  props: Record<string, string | number | boolean | null>,
  limit = 12
): Array<[string, string | number | boolean | null]> {
  const entries = Object.entries(props).filter(
    ([k, v]) => k !== '_layer' && v !== null && v !== undefined && String(v).trim() !== ''
  );
  const rank = (k: string) => {
    const idx = GIS_PRIORITY_META_KEYS.indexOf(k);
    if (idx >= 0) return idx;
    const norm = k.toLowerCase();
    const pIdx = GIS_PRIORITY_META_KEYS.findIndex((pk) => pk.toLowerCase() === norm);
    return pIdx >= 0 ? pIdx : GIS_PRIORITY_META_KEYS.length + 10;
  };
  entries.sort((a, b) => rank(a[0]) - rank(b[0]));
  return entries.slice(0, limit);
}

function findRegexPropString(
  props: Record<string, string | number | boolean | null>,
  re: RegExp
): string {
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    const s = String(v).trim();
    if (!s) continue;
    const nk = k.replace(/[\u3000\s_]+/g, '');
    if (re.test(nk)) return s;
  }
  return '';
}

function pickFeatureName(
  props: Record<string, string | number | boolean | null>,
  fallback: string,
  featureId?: string | number,
  preferLot = false
): string {
  const {lot} = extractGisLotInfo(props);
  if (preferLot && lot) {
    return lot;
  }
  const hitSurvey = findRegexPropString(props, SURVEY_POINT_NAME_KEY_RE);
  if (hitSurvey) return hitSurvey;
  const hit = findFirstPropString(props, GIS_POINT_NAME_KEYS);
  if (hit) return hit;
  if (lot) return lot;
  if (featureId !== undefined && featureId !== null && String(featureId).trim() !== '') {
    return String(featureId).trim();
  }
  return fallback;
}

function normalizeHeaderKey(raw: string): string {
  return raw
    .replace(/[\u3000\s_]+/g, '')
    .replace(/[（）()]/g, (ch) => (ch === '（' ? '(' : ch === '）' ? ')' : ch))
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .toLowerCase();
}

function parseFiniteNum(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string') {
    const t = raw.trim().replace(/,/g, '');
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function isTransformedKey(norm: string): boolean {
  return norm.includes('変換後') || norm.includes('補正後') || norm.includes('transformed');
}

function isBeforeTransformKey(norm: string): boolean {
  return norm.includes('変換前') || norm.includes('補正前') || norm.includes('original');
}

function pickPropNumberByPatterns(
  props: Record<string, string | number | boolean | null>,
  patterns: RegExp[],
  requireTransformed: boolean
): number | null {
  for (const [k, v] of Object.entries(props)) {
    const norm = normalizeHeaderKey(k);
    if (requireTransformed && !isTransformedKey(norm)) continue;
    if (!requireTransformed && isBeforeTransformKey(norm)) continue;
    const stripped = norm.replace(/変換後|変換前|補正後|補正前|transformed|original/g, '');
    if (patterns.some((re) => re.test(norm) || re.test(stripped))) {
      const n = parseFiniteNum(v);
      if (n !== null) return n;
    }
  }
  return null;
}

function pickFeatureElevation(
  props: Record<string, string | number | boolean | null>,
  rawZ?: number
): number {
  const transformedZ = pickPropNumberByPatterns(
    props,
    [/^(z|z座標|h|標高|地盤高|elev|elevation|alt|altitude)(\(.*\))?$/],
    true
  );
  if (transformedZ !== null) return transformedZ;
  if (typeof rawZ === 'number' && Number.isFinite(rawZ)) return rawZ;
  const keys = ['z', 'Z', 'elev', 'elevation', 'alt', 'altitude', 'h', 'H', '標高', '地盤高'];
  for (const k of keys) {
    const v = props[k];
    const n = parseFiniteNum(v);
    if (n !== null) return n;
  }
  return 0;
}

function computeAnchor(
  geomType: 'Point' | 'LineString' | 'Polygon',
  coords: GisFeatureCoord[]
): GisFeatureCoord {
  if (coords.length === 0) return {x: 0, y: 0, z: 0};
  if (geomType === 'Point' || coords.length === 1) return coords[0];
  if (geomType === 'LineString') {
    return coords[Math.floor(coords.length / 2)];
  }
  // Polygon centroid (simple average excluding closing duplicate if present)
  const last = coords[coords.length - 1];
  const count =
    coords.length > 2 &&
    Math.abs(coords[0].x - last.x) < 1e-6 &&
    Math.abs(coords[0].y - last.y) < 1e-6
      ? coords.length - 1
      : coords.length;
  let sx = 0;
  let sy = 0;
  let sz = 0;
  let sLat = 0;
  let sLon = 0;
  let hasLatLon = true;
  for (let i = 0; i < count; i++) {
    sx += coords[i].x;
    sy += coords[i].y;
    sz += coords[i].z;
    if (coords[i].lat !== undefined && coords[i].lon !== undefined) {
      sLat += coords[i].lat!;
      sLon += coords[i].lon!;
    } else {
      hasLatLon = false;
    }
  }
  return {
    x: sx / count,
    y: sy / count,
    z: sz / count,
    lat: hasLatLon ? sLat / count : undefined,
    lon: hasLatLon ? sLon / count : undefined,
  };
}

export function computeBoundsFromFeatures(features: GisFeatureItem[]): GisLayerBounds | undefined {
  if (features.length === 0) return undefined;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  let hasGeo = false;

  for (const f of features) {
    for (const c of f.coords) {
      if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) continue;
      if (c.x < minX) minX = c.x;
      if (c.x > maxX) maxX = c.x;
      if (c.y < minY) minY = c.y;
      if (c.y > maxY) maxY = c.y;
      if (c.lat !== undefined && c.lon !== undefined) {
        hasGeo = true;
        if (c.lat < minLat) minLat = c.lat;
        if (c.lat > maxLat) maxLat = c.lat;
        if (c.lon < minLon) minLon = c.lon;
        if (c.lon > maxLon) maxLon = c.lon;
      }
    }
  }

  if (!Number.isFinite(minX)) return undefined;
  return {
    minX,
    maxX,
    minY,
    maxY,
    ...(hasGeo ? {minLat, maxLat, minLon, maxLon} : {}),
  };
}

function convertGeoCoord(
  rawCoord: unknown,
  zone: number,
  fallbackZ: number
): GisFeatureCoord | null {
  if (!Array.isArray(rawCoord) || rawCoord.length < 2) return null;
  const c0 = Number(rawCoord[0]);
  const c1 = Number(rawCoord[1]);
  const rawZ = rawCoord.length >= 3 ? Number(rawCoord[2]) : undefined;
  const z = rawZ !== undefined && Number.isFinite(rawZ) ? rawZ : fallbackZ;
  if (!Number.isFinite(c0) || !Number.isFinite(c1)) return null;

  // Handle swapped Japanese [lat, lon] GeoJSON exports (e.g. [35.68, 139.76])
  if (c0 >= 20 && c0 <= 46 && c1 >= 122 && c1 <= 155) {
    const pr = latLonToPlaneRect(c0, c1, zone);
    return {
      x: Number(pr.x.toFixed(4)),
      y: Number(pr.y.toFixed(4)),
      z: Number(z.toFixed(4)),
      lat: c0,
      lon: c1,
    };
  }
  // Standard GeoJSON is [lon, lat]; if outside [-180..180, -90..90], treat as projected [Y_east, X_north]
  if (Math.abs(c0) <= 180 && Math.abs(c1) <= 90) {
    const pr = latLonToPlaneRect(c1, c0, zone);
    return {
      x: Number(pr.x.toFixed(4)),
      y: Number(pr.y.toFixed(4)),
      z: Number(z.toFixed(4)),
      lat: c1,
      lon: c0,
    };
  }
  const geo = planeRectToLatLon(c1, c0, zone);
  return {
    x: Number(c1.toFixed(4)),
    y: Number(c0.toFixed(4)),
    z: Number(z.toFixed(4)),
    lat: geo.lat,
    lon: geo.lon,
    fromPlaneRect: true,
  };
}

function applyTransformedPointProps(
  coord: GisFeatureCoord,
  props: Record<string, string | number | boolean | null>,
  zone: number
): GisFeatureCoord {
  const tX = pickPropNumberByPatterns(
    props,
    [/^(x|x座標|north|northing|北)(\(.*\))?$/],
    true
  );
  const tY = pickPropNumberByPatterns(
    props,
    [/^(y|y座標|east|easting|東)(\(.*\))?$/],
    true
  );
  const tLat = pickPropNumberByPatterns(
    props,
    [/^(緯度|latitude|lat|ido)(\(.*\))?$/],
    true
  );
  const tLon = pickPropNumberByPatterns(
    props,
    [/^(経度|longitude|lon|lng|long|keido)(\(.*\))?$/],
    true
  );
  const tZ = pickPropNumberByPatterns(
    props,
    [/^(z|z座標|h|標高|地盤高|elev|elevation|alt|altitude)(\(.*\))?$/],
    true
  );
  const nextZ = tZ !== null ? Number(tZ.toFixed(4)) : coord.z;

  if (tX !== null && tY !== null) {
    if (tX >= 20 && tX <= 46 && tY >= 122 && tY <= 155) {
      const pr = latLonToPlaneRect(tX, tY, zone);
      return {
        x: Number(pr.x.toFixed(4)),
        y: Number(pr.y.toFixed(4)),
        z: nextZ,
        lat: tX,
        lon: tY,
        usedTransformed: true,
      };
    }
    const geo = planeRectToLatLon(tX, tY, zone);
    return {
      x: Number(tX.toFixed(4)),
      y: Number(tY.toFixed(4)),
      z: nextZ,
      lat: tLat ?? geo.lat,
      lon: tLon ?? geo.lon,
      fromPlaneRect: true,
      usedTransformed: true,
    };
  }

  if (tLat !== null && tLon !== null && Math.abs(tLat) <= 90 && Math.abs(tLon) <= 180) {
    const pr = latLonToPlaneRect(tLat, tLon, zone);
    return {
      x: Number(pr.x.toFixed(4)),
      y: Number(pr.y.toFixed(4)),
      z: nextZ,
      lat: tLat,
      lon: tLon,
      usedTransformed: true,
    };
  }

  if (tZ !== null) {
    return {...coord, z: nextZ, usedTransformed: true};
  }
  return coord;
}

interface RawGeoJsonGeometry {
  type?: string;
  coordinates?: unknown;
  geometries?: RawGeoJsonGeometry[];
}

function flattenGeometry(
  geom: RawGeoJsonGeometry | null | undefined,
  layerId: string,
  baseName: string,
  code: string | undefined,
  props: Record<string, string | number | boolean | null>,
  zone: number,
  seqRef: {n: number}
): GisFeatureItem[] {
  if (!geom || typeof geom.type !== 'string') return [];
  const fallbackZ = pickFeatureElevation(props);

  const pushFeature = (
    geometryType: 'Point' | 'LineString' | 'Polygon',
    coords: GisFeatureCoord[],
    suffix = ''
  ): GisFeatureItem[] => {
    if (coords.length === 0) return [];
    seqRef.n += 1;
    const itemId = `${layerId}_f_${seqRef.n}`;
    return [
      {
        id: itemId,
        layerId,
        name: suffix ? `${baseName}${suffix}` : baseName,
        code,
        geometryType,
        coords,
        anchor: computeAnchor(geometryType, coords),
        properties: props,
      },
    ];
  };

  switch (geom.type) {
    case 'Point': {
      const c = convertGeoCoord(geom.coordinates, zone, fallbackZ);
      return c ? pushFeature('Point', [applyTransformedPointProps(c, props, zone)]) : [];
    }
    case 'MultiPoint': {
      const list = Array.isArray(geom.coordinates) ? geom.coordinates : [];
      return list.flatMap((raw, i) => {
        const c = convertGeoCoord(raw, zone, fallbackZ);
        return c
          ? pushFeature(
              'Point',
              [list.length === 1 ? applyTransformedPointProps(c, props, zone) : c],
              list.length > 1 ? `_${i + 1}` : ''
            )
          : [];
      });
    }
    case 'LineString': {
      const list = Array.isArray(geom.coordinates) ? geom.coordinates : [];
      const coords = list
        .map((r) => convertGeoCoord(r, zone, fallbackZ))
        .filter((c): c is GisFeatureCoord => !!c);
      return coords.length >= 2 ? pushFeature('LineString', coords) : [];
    }
    case 'MultiLineString': {
      const parts = Array.isArray(geom.coordinates) ? geom.coordinates : [];
      return parts.flatMap((part, idx) => {
        const arr = Array.isArray(part) ? part : [];
        const coords = arr
          .map((r) => convertGeoCoord(r, zone, fallbackZ))
          .filter((c): c is GisFeatureCoord => !!c);
        return coords.length >= 2
          ? pushFeature('LineString', coords, parts.length > 1 ? `_${idx + 1}` : '')
          : [];
      });
    }
    case 'Polygon': {
      const rings = Array.isArray(geom.coordinates) ? geom.coordinates : [];
      const outer = Array.isArray(rings[0]) ? rings[0] : [];
      const coords = outer
        .map((r) => convertGeoCoord(r, zone, fallbackZ))
        .filter((c): c is GisFeatureCoord => !!c);
      return coords.length >= 3 ? pushFeature('Polygon', coords) : [];
    }
    case 'MultiPolygon': {
      const polys = Array.isArray(geom.coordinates) ? geom.coordinates : [];
      return polys.flatMap((rings, idx) => {
        const outer = Array.isArray(rings) && Array.isArray(rings[0]) ? rings[0] : [];
        const coords = outer
          .map((r) => convertGeoCoord(r, zone, fallbackZ))
          .filter((c): c is GisFeatureCoord => !!c);
        return coords.length >= 3
          ? pushFeature('Polygon', coords, polys.length > 1 ? `_${idx + 1}` : '')
          : [];
      });
    }
    case 'GeometryCollection': {
      const geoms = Array.isArray(geom.geometries) ? geom.geometries : [];
      return geoms.flatMap((g, idx) =>
        flattenGeometry(
          g,
          layerId,
          geoms.length > 1 ? `${baseName}_${idx + 1}` : baseName,
          code,
          props,
          zone,
          seqRef
        )
      );
    }
    default:
      return [];
  }
}

export function parseGeoJsonToGisLayer(
  fileName: string,
  text: string,
  zone: number,
  color?: string
): GisLayer {
  const clean = text.replace(/^\uFEFF/, '').trim();
  const parsed = JSON.parse(clean) as {
    type?: string;
    features?: Array<{
      id?: string | number;
      properties?: unknown;
      geometry?: RawGeoJsonGeometry | null;
    }>;
    id?: string | number;
    properties?: unknown;
    geometry?: RawGeoJsonGeometry | null;
  } & RawGeoJsonGeometry;

  const layerId = `gis_gj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const rawFeatures =
    parsed.type === 'FeatureCollection' && Array.isArray(parsed.features)
      ? parsed.features
      : parsed.type === 'Feature'
      ? [parsed]
      : [{properties: {}, geometry: parsed as RawGeoJsonGeometry}];

  const items: GisFeatureItem[] = [];
  const seqRef = {n: 0};

  rawFeatures.forEach((feat, idx) => {
    const props = toPropRecord(feat.properties);
    const geomType = feat.geometry?.type ?? '';
    const isPoly = geomType === 'Polygon' || geomType === 'MultiPolygon';
    const {lot, landUse} = extractGisLotInfo(props);
    const name = pickFeatureName(props, `GIS-${idx + 1}`, feat.id, isPoly);
    const codeVal =
      props.code ??
      props['コード'] ??
      props['種別'] ??
      (landUse || undefined) ??
      props.category ??
      props.type ??
      (lot && name !== lot ? `地番:${lot}` : undefined);
    const code = codeVal !== undefined && codeVal !== null && String(codeVal).trim() !== ''
      ? String(codeVal).trim()
      : undefined;
    const extracted = flattenGeometry(feat.geometry, layerId, name, code, props, zone, seqRef);
    items.push(...extracted);
  });

  if (items.length === 0) {
    throw new Error('GeoJSON内に有効な地物（Point / LineString / Polygon）が見つかりませんでした');
  }

  const transformedCount = items.filter((it) => it.anchor.usedTransformed).length;

  return {
    id: layerId,
    name: fileName.replace(/\.(geo)?json$/i, ''),
    kind: 'geojson',
    visible: true,
    opacity: 0.9,
    color: color ?? pickNextGisColor(0),
    createdAt: new Date().toISOString(),
    bounds: computeBoundsFromFeatures(items),
    features: items,
    transformedCount,
  };
}

export function parseCsvToGisLayer(
  fileName: string,
  text: string,
  zone: number,
  coordMode: CsvCoordMode = 'auto',
  color?: string
): {layer: GisLayer; detectedMode: 'wgs84' | 'plane_rect'; transformedCount: number} {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  if (lines.length === 0) {
    throw new Error('CSVファイルにデータ行がありません');
  }

  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  const rows = lines.map((l) => splitCsvRow(l, delimiter));
  const firstRow = rows[0];
  const normHeaders = firstRow.map((h) => normalizeHeaderKey(h));

  const headerLooksText = firstRow.some(
    (cell) =>
      /[a-zA-Z\u3040-\u30ff\u4e00-\u9faf]/.test(cell) &&
      Number.isNaN(Number(cell))
  );

  const findColExactOrIncludes = (
    patterns: RegExp[],
    mode: 'transformed' | 'non_before' | 'any'
  ): number => {
    if (!headerLooksText) return -1;
    for (let i = 0; i < normHeaders.length; i++) {
      const h = normHeaders[i];
      if (mode === 'transformed' && !isTransformedKey(h)) continue;
      if (mode === 'non_before' && (isBeforeTransformKey(h) || isTransformedKey(h))) continue;
      const stripped = h.replace(/変換後|変換前|補正後|補正前|transformed|original/g, '');
      if (patterns.some((re) => re.test(h) || re.test(stripped))) {
        return i;
      }
    }
    return -1;
  };

  const findGeneralCol = (candidates: string[]): number => {
    if (!headerLooksText) return -1;
    const nonBefore = normHeaders.findIndex(
      (h) => !isBeforeTransformKey(h) && candidates.some((c) => h === c || h.includes(c))
    );
    if (nonBefore >= 0) return nonBefore;
    return normHeaders.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));
  };

  let nameCol = findGeneralCol([
    '点名',
    '測点名',
    '基準点名',
    '筆界点番号',
    '筆界点名',
    'ポイント名',
    '名称',
    'name',
    'pointname',
    'ptname',
    'point',
    'pt',
    'label',
    'title',
    '地番',
    '番地',
    'chiban',
    'lot',
    'id',
    'no',
    '番号',
  ]);
  const lotCol = findGeneralCol(['地番', '番地', 'chiban', 'lot', 'parcel', '筆番号', '筆id']);
  const codeCol = findGeneralCol(['コード', 'code', '地目', '種別', 'type', 'category', '備考', 'note']);

  const latPatterns = [/^(緯度|latitude|lat|ido)(\(.*\))?$/, /緯度|latitude/];
  const lonPatterns = [/^(経度|longitude|lon|lng|long|keido)(\(.*\))?$/, /経度|longitude/];
  const xPatterns = [/^(x|x座標|x\(北\)|north|northing|北)(\(.*\))?$/, /^x座標/, /north/];
  const yPatterns = [/^(y|y座標|y\(東\)|east|easting|東)(\(.*\))?$/, /^y座標/, /east/];
  const zPatterns = [/^(z|z座標|h|標高|地盤高|elev|elevation|alt|altitude)(\(.*\))?$/, /標高|地盤高|elev/];

  // Prioritize 変換後 (transformed) columns explicitly
  const afterLatCol = findColExactOrIncludes(latPatterns, 'transformed');
  const afterLonCol = findColExactOrIncludes(lonPatterns, 'transformed');
  const afterXCol = findColExactOrIncludes(xPatterns, 'transformed');
  const afterYCol = findColExactOrIncludes(yPatterns, 'transformed');
  const afterZCol = findColExactOrIncludes(zPatterns, 'transformed');

  // Fallback original / standard columns (preferring non-変換前 over 変換前)
  let latCol = findColExactOrIncludes(latPatterns, 'non_before');
  if (latCol < 0) latCol = findColExactOrIncludes(latPatterns, 'any');
  let lonCol = findColExactOrIncludes(lonPatterns, 'non_before');
  if (lonCol < 0) lonCol = findColExactOrIncludes(lonPatterns, 'any');
  let xCol = findColExactOrIncludes(xPatterns, 'non_before');
  if (xCol < 0) xCol = findColExactOrIncludes(xPatterns, 'any');
  let yCol = findColExactOrIncludes(yPatterns, 'non_before');
  if (yCol < 0) yCol = findColExactOrIncludes(yPatterns, 'any');
  let zCol = findColExactOrIncludes(zPatterns, 'non_before');
  if (zCol < 0) zCol = findColExactOrIncludes(zPatterns, 'any');

  const dataRows = headerLooksText ? rows.slice(1) : rows;
  const headers = headerLooksText
    ? firstRow
    : firstRow.map((_, idx) => `col_${idx + 1}`);

  if (dataRows.length === 0) {
    throw new Error('CSVファイルに座標データ行がありません');
  }

  // Heuristic fallback when header names are generic or missing
  if (
    afterLatCol < 0 &&
    afterLonCol < 0 &&
    afterXCol < 0 &&
    afterYCol < 0 &&
    latCol < 0 &&
    lonCol < 0 &&
    xCol < 0 &&
    yCol < 0
  ) {
    const sample = dataRows[0];
    const numIndices = sample
      .map((v, idx) => ({idx, num: parseFloat(v)}))
      .filter((item) => Number.isFinite(item.num));

    if (numIndices.length < 2) {
      throw new Error('CSVから座標列を認識できませんでした');
    }
    if (nameCol < 0 && numIndices[0].idx > 0) {
      nameCol = 0;
    }
    const cA = numIndices[0];
    const cB = numIndices[1];
    const aIsLat = cA.num >= 20 && cA.num <= 46;
    const bIsLon = cB.num >= 122 && cB.num <= 155;
    const aIsLon = cA.num >= 122 && cA.num <= 155;
    const bIsLat = cB.num >= 20 && cB.num <= 46;

    if (coordMode === 'wgs84' || (coordMode === 'auto' && ((aIsLat && bIsLon) || (aIsLon && bIsLat)))) {
      if (aIsLon && bIsLat && !(aIsLat && bIsLon)) {
        lonCol = cA.idx;
        latCol = cB.idx;
      } else {
        latCol = cA.idx;
        lonCol = cB.idx;
      }
    } else {
      xCol = cA.idx;
      yCol = cB.idx;
    }
    if (zCol < 0 && numIndices.length >= 3) {
      zCol = numIndices[2].idx;
    }
  }

  const layerId = `gis_csv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const items: GisFeatureItem[] = [];
  let usedWgs84Count = 0;
  let usedPlaneRectCount = 0;
  let transformedCount = 0;

  const buildLatLonCoord = (
    latVal: number,
    lonVal: number,
    zVal: number,
    usedTransformed: boolean
  ): GisFeatureCoord | null => {
    let lat = latVal;
    let lon = lonVal;
    if (lat > 90 && lon <= 90) {
      const tmp = lat;
      lat = lon;
      lon = tmp;
    }
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    const pr = latLonToPlaneRect(lat, lon, zone);
    usedWgs84Count += 1;
    return {
      x: Number(pr.x.toFixed(4)),
      y: Number(pr.y.toFixed(4)),
      z: Number(zVal.toFixed(4)),
      lat,
      lon,
      usedTransformed,
    };
  };

  const buildPlaneRectCoord = (
    xVal: number,
    yVal: number,
    zVal: number,
    usedTransformed: boolean,
    explicitLat?: number | null,
    explicitLon?: number | null
  ): GisFeatureCoord => {
    const geo = planeRectToLatLon(xVal, yVal, zone);
    usedPlaneRectCount += 1;
    return {
      x: Number(xVal.toFixed(4)),
      y: Number(yVal.toFixed(4)),
      z: Number(zVal.toFixed(4)),
      lat: explicitLat ?? geo.lat,
      lon: explicitLon ?? geo.lon,
      fromPlaneRect: true,
      usedTransformed,
    };
  };

  dataRows.forEach((cols, rowIdx) => {
    const props: Record<string, string | number | boolean | null> = {};
    cols.forEach((val, ci) => {
      const hName = headers[ci] || `col_${ci + 1}`;
      const num = parseFloat(val);
      props[hName] = val !== '' && !Number.isNaN(num) && /^-?\d+(\.\d+)?$/.test(val) ? num : val;
    });

    const lotVal = lotCol >= 0 && cols[lotCol] ? cols[lotCol].trim() : '';
    const rawName =
      nameCol >= 0 && cols[nameCol]
        ? cols[nameCol].trim()
        : lotVal || `CSV-${rowIdx + 1}`;
    const rawCode =
      codeCol >= 0 && cols[codeCol]
        ? cols[codeCol].trim()
        : lotVal && rawName !== lotVal
        ? `地番:${lotVal}`
        : 'GIS-CSV';

    const afterZ = afterZCol >= 0 ? parseFiniteNum(cols[afterZCol]) : null;
    const baseZ = zCol >= 0 ? parseFiniteNum(cols[zCol]) : null;
    const z = afterZ ?? baseZ ?? 0;

    const aLat = afterLatCol >= 0 ? parseFiniteNum(cols[afterLatCol]) : null;
    const aLon = afterLonCol >= 0 ? parseFiniteNum(cols[afterLonCol]) : null;
    const aX = afterXCol >= 0 ? parseFiniteNum(cols[afterXCol]) : null;
    const aY = afterYCol >= 0 ? parseFiniteNum(cols[afterYCol]) : null;

    let coord: GisFeatureCoord | null = null;

    // 1) Prefer 変換後 coordinates whenever available on this row
    if (coordMode === 'wgs84' && aLat !== null && aLon !== null) {
      coord = buildLatLonCoord(aLat, aLon, z, true);
    } else if (coordMode === 'plane_rect' && aX !== null && aY !== null) {
      coord = buildPlaneRectCoord(aX, aY, z, true, aLat, aLon);
    } else if (aX !== null && aY !== null) {
      // Auto mode with 変換後X/Y: detect if actually WGS84 lat/lon or Plane Rect
      if (aX >= 20 && aX <= 46 && aY >= 122 && aY <= 155) {
        coord = buildLatLonCoord(aX, aY, z, true);
      } else if (aY >= 20 && aY <= 46 && aX >= 122 && aX <= 155) {
        coord = buildLatLonCoord(aY, aX, z, true);
      } else {
        coord = buildPlaneRectCoord(aX, aY, z, true, aLat, aLon);
      }
    } else if (aLat !== null && aLon !== null) {
      coord = buildLatLonCoord(aLat, aLon, z, true);
    }

    // 2) Fallback to standard/non-transformed columns if no 変換後 values on this row
    if (!coord) {
      const sLat = latCol >= 0 ? parseFiniteNum(cols[latCol]) : null;
      const sLon = lonCol >= 0 ? parseFiniteNum(cols[lonCol]) : null;
      const sX = xCol >= 0 ? parseFiniteNum(cols[xCol]) : null;
      const sY = yCol >= 0 ? parseFiniteNum(cols[yCol]) : null;

      if (coordMode === 'wgs84') {
        const lat = sLat ?? sY ?? parseFiniteNum(cols[1]);
        const lon = sLon ?? sX ?? parseFiniteNum(cols[2]);
        if (lat !== null && lon !== null) {
          coord = buildLatLonCoord(lat, lon, z, afterZ !== null);
        }
      } else if (coordMode === 'plane_rect') {
        const x = sX ?? sLat ?? parseFiniteNum(cols[1]);
        const y = sY ?? sLon ?? parseFiniteNum(cols[2]);
        if (x !== null && y !== null) {
          coord = buildPlaneRectCoord(x, y, z, afterZ !== null);
        }
      } else if (sLat !== null && sLon !== null) {
        coord = buildLatLonCoord(sLat, sLon, z, afterZ !== null);
      } else if (sX !== null && sY !== null) {
        if (sX >= 20 && sX <= 46 && sY >= 122 && sY <= 155) {
          coord = buildLatLonCoord(sX, sY, z, afterZ !== null);
        } else if (sY >= 20 && sY <= 46 && sX >= 122 && sX <= 155) {
          coord = buildLatLonCoord(sY, sX, z, afterZ !== null);
        } else {
          coord = buildPlaneRectCoord(sX, sY, z, afterZ !== null);
        }
      }
    }

    if (!coord) return;
    if (coord.usedTransformed) transformedCount += 1;

    items.push({
      id: `${layerId}_r_${rowIdx}`,
      layerId,
      name: rawName,
      code: rawCode,
      geometryType: 'Point',
      coords: [coord],
      anchor: coord,
      properties: props,
    });
  });

  if (items.length === 0) {
    throw new Error('有効な座標行を読み取れませんでした（列構成・座標系を確認してください）');
  }

  const resolvedMode: 'wgs84' | 'plane_rect' =
    usedPlaneRectCount >= usedWgs84Count ? 'plane_rect' : 'wgs84';

  return {
    layer: {
      id: layerId,
      name: fileName.replace(/\.(csv|txt)$/i, ''),
      kind: 'csv',
      visible: true,
      opacity: 0.95,
      color: color ?? pickNextGisColor(1),
      createdAt: new Date().toISOString(),
      bounds: computeBoundsFromFeatures(items),
      features: items,
      transformedCount,
    },
    detectedMode: resolvedMode,
    transformedCount,
  };
}

// =========================================================================
// PMTiles Runtime Registry, Cache, Tile Loader (Raster & Vector MVT)
// =========================================================================

const pmtilesRegistry = new Map<string, PMTiles>();
const rasterUrlCache = new Map<string, string | null>(); // key -> objectURL | null (missing tile)
const rasterPending = new Map<string, Promise<string | null>>();
const vectorTileCache = new Map<string, GisFeatureItem[]>();
const vectorPending = new Map<string, Promise<GisFeatureItem[]>>();

export function getPmtilesInstance(layerId: string): PMTiles | undefined {
  return pmtilesRegistry.get(layerId);
}

export function unregisterPmtilesLayer(layerId: string): void {
  pmtilesRegistry.delete(layerId);
  const prefix = `${layerId}:`;
  for (const [k, url] of rasterUrlCache.entries()) {
    if (k.startsWith(prefix)) {
      if (url) URL.revokeObjectURL(url);
      rasterUrlCache.delete(k);
    }
  }
  for (const k of vectorTileCache.keys()) {
    if (k.startsWith(prefix)) {
      vectorTileCache.delete(k);
    }
  }
}

function buildPmtilesBoundsInZone(
  minLat: number,
  minLon: number,
  maxLat: number,
  maxLon: number,
  centerLat: number,
  centerLon: number,
  zone: number
): GisLayerBounds {
  // Clamp extreme global bounds (e.g. -85..85 / -180..180) around center so Gauss-Krüger projection remains valid
  const safeMinLat = Math.max(centerLat - 3, Math.max(-85, Math.min(85, minLat)));
  const safeMaxLat = Math.min(centerLat + 3, Math.max(-85, Math.min(85, maxLat)));
  const safeMinLon = Math.max(centerLon - 3, Math.max(-180, Math.min(180, minLon)));
  const safeMaxLon = Math.min(centerLon + 3, Math.max(-180, Math.min(180, maxLon)));

  const sw = latLonToPlaneRect(safeMinLat, safeMinLon, zone);
  const ne = latLonToPlaneRect(safeMaxLat, safeMaxLon, zone);
  return {
    minX: Math.min(sw.x, ne.x),
    maxX: Math.max(sw.x, ne.x),
    minY: Math.min(sw.y, ne.y),
    maxY: Math.max(sw.y, ne.y),
    minLat: safeMinLat,
    maxLat: safeMaxLat,
    minLon: safeMinLon,
    maxLon: safeMaxLon,
  };
}

async function initPmtilesLayer(
  pmtiles: PMTiles,
  layerId: string,
  layerName: string,
  zone: number,
  sourceMeta: {sourceType: 'file' | 'url'; sourceUrl?: string; fileSizeBytes?: number},
  color?: string
): Promise<GisLayer> {
  const header = await pmtiles.getHeader();
  let vectorLayers: string[] | undefined;
  let metaFormat = '';
  try {
    const meta = (await pmtiles.getMetadata()) as {
      vector_layers?: Array<{id?: string}>;
      format?: string;
    } | null;
    if (meta) {
      if (Array.isArray(meta.vector_layers)) {
        vectorLayers = meta.vector_layers
          .map((vl) => vl.id)
          .filter((id): id is string => typeof id === 'string');
      }
      if (typeof meta.format === 'string') {
        metaFormat = meta.format.toLowerCase();
      }
    }
  } catch {
    // metadata optional
  }

  const tileType: 'mvt' | 'raster' | 'unknown' =
    header.tileType === TileType.Mvt ||
    (header.tileType === TileType.Unknown &&
      ((vectorLayers && vectorLayers.length > 0) || metaFormat === 'pbf' || metaFormat === 'mvt'))
      ? 'mvt'
      : header.tileType === TileType.Png ||
        header.tileType === TileType.Jpeg ||
        header.tileType === TileType.Webp ||
        header.tileType === TileType.Avif
      ? 'raster'
      : 'unknown';

  const hasValidCenter =
    Number.isFinite(header.centerLat) &&
    Number.isFinite(header.centerLon) &&
    !(header.centerLat === 0 && header.centerLon === 0 && (header.minLat !== 0 || header.maxLat !== 0));
  const centerLat = hasValidCenter ? header.centerLat : (header.minLat + header.maxLat) / 2;
  const centerLon = hasValidCenter ? header.centerLon : (header.minLon + header.maxLon) / 2;

  pmtilesRegistry.set(layerId, pmtiles);

  return {
    id: layerId,
    name: layerName,
    kind: 'pmtiles',
    visible: true,
    opacity: tileType === 'raster' ? 0.78 : 0.92,
    color: color ?? pickNextGisColor(2),
    createdAt: new Date().toISOString(),
    bounds: buildPmtilesBoundsInZone(
      header.minLat,
      header.minLon,
      header.maxLat,
      header.maxLon,
      centerLat,
      centerLon,
      zone
    ),
    features: [],
    pmtilesMeta: {
      tileType,
      minZoom: header.minZoom,
      maxZoom: header.maxZoom,
      centerLat,
      centerLon,
      vectorLayers,
      ...sourceMeta,
    },
  };
}

export async function loadPmtilesFromFile(
  file: File,
  zone: number,
  color?: string
): Promise<GisLayer> {
  const layerId = `gis_pm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const pmtiles = new PMTiles(new FileSource(file));
  const layer = await initPmtilesLayer(
    pmtiles,
    layerId,
    file.name.replace(/\.pmtiles$/i, ''),
    zone,
    {sourceType: 'file', fileSizeBytes: file.size},
    color
  );
  await savePmtilesBlobToIdb(layerId, file.name, file);
  return layer;
}

export async function loadPmtilesFromUrl(
  url: string,
  zone: number,
  color?: string
): Promise<GisLayer> {
  const trimmed = url.trim();
  const layerId = `gis_pm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const pmtiles = new PMTiles(new FetchSource(trimmed));
  const urlName = trimmed.split('/').pop()?.split('?')[0] || 'PMTiles(URL)';
  return initPmtilesLayer(
    pmtiles,
    layerId,
    urlName.replace(/\.pmtiles$/i, ''),
    zone,
    {sourceType: 'url', sourceUrl: trimmed},
    color
  );
}

export async function ensurePmtilesRestored(layer: GisLayer): Promise<PMTiles | null> {
  if (layer.kind !== 'pmtiles') return null;
  const existing = pmtilesRegistry.get(layer.id);
  if (existing) return existing;

  if (layer.pmtilesMeta?.sourceType === 'url' && layer.pmtilesMeta.sourceUrl) {
    const pm = new PMTiles(new FetchSource(layer.pmtilesMeta.sourceUrl));
    pmtilesRegistry.set(layer.id, pm);
    return pm;
  }

  const stored = await loadPmtilesBlobFromIdb(layer.id);
  if (stored) {
    const file = new File([stored.blob], stored.fileName);
    const pm = new PMTiles(new FileSource(file));
    pmtilesRegistry.set(layer.id, pm);
    return pm;
  }
  return null;
}

export function getCachedRasterTileUrl(
  layerId: string,
  z: number,
  tx: number,
  ty: number
): string | null | undefined {
  return rasterUrlCache.get(`${layerId}:${z}:${tx}:${ty}`);
}

export async function fetchPmtilesRasterTile(
  layer: GisLayer,
  z: number,
  tx: number,
  ty: number
): Promise<string | null> {
  const key = `${layer.id}:${z}:${tx}:${ty}`;
  if (rasterUrlCache.has(key)) {
    return rasterUrlCache.get(key) ?? null;
  }
  const inFlight = rasterPending.get(key);
  if (inFlight) return inFlight;

  const task = (async () => {
    try {
      const pm = await ensurePmtilesRestored(layer);
      if (!pm) return null;
      const res = await pm.getZxy(z, tx, ty);
      if (!res || !res.data || res.data.byteLength === 0) {
        rasterUrlCache.set(key, null);
        return null;
      }
      const blob = new Blob([res.data]);
      const objUrl = URL.createObjectURL(blob);
      rasterUrlCache.set(key, objUrl);
      return objUrl;
    } catch {
      rasterUrlCache.set(key, null);
      return null;
    } finally {
      rasterPending.delete(key);
    }
  })();

  rasterPending.set(key, task);
  return task;
}

export function getCachedVectorTileFeatures(
  layerId: string,
  z: number,
  tx: number,
  ty: number,
  zone: number
): GisFeatureItem[] | undefined {
  return vectorTileCache.get(`${layerId}:${zone}:${z}:${tx}:${ty}`);
}

export function getCachedVectorFeaturesForLayer(
  layerId: string,
  zone: number,
  maxCount = 2000
): GisFeatureItem[] {
  const prefix = `${layerId}:${zone}:`;
  const out: GisFeatureItem[] = [];
  const seen = new Set<string>();
  for (const [key, list] of vectorTileCache.entries()) {
    if (!key.startsWith(prefix)) continue;
    for (const item of list) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
      if (out.length >= maxCount) return out;
    }
  }
  return out;
}

export async function probePmtilesSampleLabels(
  layer: GisLayer,
  zone: number,
  limit = 4
): Promise<string[]> {
  if (layer.kind !== 'pmtiles' || layer.pmtilesMeta?.tileType !== 'mvt') return [];
  const meta = layer.pmtilesMeta;
  const z = Math.max(meta.minZoom, Math.min(meta.maxZoom, meta.maxZoom));
  const lat = Math.max(-85, Math.min(85, meta.centerLat));
  const lon = Math.max(-180, Math.min(180, meta.centerLon));
  const n = Math.pow(2, z);
  const tx = Math.max(0, Math.min(n - 1, Math.floor(((lon + 180) / 360) * n)));
  const rad = (lat * Math.PI) / 180;
  const ty = Math.max(
    0,
    Math.min(n - 1, Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n))
  );
  const feats = await fetchPmtilesVectorTile(layer, z, tx, ty, zone);
  const labels: string[] = [];
  const seen = new Set<string>();
  for (const f of feats) {
    const lbl = formatGisFeatureLabel(f).trim();
    if (!lbl || isGenericFallbackName(lbl, f.properties) || seen.has(lbl)) continue;
    seen.add(lbl);
    labels.push(lbl);
    if (labels.length >= limit) break;
  }
  return labels;
}

const MAX_VECTOR_TILE_CACHE = 120;

function setVectorTileCache(key: string, items: GisFeatureItem[]): void {
  if (vectorTileCache.has(key)) {
    vectorTileCache.delete(key);
  }
  vectorTileCache.set(key, items);
  while (vectorTileCache.size > MAX_VECTOR_TILE_CACHE) {
    const oldestKey = vectorTileCache.keys().next().value;
    if (oldestKey === undefined) break;
    vectorTileCache.delete(oldestKey);
  }
}

export async function fetchPmtilesVectorTile(
  layer: GisLayer,
  z: number,
  tx: number,
  ty: number,
  zone: number
): Promise<GisFeatureItem[]> {
  const key = `${layer.id}:${zone}:${z}:${tx}:${ty}`;
  const cached = vectorTileCache.get(key);
  if (cached) {
    // Refresh LRU order on hit
    vectorTileCache.delete(key);
    vectorTileCache.set(key, cached);
    return cached;
  }

  const inFlight = vectorPending.get(key);
  if (inFlight) return inFlight;

  const task = (async () => {
    try {
      const pm = await ensurePmtilesRestored(layer);
      if (!pm) return [];
      const res = await pm.getZxy(z, tx, ty);
      if (!res || !res.data || res.data.byteLength === 0) {
        setVectorTileCache(key, []);
        return [];
      }

      const vt = new VectorTile(new PbfReader(new Uint8Array(res.data)));
      const out: GisFeatureItem[] = [];
      const seqRef = {n: 0};

      for (const [mvtLayerName, mvtLayer] of Object.entries(vt.layers)) {
        const total = mvtLayer.length;
        const limit = Math.min(total, 1500);
        // Process point features first so survey/control points are never truncated on dense tiles
        const processIndex = (i: number) => {
          const rawFeat = mvtLayer.feature(i);
          const geo = rawFeat.toGeoJSON(tx, ty, z) as {
            id?: string | number;
            properties?: unknown;
            geometry?: RawGeoJsonGeometry;
          };
          const props = toPropRecord(geo.properties ?? rawFeat.properties);
          if (!props._layer) {
            props._layer = mvtLayerName;
          }
          const isPoly =
            rawFeat.type === 3 ||
            geo.geometry?.type === 'Polygon' ||
            geo.geometry?.type === 'MultiPolygon';
          const fallbackName = `${mvtLayerName}_${i + 1}`;
          const name = pickFeatureName(props, fallbackName, geo.id ?? rawFeat.id, isPoly);
          const {lot} = extractGisLotInfo(props);
          const featureCode =
            findFirstPropString(props, GIS_CODE_KEYS) ||
            (lot ? `地番:${lot}` : mvtLayerName);
          const extracted = flattenGeometry(
            geo.geometry,
            layer.id,
            name,
            featureCode,
            props,
            zone,
            seqRef
          );
          for (const item of extracted) {
            item.id = `${layer.id}_mvt_${z}_${tx}_${ty}_${mvtLayerName}_${i}_${item.id}`;
            getGisFeatureBBox(item);
            out.push(item);
          }
        };

        const nonPointIndices: number[] = [];
        let processed = 0;
        for (let i = 0; i < total && processed < limit; i++) {
          const rawFeat = mvtLayer.feature(i);
          if (rawFeat.type === 1) {
            processIndex(i);
            processed++;
          } else {
            nonPointIndices.push(i);
          }
        }
        for (let k = 0; k < nonPointIndices.length && processed < limit; k++) {
          processIndex(nonPointIndices[k]);
          processed++;
        }
      }

      setVectorTileCache(key, out);
      return out;
    } catch (err) {
      console.warn('PMTiles vector tile decode/fetch error:', layer.name, {z, tx, ty}, err);
      return [];
    } finally {
      vectorPending.delete(key);
    }
  })();

  vectorPending.set(key, task);
  return task;
}

export function reprojectGisLayersToZone(layers: GisLayer[], zone: number): GisLayer[] {
  return layers.map((layer) => {
    if (layer.kind === 'pmtiles') {
      if (layer.pmtilesMeta && layer.bounds?.minLat !== undefined && layer.bounds?.maxLat !== undefined) {
        return {
          ...layer,
          bounds: buildPmtilesBoundsInZone(
            layer.bounds.minLat,
            layer.bounds.minLon ?? layer.pmtilesMeta.centerLon,
            layer.bounds.maxLat,
            layer.bounds.maxLon ?? layer.pmtilesMeta.centerLon,
            layer.pmtilesMeta.centerLat,
            layer.pmtilesMeta.centerLon,
            zone
          ),
        };
      }
      return layer;
    }

    const updatedFeatures = layer.features.map((f) => {
      const updatedCoords = f.coords.map((c) => {
        if (!c.fromPlaneRect && c.lat !== undefined && c.lon !== undefined) {
          const pr = latLonToPlaneRect(c.lat, c.lon, zone);
          return {
            ...c,
            x: Number(pr.x.toFixed(4)),
            y: Number(pr.y.toFixed(4)),
          };
        }
        return c;
      });
      return {
        ...f,
        coords: updatedCoords,
        anchor: computeAnchor(f.geometryType, updatedCoords),
      };
    });

    return {
      ...layer,
      features: updatedFeatures,
      bounds: computeBoundsFromFeatures(updatedFeatures),
    };
  });
}

export function gisFeatureToSurveyPoint(
  feature: GisFeatureItem,
  options?: {
    customName?: string;
    customZ?: number;
    vertexIndex?: number | null;
    pointType?: PointType;
    preferredLabelField?: string;
  }
): Omit<SurveyPoint, 'id' | 'createdAt'> {
  const coord =
    options?.vertexIndex !== undefined &&
    options?.vertexIndex !== null &&
    feature.coords[options.vertexIndex]
      ? feature.coords[options.vertexIndex]
      : feature.anchor;

  const baseName =
    options?.customName?.trim() ||
    formatGisFeatureLabel(feature, options?.preferredLabelField) ||
    'GIS点';
  const zVal =
    options?.customZ !== undefined && Number.isFinite(options.customZ)
      ? options.customZ
      : coord.z;

  const {lot, address, landUse, areaText} = extractGisLotInfo(feature.properties);
  const rawNote = findFirstPropString(feature.properties, ['備考', 'note', 'NOTE', 'memo', 'MEMO']);
  const noteParts: string[] = [];
  if (lot) noteParts.push(`地番:${lot}`);
  if (address) noteParts.push(address);
  if (landUse) noteParts.push(`地目:${landUse}`);
  if (areaText) noteParts.push(`地積:${areaText}`);
  if (rawNote) noteParts.push(rawNote);
  if (coord.usedTransformed) noteParts.push('変換後座標採用');
  if (coord.lat !== undefined && coord.lon !== undefined) {
    noteParts.push(`WGS84 ${coord.lat.toFixed(6)}, ${coord.lon.toFixed(6)}`);
  }

  return {
    name: baseName,
    x: Number(coord.x.toFixed(4)),
    y: Number(coord.y.toFixed(4)),
    z: Number(zVal.toFixed(4)),
    code: feature.code || (lot ? `地番:${lot}` : 'GIS既知点'),
    type: options?.pointType ?? 'control',
    note: noteParts.length > 0 ? noteParts.join(' · ') : undefined,
  };
}

// =========================================================================
// IndexedDB Storage for GIS Layers & PMTiles Blobs
// =========================================================================

const IDB_NAME = 's5_sokurimo_gis_db_v1';
const IDB_VERSION = 1;
const STORE_JOB_LAYERS = 'job_layers';
const STORE_PMTILES_BLOBS = 'pmtiles_blobs';

function openGisDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_JOB_LAYERS)) {
        db.createObjectStore(STORE_JOB_LAYERS);
      }
      if (!db.objectStoreNames.contains(STORE_PMTILES_BLOBS)) {
        db.createObjectStore(STORE_PMTILES_BLOBS);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const GLOBAL_GIS_LAYERS_KEY = '__global__';

export function mergeGisLayersUnique(lists: GisLayer[][]): GisLayer[] {
  const seen = new Set<string>();
  const out: GisLayer[] = [];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const layer of list) {
      if (!layer || typeof layer.id !== 'string' || seen.has(layer.id)) continue;
      seen.add(layer.id);
      out.push(layer);
    }
  }
  return out;
}

export async function saveGlobalGisLayersToIdb(layers: GisLayer[]): Promise<void> {
  try {
    const db = await openGisDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_JOB_LAYERS, 'readwrite');
      tx.objectStore(STORE_JOB_LAYERS).put(layers, GLOBAL_GIS_LAYERS_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore storage errors
  }
}

export async function loadGlobalGisLayersFromIdb(): Promise<GisLayer[]> {
  try {
    const db = await openGisDb();
    const {globalLayers, allLegacy} = await new Promise<{
      globalLayers: GisLayer[] | null;
      allLegacy: GisLayer[][];
    }>((resolve, reject) => {
      const tx = db.transaction(STORE_JOB_LAYERS, 'readonly');
      const store = tx.objectStore(STORE_JOB_LAYERS);
      const reqGlobal = store.get(GLOBAL_GIS_LAYERS_KEY);
      const reqKeys = store.getAllKeys();
      const reqVals = store.getAll();
      let g: GisLayer[] | null = null;
      let keys: IDBValidKey[] = [];
      let vals: unknown[] = [];
      reqGlobal.onsuccess = () => {
        g = Array.isArray(reqGlobal.result) ? (reqGlobal.result as GisLayer[]) : null;
      };
      reqKeys.onsuccess = () => {
        keys = reqKeys.result ?? [];
      };
      reqVals.onsuccess = () => {
        vals = reqVals.result ?? [];
      };
      tx.oncomplete = () => {
        const legacy: GisLayer[][] = [];
        for (let i = 0; i < keys.length; i++) {
          if (keys[i] === GLOBAL_GIS_LAYERS_KEY) continue;
          const v = vals[i];
          if (Array.isArray(v) && v.length > 0) {
            legacy.push(v as GisLayer[]);
          }
        }
        resolve({globalLayers: g, allLegacy: legacy});
      };
      tx.onerror = () => reject(tx.error);
    });

    if (globalLayers !== null) {
      // If legacy per-job layers exist that aren't in global yet, leave global authoritative
      db.close();
      return globalLayers;
    }

    const migrated = mergeGisLayersUnique(allLegacy);
    if (migrated.length > 0) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_JOB_LAYERS, 'readwrite');
        tx.objectStore(STORE_JOB_LAYERS).put(migrated, GLOBAL_GIS_LAYERS_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
    db.close();
    return migrated;
  } catch {
    return [];
  }
}

export async function saveJobGisLayersToIdb(jobId: string, layers: GisLayer[]): Promise<void> {
  try {
    const db = await openGisDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_JOB_LAYERS, 'readwrite');
      tx.objectStore(STORE_JOB_LAYERS).put(layers, jobId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore storage errors
  }
}

export async function loadJobGisLayersFromIdb(jobId: string): Promise<GisLayer[]> {
  try {
    const db = await openGisDb();
    const res = await new Promise<GisLayer[]>((resolve, reject) => {
      const tx = db.transaction(STORE_JOB_LAYERS, 'readonly');
      const req = tx.objectStore(STORE_JOB_LAYERS).get(jobId);
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return [];
  }
}

export async function savePmtilesBlobToIdb(
  layerId: string,
  fileName: string,
  blob: Blob
): Promise<void> {
  try {
    const db = await openGisDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PMTILES_BLOBS, 'readwrite');
      tx.objectStore(STORE_PMTILES_BLOBS).put({fileName, blob}, layerId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore quota errors
  }
}

export async function loadPmtilesBlobFromIdb(
  layerId: string
): Promise<{fileName: string; blob: Blob} | null> {
  try {
    const db = await openGisDb();
    const res = await new Promise<{fileName: string; blob: Blob} | null>((resolve, reject) => {
      const tx = db.transaction(STORE_PMTILES_BLOBS, 'readonly');
      const req = tx.objectStore(STORE_PMTILES_BLOBS).get(layerId);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}

export async function deletePmtilesBlobFromIdb(layerId: string): Promise<void> {
  try {
    const db = await openGisDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PMTILES_BLOBS, 'readwrite');
      tx.objectStore(STORE_PMTILES_BLOBS).delete(layerId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}
