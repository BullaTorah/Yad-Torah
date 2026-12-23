import { isLoggedIn } from "../core/auth.js";
import { startPolarCheckout } from "../core/billing.js";
import {
  getIsPatron,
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
    closeBtn: document.getElementById("pricingCloseBtn")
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

export async function openPricingOverlay() {
  const { panel, lifetimeBtn, patronBtn } = els();
  if (!panel) return;

  await loadEntitlements();
  panel.hidden = false;
  setStatus("");

  if (hasLifetimeAccess()) {
    setStatus(
      getIsPatron()
        ? "You have lifetime access plus a gift license."
        : "You have lifetime access."
    );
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
