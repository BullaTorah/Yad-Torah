import { isLoggedIn } from "../core/auth.js";
import {
  ensureWeeklyFlashSet,
  getWeeklyFlashLabel,
  markWeeklyCardKnown,
  onWeeklyFlashChange
} from "../core/weekly-flashcards.js";
import { openAuthPanel } from "./auth-panel.js";
import { hidePopup } from "./popup.js";

let bound = false;
let index = 0;
let flipped = false;
let setSnapshot = null;

function els() {
  return {
    panel: document.getElementById("weeklyFlashPanel"),
    card: document.querySelector("#weeklyFlashPanel .weekly-flash-card"),
    status: document.getElementById("weeklyFlashStatus"),
    stage: document.getElementById("weeklyFlashStage"),
    done: document.getElementById("weeklyFlashDone"),
    doneLead: document.getElementById("weeklyFlashDoneLead"),
    lemma: document.getElementById("weeklyFlashLemma"),
    gloss: document.getElementById("weeklyFlashGloss"),
    flipBtn: document.getElementById("weeklyFlashFlipBtn"),
    knowBtn: document.getElementById("weeklyFlashKnowBtn"),
    stillBtn: document.getElementById("weeklyFlashStillBtn"),
    prevBtn: document.getElementById("weeklyFlashPrevBtn"),
    nextBtn: document.getElementById("weeklyFlashNextBtn"),
    nextSetBtn: document.getElementById("weeklyFlashNextSetBtn"),
    keepBtn: document.getElementById("weeklyFlashKeepBtn")
  };
}

function setStatus(message, { error = false } = {}) {
  const { status } = els();
  if (!status) return;
  status.hidden = !message;
  status.textContent = message || "";
  status.classList.toggle("is-error", Boolean(error));
}

function paint() {
  const {
    stage,
    done,
    doneLead,
    lemma,
    gloss,
    flipBtn,
    knowBtn,
    stillBtn,
    prevBtn,
    nextBtn,
    nextSetBtn,
    keepBtn,
    status
  } = els();

  setSnapshot = ensureWeeklyFlashSet();
  const cards = setSnapshot.cards || [];
  const title = document.getElementById("weeklyFlashTitle");
  if (title) title.textContent = getWeeklyFlashLabel();

  if (!cards.length) {
    if (stage) stage.hidden = true;
    if (done) {
      done.hidden = false;
      if (doneLead) {
        doneLead.textContent =
          "You’ve reached the end of the common-word list. Great work.";
      }
    }
    if (nextSetBtn) nextSetBtn.hidden = true;
    if (keepBtn) keepBtn.textContent = "Close";
    setStatus("");
    return;
  }

  if (done) done.hidden = true;
  if (stage) stage.hidden = false;

  if (index >= cards.length) index = 0;
  if (index < 0) index = cards.length - 1;
  const card = cards[index];
  flipped = false;

  if (lemma) {
    lemma.textContent = card.lemma || "";
    lemma.lang = "he";
    lemma.dir = "rtl";
  }
  if (gloss) {
    gloss.textContent = card.gloss || "No gloss available";
    gloss.hidden = true;
  }
  if (flipBtn) flipBtn.textContent = "Show meaning";
  if (knowBtn) {
    knowBtn.disabled = false;
    knowBtn.textContent = "I know this";
  }
  if (stillBtn) stillBtn.disabled = false;
  if (prevBtn) prevBtn.hidden = cards.length < 2;
  if (nextBtn) nextBtn.hidden = cards.length < 2;

  if (status) {
    status.hidden = false;
    status.classList.remove("is-error");
    status.textContent = `Word ${index + 1} of ${cards.length}`;
  }
}

function showFlip(on) {
  const { gloss, flipBtn } = els();
  flipped = Boolean(on);
  if (gloss) gloss.hidden = !flipped;
  if (flipBtn) flipBtn.textContent = flipped ? "Hide meaning" : "Show meaning";
}

function go(delta) {
  const cards = setSnapshot?.cards || [];
  if (!cards.length) return;
  index = (index + delta + cards.length) % cards.length;
  paint();
}

export function hideWeeklyFlashOverlay() {
  const { panel } = els();
  if (panel) panel.hidden = true;
  flipped = false;
  hidePopup();
}

export async function openWeeklyFlashOverlay() {
  if (!isLoggedIn()) {
    openAuthPanel();
    return;
  }

  const { panel } = els();
  if (!panel) return;

  index = 0;
  flipped = false;
  panel.hidden = false;
  hidePopup();

  try {
    paint();
  } catch (err) {
    setStatus(err?.message || "Could not load the next 10 words.", {
      error: true
    });
  }
}

export function initWeeklyFlashOverlay() {
  if (bound) return;
  bound = true;

  const {
    panel,
    flipBtn,
    knowBtn,
    stillBtn,
    prevBtn,
    nextBtn,
    keepBtn
  } = els();
  if (!panel) return;

  panel.querySelectorAll("[data-weekly-flash-close]").forEach((btn) => {
    btn.addEventListener("click", () => hideWeeklyFlashOverlay());
  });

  flipBtn?.addEventListener("click", () => showFlip(!flipped));

  knowBtn?.addEventListener("click", async () => {
    const card = setSnapshot?.cards?.[index];
    if (!card || card.known) return;
    knowBtn.disabled = true;
    try {
      const beforeIndex = index;
      setSnapshot = await markWeeklyCardKnown(card.strongs);
      const cards = setSnapshot.cards || [];
      index = cards.length ? beforeIndex % cards.length : 0;
      paint();
    } catch (err) {
      knowBtn.disabled = false;
      if (/sign in/i.test(err?.message || "")) {
        hideWeeklyFlashOverlay();
        openAuthPanel();
        return;
      }
      setStatus(err?.message || "Could not save that word.", { error: true });
    }
  });

  stillBtn?.addEventListener("click", () => {
    go(1);
  });

  prevBtn?.addEventListener("click", () => go(-1));
  nextBtn?.addEventListener("click", () => go(1));

  keepBtn?.addEventListener("click", () => hideWeeklyFlashOverlay());

  document.addEventListener("keydown", (e) => {
    if (panel.hidden) return;
    if (e.key === "Escape") hideWeeklyFlashOverlay();
  });

  onWeeklyFlashChange(() => {
    // Avoid fighting an in-progress "I know this" save/paint cycle
    if (!panel.hidden && !knowBtn?.disabled) paint();
  });
}
