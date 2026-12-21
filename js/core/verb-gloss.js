import { resolveWord } from "./lexicon.js";

const IRREGULAR_PAST = {
  give: "gave",
  go: "went",
  come: "came",
  say: "said",
  see: "saw",
  take: "took",
  put: "put",
  make: "made",
  know: "knew",
  eat: "ate",
  do: "did",
  have: "had",
  sit: "sat",
  stand: "stood",
  speak: "spoke",
  bring: "brought",
  hear: "heard",
  find: "found",
  leave: "left",
  keep: "kept",
  tell: "told",
  think: "thought",
  dwell: "dwelt",
  rise: "rose",
  fall: "fell",
  bear: "bore",
  swear: "swore",
  write: "wrote",
  lie: "lay",
  send: "sent",
  build: "built",
  call: "called",
  love: "loved",
  die: "died"
};

function primaryVerbSense(gloss) {
  let text = String(gloss || "")
    .replace(/^\s*to\s+/i, "")
    .split(/[,;(/]/)[0]
    .trim()
    .toLowerCase();
  text = text.replace(/^(a|an|the)\s+/i, "").trim();
  // keep first 1–2 word verb-ish head
  const parts = text.split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  if (parts[0] === "be" && parts[1]) return parts.slice(0, 2).join(" ");
  return parts[0];
}

function toPast(verb) {
  const v = String(verb || "").toLowerCase();
  if (!v) return "";
  if (IRREGULAR_PAST[v]) return IRREGULAR_PAST[v];
  if (v.endsWith("e")) return `${v}d`;
  if (v.endsWith("y") && v.length > 2 && !/[aeiou]y$/i.test(v)) {
    return `${v.slice(0, -1)}ied`;
  }
  return `${v}ed`;
}

/** Parse OSHB/TAHOT verb morph → subject label for English glosses. */
export function subjectFromMorph(morph) {
  const m = String(morph || "").match(/V.([pqiwvjrsach])([123x])([mfcb])([spd])/i);
  if (!m) return "";
  const person = m[2];
  const gender = m[3].toLowerCase();
  const number = m[4].toLowerCase();

  if (person === "1" && number === "s") return "I";
  if (person === "1" && number === "p") return "we";
  if (person === "2") return "you";
  if (person === "3" && number === "s" && gender === "f") return "she";
  if (person === "3" && number === "s") return "he";
  if (person === "3") return "they";
  return "";
}

/** Pronominal object suffix from morph (`…/Sp3fs` → her). */
export function objectFromMorph(morph) {
  const m = String(morph || "").match(/\/Sp([123])([mfcb])([spd])/i);
  if (!m) return "";
  const person = m[1];
  const gender = m[2].toLowerCase();
  const number = m[3].toLowerCase();

  if (person === "1" && number === "s") return "me";
  if (person === "1" && number === "p") return "us";
  if (person === "2" && number === "s") return "you";
  if (person === "2" && number === "p") return "you";
  if (person === "3" && number === "s" && gender === "f") return "her";
  if (person === "3" && number === "s") return "him";
  if (person === "3" && number === "p") return "them";
  return "";
}

/**
 * Clear learner-facing gloss for a verb practice card (no verse context).
 * Root sense + person/number (+ object suffix) — same string is passed to Explain.
 */
export function buildVerbPracticeGloss(card, tenseId = "") {
  const fallback = String(card?.translation || "")
    .replace(/\s*\/\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const sense = resolveWord({ strongs: card?.strongs });
  const verb = primaryVerbSense(sense?.gloss || "");
  const subject = subjectFromMorph(card?.morph);
  const object = objectFromMorph(card?.morph);

  let primary = "";
  if (verb) {
    if (tenseId === "commands") {
      primary = object ? `${verb} ${object}` : verb;
    } else if (tenseId === "past" || tenseId === "storyPast") {
      const past = toPast(verb);
      primary = subject ? `${subject} ${past}` : past;
      if (object) primary = `${primary} ${object}`;
    } else if (tenseId === "presentFuture") {
      primary = subject ? `${subject} will ${verb}` : `will ${verb}`;
      if (object) primary = `${primary} ${object}`;
    } else if (subject) {
      primary = `${subject} ${verb}`;
      if (object) primary = `${primary} ${object}`;
    } else {
      primary = object ? `${verb} ${object}` : verb;
    }
  }

  if (!primary) primary = fallback || "No gloss available";

  return {
    primary,
    lemma: String(sense?.lemma || "").trim(),
    /** Always pass this into Explain so takeaway matches the UI. */
    explainTranslation: primary
  };
}
