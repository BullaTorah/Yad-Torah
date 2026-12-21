/**
 * Prebuild Explain payloads for the 100 most common Torah verbs
 * (attested forms in verb-forms.json).
 *
 * Default: deterministic splits from TAHOT segments + morph (fast, consistent).
 * Optional: GROQ_API_KEY=... to regenerate grammar/takeaway via the same model
 *           as the explain-word edge function.
 *
 * Run: node scripts/build-verb-explain-cache.mjs
 *      GROQ_API_KEY=... node scripts/build-verb-explain-cache.mjs --ai
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const FORMS_PATH = path.join(ROOT, "data/tahot/verb-forms.json");
const FREQ_PATH = path.join(ROOT, "data/tahot/frequency.json");
const GLOSS_PATH = path.join(ROOT, "data/gloss.json");
const OUT_PATH = path.join(ROOT, "data/tahot/verb-explain-cache.json");

const TOP_N = 100;
const USE_AI = process.argv.includes("--ai");
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "openai/gpt-oss-120b";
const CONCURRENCY = 4;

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
  die: "died",
  be: "was"
};

function strongsKey(value) {
  const raw = String(value || "").replace(/^H/i, "").trim();
  if (!raw) return "";
  return raw.replace(/^0+/, "") || "0";
}

function cacheKey({ strongs, surface, morph }) {
  return `${strongsKey(strongs)}|${String(surface || "").trim()}|${String(morph || "").trim()}`;
}

function cleanHe(value) {
  return String(value || "")
    .replace(/[\u0591-\u05AF\u05BD\u05BF]/g, "")
    .replace(/[\\/]/g, "")
    .trim();
}

function primaryVerbSense(gloss) {
  let text = String(gloss || "")
    .replace(/^\s*to\s+/i, "")
    .split(/[,;(/]/)[0]
    .trim()
    .toLowerCase();
  text = text.replace(/^(a|an|the)\s+/i, "").trim();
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

function subjectFromMorph(morph) {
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

function objectFromMorph(morph) {
  const m = String(morph || "").match(/\/Sp([123])([mfcb])([spd])/i);
  if (!m) return "";
  const person = m[1];
  const gender = m[2].toLowerCase();
  const number = m[3].toLowerCase();
  if (person === "1" && number === "s") return "me";
  if (person === "1" && number === "p") return "us";
  if (person === "2") return "you";
  if (person === "3" && number === "s" && gender === "f") return "her";
  if (person === "3" && number === "s") return "him";
  if (person === "3" && number === "p") return "them";
  return "";
}

function buildPrimaryGloss(form, lemmaGloss) {
  const verb = primaryVerbSense(lemmaGloss);
  const subject = subjectFromMorph(form.morph);
  const object = objectFromMorph(form.morph);
  const tenseId = form.tenseBucket;
  const fallback = String(form.translation || "")
    .replace(/\s*\/\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();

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
    } else {
      primary = subject ? `${subject} ${verb}` : verb;
      if (object) primary = `${primary} ${object}`;
    }
  }
  return primary || fallback || "—";
}

function prefixParticleEn(morph) {
  const m = String(morph || "");
  if (/(^|\/)Hc(\/|$)/.test(m)) return "and";
  if (/(^|\/)HR(\/|$)/i.test(m) || /(^|\/)Hp(\/|$)/.test(m)) {
    return "a short connector (to/for/in/from)";
  }
  if (/(^|\/)Hd(\/|$)/.test(m) || /(^|\/)Td(\/|$)/.test(m)) return "the";
  return "attached starter";
}

function splitParts(form, lemmaHe, lemmaGloss) {
  const segs = (form.segments || []).map(cleanHe).filter(Boolean);
  const morph = String(form.morph || "");
  const hasObject = /\/Sp[123]/i.test(morph);
  const hasParticle = /^(?:H)?(?:c|R|p|d|i)\//i.test(morph) || /\/(?:c|R|p|d)\//i.test(morph);

  let prefix = null;
  let root = null;
  let suffix = null;

  if (segs.length >= 2 && hasObject) {
    suffix = {
      he: segs[segs.length - 1],
      en: objectFromMorph(morph) || "ending"
    };
    const stemSegs = segs.slice(0, -1);
    if (stemSegs.length >= 2 && hasParticle) {
      prefix = { he: stemSegs[0], en: prefixParticleEn(morph) };
      root = {
        he: stemSegs.slice(1).join(""),
        en: primaryVerbSense(lemmaGloss) || "core meaning"
      };
    } else {
      root = {
        he: stemSegs.join(""),
        en: primaryVerbSense(lemmaGloss) || "core meaning"
      };
    }
  } else if (segs.length >= 2 && hasParticle) {
    prefix = { he: segs[0], en: prefixParticleEn(morph) };
    root = {
      he: segs.slice(1).join(""),
      en: primaryVerbSense(lemmaGloss) || "core meaning"
    };
  } else if (segs.length === 1) {
    root = {
      he: segs[0],
      en: primaryVerbSense(lemmaGloss) || "core meaning"
    };
  } else {
    root = {
      he: cleanHe(form.surface) || lemmaHe || "—",
      en: primaryVerbSense(lemmaGloss) || "core meaning"
    };
  }

  if (!root?.he) {
    root = {
      he: cleanHe(form.surface) || lemmaHe || "—",
      en: primaryVerbSense(lemmaGloss) || "core meaning"
    };
  }

  return { prefix, root, suffix };
}

function tensePhrase(tenseId) {
  if (tenseId === "past" || tenseId === "storyPast") return "a past action";
  if (tenseId === "presentFuture") return "something ongoing or still ahead";
  if (tenseId === "commands") return "a command";
  return "this verb form";
}

function buildDeterministicExplanation(form, lemmaHe, lemmaGloss) {
  const primary = buildPrimaryGloss(form, lemmaGloss);
  const parts = splitParts(form, lemmaHe, lemmaGloss);
  const subject = subjectFromMorph(form.morph);
  const object = objectFromMorph(form.morph);

  const bits = [];
  bits.push(`The word means ${primary}.`);
  bits.push(`It is ${tensePhrase(form.tenseBucket)}.`);
  if (subject) bits.push(`The form points to ${subject}.`);
  if (object) bits.push(`The ending adds ${object} as the one receiving the action.`);
  if (parts.prefix?.he) {
    bits.push(`The starter ${parts.prefix.he} is ${parts.prefix.en}.`);
  }

  return {
    prefix: parts.prefix,
    root: parts.root,
    suffix: parts.suffix,
    literal: primary,
    grammar: bits.join(" "),
    takeaway: primary,
    source: "deterministic"
  };
}

function buildAiPrompt(form, lemmaHe, primary) {
  const segmentLine = (form.segments || []).join(" | ") || "—";
  return `Explain a Biblical Hebrew verb form for a beginner. Be brief.

Tone: plain sticky-note English. No fluff.

Extra for verb practice:
- MATCH THE APP GLOSS: literal and takeaway MUST match: "${primary}"
- No verse on screen — do not invent a Bible story.
- PREFIX RULE: Only mark a prefix if morphology shows a particle before the verb. Root letters like ל in לקח are NOT the preposition "to/for".
- Prefer lexicon segments for the split.

Known lexicon segments: ${segmentLine}
Lemma: ${lemmaHe || "—"}
Morphology: ${form.morph || "—"}
Surface: ${form.surface || "—"}

ONLY JSON:
{"prefix":{"he":"...","en":"..."}|null,"root":{"he":"...","en":"..."},"suffix":{"he":"...","en":"..."}|null,"literal":"...","grammar":"...","takeaway":"..."}`;
}

async function explainWithAi(form, lemmaHe, primary, apiKey) {
  const res = await fetch(GROQ_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "You explain Biblical Hebrew verb forms for beginners. Output valid JSON only. Match the given English gloss. Never treat a root letter as a preposition."
        },
        { role: "user", content: buildAiPrompt(form, lemmaHe, primary) }
      ]
    })
  });
  if (!res.ok) {
    throw new Error(`Groq ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content || "";
  const parsed = JSON.parse(text);
  return {
    prefix: parsed.prefix || null,
    root: parsed.root,
    suffix: parsed.suffix || null,
    literal: parsed.literal || primary,
    grammar: parsed.grammar || "",
    takeaway: parsed.takeaway || primary,
    source: "ai"
  };
}

async function mapPool(items, limit, worker) {
  const out = new Array(items.length);
  let i = 0;
  async function run() {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await worker(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return out;
}

const formsData = JSON.parse(fs.readFileSync(FORMS_PATH, "utf8"));
const freq = JSON.parse(fs.readFileSync(FREQ_PATH, "utf8"));
const gloss = JSON.parse(fs.readFileSync(GLOSS_PATH, "utf8"));
const byStrongs = formsData.byStrongs || {};
const verbIds = new Set(Object.keys(byStrongs));

const topStrongs = (freq.ranked || [])
  .map((row) => strongsKey(row.strongs))
  .filter((id) => verbIds.has(id))
  .slice(0, TOP_N);

const work = [];
for (const id of topStrongs) {
  for (const form of byStrongs[id] || []) {
    work.push(form);
  }
}

console.log(`Top ${TOP_N} verbs → ${work.length} forms (${USE_AI ? "AI" : "deterministic"})`);

const apiKey = process.env.GROQ_API_KEY || "";
if (USE_AI && !apiKey) {
  console.error("GROQ_API_KEY required for --ai");
  process.exit(1);
}

const entries = {};
let done = 0;
let failures = 0;

async function buildOne(form) {
  const id = strongsKey(form.strongs);
  const entry = gloss[id] || gloss[String(id).padStart(4, "0")] || {};
  const lemmaHe = entry.lemma || "";
  const lemmaGloss = entry.gloss || "";
  const primary = buildPrimaryGloss(form, lemmaGloss);
  const key = cacheKey(form);

  let explanation;
  if (USE_AI) {
    try {
      explanation = await explainWithAi(form, lemmaHe, primary, apiKey);
    } catch (err) {
      failures += 1;
      console.warn(`AI fail ${key}: ${err.message}`);
      explanation = buildDeterministicExplanation(form, lemmaHe, lemmaGloss);
    }
  } else {
    explanation = buildDeterministicExplanation(form, lemmaHe, lemmaGloss);
  }

  entries[key] = {
    strongs: id,
    surface: form.surface,
    morph: form.morph,
    tenseBucket: form.tenseBucket,
    gloss: primary,
    explanation
  };
  done += 1;
  if (done % 100 === 0 || done === work.length) {
    console.log(`… ${done}/${work.length}`);
  }
}

if (USE_AI) {
  await mapPool(work, CONCURRENCY, buildOne);
} else {
  for (const form of work) await buildOne(form);
}

const out = {
  generatedAt: new Date().toISOString(),
  topN: TOP_N,
  formCount: Object.keys(entries).length,
  mode: USE_AI ? "ai" : "deterministic",
  failures,
  entries
};

fs.writeFileSync(OUT_PATH, JSON.stringify(out));
console.log(
  `Wrote ${out.formCount} explanations → ${path.relative(ROOT, OUT_PATH)} (${failures} AI fallbacks)`
);
