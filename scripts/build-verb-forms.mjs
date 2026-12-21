/**
 * Build data/tahot/verb-forms.json from TAHOT Torah book tokens.
 * Run: node scripts/build-verb-forms.mjs
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const BOOKS_DIR = path.join(ROOT, "data/tahot/books");
const OUT = path.join(ROOT, "data/tahot/verb-forms.json");

const TENSE = {
  p: "past",
  w: "storyPast",
  i: "presentFuture",
  v: "commands"
};

function strongsKey(value) {
  const raw = String(value || "").replace(/^H/i, "").trim();
  if (!raw) return "";
  return raw.replace(/^0+/, "") || "0";
}

function stripMarks(he) {
  return String(he || "")
    .normalize("NFD")
    .replace(/[\u0591-\u05C7]/g, "")
    .replace(/[\\/[\]|]/g, "")
    .replace(/־/g, "")
    .trim();
}

/** OSHB/TAHOT: V + stem + conjugation type … */
function parseVerbType(morph) {
  const m = String(morph || "");
  const match = m.match(/V.([pqiwvjrsach])/i);
  if (!match) return null;
  return TENSE[match[1].toLowerCase()] || null;
}

function cleanSurface(token) {
  const surface = String(token.surface || "")
    .replace(/־$/g, "")
    .trim();
  if (surface) return surface;
  return String(token.hebrew || "")
    .replace(/\//g, "")
    .replace(/\\/g, "")
    .replace(/־/g, "")
    .trim();
}

const byKey = new Map();
let scanned = 0;

for (const file of fs.readdirSync(BOOKS_DIR).filter((f) => f.endsWith(".json"))) {
  const data = JSON.parse(fs.readFileSync(path.join(BOOKS_DIR, file), "utf8"));
  for (const [verseRef, tokens] of Object.entries(data)) {
    if (!Array.isArray(tokens)) continue;
    for (const token of tokens) {
      scanned++;
      const tenseBucket = parseVerbType(token.morph);
      if (!tenseBucket) continue;
      const strongs = strongsKey(token.strongs);
      if (!strongs) continue;
      const surface = cleanSurface(token);
      if (!surface || !/[\u05D0-\u05EA]/.test(surface)) continue;
      const dedupe = `${strongs}|${tenseBucket}|${stripMarks(surface)}|${token.morph}`;
      if (byKey.has(dedupe)) continue;
      byKey.set(dedupe, {
        strongs,
        surface,
        morph: String(token.morph || ""),
        tenseBucket,
        segments: Array.isArray(token.segments)
          ? token.segments.map((s) => String(s || "").trim()).filter(Boolean)
          : [],
        translation: String(token.translation || "")
          .replace(/\s*\/\s*/g, " ")
          .replace(/\s+/g, " ")
          .trim(),
        verseRef
      });
    }
  }
}

const forms = [...byKey.values()].sort((a, b) => {
  const sa = Number(a.strongs) - Number(b.strongs);
  if (sa) return sa;
  if (a.tenseBucket !== b.tenseBucket) {
    return a.tenseBucket.localeCompare(b.tenseBucket);
  }
  return a.surface.localeCompare(b.surface, "he");
});

const byStrongs = {};
for (const form of forms) {
  if (!byStrongs[form.strongs]) byStrongs[form.strongs] = [];
  byStrongs[form.strongs].push(form);
}

const counts = { past: 0, storyPast: 0, presentFuture: 0, commands: 0 };
for (const f of forms) counts[f.tenseBucket] += 1;

const out = {
  generatedAt: new Date().toISOString(),
  formCount: forms.length,
  lemmaCount: Object.keys(byStrongs).length,
  tenseCounts: counts,
  byStrongs
};

fs.writeFileSync(OUT, JSON.stringify(out));
console.log(
  `verb-forms: ${forms.length} forms / ${out.lemmaCount} lemmas`,
  counts,
  `(scanned ${scanned})`
);
