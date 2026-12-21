let cacheData = null;
let cachePromise = null;

function strongsKey(value) {
  const raw = String(value || "").replace(/^H/i, "").trim();
  if (!raw) return "";
  return raw.replace(/^0+/, "") || "0";
}

export function verbExplainCacheKey({ strongs, surface, morph }) {
  return `${strongsKey(strongs)}|${String(surface || "").trim()}|${String(morph || "").trim()}`;
}

export async function loadVerbExplainCache() {
  if (cacheData) return cacheData;
  if (cachePromise) return cachePromise;
  cachePromise = fetch("data/tahot/verb-explain-cache.json")
    .then((res) => {
      if (!res.ok) throw new Error("Could not load verb explain cache.");
      return res.json();
    })
    .then((data) => {
      cacheData =
        data && typeof data === "object" ? data : { entries: {} };
      return cacheData;
    })
    .catch((err) => {
      cachePromise = null;
      throw err;
    });
  return cachePromise;
}

/**
 * @returns {null|{
 *   root: { he: string, en: string },
 *   prefix: { he: string, en: string }|null,
 *   suffix: { he: string, en: string }|null,
 *   literal: string|null,
 *   grammar: string|null,
 *   takeaway: string|null
 * }}
 */
export function getCachedVerbExplanation(card) {
  const entries = cacheData?.entries;
  if (!entries || !card) return null;
  const row = entries[verbExplainCacheKey(card)];
  const explanation = row?.explanation;
  if (!explanation?.root?.he) return null;
  return {
    root: explanation.root,
    prefix: explanation.prefix || null,
    suffix: explanation.suffix || null,
    literal: explanation.literal || null,
    grammar: explanation.grammar || null,
    takeaway: explanation.takeaway || null
  };
}

export async function lookupVerbExplanation(card) {
  try {
    await loadVerbExplainCache();
  } catch {
    return null;
  }
  return getCachedVerbExplanation(card);
}
