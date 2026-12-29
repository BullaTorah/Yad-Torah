import { getSupabase, getUser, isLoggedIn } from "./auth.js";

let accessTier = "free";
let isPatron = false;
let giftCredits = 0;
let loadedForUserId = null;

export function hasLifetimeAccess() {
  return accessTier === "lifetime";
}

export function canUseFullReading() {
  return !isLoggedIn() || hasLifetimeAccess();
}

export function getIsPatron() {
  return Boolean(isPatron);
}

export function getGiftCredits() {
  return giftCredits;
}

export function clearEntitlements() {
  accessTier = "free";
  isPatron = false;
  giftCredits = 0;
  loadedForUserId = null;
}

export async function loadEntitlements() {
  const supabase = getSupabase();
  const user = getUser();

  if (!supabase || !user) {
    clearEntitlements();
    return { accessTier: "free", isPatron: false, giftCredits: 0 };
  }

  if (loadedForUserId === user.id) {
    return { accessTier, isPatron, giftCredits };
  }

  const { data, error } = await supabase
    .from("profiles")
    .select("access_tier, is_patron")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    // Migration may not be applied yet — keep the app usable as free.
    accessTier = "free";
    isPatron = false;
    giftCredits = 0;
    loadedForUserId = user.id;
    return { accessTier, isPatron, giftCredits };
  }

  accessTier = data?.access_tier === "lifetime" ? "lifetime" : "free";
  isPatron = Boolean(data?.is_patron);
  giftCredits = 0;

  if (isPatron) {
    const { data: credits } = await supabase
      .from("sponsor_credits")
      .select("remaining")
      .eq("user_id", user.id);
    giftCredits = (credits || []).reduce(
      (sum, row) => sum + (Number(row.remaining) || 0),
      0
    );
  }

  loadedForUserId = user.id;
  return { accessTier, isPatron, giftCredits };
}

export async function refreshEntitlements() {
  loadedForUserId = null;
  return loadEntitlements();
}

export async function claimPendingPolarOrders() {
  const supabase = getSupabase();
  if (!supabase || !isLoggedIn()) return { claimed: 0 };

  try {
    const { data, error } = await supabase.functions.invoke("polar-claim", {
      body: {}
    });
    if (error) return { claimed: 0 };
    if (data?.claimed) await refreshEntitlements();
    return data || { claimed: 0 };
  } catch {
    return { claimed: 0 };
  }
}

export async function waitForLifetimeAccess({ attempts = 12, delayMs = 1500 } = {}) {
  for (let i = 0; i < attempts; i += 1) {
    await claimPendingPolarOrders();
    const state = await refreshEntitlements();
    if (state.accessTier === "lifetime") return true;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  return hasLifetimeAccess();
}

export async function giveGiftLicense(email) {
  const supabase = getSupabase();
  if (!supabase) {
    throw new Error("Billing is not configured.");
  }
  if (!isLoggedIn()) {
    throw new Error("Sign in to give a gift license.");
  }

  const { data, error } = await supabase.functions.invoke("polar-gift", {
    body: { email }
  });

  if (error) {
    throw new Error(await functionErrorMessage(error, "Could not give that license."));
  }
  if (data?.error) {
    throw new Error(data.error);
  }
  if (!data?.granted) {
    throw new Error(data?.error || "Could not give that license.");
  }

  await refreshEntitlements();
  return data;
}

async function functionErrorMessage(error, fallback) {
  try {
    const body = await error?.context?.json?.();
    if (body?.error) return String(body.error);
  } catch {
    /* use fallback */
  }
  return error?.message || fallback;
}
