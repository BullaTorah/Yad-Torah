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

let pendingProduct = null;
let bound = false;

function els() {
  return {
    panel: document.getElementById("pricingOverlay"),
    status: document.getElementById("pricingStatus"),
    lifetimeBtn: document.getElementById("pricingLifetimeBtn"),
    patronBtn: document.getElementById("pricingPatronBtn"),
    closeBtn: document.getElementById("pricingCloseBtn"),
    giftForm: document.getElementById("pricingGiftForm"),
    giftEmail: document.getElementById("pricingGiftEmail"),
    giftBtn: document.getElementById("pricingGiftBtn")
  };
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
  setStatus("");
}

function syncGiftForm() {
  const { giftForm, giftBtn } = els();
  const remaining = getGiftCredits();
  if (giftForm) giftForm.hidden = remaining < 1;
  if (giftBtn) giftBtn.disabled = remaining < 1;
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

  setStatus("Opening checkout…");
  try {
    await startPolarCheckout(product);
  } catch (err) {
    setStatus(err?.message || "Could not start checkout.");
  }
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
    if (giftEmail) giftEmail.value = "";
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
