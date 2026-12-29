import { getSupabase, isLoggedIn } from "./auth.js";

export async function startPolarCheckout(product) {
  const supabase = getSupabase();
  if (!supabase) {
    throw new Error("Billing is not configured.");
  }
  if (!isLoggedIn()) {
    throw new Error("Sign in to buy lifetime access.");
  }

  const kind = product === "patron" ? "patron" : "lifetime";
  const { data, error } = await supabase.functions.invoke("polar-checkout", {
    body: {
      product: kind,
      appUrl: `${window.location.origin}${window.location.pathname}`
    }
  });

  if (error) {
    throw new Error(await checkoutErrorMessage(error, data));
  }
  if (!data?.url) {
    throw new Error(data?.error || "Could not start checkout.");
  }

  window.location.assign(data.url);
}

async function checkoutErrorMessage(error, data) {
  if (data?.error) return String(data.error);
  try {
    const body = await error?.context?.json?.();
    if (body?.error) return String(body.error);
  } catch {
    /* use fallback */
  }
  return error?.message || "Could not start checkout.";
}
