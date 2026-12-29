import { isLoggedIn, signOut, getUser } from "../core/auth.js";
import {
  countLearnedWords,
  onLearnedWordsChange,
  onWordBankChange
} from "../core/word-bank.js";
import { getWeeklyFlashLabel } from "../core/weekly-flashcards.js";
import {
  TORAH_STRONGS_TOTAL,
  TORAH_PROGRESS_BOUNDARIES,
  TORAH_PROGRESS_SECTIONS,
  learnedProgressPercent,
  progressTickPercent,
  progressSectionPercent
} from "../core/difficulty.js";
import {
  getProfileFirstName,
  getReadingStreak,
  loadUserProfile
} from "../core/profile.js";
import { shouldAutoOpenWalkthrough } from "../core/walkthrough.js";
import { openAuthPanel } from "./auth-panel.js";
import { openWalkthrough } from "./walkthrough-overlay.js";
import {
  syncDifficultyTabsFromKnown,
  setDifficulty,
  getCurrentDifficulty,
  GUEST_DIFFICULTY
} from "./slider.js";
import {
  canUseFullReading,
  getIsPatron,
  hasLifetimeAccess,
  loadEntitlements
} from "../core/entitlements.js";
import { openPricingOverlay, requireLifetimeAccess } from "./pricing-overlay.js";

let api = null;
let revealing = false;
let difficultyEntranceTimer = null;
let difficultyCountRaf = null;
let kickerTimer = null;
let kickerIndex = 0;

const KICKER_HOLD_MS = 2400;
const KICKER_FADE_MS = 550;

function els() {
  return {
    overlay: document.getElementById("homeOverlay"),
    bgVideo: document.getElementById("homeBgVideo"),
    kicker: document.getElementById("homeKicker"),
    signInBtn: document.getElementById("homeSignInBtn"),
    signUpBtn: document.getElementById("homeSignUpBtn"),
    upgradeBtn: document.getElementById("homeUpgradeBtn"),
    accessBadge: document.getElementById("homeAccessBadge"),
    authBar: document.getElementById("homeAuthBar"),
    profileBtn: document.getElementById("homeProfileBtn"),
    profileName: document.getElementById("homeProfileName"),
    authMenu: document.getElementById("homeAuthMenu"),
    wordBankBtn: document.getElementById("homeWordBankBtn"),
    progressMenuBtn: document.getElementById("homeProgressBtn"),
    signOutBtn: document.getElementById("homeSignOutBtn"),
    walkthroughBtn: document.getElementById("homeWalkthroughBtn"),
    streak: document.getElementById("homeStreak"),
    progress: document.getElementById("homeProgress"),
    progressMeta: document.getElementById("homeProgressMeta"),
    progressFill: document.getElementById("homeProgressFill"),
    progressMarkers: document.getElementById("homeProgressMarkers"),
    threeBtn: document.getElementById("homeThreeBtn"),
    tryItBtn: document.getElementById("homeTryItBtn"),
    todayBtn: document.getElementById("homeTodayBtn"),
    findBtn: document.getElementById("homeFindBtn"),
    pricingBtn: document.getElementById("homePricingBtn"),
    practiceBtn: document.getElementById("homePracticeBtn"),
    summaryBtn: document.getElementById("homeSummaryBtn"),
    storyBtn: document.getElementById("homeStoryBtn"),
    weeklyFlashBtn: document.getElementById("homeWeeklyFlashBtn"),
    verbPracticeBtn: document.getElementById("homeVerbPracticeBtn"),
    loadingHint: document.getElementById("homeLoadingHint")
  };
}

/** Paint a Torah-scale progress bar (shared by home, feedback, difficulty bar). */
export function paintTorahProgress({
  metaEl,
  fillEl,
  markersEl,
  learned = 0,
  animateFrom = null,
  showLabels = true
} = {}) {
  const count = Number(learned) || 0;
  const pct = learnedProgressPercent(count);

  if (metaEl) {
    metaEl.textContent = `${count.toLocaleString("en-US")} / ${TORAH_STRONGS_TOTAL.toLocaleString("en-US")}`;
  }

  const markerKey = `sections-${TORAH_PROGRESS_SECTIONS.map((s) => s.label).join("-")}-${showLabels ? "labels" : "ticks"}`;
  if (markersEl && markersEl.dataset.ready !== markerKey) {
    const ticks = TORAH_PROGRESS_BOUNDARIES.map((_, index) => {
      const edge =
        index === 0
          ? " is-start"
          : index === TORAH_PROGRESS_BOUNDARIES.length - 1
            ? " is-end"
            : "";
      return `<span class="torah-progress-tick${edge}" style="left:${progressTickPercent(index)}%"></span>`;
    }).join("");
    const labels = showLabels
      ? TORAH_PROGRESS_SECTIONS.map(
          (section, index) =>
            `<span class="torah-progress-section-label" style="left:${progressSectionPercent(index)}%">${section.label}</span>`
        ).join("")
      : "";
    markersEl.innerHTML = ticks + labels;
    markersEl.dataset.ready = markerKey;
  }

  if (!fillEl) return;

  if (animateFrom != null) {
    fillEl.style.transition = "none";
    fillEl.style.width = `${learnedProgressPercent(animateFrom)}%`;
    void fillEl.offsetWidth;
    fillEl.style.transition = "";
  }
  fillEl.style.width = `${pct}%`;
}

export function isHomeOpen() {
  return document.body.classList.contains("home-open");
}

let applyingHistory = false;

function homeHistoryUrl() {
  const url = new URL(window.location.href);
  url.searchParams.delete("read");
  return `${url.pathname}${url.search}${url.hash}`;
}

function readHistoryUrl() {
  const url = new URL(window.location.href);
  url.searchParams.set("read", "1");
  return `${url.pathname}${url.search}${url.hash}`;
}

function writeViewHistory(view, mode, extra = {}) {
  const state = { yadView: view, ...extra };
  const href = view === "read" ? readHistoryUrl() : homeHistoryUrl();
  if (mode === "push") window.history.pushState(state, "", href);
  else window.history.replaceState(state, "", href);
}

function viewFromLocation() {
  return new URLSearchParams(window.location.search).get("read") === "1"
    ? "read"
    : "home";
}

function goHomeFromReader() {
  if (isHomeOpen()) return;
  if (window.history.state?.fromHome) {
    window.history.back();
    return;
  }
  showHomeOverlay();
  writeViewHistory("home", "push");
}

function onHistoryPop() {
  applyingHistory = true;
  try {
    if (viewFromLocation() === "read") {
      if (isHomeOpen()) dismissHomeImmediately();
    } else if (!isHomeOpen()) {
      showHomeOverlay();
    }
  } finally {
    applyingHistory = false;
  }
}

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function startHomeVideo() {
  const { bgVideo } = els();
  if (!bgVideo) return;
  if (prefersReducedMotion()) {
    bgVideo.pause();
    return;
  }
  const play = bgVideo.play();
  if (play && typeof play.catch === "function") play.catch(() => {});
}

function stopHomeVideo() {
  const { bgVideo } = els();
  if (!bgVideo) return;
  bgVideo.pause();
}

function kickerPhrases() {
  const { kicker } = els();
  return kicker ? [...kicker.querySelectorAll(".home-kicker-phrase")] : [];
}

function stopHomeKicker() {
  if (kickerTimer) {
    window.clearTimeout(kickerTimer);
    kickerTimer = null;
  }
}

function showKickerPhrase(index) {
  const phrases = kickerPhrases();
  phrases.forEach((phrase, i) => {
    phrase.classList.toggle("is-active", i === index);
  });
}

function scheduleKickerAdvance() {
  stopHomeKicker();
  const phrases = kickerPhrases();
  if (phrases.length < 2 || !document.body.classList.contains("home-open")) return;

  kickerTimer = window.setTimeout(() => {
    const fadeMs = prefersReducedMotion() ? 0 : KICKER_FADE_MS;
    showKickerPhrase(-1);
    kickerTimer = window.setTimeout(() => {
      kickerIndex = (kickerIndex + 1) % phrases.length;
      showKickerPhrase(kickerIndex);
      scheduleKickerAdvance();
    }, fadeMs);
  }, KICKER_HOLD_MS);
}

function startHomeKicker() {
  stopHomeKicker();
  const phrases = kickerPhrases();
  if (!phrases.length) return;

  kickerIndex = 0;
  showKickerPhrase(-1);
  const fadeIn = () => {
    showKickerPhrase(0);
    scheduleKickerAdvance();
  };

  if (prefersReducedMotion()) {
    fadeIn();
    return;
  }

  kickerTimer = window.setTimeout(fadeIn, 40);
}

export function showHomeOverlay() {
  const { overlay } = els();
  document.body.classList.add("home-open");
  document.body.classList.remove("home-dismissed");
  fadeOutToken += 1;
  if (overlay) {
    overlay.hidden = false;
    overlay.classList.remove("is-dismissing");
  }
  api?.onShowHome?.();
  refreshHomeChrome();
  startHomeKicker();
  startHomeVideo();
  if (api?.isReadingReady?.()) {
    setHomeReadingReady(true);
  }
  if (!applyingHistory && viewFromLocation() === "read") {
    writeViewHistory("home", "push");
  }
}

function setCtasEnabled(enabled) {
  const {
    threeBtn,
    tryItBtn,
    todayBtn,
    findBtn,
    practiceBtn,
    summaryBtn,
    storyBtn,
    weeklyFlashBtn,
    verbPracticeBtn
  } = els();
  [threeBtn, tryItBtn, todayBtn, findBtn].forEach((btn) => {
    if (btn && !btn.hidden) btn.disabled = !enabled;
  });
  if (practiceBtn && !practiceBtn.hidden) {
    practiceBtn.disabled = !enabled && revealing;
  }
  if (summaryBtn && !summaryBtn.hidden) {
    summaryBtn.disabled = !enabled && revealing;
  }
  if (storyBtn && !storyBtn.hidden) {
    storyBtn.disabled = !enabled && revealing;
  }
  if (weeklyFlashBtn && !weeklyFlashBtn.hidden) {
    weeklyFlashBtn.disabled = !enabled && revealing;
  }
  if (verbPracticeBtn && !verbPracticeBtn.hidden) {
    verbPracticeBtn.disabled = !enabled && revealing;
  }
}

export function setHomeReadingReady(ready) {
  const { loadingHint } = els();
  if (loadingHint) loadingHint.hidden = true;
  if (!revealing) setCtasEnabled(ready);
}

function difficultyProgressEls() {
  return {
    progress: document.getElementById("difficultyProgress"),
    fill: document.getElementById("difficultyProgressFill"),
    meta: document.getElementById("difficultyProgressMeta")
  };
}

function initDifficultyBarSticky() {
  const wrap = document.getElementById("difficultySticky");
  if (!wrap || wrap.dataset.stickyBound === "1") return;
  wrap.dataset.stickyBound = "1";

  let ticking = false;
  const syncStuck = () => {
    ticking = false;
    wrap.classList.toggle("is-stuck", wrap.getBoundingClientRect().top <= 0.5);
  };

  window.addEventListener(
    "scroll",
    () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(syncStuck);
    },
    { passive: true }
  );
  window.addEventListener("resize", syncStuck, { passive: true });
  syncStuck();
}

const DIFFICULTY_CHROME_FADE_MS = 550;
const DIFFICULTY_FILL_MS = 2000;

export function cancelDifficultyProgressEntrance() {
  if (difficultyEntranceTimer != null) {
    window.clearTimeout(difficultyEntranceTimer);
    difficultyEntranceTimer = null;
  }
  if (difficultyCountRaf != null) {
    window.cancelAnimationFrame(difficultyCountRaf);
    difficultyCountRaf = null;
  }
}

function growDifficultyFill(learned) {
  const { progress, fill, meta } = difficultyProgressEls();
  if (!progress || !fill || !isLoggedIn()) return;

  const count = Math.max(0, Number(learned) || 0);
  const pct = learnedProgressPercent(count);
  const totalLabel = TORAH_STRONGS_TOTAL.toLocaleString("en-US");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  fill.style.transition = "none";
  fill.style.width = "0%";
  if (meta) meta.textContent = `0 / ${totalLabel}`;
  void fill.offsetWidth;

  if (reducedMotion) {
    fill.style.transition = "";
    fill.style.width = `${pct}%`;
    if (meta) {
      meta.textContent = `${count.toLocaleString("en-US")} / ${totalLabel}`;
    }
    return;
  }

  fill.style.transition = `width ${DIFFICULTY_FILL_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
  fill.style.width = `${pct}%`;

  if (!meta || count <= 0) {
    if (meta) {
      meta.textContent = `${count.toLocaleString("en-US")} / ${totalLabel}`;
    }
    return;
  }

  const start = performance.now();
  const tick = (now) => {
    const t = Math.min(1, (now - start) / DIFFICULTY_FILL_MS);
    const eased = 1 - (1 - t) ** 3;
    const n = Math.round(count * eased);
    meta.textContent = `${n.toLocaleString("en-US")} / ${totalLabel}`;
    if (t < 1) {
      difficultyCountRaf = requestAnimationFrame(tick);
    } else {
      difficultyCountRaf = null;
    }
  };
  difficultyCountRaf = requestAnimationFrame(tick);
}

function playDifficultyProgressEntrance(learned) {
  const { progress, fill, meta } = difficultyProgressEls();
  if (!progress || !fill || !isLoggedIn()) return;

  const totalLabel = TORAH_STRONGS_TOTAL.toLocaleString("en-US");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  syncDifficultyTabsFromKnown(learned);
  progress.hidden = false;
  progress.classList.remove("is-chrome-visible");
  fill.style.transition = "none";
  fill.style.width = "0%";
  if (meta) meta.textContent = `0 / ${totalLabel}`;
  void progress.offsetWidth;

  if (reducedMotion) {
    progress.classList.add("is-chrome-visible");
    growDifficultyFill(learned);
    return;
  }

  requestAnimationFrame(() => {
    progress.classList.add("is-chrome-visible");
  });

  difficultyEntranceTimer = window.setTimeout(() => {
    difficultyEntranceTimer = null;
    growDifficultyFill(learned);
  }, DIFFICULTY_CHROME_FADE_MS);
}

/** Progress bar enters only after Hebrew reveal; fade chrome, then grow fill. */
export function scheduleDifficultyProgressEntrance({ delayMs = 0 } = {}) {
  cancelDifficultyProgressEntrance();
  if (!isLoggedIn()) return;

  const { progress, fill, meta } = difficultyProgressEls();
  if (!progress || !fill) return;

  progress.hidden = true;
  progress.classList.remove("is-chrome-visible");
  fill.style.transition = "none";
  fill.style.width = "0%";
  if (meta) {
    meta.textContent = `0 / ${TORAH_STRONGS_TOTAL.toLocaleString("en-US")}`;
  }

  const run = async () => {
    difficultyEntranceTimer = null;
    let learned = 0;
    try {
      learned = await countLearnedWords();
    } catch {
      learned = 0;
    }
    playDifficultyProgressEntrance(learned);
  };

  if (delayMs <= 0) {
    run();
    return;
  }

  difficultyEntranceTimer = window.setTimeout(run, delayMs);
}

let walkthroughAutoTried = false;

function maybeAutoOpenWalkthrough() {
  // How it works is hidden for now — skip auto-open.
  return;
}

function closeHomeAuthMenu() {
  const { authMenu, profileBtn } = els();
  if (authMenu) authMenu.hidden = true;
  profileBtn?.setAttribute("aria-expanded", "false");
}

async function refreshHomeChrome() {
  const {
    overlay,
    signInBtn,
    signUpBtn,
    upgradeBtn,
    accessBadge,
    authBar,
    profileBtn,
    profileName,
    streak,
    progress,
    progressMeta,
    progressFill,
    progressMarkers,
    practiceBtn,
    summaryBtn,
    pricingBtn,
    storyBtn,
    weeklyFlashBtn,
    verbPracticeBtn
  } = els();
  const difficulty = difficultyProgressEls();
  const loggedIn = isLoggedIn();

  overlay?.classList.toggle("is-logged-in", loggedIn);

  if (signInBtn) signInBtn.hidden = loggedIn;
  if (signUpBtn) signUpBtn.hidden = loggedIn;
  if (authBar) authBar.hidden = !loggedIn;

  let lifetime = false;
  let patron = false;
  if (loggedIn) {
    try {
      const access = await loadEntitlements();
      lifetime = access.accessTier === "lifetime";
      patron = Boolean(access.isPatron);
    } catch {
      lifetime = hasLifetimeAccess();
      patron = getIsPatron();
    }
  }
  if (upgradeBtn) upgradeBtn.hidden = !loggedIn || lifetime;
  if (accessBadge) {
    accessBadge.hidden = !lifetime;
    accessBadge.textContent = patron ? "Gift License" : "Lifetime";
  }
  if (loggedIn) {
    try {
      await loadUserProfile();
    } catch {
      /* ignore */
    }
    if (profileName) profileName.textContent = getProfileFirstName();
    profileBtn?.setAttribute(
      "aria-label",
      `Signed in as ${getUser()?.email || "user"}`
    );
  } else {
    if (profileName) profileName.textContent = "";
    closeHomeAuthMenu();
  }

  // Practice tools stay visible; click handlers gate on login / word bank
  if (practiceBtn) practiceBtn.hidden = false;
  if (summaryBtn) summaryBtn.hidden = false;
  if (pricingBtn) pricingBtn.hidden = loggedIn;
  // Practice story — hidden for now (feature kept for soon)
  if (storyBtn) storyBtn.hidden = true;
  if (weeklyFlashBtn) {
    weeklyFlashBtn.hidden = false;
    weeklyFlashBtn.textContent = getWeeklyFlashLabel();
  }
  if (verbPracticeBtn) verbPracticeBtn.hidden = false;

  const practiceCol = document.querySelector(".home-actions-practice");
  if (practiceCol) {
    practiceCol.hidden = false;
  }

  if (!loggedIn) {
    if (streak) {
      streak.hidden = true;
      streak.textContent = "";
    }
    if (progress) progress.hidden = true;
    if (difficulty.progress) difficulty.progress.hidden = true;
    setDifficulty(getCurrentDifficulty(), {
      persist: false,
      rerender: false
    });
    maybeAutoOpenWalkthrough();
    return;
  }

  let learned = 0;
  try {
    learned = await countLearnedWords();
  } catch {
    learned = 0;
  }

  if (weeklyFlashBtn) {
    weeklyFlashBtn.textContent = getWeeklyFlashLabel(learned);
  }

  syncDifficultyTabsFromKnown(learned);

  const streakCount = getReadingStreak();
  if (streak) {
    if (streakCount > 0) {
      streak.hidden = false;
      streak.textContent =
        streakCount === 1 ? "1-day streak" : `${streakCount}-day streak`;
    } else {
      streak.hidden = true;
      streak.textContent = "";
    }
  }

  if (progress) {
    progress.hidden = false;
    paintTorahProgress({
      metaEl: progressMeta,
      fillEl: progressFill,
      markersEl: progressMarkers,
      learned,
      showLabels: false
    });
  }

  if (difficulty.progress && difficultyEntranceTimer == null && difficultyCountRaf == null) {
    difficulty.progress.hidden = false;
    difficulty.progress.classList.add("is-chrome-visible");
    if (difficulty.fill) difficulty.fill.style.transition = "";
    paintTorahProgress({
      metaEl: difficulty.meta,
      fillEl: difficulty.fill,
      learned
    });
  }
}

let fadeOutToken = 0;

function fadeOutOverlay() {
  const { overlay } = els();
  stopHomeKicker();
  stopHomeVideo();
  const token = ++fadeOutToken;
  return new Promise((resolve) => {
    if (!overlay) {
      document.body.classList.remove("home-open");
      document.body.classList.add("home-dismissed");
      resolve();
      return;
    }

    overlay.classList.add("is-dismissing");
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      // Back may have reopened home before the fade timeout fires.
      if (token !== fadeOutToken || !overlay.classList.contains("is-dismissing")) {
        resolve();
        return;
      }
      document.body.classList.remove("home-open");
      document.body.classList.add("home-dismissed");
      overlay.classList.remove("is-dismissing");
      resolve();
    };

    overlay.addEventListener("transitionend", (e) => {
      if (e.propertyName === "opacity") finish();
    }, { once: true });
    window.setTimeout(finish, 500);
  });
}

async function reveal(mode) {
  if (revealing || !api) return;
  revealing = true;
  setCtasEnabled(false);

  const { loadingHint } = els();
  if (loadingHint) loadingHint.hidden = true;

  try {
    await api.waitUntilReadingReady();
    await api.revealReading(mode);
    await fadeOutOverlay();
    if (!applyingHistory && !isHomeOpen()) {
      writeViewHistory("read", "push", { fromHome: true });
    }
  } finally {
    revealing = false;
    setCtasEnabled(true);
    if (loadingHint) loadingHint.hidden = true;
  }
}

/** Dismiss home into reading (used after placement). */
export function startReadingFromHome(mode = "three") {
  return reveal(mode);
}

/** Hide home with no animation (used when resuming a saved reading position). */
export function dismissHomeImmediately() {
  const { overlay } = els();
  fadeOutToken += 1;
  stopHomeKicker();
  stopHomeVideo();
  document.body.classList.remove("home-open");
  document.body.classList.add("home-dismissed");
  if (overlay) {
    overlay.hidden = true;
    overlay.classList.remove("is-dismissing");
  }
  if (!applyingHistory) writeViewHistory("read", "replace");
  void refreshHomeChrome();
}

export function initHomeOverlay(handlers) {
  api = handlers;
  const {
    overlay,
    signInBtn,
    signUpBtn,
    upgradeBtn,
    accessBadge,
    profileBtn,
    authMenu,
    wordBankBtn,
    progressMenuBtn,
    signOutBtn,
    walkthroughBtn,
    threeBtn,
    tryItBtn,
    todayBtn,
    findBtn,
    practiceBtn,
    summaryBtn,
    pricingBtn,
    storyBtn,
    weeklyFlashBtn,
    verbPracticeBtn
  } = els();

  if (!overlay) return;

  const params = new URLSearchParams(window.location.search);
  if (params.get("read") === "1") {
    document.body.classList.remove("home-open");
    document.body.classList.add("home-dismissed");
    overlay.hidden = true;
    writeViewHistory("read", "replace");
  } else {
    showHomeOverlay();
    setHomeReadingReady(false);
    writeViewHistory("home", "replace");
  }

  window.addEventListener("popstate", onHistoryPop);

  signInBtn?.addEventListener("click", () => openAuthPanel());
  signUpBtn?.addEventListener("click", () => openAuthPanel("signup"));
  upgradeBtn?.addEventListener("click", () => {
    void openPricingOverlay();
  });
  accessBadge?.addEventListener("click", () => {
    closeHomeAuthMenu();
    void openPricingOverlay();
  });
  pricingBtn?.addEventListener("click", () => {
    void openPricingOverlay();
  });
  profileBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!authMenu) return;
    const open = authMenu.hidden;
    authMenu.hidden = !open;
    profileBtn.setAttribute("aria-expanded", open ? "true" : "false");
  });
  document.addEventListener("click", (e) => {
    if (!authMenu || authMenu.hidden) return;
    if (e.target.closest("#homeProfileBtn") || e.target.closest("#homeAuthMenu")) {
      return;
    }
    closeHomeAuthMenu();
  });
  progressMenuBtn?.addEventListener("click", async () => {
    closeHomeAuthMenu();
    if (!(await requireLifetimeAccess())) return;
    api?.openReadingMap?.();
  });
  wordBankBtn?.addEventListener("click", async () => {
    closeHomeAuthMenu();
    if (!(await requireLifetimeAccess())) return;
    api?.openWordBank?.();
  });
  signOutBtn?.addEventListener("click", async () => {
    closeHomeAuthMenu();
    try {
      await signOut();
    } catch {
      /* ignore */
    }
    refreshHomeChrome();
  });
  walkthroughBtn?.addEventListener("click", () => {
    openWalkthrough({ fromStart: true });
  });
  threeBtn?.addEventListener("click", () => reveal("three"));
  tryItBtn?.addEventListener("click", () => {
    reveal("three");
  });
  todayBtn?.addEventListener("click", async () => {
    await loadEntitlements();
    reveal(canUseFullReading() ? "aliyah" : "three");
  });
  findBtn?.addEventListener("click", () => {
    api?.openFind?.();
  });
  practiceBtn?.addEventListener("click", () => {
    api?.openPractice?.();
  });
  summaryBtn?.addEventListener("click", async () => {
    if (!isLoggedIn()) {
      openAuthPanel();
      return;
    }
    if (!(await requireLifetimeAccess())) return;
    api?.openReadingMap?.();
  });
  storyBtn?.addEventListener("click", () => {
    api?.openPracticeStory?.();
  });
  weeklyFlashBtn?.addEventListener("click", () => {
    api?.openWeeklyFlash?.();
  });
  verbPracticeBtn?.addEventListener("click", () => {
    api?.openVerbPractice?.();
  });

  onLearnedWordsChange(() => {
    refreshHomeChrome();
  });
  onWordBankChange(() => {
    refreshHomeChrome();
  });

  document.getElementById("siteLogo")?.addEventListener("click", () => {
    goHomeFromReader();
    refreshHomeChrome();
  });

  initDifficultyBarSticky();
  refreshHomeChrome();
}

export function refreshHomeOverlay() {
  refreshHomeChrome();
}
