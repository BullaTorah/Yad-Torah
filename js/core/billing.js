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
    throw new Error(error.message || "Could not start checkout.");
  }
  if (!data?.url) {
    throw new Error(data?.error || "Could not start checkout.");
  }

  window.location.assign(data.url);
}
