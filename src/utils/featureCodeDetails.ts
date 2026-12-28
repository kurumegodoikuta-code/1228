/**
 * Surveying sub-specification presets keyed by parent feature code (点コード).
 * Composed into a single string (e.g. "マンホール 下水φ600", "側溝 300×300内側")
 * so exports, plan labels, and fieldbook records preserve the detail cleanly.
 */
export const FEATURE_CODE_DETAIL_PRESETS: Record<string, string[]> = {
  マンホール: [
    '下水φ600',
    '下水φ750',
    '下水φ900',
    '下水φ1200',
    '下水φ1500',
    '雨水φ600',
    '雨水φ900',
    '雨水φ1200',
    '仕切り弁φ100',
    '仕切り弁φ150',
    '仕切り弁φ200',
    '仕切り弁φ250',
    '仕切り弁φ300',
    '制水弁',
    '消火栓',
    '空気弁',
    '水道',
    'ガス',
    '電気',
    '通信',
  ],
  側溝: [
    '300×300内側',
    '300×300外側',
    '250×250内側',
    '250×250外側',
    '240×240内側',
    '240×240外側',
    '400×400内側',
    '400×400外側',
    '500×500内側',
    '500×500外側',
    '600×600内側',
    '600×600外側',
    'U型',
    'L型',
    '自由勾配',
    '蓋天',
    '底',
  ],
  境界: ['境界標', '杭', 'プレート', '鋲', '刻み', '角'],
  電柱: ['電柱', 'NTT柱', '支線', '照明柱', '標識柱'],
  構造物: ['擁壁天端', '擁壁下端', 'ブロック塀', '基礎角', '溜桝', '縁石'],
  道路端: ['アスファルト端', '縁石天', '縁石下', '歩道端', 'ガードレール'],
};

/**
 * Sanitizes a user-edited featureCodeDetails map while preserving explicit empty arrays
 * (so clearing all details for a code stays cleared instead of reverting to defaults).
 */
export function normalizeFeatureCodeDetails(
  raw?: Record<string, string[]> | null
): Record<string, string[]> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(raw)) {
    const key = k.trim();
    if (!key || !Array.isArray(v)) continue;
    const seen = new Set<string>();
    const items: string[] = [];
    for (const item of v) {
      if (typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      items.push(trimmed);
    }
    result[key] = items;
  }
  return result;
}

/**
 * Returns the built-in default detail presets for a given parent feature code (cloned).
 */
export function getBuiltInFeatureCodeDetailPresets(baseCode?: string | null): string[] {
  if (!baseCode) return [];
  const trimmed = baseCode.trim();
  if (!trimmed) return [];
  if (FEATURE_CODE_DETAIL_PRESETS[trimmed]) {
    return [...FEATURE_CODE_DETAIL_PRESETS[trimmed]];
  }
  return [];
}

/**
 * Returns detail/size presets for a given parent feature code.
 * Checks user-configured overrides first (respecting explicit empty arrays on exact match),
 * then falls back to built-in presets, then prefix/substring match.
 */
export function getFeatureCodeDetailPresets(
  baseCode?: string | null,
  customDetails?: Record<string, string[]> | null
): string[] {
  if (!baseCode) return [];
  const trimmed = baseCode.trim();
  if (!trimmed) return [];

  if (customDetails && Object.prototype.hasOwnProperty.call(customDetails, trimmed)) {
    return customDetails[trimmed];
  }
  if (FEATURE_CODE_DETAIL_PRESETS[trimmed]) {
    return FEATURE_CODE_DETAIL_PRESETS[trimmed];
  }

  if (customDetails) {
    for (const key of Object.keys(customDetails)) {
      if (key && (trimmed.startsWith(key) || trimmed.includes(key))) {
        const list = customDetails[key];
        if (list && list.length > 0) return list;
      }
    }
  }
  for (const key of Object.keys(FEATURE_CODE_DETAIL_PRESETS)) {
    if (trimmed.startsWith(key) || trimmed.includes(key)) {
      return FEATURE_CODE_DETAIL_PRESETS[key];
    }
  }
  return [];
}

/**
 * Splits a full code string (e.g. "マンホール 下水φ600") into parent code and detail.
 */
export function parseFeatureCode(
  fullCode: string,
  baseCodes: string[],
  customDetails?: Record<string, string[]> | null
): {base: string; detail: string; isPresetBase: boolean} {
  const trimmed = (fullCode ?? '').trim();
  if (!trimmed) {
    return {base: '', detail: '', isPresetBase: false};
  }
  const normalizedBases = baseCodes.filter((c) => c && c !== '任意');
  const customKeys = customDetails ? Object.keys(customDetails).filter(Boolean) : [];
  const knownDetailKeys = new Set([
    ...Object.keys(FEATURE_CODE_DETAIL_PRESETS),
    ...customKeys,
  ]);
  const hasKnownKey = (key: string) => knownDetailKeys.has(key);

  if (normalizedBases.includes(trimmed) || hasKnownKey(trimmed)) {
    return {base: trimmed, detail: '', isPresetBase: normalizedBases.includes(trimmed)};
  }

  // Split by first whitespace (half-width or full-width)
  const m = trimmed.match(/^([^\s\u3000]+)[\s\u3000]+(.+)$/);
  if (m) {
    const candidateBase = m[1];
    const candidateDetail = m[2].trim();
    if (normalizedBases.includes(candidateBase) || hasKnownKey(candidateBase)) {
      return {
        base: candidateBase,
        detail: candidateDetail,
        isPresetBase: normalizedBases.includes(candidateBase),
      };
    }
  }

  // Also check if string starts with a known base that has details (even without space)
  const sortedKeys = Array.from(new Set([...knownDetailKeys, ...normalizedBases])).sort(
    (a, b) => b.length - a.length
  );
  for (const key of sortedKeys) {
    if (trimmed.startsWith(key) && trimmed.length > key.length) {
      const rest = trimmed.slice(key.length).trim();
      if (rest && getFeatureCodeDetailPresets(key, customDetails).length > 0) {
        return {
          base: key,
          detail: rest,
          isPresetBase: normalizedBases.includes(key),
        };
      }
    }
  }

  return {base: trimmed, detail: '', isPresetBase: normalizedBases.includes(trimmed)};
}

/**
 * Combines parent code and optional detail/spec into a single code string.
 */
export function composeFeatureCode(base: string, detail?: string): string {
  const b = (base ?? '').trim();
  const d = (detail ?? '').trim();
  if (!b) return d;
  if (!d) return b;
  return `${b} ${d}`;
}
