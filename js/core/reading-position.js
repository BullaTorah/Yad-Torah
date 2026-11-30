const STORAGE_KEY = "yad-torah:reading-position";
const MAX_AGE_MS = 12 * 60 * 60 * 1000;

/**
 * @typedef {{
 *   parashaTitle: string,
 *   aliyahNumber: number,
 *   mode: "three" | "aliyah",
 *   verseRef: string,
 *   customAliyot: string[] | null,
 *   customTitle: string | null
 * }} ReadingPosition
 */

/** @param {ReadingPosition} position */
export function saveReadingPosition(position) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ v: 1, savedAt: Date.now(), ...position })
    );
  } catch {
    /* storage unavailable */
  }
}

export function clearReadingPosition() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/** @returns {ReadingPosition | null} */
export function loadReadingPosition() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (!saved || saved.v !== 1) return null;
    if (
      !Number.isFinite(saved.savedAt) ||
      Date.now() - saved.savedAt > MAX_AGE_MS
    ) {
      clearReadingPosition();
      return null;
    }
    if (!saved.parashaTitle || !saved.verseRef) return null;
    return {
      parashaTitle: String(saved.parashaTitle),
      aliyahNumber: Number(saved.aliyahNumber) || 1,
      mode: saved.mode === "three" ? "three" : "aliyah",
      verseRef: String(saved.verseRef),
      customAliyot:
        Array.isArray(saved.customAliyot) && saved.customAliyot.length
          ? saved.customAliyot.map(String)
          : null,
      customTitle: saved.customTitle ? String(saved.customTitle) : null
    };
  } catch {
    return null;
  }
}
