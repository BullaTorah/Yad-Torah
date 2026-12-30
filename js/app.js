import {
  initLexicon,
  lookupSenses,
  resolveLexiconMode
} from "./core/lexicon.js";
import {
  resolveStoredDifficulty,
  difficultyFromKnownCount
} from "./core/difficulty.js";
import {
  fetchCalendar,
  fetchAliyahText,
  findParshaItem,
  normalizeVerses,
  getAliyahIndexForToday,
  getAliyahOverrideFromQuery,
  formatAliyahDisplay
} from "./core/sefaria.js";
import {
  initAuth,
  onAuthStateChange,
  isLoggedIn,
  getUser,
  peekAuthCallback,
  cleanAuthCallbackUrl
} from "./core/auth.js";
import {
  getUserDifficulty,
  getUserDiaspora,
  mergeSettingsOnLogin,
  persistUserSettings,
  clearCloudSettings
} from "./core/user-settings.js";
import {
  clearProfileCache,
  loadUserProfile
} from "./core/profile.js";
import {
  claimPendingPolarOrders,
  clearEntitlements,
  canUseFullReading,
  loadEntitlements,
  waitForLifetimeAccess
} from "./core/entitlements.js";
import {
  hidePricingOverlay,
  initPricingOverlay,
  openPricingOverlay,
  promptGiftAfterCheckout,
  requireLifetimeAccess,
  resumePendingCheckout
} from "./ui/pricing-overlay.js";
import {
  loadWordBank,
  clearWordBank,
  seedKnownWordsForLevel,
  countLearnedWords
} from "./core/word-bank.js";
import { clearWeeklyFlashState } from "./core/weekly-flashcards.js";
import {
  loadReadingMap,
  clearReadingMapCache,
  recordReadingOpen
} from "./core/reading-map.js";
import {
  saveReadingPosition,
  loadReadingPosition,
  clearReadingPosition
} from "./core/reading-position.js";
import { getTahotRankedFrequency } from "./core/lookup-tahot.js";
import {
  loadDailyVocabPractice,
  shouldOfferDailyVocab
} from "./core/daily-vocab.js";
import { loadPracticeStory } from "./core/practice-story.js";
import {
  initRender,
  render,
  showLoading,
  showError,
  updateAliyahInfo,
  setRenderState
} from "./ui/render.js";
import {
  initSlider,
  setDifficulty,
  getCurrentDifficulty,
  GUEST_DIFFICULTY
} from "./ui/slider.js";
import { initPopupHandlers, showPopup, hidePopup } from "./ui/popup.js";
import {
  initAuthPanel,
  openAuthPanel,
  showConfirmWelcome,
  hideConfirmWelcome
} from "./ui/auth-panel.js";
import {
  initWordBankPanel,
  showWordBankPanel,
  refreshWordBankPanel
} from "./ui/word-bank-panel.js";
import {
  initReadingMapOverlay,
  showReadingMapOverlay,
  hideReadingMapOverlay
} from "./ui/reading-map-overlay.js";
import {
  initFindOverlay,
  showFindOverlay
} from "./ui/find-overlay.js";
import {
  initDailyVocabOverlay,
  showDailyVocabLoading,
  showDailyVocabOverlay,
  showDailyVocabError,
  hideDailyVocabOverlay
} from "./ui/daily-vocab-overlay.js";
import {
  initPracticeStoryOverlay,
  startPracticeStory,
  hidePracticeStoryOverlay
} from "./ui/practice-story-overlay.js";
import {
  initWeeklyFlashOverlay,
  openWeeklyFlashOverlay
} from "./ui/weekly-flash-overlay.js";
import {
  initVerbPracticeOverlay,
  openVerbPracticeOverlay
} from "./ui/verb-practice-overlay.js";
import {
  initHomeOverlay,
  isHomeOpen,
  setHomeReadingReady,
  refreshHomeOverlay,
  showHomeOverlay,
  scheduleDifficultyProgressEntrance,
  startReadingFromHome,
  dismissHomeImmediately
} from "./ui/home.js";
import {
  initReadingFeedback,
  resetReadingFeedback
} from "./ui/reading-feedback.js";
import {
  initPlacementCatalog,
  markPlacementDone
} from "./core/placement.js";
import { initTheme } from "./core/theme.js";
import {
  initPlacementOverlay,
  openPlacementOverlay
} from "./ui/placement-overlay.js";
import { initWalkthroughOverlay } from "./ui/walkthrough-overlay.js";

const loadJSON = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Fetch failed (${res.status})`);
  return res.json();
};

const MAX_ALIYAH_TABS = 7;
const ALIYAH_TAB_BASE_GAP_MS = 100;
const ALIYAH_TAB_GAP_MULTIPLIER = 1.25;

let isDiaspora = true;
let sliderInitialized = false;
let cachedLexiconData = null;
let loadInFlight = null;
let currentAliyotCount = MAX_ALIYAH_TABS;
let aliyahTabAnimTimers = [];
let sessionAliyahOverride = null;
let fullVerses = [];
let currentTitle = "";
let currentAliyahRef = "";
let currentParshaTitle = "";
let currentAliyahNumber = 1;
/** When set, loadReading uses this parasha's aliyot instead of today's calendar. */
let customParashaAliyot = null;
let customParashaTitle = null;
let genesisChapter = null;
let readingMode = "aliyah";
let readingReady = false;
let readingReadyResolvers = [];
let readingLoadGeneration = 0;

function markReadingReady(ready) {
  readingReady = ready;
  setHomeReadingReady(ready);
  if (ready) {
    const waiters = readingReadyResolvers;
    readingReadyResolvers = [];
    waiters.forEach((resolve) => resolve());
  }
}

function waitUntilReadingReady() {
  if (readingReady) return Promise.resolve();
  return new Promise((resolve) => {
    readingReadyResolvers.push(resolve);
  });
}

function applyDisplayedVerses({
  animate = false,
  animateDelay = 0,
  trackOpen = !isHomeOpen()
} = {}) {
  if (!fullVerses.length) return { entranceEndMs: 0 };
  const verses =
    readingMode === "three" ? fullVerses.slice(0, 3) : fullVerses;
  setRenderState({ title: currentTitle, verses });
  const result = render(currentTitle, verses, { animate, animateDelay });
  resetReadingFeedback();
  if (trackOpen) {
    void recordReadingOpen({
      verseRefs: verses.map((v) => v.ref).filter(Boolean),
      parshaTitle: currentParshaTitle,
      aliyahNumber: currentAliyahNumber
    });
  }
  return result || { entranceEndMs: 0 };
}

async function revealReading(mode) {
  if (mode !== "genesis") genesisChapter = null;
  readingMode = mode === "three" ? "three" : "aliyah";
  const aliyahMs = setAliyahTabsUI(getActiveAliyahNumber(), { animate: true });
  const { entranceEndMs } = applyDisplayedVerses({
    animate: true,
    animateDelay: aliyahMs + 120,
    trackOpen: true
  });
  scheduleDifficultyProgressEntrance({ delayMs: entranceEndMs });
  hidePopup();
}

async function openGenesisFree(chapter = 1) {
  genesisChapter = Math.min(3, Math.max(1, Number(chapter) || 1));
  customParashaAliyot = null;
  customParashaTitle = null;
  sessionAliyahOverride = null;
  await loadReading();
  readingMode = "aliyah";
  if (isHomeOpen()) {
    await startReadingFromHome("genesis");
  } else {
    hidePopup();
  }
}

async function openAliyahFromProgress({
  parashaName,
  aliyahNumber,
  aliyahRefs,
  verseRef
}) {
  if (!canUseFullReading()) {
    await openPricingOverlay();
    return;
  }
  genesisChapter = null;
  customParashaAliyot = Array.isArray(aliyahRefs)
    ? aliyahRefs.slice(0, 7)
    : null;
  customParashaTitle = parashaName || null;
  sessionAliyahOverride = Math.min(
    7,
    Math.max(1, Number(aliyahNumber) || 1)
  );

  await loadReading();
  readingMode = "aliyah";

  if (isHomeOpen()) {
    await startReadingFromHome("aliyah");
  } else {
    hidePopup();
    applyDisplayedVerses({ animate: false, trackOpen: true });
  }

  if (verseRef) {
    await nextFrames();
    scrollToVerseRef(verseRef);
    await nextFrames();
    scrollToVerseRef(verseRef);
  }
}

function clearCustomParasha() {
  genesisChapter = null;
  customParashaAliyot = null;
  customParashaTitle = null;
}

// ---------------------------------------------------------------------------
// Remember reading position (survives tab discard / reload)
// ---------------------------------------------------------------------------

let startupDone = false;
let resumeInProgress = false;
let positionSaveTimer = null;
let lastAuthUserId = null;

function nextFrames() {
  return new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))
  );
}

/** Bottom edge of the pinned header stack (0 if none). */
function getReadingStickyBottom() {
  const sticky = document.getElementById("difficultySticky");
  if (!sticky) return 0;
  return Math.max(0, sticky.getBoundingClientRect().bottom);
}

function getTopVisibleVerseRef() {
  const verses = document.querySelectorAll("#content .verse[data-verse-ref]");
  const edge = getReadingStickyBottom() + 4;
  for (const el of verses) {
    if (el.getBoundingClientRect().bottom > edge) {
      return el.dataset.verseRef || "";
    }
  }
  return "";
}

function persistReadingPosition() {
  if (resumeInProgress || !startupDone) return;
  if (isHomeOpen() || !readingReady || !fullVerses.length) return;

  const verseRef = getTopVisibleVerseRef() || fullVerses[0]?.ref || "";
  if (!verseRef || !currentParshaTitle) return;

  saveReadingPosition({
    parashaTitle: currentParshaTitle,
    aliyahNumber: currentAliyahNumber,
    mode: readingMode,
    verseRef,
    customAliyot: customParashaAliyot,
    customTitle: customParashaTitle
  });
}

function schedulePersistReadingPosition() {
  if (positionSaveTimer) return;
  positionSaveTimer = window.setTimeout(() => {
    positionSaveTimer = null;
    persistReadingPosition();
  }, 300);
}

function initReadingPositionTracking() {
  window.addEventListener("scroll", schedulePersistReadingPosition, {
    passive: true
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") persistReadingPosition();
  });
  window.addEventListener("pagehide", persistReadingPosition);
}

function scrollToVerseRef(verseRef) {
  if (!verseRef) return;
  const el = Array.from(
    document.querySelectorAll("#content .verse[data-verse-ref]")
  ).find((v) => v.dataset.verseRef === verseRef);
  if (!el) return;

  const root = document.documentElement;
  const prevBehavior = root.style.scrollBehavior;
  root.style.scrollBehavior = "auto";

  window.scrollTo(0, Math.max(0, el.getBoundingClientRect().top + window.scrollY - 8));
  // Header is pinned now — nudge so the verse sits just below it
  const delta = el.getBoundingClientRect().top - (getReadingStickyBottom() + 8);
  if (Math.abs(delta) > 1) window.scrollBy(0, delta);

  root.style.scrollBehavior = prevBehavior;
}

/** Applies saved portion state before the first loadReading(). */
function applyResumeState(resume) {
  readingMode = resume.mode === "three" ? "three" : "aliyah";
  sessionAliyahOverride = Math.min(
    7,
    Math.max(1, Number(resume.aliyahNumber) || 1)
  );
  if (resume.customAliyot?.length) {
    customParashaAliyot = resume.customAliyot.slice(0, 7);
    customParashaTitle = resume.customTitle || resume.parashaTitle;
  }
}

/** After the reading has loaded: drop home and scroll back to the saved verse. */
async function finishResume(resume) {
  const samePortion =
    readingReady && currentParshaTitle === resume.parashaTitle;

  if (!samePortion) {
    // New week / failed load — fall back to the normal home flow
    clearReadingPosition();
    const hadOverrides = Boolean(customParashaAliyot) || sessionAliyahOverride !== null;
    clearCustomParasha();
    sessionAliyahOverride = null;
    readingMode = "aliyah";
    if (hadOverrides) await loadReading();
    return;
  }

  resumeInProgress = true;
  try {
    dismissHomeImmediately();
    scheduleDifficultyProgressEntrance({ delayMs: 0 });
    await nextFrames();
    scrollToVerseRef(resume.verseRef);
    // Second pass once fonts / layout settle
    await nextFrames();
    scrollToVerseRef(resume.verseRef);
  } finally {
    resumeInProgress = false;
  }
}

async function openPracticeFromHome() {
  if (!isLoggedIn()) {
    showWordBankPanel();
    return;
  }
  if (!(await requireLifetimeAccess())) return;
  if (!shouldOfferDailyVocab()) {
    showWordBankPanel();
    return;
  }
  showDailyVocabLoading();
  try {
    const practice = await loadDailyVocabPractice();
    if (!practice?.items?.length) {
      hideDailyVocabOverlay();
      showWordBankPanel();
      return;
    }
    showDailyVocabOverlay(practice);
  } catch {
    showDailyVocabError(() => {
      void openPracticeFromHome();
    });
  }
}

function clearLegacyAliyahOverride() {
  try {
    localStorage.removeItem("torah-reader:aliyah-override");
  } catch {
    /* ignore */
  }
}

function clearAliyahTabAnimation() {
  aliyahTabAnimTimers.forEach(clearTimeout);
  aliyahTabAnimTimers = [];
}

function getTodayAliyahNumber() {
  return getAliyahIndexForToday() + 1;
}

function getActiveAliyahNumber() {
  const query = getAliyahOverrideFromQuery();
  if (query !== null) return query;

  if (sessionAliyahOverride !== null) return sessionAliyahOverride;

  return getTodayAliyahNumber();
}

function setDiasporaTabsUI(diaspora) {
  document.querySelectorAll("#diasporaTabs .segment-tab").forEach((tab) => {
    const active = tab.dataset.diaspora === String(diaspora);
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", active ? "true" : "false");
  });
}

function initDiasporaToggle() {
  const container = document.getElementById("diasporaTabs");
  if (!container) return;

  setDiasporaTabsUI(isDiaspora);

  container.querySelectorAll(".segment-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      isDiaspora = tab.dataset.diaspora === "true";
      persistUserSettings({ diaspora: isDiaspora });
      setDiasporaTabsUI(isDiaspora);
      hidePopup();
      loadReading();
    });
  });
}

function applyAliyahTabsUI(activeNumber) {
  const resolvedActive =
    activeNumber === undefined ? getActiveAliyahNumber() : activeNumber;

  document.querySelectorAll("#aliyahTabs .segment-tab").forEach((tab) => {
    const number = Number(tab.dataset.aliyah);
    const available = number <= currentAliyotCount;
    const active =
      resolvedActive !== null && available && number === resolvedActive;

    tab.disabled = !available;
    tab.classList.toggle("unavailable", !available);
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", active ? "true" : "false");
  });
}

function clearAliyahTabsHighlight() {
  applyAliyahTabsUI(null);
}

function animateAliyahTabs(targetNumber) {
  clearAliyahTabAnimation();

  const finalNumber = Math.min(
    Math.max(1, targetNumber),
    currentAliyotCount || MAX_ALIYAH_TABS
  );

  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    applyAliyahTabsUI(finalNumber);
    return 0;
  }

  applyAliyahTabsUI(1);

  if (finalNumber <= 1) return 0;

  let delay = 0;
  let gap = ALIYAH_TAB_BASE_GAP_MS;

  for (let step = 2; step <= finalNumber; step += 1) {
    delay += gap;
    aliyahTabAnimTimers.push(
      setTimeout(() => applyAliyahTabsUI(step), delay)
    );
    gap *= ALIYAH_TAB_GAP_MULTIPLIER;
  }

  return delay;
}

function setAliyahTabsUI(activeNumber = getActiveAliyahNumber(), { animate = false } = {}) {
  if (animate) {
    return animateAliyahTabs(activeNumber);
  }

  clearAliyahTabAnimation();
  applyAliyahTabsUI(activeNumber);
  return 0;
}

function initAliyahTabs() {
  const container = document.getElementById("aliyahTabs");
  if (!container || container.childElementCount) return;

  for (let i = 1; i <= MAX_ALIYAH_TABS; i++) {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "segment-tab";
    tab.dataset.aliyah = String(i);
    tab.textContent = String(i);
    tab.setAttribute("role", "tab");
    tab.addEventListener("click", () => {
      if (i > currentAliyotCount) return;

      if (genesisChapter) return;
      if (!canUseFullReading()) {
        void openPricingOverlay();
        return;
      }

      if (i === getTodayAliyahNumber()) {
        sessionAliyahOverride = null;
      } else {
        sessionAliyahOverride = i;
      }

      hidePopup();
      loadReading();
    });
    container.appendChild(tab);
  }

  clearAliyahTabsHighlight();
}

async function loadReading() {
  if (loadInFlight) {
    await loadInFlight;
  }

  loadInFlight = loadReadingInner().finally(() => {
    loadInFlight = null;
  });

  return loadInFlight;
}

async function loadReadingInner() {
  const loadId = ++readingLoadGeneration;
  markReadingReady(false);
  clearAliyahTabAnimation();
  clearAliyahTabsHighlight();
  showLoading();
  hidePopup();

  try {
    const lexiconMode = resolveLexiconMode();

    if (!cachedLexiconData) {
      const [gloss, wordLookup, frequency, tahotFrequency] = await Promise.all([
        loadJSON("data/gloss.json"),
        loadJSON("data/word-lookup.json"),
        loadJSON("data/lemma-frequency.json"),
        loadJSON("data/tahot/frequency.json")
      ]);
      cachedLexiconData = {
        gloss,
        wordLookup,
        frequency,
        tahotFrequency
      };
    }

    const { wordLookup, gloss, frequency, tahotFrequency } = cachedLexiconData;
    initPlacementCatalog({
      frequency: tahotFrequency,
      gloss
    });
    initRender();

    let aliyot;
    let title;

    if (genesisChapter) {
      aliyot = ["Genesis 1-3"];
      title = "Genesis 1–3";
    } else if (customParashaAliyot?.length) {
      aliyot = customParashaAliyot;
      title = customParashaTitle || "Parasha";
    } else {
      const calendar = await fetchCalendar(isDiaspora);
      const parsha = findParshaItem(calendar);

      if (!parsha?.extraDetails?.aliyot?.length) {
        throw new Error("No weekly Torah portion found for today.");
      }

      aliyot = parsha.extraDetails.aliyot;
      title = parsha.displayValue.en;
    }

    currentAliyotCount = aliyot.length;

    const aliyahNumber = Math.min(
      Math.max(1, getActiveAliyahNumber()),
      aliyot.length
    );
    const aliyahIndex = aliyahNumber - 1;
    const aliyahRef = aliyot[aliyahIndex];
    const textData = await fetchAliyahText(aliyahRef);
    let verses = normalizeVerses(textData, aliyahRef);

    verses = await initLexicon({
      mode: lexiconMode,
      legacyData: { wordLookup, gloss, frequency },
      tahotData: {
        gloss,
        frequency: tahotFrequency || { byStrongs: {} }
      },
      verses,
      loadJSON
    });

    if (!verses.length) {
      throw new Error("No verses returned for this aliyah.");
    }

    if (loadId !== readingLoadGeneration) return;

    currentTitle = title;
    currentParshaTitle = title || "";
    currentAliyahRef = aliyahRef || "";
    currentAliyahNumber = aliyahNumber;
    fullVerses = verses;
    updateAliyahInfo(formatAliyahDisplay(aliyahRef));
    const playEntrance = !isHomeOpen();
    const aliyahMs = setAliyahTabsUI(aliyahNumber, { animate: playEntrance });

    const difficulty = sliderInitialized
      ? getCurrentDifficulty()
      : isLoggedIn()
        ? resolveStoredDifficulty(getUserDifficulty(0), 0)
        : GUEST_DIFFICULTY;

    if (!sliderInitialized) {
      initSlider(difficulty);
      sliderInitialized = true;
    } else {
      setDifficulty(difficulty, { persist: false });
    }

    const { entranceEndMs } = applyDisplayedVerses({
      animate: playEntrance,
      animateDelay: playEntrance ? aliyahMs + 120 : 0
    });
    if (playEntrance) {
      scheduleDifficultyProgressEntrance({ delayMs: entranceEndMs });
    }
    markReadingReady(true);
  } catch (err) {
    if (loadId !== readingLoadGeneration) return;
    markReadingReady(false);
    showError(
      err.message || "Something went wrong while loading today's reading.",
      loadReading
    );
  }
}

async function applySessionSettings() {
  isDiaspora = getUserDiaspora(true);
  setDiasporaTabsUI(isDiaspora);

  const difficulty = isLoggedIn()
    ? resolveStoredDifficulty(getUserDifficulty(0), 0)
    : GUEST_DIFFICULTY;

  if (sliderInitialized) {
    setDifficulty(difficulty, { persist: false, rerender: true });
  }

  setAliyahTabsUI(null, { animate: false });
}

async function loadRankedFrequencyForSeed() {
  let ranked = getTahotRankedFrequency();
  if (ranked.length) return ranked;
  try {
    const tahotFrequency = await loadJSON("data/tahot/frequency.json");
    return Array.isArray(tahotFrequency?.ranked) ? tahotFrequency.ranked : [];
  } catch {
    return [];
  }
}

async function handleAuthChange(session) {
  if (session) {
    try {
      await loadUserProfile();
      await mergeSettingsOnLogin();
      await loadWordBank();
      await loadReadingMap();
      await loadEntitlements();
      await claimPendingPolarOrders();
    } catch {
      /* keep local settings on sync failure */
    }
  } else {
    clearCloudSettings();
    clearWordBank();
    clearWeeklyFlashState();
    clearReadingMapCache();
    clearProfileCache();
    clearEntitlements();
    hidePricingOverlay();
  }

  await applySessionSettings();
  refreshWordBankPanel();
  refreshHomeOverlay();
  loadReading();
  if (session) await resumePendingCheckout();
}

async function bootstrap() {
  clearLegacyAliyahOverride();

  // We restore scroll ourselves once the reading has rendered
  if ("scrollRestoration" in window.history) {
    window.history.scrollRestoration = "manual";
  }

  // Read before initHomeOverlay (it paints home, which would otherwise clear this)
  const resume = loadReadingPosition();
  if (resume) applyResumeState(resume);

  if (new URLSearchParams(window.location.search).get("preview") === "mobile") {
    document.documentElement.classList.add("mobile-preview");
  }

  initTheme();

  // Capture before the client exchanges / clears the callback URL
  const authCallback = peekAuthCallback();
  await initAuth();
  cleanAuthCallbackUrl();

  initAuthPanel({
    onOpenWordBank: () => showWordBankPanel(),
    onOpenReadingMap: () => showReadingMapOverlay(),
    onConfirmWelcomeStart: () => {
      if (isHomeOpen()) startReadingFromHome("three");
    }
  });

  // Confirm-email link → branded welcome. Password-reset also lands with
  // ?code=; PASSWORD_RECOVERY cancels this before the welcome paints.
  let pendingConfirmWelcome =
    isLoggedIn() &&
    (authCallback === "signup" || authCallback === "email_callback");
  if (pendingConfirmWelcome) {
    window.setTimeout(() => {
      if (!pendingConfirmWelcome || !isLoggedIn()) return;
      showConfirmWelcome();
    }, 0);
  }
  initReadingMapOverlay({
    onOpenAliyah: (opts) => openAliyahFromProgress(opts)
  });
  initFindOverlay({
    onOpenAliyah: (opts) => openAliyahFromProgress(opts)
  });
  document.getElementById("readerFindBtn")?.addEventListener("click", () => {
    showFindOverlay();
  });
  initPracticeStoryOverlay({
    loadStory: async () => {
      let learned = 0;
      try {
        learned = await countLearnedWords();
      } catch {
        learned = 0;
      }
      return loadPracticeStory({
        level: difficultyFromKnownCount(learned),
        ensureLexicon: async () => {
          if (getTahotRankedFrequency().length) return;
          await waitUntilReadingReady();
        }
      });
    }
  });
  initWordBankPanel({
    onPracticeStory: () => startPracticeStory()
  });
  initDailyVocabOverlay();
  initWeeklyFlashOverlay({
    ensureReady: waitUntilReadingReady
  });
  initVerbPracticeOverlay({
    ensureReady: waitUntilReadingReady
  });
  initPlacementOverlay({
    onPersistLevel: async (level) => {
      markPlacementDone(level);
      // Persist preference only; underlines come from seeded Known words
      setDifficulty(level, { persist: true });
      if (isLoggedIn()) {
        try {
          const ranked = await loadRankedFrequencyForSeed();
          await seedKnownWordsForLevel(level, ranked);
        } catch (err) {
          console.warn("Could not seed known words from placement:", err);
        }
      }
      refreshHomeOverlay();
    },
    onComplete: () => {
      startReadingFromHome("three");
    }
  });
  initPricingOverlay();
  initHomeOverlay({
    waitUntilReadingReady,
    revealReading,
    openPractice: openPracticeFromHome,
    openPracticeStory: () => startPracticeStory(),
    openWeeklyFlash: () => openWeeklyFlashOverlay(),
    openVerbPractice: () => openVerbPracticeOverlay(),
    openGenesisFree: () => openGenesisFree(1),
    openPlacement: () => openPlacementOverlay(),
    openWordBank: () => showWordBankPanel(),
    openReadingMap: () => showReadingMapOverlay(),
    openFind: () => showFindOverlay(),
    isReadingReady: () => readingReady,
    onShowHome: () => {
      // Ignore the initial home paint during startup (resume may be pending)
      if (!startupDone) return;
      clearReadingPosition();
      const hadCustom = Boolean(customParashaAliyot) || Boolean(genesisChapter);
      clearCustomParasha();
      sessionAliyahOverride = null;
      if (hadCustom) void loadReading();
    }
  });
  initWalkthroughOverlay({
    ensureReading: async () => {
      if (isHomeOpen()) {
        await startReadingFromHome("three");
      }
    },
    ensureHome: async () => {
      showHomeOverlay();
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r))
      );
    },
    openWordPopup: (word) => {
      let segments = [];
      try {
        segments = JSON.parse(word.dataset.segments || "[]");
      } catch {
        segments = [];
      }
      if (!Array.isArray(segments)) segments = [];

      const { senses } = lookupSenses({
        word: word.dataset.word,
        verseRef: word.dataset.verseRef,
        tokenIndex: Number(word.dataset.tokenIndex),
        strongs: word.dataset.strongs,
        segments,
        translation: word.dataset.translation || ""
      });

      if (segments.length && senses[0] && !senses[0].segments?.length) {
        senses[0].segments = segments;
      }
      if (word.dataset.translation && senses[0] && !senses[0].translation) {
        senses[0].translation = word.dataset.translation;
      }

      showPopup({ word: word.dataset.word, senses }, word);
    }
  });
  initReadingFeedback({
    shouldShowContinue: () =>
      readingMode === "three" && fullVerses.length > 3,
    shouldCountStreak: () => readingMode === "three",
    onContinue: () => {
      if (!canUseFullReading() && !genesisChapter) {
        void openPricingOverlay();
        return;
      }
      readingMode = "aliyah";
      applyDisplayedVerses({ animate: false });
    },
    getDisplayedVerses: () =>
      readingMode === "three" ? fullVerses.slice(0, 3) : fullVerses,
    onWordsCredited: () => refreshHomeOverlay()
  });

  lastAuthUserId = getUser()?.id ?? null;

  onAuthStateChange((session, event) => {
    if (event === "PASSWORD_RECOVERY") {
      pendingConfirmWelcome = false;
      hideConfirmWelcome();
      return;
    }
    if (event && event !== "SIGNED_IN" && event !== "SIGNED_OUT") {
      return;
    }
    // Returning to the tab re-fires SIGNED_IN for the same user — don't
    // rebuild the reading (that scrolled everyone back to the top).
    const nextUserId = session?.user?.id ?? null;
    if (event === "SIGNED_IN" && nextUserId && nextUserId === lastAuthUserId) {
      return;
    }
    lastAuthUserId = nextUserId;
    if (event === "SIGNED_OUT") {
      hideDailyVocabOverlay();
      hidePracticeStoryOverlay();
      hideReadingMapOverlay();
      hideConfirmWelcome();
    }
    handleAuthChange(session);
  });

  if (isLoggedIn()) {
    try {
      await loadUserProfile();
      await mergeSettingsOnLogin();
      await loadWordBank();
      await loadReadingMap();
      await loadEntitlements();
      await claimPendingPolarOrders();
    } catch {
      /* guest fallback */
    }
  }

  const checkoutState = new URLSearchParams(window.location.search).get("checkout");
  if (checkoutState === "success" && isLoggedIn()) {
    const unlocked = await waitForLifetimeAccess();
    const clean = new URL(window.location.href);
    clean.searchParams.delete("checkout");
    window.history.replaceState(window.history.state, "", clean.pathname + clean.search + clean.hash);
    if (unlocked) {
      refreshHomeOverlay();
      await promptGiftAfterCheckout();
    } else await openPricingOverlay();
  }
  await resumePendingCheckout();

  refreshHomeOverlay();

  isDiaspora = getUserDiaspora(true);

  initDiasporaToggle();
  initAliyahTabs();

  initPopupHandlers((word) => {
    let segments = [];
    try {
      segments = JSON.parse(word.dataset.segments || "[]");
    } catch {
      segments = [];
    }
    if (!Array.isArray(segments)) segments = [];

    const { senses } = lookupSenses({
      word: word.dataset.word,
      verseRef: word.dataset.verseRef,
      tokenIndex: Number(word.dataset.tokenIndex),
      strongs: word.dataset.strongs,
      segments,
      translation: word.dataset.translation || ""
    });

    if (segments.length && senses[0] && !senses[0].segments?.length) {
      senses[0].segments = segments;
    }
    if (word.dataset.translation && senses[0] && !senses[0].translation) {
      senses[0].translation = word.dataset.translation;
    }

    showPopup({ word: word.dataset.word, senses }, word);
  });

  await loadReading();
  if (resume) {
    try {
      await finishResume(resume);
    } catch (err) {
      console.warn("Could not restore reading position:", err);
    }
  }

  startupDone = true;
  document.documentElement.classList.remove("is-resuming");
  initReadingPositionTracking();
}

bootstrap();
