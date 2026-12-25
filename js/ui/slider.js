import {
  DIFFICULTY_STEPS,
  difficultyFromKnownCount
} from "../core/difficulty.js";
import { persistUserSettings } from "../core/user-settings.js";
import { isLoggedIn } from "../core/auth.js";
import { rerenderCurrent, setRenderState } from "./render.js";

/** Unsigned try-it reading starts at Novice. */
export const GUEST_DIFFICULTY = 200;

let currentDifficulty = GUEST_DIFFICULTY;

export function getCurrentDifficulty() {
  return currentDifficulty;
}

function guestCanChooseDifficulty() {
  return !isLoggedIn();
}

function updateTabUI(value) {
  document.querySelectorAll("#difficultyTabs .segment-tab").forEach((tab) => {
    const active = Number(tab.dataset.value) === value;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", active ? "true" : "false");
  });
}

function applyDifficultyTabMode() {
  const container = document.getElementById("difficultyTabs");
  if (!container) return;

  const interactive = guestCanChooseDifficulty();
  container.classList.toggle("is-guest", interactive);

  container.querySelectorAll(".segment-tab").forEach((tab) => {
    if (interactive) {
      tab.tabIndex = 0;
      tab.removeAttribute("aria-disabled");
    } else {
      tab.tabIndex = -1;
      tab.setAttribute("aria-disabled", "true");
    }
  });
}

/** Persist preference only when signed in. Guests also rerender underlines. */
export function setDifficulty(value, { persist = true, rerender = false } = {}) {
  currentDifficulty = value;
  setRenderState({ difficulty: value });
  updateTabUI(value);
  applyDifficultyTabMode();

  if (persist && isLoggedIn()) {
    persistUserSettings({ difficulty: value });
  }

  if (rerender) {
    rerenderCurrent();
  }
}

/** Highlight the band that matches the user’s known-word count. */
export function syncDifficultyTabsFromKnown(learnedCount) {
  if (!isLoggedIn()) {
    applyDifficultyTabMode();
    return currentDifficulty;
  }

  const value = difficultyFromKnownCount(learnedCount);
  currentDifficulty = value;
  setRenderState({ difficulty: value });
  updateTabUI(value);
  applyDifficultyTabMode();
  return value;
}

/** Build level tabs; guests can click, signed-in users see a known-count indicator. */
export function initSlider(initialValue) {
  const container = document.getElementById("difficultyTabs");
  if (!container) return DIFFICULTY_STEPS;

  container.innerHTML = "";

  DIFFICULTY_STEPS.forEach((step, index) => {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "segment-tab";
    tab.dataset.value = String(step.value);
    tab.textContent = step.label;
    tab.setAttribute("role", "tab");
    tab.id = `difficulty-tab-${index}`;
    tab.addEventListener("click", (e) => {
      if (!guestCanChooseDifficulty()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      setDifficulty(step.value, { persist: false, rerender: true });
    });
    container.appendChild(tab);
  });

  setDifficulty(initialValue, { persist: false, rerender: false });
  return DIFFICULTY_STEPS;
}

/** No entrance walk — tabs just show the current band. */
export function animateDifficultyTabs() {
  return 0;
}
