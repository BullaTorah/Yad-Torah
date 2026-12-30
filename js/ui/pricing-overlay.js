import { isLoggedIn } from "../core/auth.js";
import { startPolarCheckout } from "../core/billing.js";
import {
  getGiftCredits,
  getIsPatron,
  giveGiftLicense,
  hasLifetimeAccess,
  loadEntitlements
} from "../core/entitlements.js";
import { openAuthPanel } from "./auth-panel.js";

const GIFT_EMAIL_KEY = "yad-torah:gift-recipient";

let pendingProduct = null;
let giftCheckoutPending = false;
let bound = false;

function els() {
  return {
    panel: document.getElementById("pricingOverlay"),
    status: document.getElementById("pricingStatus"),
    lifetimeBtn: document.getElementById("pricingLifetimeBtn"),
    patronBtn: document.getElementById("pricingPatronBtn"),
    closeBtn: document.getElementById("pricingCloseBtn"),
    giftForm: document.getElementById("pricingGiftForm"),
    giftLabel: document.getElementById("pricingGiftLabel"),
    giftEmail: document.getElementById("pricingGiftEmail"),
    giftBtn: document.getElementById("pricingGiftBtn")
  };
}

function readGiftEmail() {
  try {
    return sessionStorage.getItem(GIFT_EMAIL_KEY) || "";
  } catch {
    return "";
  }
}

function writeGiftEmail(email) {
  try {
    if (email) sessionStorage.setItem(GIFT_EMAIL_KEY, email);
    else sessionStorage.removeItem(GIFT_EMAIL_KEY);
  } catch {
    /* ignore */
  }
}

function setStatus(text) {
  const { status } = els();
  if (!status) return;
  status.hidden = !text;
  status.textContent = text || "";
}

export function hidePricingOverlay() {
  const { panel } = els();
  if (panel) panel.hidden = true;
  giftCheckoutPending = false;
  setStatus("");
}

function syncGiftForm({ checkout = false } = {}) {
  const { giftForm, giftLabel, giftBtn, giftEmail } = els();
  const remaining = getGiftCredits();
  const showCheckout = checkout || giftCheckoutPending;
  const showGive = remaining > 0;
  if (giftForm) giftForm.hidden = !showCheckout && !showGive;
  if (giftLabel) {
    giftLabel.textContent = showCheckout
      ? "Who should receive the gift license?"
      : "Give your extra license";
  }
  if (giftBtn) {
    giftBtn.disabled = !showCheckout && !showGive;
    giftBtn.textContent = showCheckout ? "Continue to checkout" : "Give license";
  }
  if (giftEmail && !giftEmail.value) {
    giftEmail.value = readGiftEmail();
  }
}

function showGiftCheckoutPrompt() {
  giftCheckoutPending = true;
  syncGiftForm({ checkout: true });
  setStatus("Enter the email of the person receiving the gift.");
  els().giftEmail?.focus();
}

export async function openPricingOverlay() {
  const { panel, lifetimeBtn, patronBtn } = els();
  if (!panel) return;

  await loadEntitlements();
  panel.hidden = false;
  setStatus("");
  syncGiftForm();

  if (hasLifetimeAccess()) {
    if (getGiftCredits() > 0) {
      setStatus("You have lifetime access and a gift license to give away.");
    } else if (getIsPatron()) {
      setStatus("You have lifetime access. Your gift license has been given.");
    } else {
      setStatus("You have lifetime access.");
    }
  }

  if (lifetimeBtn) lifetimeBtn.disabled = hasLifetimeAccess();
  if (patronBtn) patronBtn.disabled = getIsPatron();
}

async function buy(product) {
  if (!isLoggedIn()) {
    pendingProduct = product;
    hidePricingOverlay();
    openAuthPanel();
    return;
  }

  if (product === "patron") {
    showGiftCheckoutPrompt();
    return;
  }

  setStatus("Opening checkout…");
  try {
    await startPolarCheckout(product);
  } catch (err) {
    setStatus(err?.message || "Could not start checkout.");
  }
}

async function continueGiftCheckout() {
  const { giftEmail } = els();
  const email = giftEmail?.value?.trim() || "";
  if (!email) {
    setStatus("Enter the email of the person receiving the gift.");
    return;
  }

  writeGiftEmail(email);
  setStatus("Opening checkout…");
  try {
    await startPolarCheckout("patron");
  } catch (err) {
    setStatus(err?.message || "Could not start checkout.");
  }
}

export async function promptGiftAfterCheckout() {
  await loadEntitlements();
  if (getGiftCredits() < 1) return false;

  await openPricingOverlay();
  const email = readGiftEmail();
  const { giftEmail } = els();
  if (giftEmail && email) giftEmail.value = email;
  giftEmail?.focus();

  if (!email) {
    setStatus("Enter the email of the person receiving the gift.");
    return true;
  }

  await giveGift();
  return true;
}

export async function resumePendingCheckout() {
  if (!pendingProduct || !isLoggedIn()) return;
  const product = pendingProduct;
  pendingProduct = null;
  await openPricingOverlay();
  await buy(product);
}

export function initPricingOverlay() {
  if (bound) return;
  bound = true;

  const { panel, lifetimeBtn, patronBtn, closeBtn } = els();
  if (!panel) return;

  panel.querySelectorAll("[data-pricing-close]").forEach((el) => {
    el.addEventListener("click", () => hidePricingOverlay());
  });
  closeBtn?.addEventListener("click", () => hidePricingOverlay());
  lifetimeBtn?.addEventListener("click", () => {
    void buy("lifetime");
  });
  patronBtn?.addEventListener("click", () => {
    void buy("patron");
  });
  els().giftForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    if (giftCheckoutPending) {
      void continueGiftCheckout();
      return;
    }
    void giveGift();
  });
}

async function giveGift() {
  const { giftEmail } = els();
  const email = giftEmail?.value?.trim() || "";
  if (!email) {
    setStatus("Enter the email of the person receiving the license.");
    return;
  }

  setStatus("Giving the gift license…");
  try {
    await giveGiftLicense(email);
    writeGiftEmail("");
    if (giftEmail) giftEmail.value = "";
    giftCheckoutPending = false;
    syncGiftForm();
    setStatus("Gift license given. That account now has lifetime access.");
  } catch (err) {
    setStatus(err?.message || "Could not give that license.");
  }
}

export async function requireLifetimeAccess() {
  if (!isLoggedIn()) {
    openAuthPanel();
    return false;
  }
  await loadEntitlements();
  if (hasLifetimeAccess()) return true;
  await openPricingOverlay();
  return false;
}
