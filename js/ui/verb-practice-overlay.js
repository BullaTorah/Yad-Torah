import { isLoggedIn } from "../core/auth.js";
import { explainWord } from "../core/explain-word.js";
import {
  VERB_TENSES,
  countFormsForTense,
  getVerbTense,
  loadVerbFormsIndex,
  recordVerbAnswer,
  startVerbPracticeRound
} from "../core/verb-practice.js";
import { buildVerbPracticeGloss } from "../core/verb-gloss.js";
import {
  loadVerbExplainCache,
  lookupVerbExplanation
} from "../core/verb-explain-cache.js";
import { openAuthPanel } from "./auth-panel.js";
import { hidePopup } from "./popup.js";

let bound = false;
let ensureReady = null;
let session = null;
let cardIndex = 0;
let flipped = false;
let explainRequestId = 0;

function els() {
  return {
    panel: document.getElementById("verbPracticePanel"),
    title: document.getElementById("verbPracticeTitle"),
    status: document.getElementById("verbPracticeStatus"),
    picker: document.getElementById("verbPracticePicker"),
    pickerList: document.getElementById("verbPracticePickerList"),
    stage: document.getElementById("verbPracticeStage"),
    form: document.getElementById("verbPracticeForm"),
    reveal: document.getElementById("verbPracticeReveal"),
    flipBtn: document.getElementById("verbPracticeFlipBtn"),
    knowBtn: document.getElementById("verbPracticeKnowBtn"),
    stillBtn: document.getElementById("verbPracticeStillBtn"),
    done: document.getElementById("verbPracticeDone"),
    doneLead: document.getElementById("verbPracticeDoneLead"),
    againBtn: document.getElementById("verbPracticeAgainBtn"),
    closeBtn: document.getElementById("verbPracticeCloseBtn")
  };
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function forHebrewDisplay(str) {
  return String(str || "")
    .normalize("NFC")
    .replace(/[\u0591-\u05AF\u05BD\u05BF]/g, "");
}

const GRAMMAR_LEAD_IN =
  /(?:[,;:]?\s*)(?:making it|so it reads|so here it means|so it means)\s*$/i;

function formatGrammarHtml(text, takeaway = "") {
  let source = String(text || "").trim();
  const gloss = String(takeaway || "").trim();
  source = source.replace(GRAMMAR_LEAD_IN, "").trim();

  if (gloss) {
    const already =
      source.includes(`**${gloss}**`) ||
      source.toLowerCase().includes(gloss.toLowerCase());
    if (!already) {
      if (source && !/[.!?]$/.test(source)) source = `${source}.`;
      source = `${source}${source ? " " : ""}So here it means **${gloss}**.`;
    }
  }

  if (!source) return "";

  return source
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part) => {
      const bold = part.match(/^\*\*([^*]+)\*\*$/);
      if (bold) {
        return `<strong class="popup-explain-gloss">${escapeHtml(bold[1])}</strong>`;
      }
      return escapeHtml(part);
    })
    .join("");
}

function setStatus(message, { error = false } = {}) {
  const { status } = els();
  if (!status) return;
  status.hidden = !message;
  status.textContent = message || "";
  status.classList.toggle("is-error", Boolean(error));
}

function showView(view) {
  const { picker, stage, done } = els();
  if (picker) picker.hidden = view !== "picker";
  if (stage) stage.hidden = view !== "stage";
  if (done) done.hidden = view !== "done";
}

function renderExplainColumn(label, part) {
  if (!part?.he) return "";
  const he = forHebrewDisplay(part.he);
  return `<div class="popup-explain-col">
    <div class="popup-explain-label">${escapeHtml(label)}</div>
    <div class="popup-explain-he" lang="he" dir="rtl">${escapeHtml(he)}</div>
    ${part.en ? `<p class="popup-explain-text">${escapeHtml(part.en)}</p>` : ""}
  </div>`;
}

function renderExplanation(sections) {
  if (!sections?.root) return "";
  const note =
    sections.literal || sections.grammar || sections.takeaway
      ? `<div class="popup-explain-note">
          ${
            sections.literal
              ? `<h4 class="popup-explain-literal">${escapeHtml(sections.literal)}</h4>`
              : ""
          }
          ${
            sections.grammar || sections.takeaway
              ? `<p class="popup-explain-grammar">${formatGrammarHtml(
                  sections.grammar,
                  sections.takeaway
                )}</p>`
              : ""
          }
        </div>`
      : "";
  return `<div class="popup-explain-result verb-practice-explain">
    <div class="popup-explain-grid">
      ${renderExplainColumn("Prefix", sections.prefix)}
      ${renderExplainColumn("Root", sections.root)}
      ${renderExplainColumn("Suffix", sections.suffix)}
    </div>
    ${note}
  </div>`;
}

function paintPicker() {
  const { title, pickerList } = els();
  if (title) title.textContent = "Practice verbs";
  setStatus("");
  showView("picker");
  if (!pickerList) return;

  pickerList.innerHTML = VERB_TENSES.map((tense) => {
    const available = countFormsForTense(tense.id);
    const disabled = available < 1;
    return `<button type="button" class="verb-practice-tense-btn" data-tense="${escapeHtml(
      tense.id
    )}" ${disabled ? "disabled" : ""}>
      <span class="verb-practice-tense-label">${escapeHtml(tense.label)}${
        tense.grammarName
          ? ` <span class="verb-practice-tense-grammar">${escapeHtml(tense.grammarName)}</span>`
          : ""
      }</span>
      <span class="verb-practice-tense-blurb">${escapeHtml(tense.blurb)}</span>
      <span class="verb-practice-tense-meta">${
        disabled
          ? "No matching forms in your known verbs yet"
          : `Tap to practice · ${available.toLocaleString("en-US")} form${available === 1 ? "" : "s"}`
      }</span>
    </button>`;
  }).join("");
}

function currentCard() {
  return session?.cards?.[cardIndex] || null;
}

function paintCard() {
  const { title, form, reveal, flipBtn, knowBtn, stillBtn, status } = els();
  const card = currentCard();
  const tense = getVerbTense(session?.tenseId);
  if (!card) {
    paintDone();
    return;
  }

  showView("stage");
  flipped = false;
  if (title) {
    title.textContent = tense?.label ? `${tense.label} verbs` : "Practice verbs";
  }
  if (form) {
    form.textContent = forHebrewDisplay(card.surface);
    form.lang = "he";
    form.dir = "rtl";
  }
  if (reveal) {
    reveal.hidden = true;
    reveal.innerHTML = "";
  }
  if (flipBtn) {
    flipBtn.disabled = false;
    flipBtn.textContent = "Show meaning";
  }
  if (knowBtn) knowBtn.disabled = false;
  if (stillBtn) stillBtn.disabled = false;
  if (status) {
    status.hidden = false;
    status.classList.remove("is-error");
    status.textContent = `Word ${cardIndex + 1} of ${session.total}`;
  }
}

function paintDone() {
  const { title, doneLead, againBtn } = els();
  const known = Number(session?.known) || 0;
  const total = Number(session?.total) || 0;
  showView("done");
  if (title) title.textContent = "Practice verbs";
  setStatus("");
  if (doneLead) {
    doneLead.textContent =
      total > 0
        ? `You knew ${known} of ${total}.`
        : "No forms to practice for that tense yet.";
  }
  if (againBtn) againBtn.textContent = "Choose another tense";
}

function glossForCard(card) {
  return buildVerbPracticeGloss(card, session?.tenseId || card?.tenseBucket || "");
}

function renderQuickGlossHtml(gloss) {
  return `<p class="verb-practice-fallback">${escapeHtml(gloss.primary)}</p>`;
}

function paintQuickMeaning(card) {
  const { reveal } = els();
  if (!reveal || !card) return;
  const gloss = glossForCard(card);
  reveal.hidden = false;
  reveal.innerHTML = `<div class="verb-practice-quick">
    ${renderQuickGlossHtml(gloss)}
    <button type="button" class="popup-explain-btn verb-practice-explain-btn" data-verb-explain>
      Explain
    </button>
  </div>`;
}

async function loadExplanation() {
  const { reveal } = els();
  const card = currentCard();
  if (!card || !reveal || !flipped) return;

  const requestId = ++explainRequestId;
  const gloss = glossForCard(card);

  const cached = await lookupVerbExplanation(card);
  if (requestId !== explainRequestId || !flipped) return;
  if (cached) {
    reveal.innerHTML = `<div class="verb-practice-quick">
      ${renderQuickGlossHtml(gloss)}
      ${renderExplanation(cached)}
      <button type="button" class="popup-explain-hide-btn verb-practice-explain-hide" data-verb-explain-hide>
        Hide explanation
      </button>
    </div>`;
    return;
  }

  reveal.innerHTML = `<div class="verb-practice-quick">
    ${renderQuickGlossHtml(gloss)}
    <div class="popup-explain is-loading">Explaining…</div>
  </div>`;

  try {
    const sections = await explainWord({
      surface: card.surface,
      lemma: gloss.lemma || "",
      strongs: card.strongs,
      morph: card.morph,
      segments: card.segments,
      translation: gloss.explainTranslation,
      // Practice cards are bare forms — don't invent verse narrative
      verseRef: "",
      verseHe: "",
      verseEn: "",
      mode: "verb-practice"
    });
    if (requestId !== explainRequestId || !flipped) return;
    reveal.innerHTML = `<div class="verb-practice-quick">
      ${renderQuickGlossHtml(gloss)}
      ${renderExplanation(sections)}
      <button type="button" class="popup-explain-hide-btn verb-practice-explain-hide" data-verb-explain-hide>
        Hide explanation
      </button>
    </div>`;
  } catch (err) {
    if (requestId !== explainRequestId || !flipped) return;
    reveal.innerHTML = `<div class="verb-practice-quick">
      ${renderQuickGlossHtml(gloss)}
      <div class="popup-explain is-error">${escapeHtml(
        err?.message || "Could not explain this form."
      )}</div>
      <button type="button" class="popup-explain-btn verb-practice-explain-btn" data-verb-explain>
        Try Explain again
      </button>
    </div>`;
  }
}

function showMeaning() {
  const { flipBtn } = els();
  const card = currentCard();
  if (!card) return;

  flipped = true;
  if (flipBtn) flipBtn.textContent = "Hide meaning";
  paintQuickMeaning(card);
}

function hideMeaning() {
  const { reveal, flipBtn } = els();
  flipped = false;
  explainRequestId += 1;
  if (reveal) {
    reveal.hidden = true;
    reveal.innerHTML = "";
  }
  if (flipBtn) flipBtn.textContent = "Show meaning";
}

function answer(knewIt) {
  if (!session || !currentCard()) return;
  recordVerbAnswer(session, knewIt);
  cardIndex += 1;
  if (cardIndex >= session.total) {
    paintDone();
    return;
  }
  paintCard();
}

function beginRound(tenseId) {
  session = startVerbPracticeRound(tenseId);
  cardIndex = 0;
  flipped = false;
  if (!session.total) {
    paintDone();
    return;
  }
  paintCard();
}

export function hideVerbPracticeOverlay() {
  const { panel } = els();
  if (panel) panel.hidden = true;
  session = null;
  cardIndex = 0;
  flipped = false;
  explainRequestId += 1;
  hidePopup();
}

export async function openVerbPracticeOverlay() {
  if (!isLoggedIn()) {
    openAuthPanel();
    return;
  }

  const { panel, stage, done, picker } = els();
  if (!panel) return;

  panel.hidden = false;
  hidePopup();
  if (picker) picker.hidden = true;
  if (stage) stage.hidden = true;
  if (done) done.hidden = true;
  setStatus("Loading verbs…");

  try {
    if (typeof ensureReady === "function") await ensureReady();
    await Promise.all([loadVerbFormsIndex(), loadVerbExplainCache().catch(() => null)]);
    paintPicker();
  } catch (err) {
    setStatus(err?.message || "Could not load verb practice.", { error: true });
  }
}

export function initVerbPracticeOverlay(options = {}) {
  if (bound) return;
  bound = true;
  ensureReady = options.ensureReady || null;

  const { panel, pickerList, flipBtn, knowBtn, stillBtn, againBtn, closeBtn } =
    els();
  if (!panel) return;

  panel.querySelectorAll("[data-verb-practice-close]").forEach((btn) => {
    btn.addEventListener("click", () => hideVerbPracticeOverlay());
  });

  pickerList?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-tense]");
    if (!btn || btn.disabled) return;
    beginRound(btn.getAttribute("data-tense"));
  });

  flipBtn?.addEventListener("click", () => {
    if (flipped) hideMeaning();
    else showMeaning();
  });

  const { reveal } = els();
  reveal?.addEventListener("click", (e) => {
    if (e.target.closest("[data-verb-explain]")) {
      void loadExplanation();
      return;
    }
    if (e.target.closest("[data-verb-explain-hide]")) {
      const card = currentCard();
      if (card) paintQuickMeaning(card);
    }
  });

  knowBtn?.addEventListener("click", () => answer(true));
  stillBtn?.addEventListener("click", () => answer(false));
  againBtn?.addEventListener("click", () => paintPicker());
  closeBtn?.addEventListener("click", () => hideVerbPracticeOverlay());

  document.addEventListener("keydown", (e) => {
    if (panel.hidden) return;
    if (e.key === "Escape") hideVerbPracticeOverlay();
  });
}
