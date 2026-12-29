import { isLoggedIn } from "./auth.js";
import { normalizeStrongs } from "./strongs.js";
import { getTahotRankedFrequency } from "./lookup-tahot.js";
import { resolveWord } from "./lexicon.js";
import {
  getLearnedWordsCount,
  isWordLearned,
  markWordLearned,
  onLearnedWordsChange
} from "./word-bank.js";

const STORAGE_KEY = "torah-reader:weekly-flashcards";
export const WEEKLY_SET_SIZE = 10;

/** In-memory only. Guests can rotate through words this visit; nothing is saved. */
let guestSession = null;

function getGuestSession() {
  if (!guestSession) {
    guestSession = {
      strongs: [],
      known: new Set(),
      rotatedCount: 0
    };
  }
  return guestSession;
}

function isSessionKnown(id) {
  if (isWordLearned(id)) return true;
  return Boolean(!isLoggedIn() && guestSession?.known.has(id));
}

function strongsKey(value) {
  const id = normalizeStrongs(value);
  if (!id) return "";
  return id.replace(/^0+/, "") || "0";
}

function readState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || !Array.isArray(data.strongs)) return null;
    return {
      strongs: data.strongs.map(strongsKey).filter(Boolean),
      knownInSet: Array.isArray(data.knownInSet)
        ? data.knownInSet.map(strongsKey).filter(Boolean)
        : [],
      setIndex: Math.max(1, Number(data.setIndex) || 1),
      rotatedCount: Math.max(0, Number(data.rotatedCount) || 0)
    };
  } catch {
    return null;
  }
}

function writeState(state) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        strongs: state.strongs,
        knownInSet: state.knownInSet || [],
        setIndex: state.setIndex || 1,
        rotatedCount: Math.max(0, Number(state.rotatedCount) || 0)
      })
    );
  } catch {
    /* ignore quota */
  }
}

function entryFromStrongs(strongs) {
  const id = strongsKey(strongs);
  if (!id) return null;
  const sense = resolveWord({ strongs: id });
  const lemma = String(sense?.lemma || "").trim();
  if (!isRealLemma(lemma)) return null;
  const gloss = String(sense?.gloss || "").trim();
  const ranked = getTahotRankedFrequency().find(
    (row) => strongsKey(row?.strongs) === id
  );
  return {
    strongs: id,
    lemma,
    gloss: gloss && gloss !== "—" && gloss !== "-" ? gloss : "",
    rank: ranked?.rank != null ? Number(ranked.rank) : sense?.rank ?? null
  };
}

function isRealLemma(lemma) {
  const text = String(lemma || "").trim();
  if (!text) return false;
  if (/^[—–−\-‐]+$/.test(text)) return false;
  // Need at least one Hebrew letter
  return /[\u05D0-\u05EA]/.test(text);
}

/** Next N most-common Torah lemmas not yet in Known words. */
export function pickNextWeeklyStrongs(count = WEEKLY_SET_SIZE, exclude = []) {
  const ranked = getTahotRankedFrequency();
  if (!ranked.length) return [];

  const blocked = new Set((exclude || []).map(strongsKey).filter(Boolean));
  const out = [];
  const seen = new Set();
  for (const row of ranked) {
    const id = strongsKey(row?.strongs);
    if (!id || seen.has(id) || blocked.has(id)) continue;
    if (isSessionKnown(id)) continue;
    if (!entryFromStrongs(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= count) break;
  }
  return out;
}

export function getWeeklyFlashState() {
  return readState();
}

export function clearWeeklyFlashState() {
  guestSession = null;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore quota */
  }
}

/** Home / overlay label: first batch vs rolling next 10. */
export function getWeeklyFlashLabel(learnedCount = getLearnedWordsCount()) {
  if (!isLoggedIn()) {
    return (Number(guestSession?.rotatedCount) || 0) > 0
      ? "Next 10 words"
      : "First 10 words";
  }
  if ((Number(learnedCount) || 0) > 0) return "Next 10 words";
  const state = readState();
  if ((Number(state?.setIndex) || 1) > 1 || (Number(state?.rotatedCount) || 0) > 0) {
    return "Next 10 words";
  }
  return "First 10 words";
}

/**
 * Maintain a rolling rotation of up to 10 unlearned common words.
 * Words not yet marked Known stay in the set; any Known word is replaced
 * immediately by the next unlearned common word.
 * @returns {{ strongs: string[], knownInSet: string[], setIndex: number, rotatedCount: number, complete: boolean, knownCount: number, cards: object[] }}
 */
export function ensureWeeklyFlashSet() {
  // Guests keep a this-visit rotation only. Reload starts again at rank 1.
  // The saved account rotation must not leak after logout.
  const guest = !isLoggedIn();
  const session = guest ? getGuestSession() : null;
  const prev = guest
    ? {
        strongs: session.strongs,
        knownInSet: [],
        setIndex: 1,
        rotatedCount: session.rotatedCount
      }
    : readState();
  const setIndex = Math.max(1, Number(prev?.setIndex) || 1);
  const rotatedCount = Math.max(0, Number(prev?.rotatedCount) || 0);
  const rankedReady = getTahotRankedFrequency().length > 0;

  const kept = [];
  const seen = new Set();
  for (const id of prev?.strongs || []) {
    if (!id || seen.has(id)) continue;
    if (isSessionKnown(id)) continue;
    if (!entryFromStrongs(id)) continue;
    seen.add(id);
    kept.push(id);
    if (kept.length >= WEEKLY_SET_SIZE) break;
  }

  const needed = WEEKLY_SET_SIZE - kept.length;
  const added =
    rankedReady && needed > 0 ? pickNextWeeklyStrongs(needed, kept) : [];
  const strongs = [...kept, ...added];

  const state = {
    strongs,
    knownInSet: [],
    setIndex,
    rotatedCount
  };
  if (guest) {
    session.strongs = strongs;
    session.rotatedCount = rotatedCount;
  } else if (strongs.length || (rankedReady && prev?.strongs?.length)) {
    // Never persist an empty wipe while frequency data is still loading
    writeState(state);
  }

  const cards = strongs
    .map((id) => {
      const entry = entryFromStrongs(id);
      if (!entry) return null;
      return {
        ...entry,
        known: false
      };
    })
    .filter(Boolean);

  return {
    ...state,
    cards,
    ready: rankedReady,
    complete: rankedReady && cards.length === 0,
    knownCount: 0
  };
}

export function isWeeklySetComplete() {
  const next = ensureWeeklyFlashSet();
  return Boolean(next.ready && next.cards.length === 0);
}

export async function markWeeklyCardKnown(strongs) {
  const id = strongsKey(strongs);
  if (!id) return ensureWeeklyFlashSet();

  if (!isLoggedIn()) {
    const session = getGuestSession();
    session.known.add(id);
    session.strongs = session.strongs.filter((item) => item !== id);
    session.rotatedCount = (Number(session.rotatedCount) || 0) + 1;
    return ensureWeeklyFlashSet();
  }

  const entry = entryFromStrongs(id);
  await markWordLearned({
    strongs: id,
    lemma: entry?.lemma || null,
    gloss: entry?.gloss || null,
    surfaceExample: entry?.lemma || null
  });

  const prev = readState() || {
    strongs: [],
    knownInSet: [],
    setIndex: 1,
    rotatedCount: 0
  };
  writeState({
    ...prev,
    strongs: prev.strongs.filter((item) => item !== id),
    rotatedCount: (Number(prev.rotatedCount) || 0) + 1
  });
  return ensureWeeklyFlashSet();
}

/** Kept for compatibility; rotation now refills automatically. */
export function advanceWeeklyFlashSet() {
  const next = ensureWeeklyFlashSet();
  return { ...next, exhausted: next.cards.length === 0 };
}

export function onWeeklyFlashChange(listener) {
  return onLearnedWordsChange(listener);
}
