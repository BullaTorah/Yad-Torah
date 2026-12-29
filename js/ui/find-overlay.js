import { isLoggedIn } from "../core/auth.js";
import {
  TORAH_BOOKS,
  getReadingMapStats,
  loadReadingMap,
  onReadingMapChange,
  bookVisitCount,
  parashaVisitCount,
  visitAccentPercent
} from "../core/reading-map.js";
import {
  parashotForBook,
  ALIYOT_PER_PARASHA,
  findParashaForVerse
} from "../core/torah-parashot.js";
import {
  findCatalogParasha,
  getAliyahRefsForParasha,
  chapterCountForBook,
  lastVerseOfChapter
} from "../core/parasha-aliyot.js";

/** @type {"portion" | "verse"} */
let mode = "portion";
/** @type {string | null} */
let activeBook = null;
/** @type {number | null} */
let activeChapter = null;
let bound = false;
/** @type {(opts: { parashaName: string, aliyahNumber: number, aliyahRefs: string[], verseRef?: string }) => void | Promise<void>} */
let onOpenAliyah = null;
/** @type {{ label: string, parashaName: string, aliyahNumber: number, aliyahRefs?: string[], verseRef?: string, book?: string, chapter?: number, verse?: number } | null} */
let pendingOpen = null;

function els() {
  return {
    panel: document.getElementById("findPanel"),
    portionTab: document.getElementById("findModePortion"),
    verseTab: document.getElementById("findModeVerse"),
    backBtn: document.getElementById("findBackBtn"),
    title: document.getElementById("findTitle"),
    heat: document.getElementById("findHeat"),
    confirm: document.getElementById("findConfirm"),
    confirmLabel: document.getElementById("findConfirmLabel"),
    confirmOpen: document.getElementById("findConfirmOpen")
  };
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function aliyahColsHtml({ visible = true } = {}) {
  return `
    <div class="reading-map-aliyah-cols${visible ? "" : " is-spacer"}" aria-hidden="true">
      ${Array.from(
        { length: ALIYOT_PER_PARASHA },
        (_, i) => `<span class="reading-map-aliyah-col">${i + 1}</span>`
      ).join("")}
    </div>`;
}

function paintModeTabs() {
  const { portionTab, verseTab } = els();
  portionTab?.classList.toggle("is-active", mode === "portion");
  verseTab?.classList.toggle("is-active", mode === "verse");
  portionTab?.setAttribute("aria-selected", mode === "portion" ? "true" : "false");
  verseTab?.setAttribute("aria-selected", mode === "verse" ? "true" : "false");
}

function setHead({ showBack, title }) {
  const { backBtn, title: titleEl } = els();
  if (backBtn) backBtn.hidden = !showBack;
  if (titleEl) {
    titleEl.hidden = !title;
    titleEl.textContent = title || "";
  }
  const head = backBtn?.parentElement;
  if (head) head.hidden = !showBack && !title;
}

function paintBooks() {
  const { heat } = els();
  if (!heat) return;
  setHead({ showBack: false, title: "" });
  heat.className = "reading-map-heat reading-map-heat-books";
  const stats = isLoggedIn() ? getReadingMapStats() : null;
  heat.innerHTML =
    TORAH_BOOKS.map((book) => {
      const visits = bookVisitCount(stats, book.id);
      const mix = visitAccentPercent(visits, 1);
      const lineStyle = `background:color-mix(in srgb, var(--accent) ${mix}%, #ffffff)`;
      return `
    <button type="button" class="reading-map-book-bar" data-book="${escapeHtml(book.id)}"
      aria-label="${escapeHtml(book.id)}">
      <div class="reading-map-book-bar-track" aria-hidden="true" style="${lineStyle}"></div>
      <span class="reading-map-book-bar-label">
        <span>${escapeHtml(book.id)}</span>
      </span>
    </button>`;
    }).join("");
}

function paintParashot(bookId) {
  const { heat } = els();
  if (!heat) return;
  setHead({ showBack: true, title: bookId });
  heat.className = "reading-map-heat reading-map-heat-parashot";
  const stats = isLoggedIn() ? getReadingMapStats() : null;
  const rows = parashotForBook(bookId)
    .map((p) => {
      const visits = parashaVisitCount(stats?.aliyotByParasha?.[p.name]);
      const mix = visitAccentPercent(visits);
      const lineStyle = `background:color-mix(in srgb, var(--accent) ${mix}%, #ffffff)`;
      const chunks = Array.from({ length: ALIYOT_PER_PARASHA }, (_, i) => {
        const n = i + 1;
        return `
        <button type="button" class="reading-map-aliyah-chunk"
          data-parasha="${escapeHtml(p.name)}"
          data-aliyah="${n}"
          style="${lineStyle}"
          aria-label="${escapeHtml(p.name)} aliyah ${n}"></button>`;
      }).join("");
      return `
      <div class="reading-map-parasha-row">
        <div class="reading-map-parasha-chunks" role="group" aria-label="${escapeHtml(p.name)} aliyot">
          ${chunks}
        </div>
        <span class="reading-map-parasha-name">${escapeHtml(p.name)}</span>
      </div>`;
    })
    .join("");
  heat.innerHTML = aliyahColsHtml({ visible: true }) + rows;
}

function paintChapters(bookId) {
  const { heat } = els();
  if (!heat) return;
  setHead({ showBack: true, title: bookId });
  heat.className = "reading-map-heat find-num-grid";
  const count = chapterCountForBook(bookId);
  heat.innerHTML = Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    return `<button type="button" class="reading-map-aliyah-chunk find-num-cell" data-chapter="${n}" aria-label="${escapeHtml(bookId)} ${n}">${n}</button>`;
  }).join("");
}

function paintVerses(bookId, chapter) {
  const { heat } = els();
  if (!heat) return;
  setHead({ showBack: true, title: `${bookId} ${chapter}` });
  heat.className = "reading-map-heat find-num-grid";
  const count = lastVerseOfChapter(bookId, chapter);
  heat.innerHTML = Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    return `<button type="button" class="reading-map-aliyah-chunk find-num-cell" data-verse="${n}" aria-label="${escapeHtml(bookId)} ${chapter}:${n}">${n}</button>`;
  }).join("");
}

function render() {
  paintModeTabs();
  if (!activeBook) {
    paintBooks();
    return;
  }
  if (mode === "portion") {
    paintParashot(activeBook);
    return;
  }
  if (activeChapter) paintVerses(activeBook, activeChapter);
  else paintChapters(activeBook);
}

function hideConfirm() {
  const { confirm } = els();
  pendingOpen = null;
  if (confirm) confirm.hidden = true;
}

function showConfirm(next) {
  const { confirm, confirmLabel } = els();
  if (!confirm || !confirmLabel) return;
  pendingOpen = next;
  confirmLabel.textContent = next.label;
  confirm.hidden = false;
}

function parseAliyahRange(ref) {
  const match = String(ref || "").match(
    /^(.+?)\s+(\d+):(\d+)-(\d+):(\d+)$/
  );
  if (!match) return null;
  return {
    book: match[1],
    startChapter: Number(match[2]),
    startVerse: Number(match[3]),
    endChapter: Number(match[4]),
    endVerse: Number(match[5])
  };
}

function verseKey(chapter, verse) {
  return chapter * 1000 + verse;
}

function aliyahNumberForVerse(refs, book, chapter, verse) {
  const key = verseKey(chapter, verse);
  for (let i = 0; i < refs.length; i++) {
    const range = parseAliyahRange(refs[i]);
    if (!range || range.book !== book) continue;
    const start = verseKey(range.startChapter, range.startVerse);
    const end = verseKey(range.endChapter, range.endVerse);
    if (key >= start && key <= end) return i + 1;
  }
  return 1;
}

async function openPending() {
  if (!pendingOpen) return;
  const pending = pendingOpen;
  hideConfirm();

  try {
    let refs = pending.aliyahRefs;
    let aliyahNumber = pending.aliyahNumber;
    const parasha = findCatalogParasha(pending.parashaName);
    if (!parasha) {
      window.alert("Could not find that portion.");
      return;
    }
    if (!refs?.length) {
      refs = await getAliyahRefsForParasha(parasha);
    }
    if (pending.verseRef && pending.book && pending.chapter && pending.verse) {
      aliyahNumber = aliyahNumberForVerse(
        refs,
        pending.book,
        pending.chapter,
        pending.verse
      );
    }
    if (!refs[aliyahNumber - 1]) {
      window.alert("Could not load that reading.");
      return;
    }
    hideFindOverlay();
    await onOpenAliyah?.({
      parashaName: parasha.name,
      aliyahNumber,
      aliyahRefs: refs,
      verseRef: pending.verseRef
    });
  } catch (err) {
    window.alert(err?.message || "Could not open that reading.");
  }
}

function goBack() {
  hideConfirm();
  if (mode === "verse" && activeChapter) {
    activeChapter = null;
    render();
    return;
  }
  activeBook = null;
  activeChapter = null;
  render();
}

function setMode(next) {
  if (mode === next) return;
  mode = next;
  activeBook = null;
  activeChapter = null;
  hideConfirm();
  render();
}

export function hideFindOverlay() {
  const { panel } = els();
  hideConfirm();
  if (panel) panel.hidden = true;
  activeBook = null;
  activeChapter = null;
}

export async function showFindOverlay() {
  const { panel } = els();
  if (!panel) return;
  mode = "portion";
  activeBook = null;
  activeChapter = null;
  panel.hidden = false;
  render();
  if (!isLoggedIn()) return;
  try {
    await loadReadingMap();
  } catch {
    /* cache ok */
  }
  render();
}

export function initFindOverlay(options = {}) {
  if (bound) return;
  bound = true;
  onOpenAliyah = options.onOpenAliyah || null;

  const { panel, portionTab, verseTab, backBtn, heat, confirm, confirmOpen } =
    els();
  if (!panel) return;

  panel.querySelectorAll("[data-find-close]").forEach((el) => {
    el.addEventListener("click", () => hideFindOverlay());
  });

  portionTab?.addEventListener("click", () => setMode("portion"));
  verseTab?.addEventListener("click", () => setMode("verse"));
  backBtn?.addEventListener("click", () => goBack());

  confirm?.querySelectorAll("[data-find-confirm-cancel]").forEach((el) => {
    el.addEventListener("click", () => hideConfirm());
  });
  confirmOpen?.addEventListener("click", async () => {
    if (!pendingOpen) return;
    const snapshot = pendingOpen;
    hideFindOverlay();
    const { isLoggedIn } = await import("../core/auth.js");
    if (isLoggedIn()) {
      const { requireLifetimeAccess } = await import("./pricing-overlay.js");
      if (!(await requireLifetimeAccess())) return;
    }
    pendingOpen = snapshot;
    void openPending();
  });

  heat?.addEventListener("click", (e) => {
    const bookBtn = e.target.closest("[data-book]");
    if (bookBtn && heat.contains(bookBtn)) {
      activeBook = bookBtn.dataset.book;
      activeChapter = null;
      render();
      return;
    }

    const chunk = e.target.closest("[data-parasha][data-aliyah]");
    if (chunk && heat.contains(chunk)) {
      const name = chunk.dataset.parasha;
      const num = Number(chunk.dataset.aliyah);
      const parasha = findCatalogParasha(name);
      if (!parasha) {
        window.alert("Could not find that parasha.");
        return;
      }
      showConfirm({
        label: `${parasha.name} · ${num}`,
        parashaName: parasha.name,
        aliyahNumber: num
      });
      return;
    }

    const chapterBtn = e.target.closest("[data-chapter]");
    if (chapterBtn && heat.contains(chapterBtn) && activeBook) {
      activeChapter = Number(chapterBtn.dataset.chapter);
      render();
      return;
    }

    const verseBtn = e.target.closest("[data-verse]");
    if (verseBtn && heat.contains(verseBtn) && activeBook && activeChapter) {
      const verse = Number(verseBtn.dataset.verse);
      const parasha = findParashaForVerse(activeBook, activeChapter, verse);
      if (!parasha) {
        window.alert("Could not find that verse.");
        return;
      }
      showConfirm({
        label: `${activeBook} ${activeChapter}:${verse}`,
        parashaName: parasha.name,
        aliyahNumber: 1,
        book: activeBook,
        chapter: activeChapter,
        verse,
        verseRef: `${activeBook}.${activeChapter}.${verse}`
      });
    }
  });

  onReadingMapChange(() => {
    if (panel.hidden) return;
    render();
  });
}
