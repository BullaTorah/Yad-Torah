import { getSupabase, getUser, isLoggedIn } from "./auth.js";

let accessTier = "free";
let isPatron = false;
let loadedForUserId = null;

export function hasLifetimeAccess() {
  return accessTier === "lifetime";
}

export function getIsPatron() {
  return Boolean(isPatron);
}

export function clearEntitlements() {
  accessTier = "free";
  isPatron = false;
  loadedForUserId = null;
}

export async function loadEntitlements() {
  const supabase = getSupabase();
  const user = getUser();

  if (!supabase || !user) {
    clearEntitlements();
    return { accessTier: "free", isPatron: false };
  }

  if (loadedForUserId === user.id) {
    return { accessTier, isPatron };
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
    loadedForUserId = user.id;
    return { accessTier, isPatron };
  }

  accessTier = data?.access_tier === "lifetime" ? "lifetime" : "free";
  isPatron = Boolean(data?.is_patron);
  loadedForUserId = user.id;
  return { accessTier, isPatron };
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
    const state = await refreshEntitlements();
    if (state.accessTier === "lifetime") return true;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  return hasLifetimeAccess();
}
