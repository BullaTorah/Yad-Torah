import { isLoggedIn } from "./auth.js";
import { listLearnedStrongs } from "./word-bank.js";

export const VERB_PRACTICE_SIZE = 10;

export const VERB_TENSES = [
  {
    id: "past",
    label: "Past",
    grammarName: "perfect",
    blurb: "Completed action — often “he did,” “she went.”"
  },
  {
    id: "storyPast",
    label: "Story past",
    grammarName: "wayyiqtol",
    blurb: "The usual Bible storytelling form — “and he said,” “and they went.”"
  },
  {
    id: "presentFuture",
    label: "Present / future",
    grammarName: "imperfect",
    blurb: "Ongoing or not-yet action — “he will go,” “she speaks.”"
  },
  {
    id: "commands",
    label: "Commands",
    grammarName: "imperative",
    blurb: "Direct instruction — “go,” “hear,” “remember.”"
  }
];

let indexData = null;
let indexPromise = null;

function strongsKey(value) {
  const raw = String(value || "").replace(/^H/i, "").trim();
  if (!raw) return "";
  return raw.replace(/^0+/, "") || "0";
}

function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export async function loadVerbFormsIndex() {
  if (indexData) return indexData;
  if (indexPromise) return indexPromise;
  indexPromise = fetch("data/tahot/verb-forms.json")
    .then((res) => {
      if (!res.ok) throw new Error("Could not load verb forms.");
      return res.json();
    })
    .then((data) => {
      indexData = data && typeof data === "object" ? data : { byStrongs: {} };
      return indexData;
    })
    .catch((err) => {
      indexPromise = null;
      throw err;
    });
  return indexPromise;
}

export function getVerbTense(id) {
  return VERB_TENSES.find((t) => t.id === id) || null;
}

/** Forms for one tense among the user's known lemmas. Guests can try common verbs. */
export function listFormsForKnownVerbs(tenseId, learned = listLearnedStrongs()) {
  const byStrongs = indexData?.byStrongs || {};
  let learnedSet = new Set((learned || []).map(strongsKey).filter(Boolean));
  if (!learnedSet.size && !isLoggedIn()) {
    learnedSet = new Set(Object.keys(byStrongs).map(strongsKey).filter(Boolean));
  }
  const out = [];
  for (const id of learnedSet) {
    const forms = byStrongs[id];
    if (!Array.isArray(forms)) continue;
    for (const form of forms) {
      if (form?.tenseBucket === tenseId && form.surface) out.push(form);
    }
  }
  return out;
}

export function countFormsForTense(tenseId, learned = listLearnedStrongs()) {
  return listFormsForKnownVerbs(tenseId, learned).length;
}

/**
 * Start a scored round for a tense.
 * @returns {{ tenseId: string, cards: object[], known: number, answered: number, total: number }}
 */
export function startVerbPracticeRound(tenseId, { size = VERB_PRACTICE_SIZE } = {}) {
  const pool = listFormsForKnownVerbs(tenseId);
  const cards = shuffle(pool).slice(0, Math.max(0, Number(size) || VERB_PRACTICE_SIZE));
  return {
    tenseId,
    cards,
    known: 0,
    answered: 0,
    total: cards.length
  };
}

export function recordVerbAnswer(session, knewIt) {
  if (!session) return session;
  session.answered = Math.min(
    session.total,
    (Number(session.answered) || 0) + 1
  );
  if (knewIt) session.known = (Number(session.known) || 0) + 1;
  return session;
}
