import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";

async function grantAccess(
  admin: ReturnType<typeof createClient>,
  userId: string,
  product: string,
  polarCustomerId: string | null
) {
  const { data: profile } = await admin
    .from("profiles")
    .select("is_patron")
    .eq("id", userId)
    .maybeSingle();

  const nextPatron = product === "patron" || Boolean(profile?.is_patron);
  const patch: Record<string, unknown> = {
    access_tier: "lifetime",
    is_patron: nextPatron,
    entitled_at: new Date().toISOString()
  };
  if (polarCustomerId) patch.polar_customer_id = polarCustomerId;

  const { data: updated, error } = await admin
    .from("profiles")
    .update(patch)
    .eq("id", userId)
    .select("id");
  if (error) throw error;
  if (!updated?.length) {
    const { error: insertError } = await admin.from("profiles").insert({
      id: userId,
      ...patch
    });
    if (insertError) throw insertError;
  }

  if (product === "patron") {
    const { data: existing } = await admin
      .from("sponsor_credits")
      .select("id")
      .eq("user_id", userId)
      .limit(1);
    if (!existing?.length) {
      const { error: creditError } = await admin.from("sponsor_credits").insert({
        user_id: userId,
        remaining: 1
      });
      if (creditError) throw creditError;
    }
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) return jsonResponse({ error: "Missing authorization" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseAnon = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !supabaseAnon || !serviceKey) {
      return jsonResponse({ error: "Supabase env not configured" }, 500);
    }

    const supabase = createClient(supabaseUrl, supabaseAnon, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const { data: userData, error: userError } = await supabase.auth.getUser(jwt);
    const user = userData?.user;
    if (userError || !user) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }
    if (!user.email || !user.email_confirmed_at) {
      return jsonResponse({ claimed: false, reason: "email_unconfirmed" });
    }

    const admin = createClient(supabaseUrl, serviceKey);
    const { data: pending, error: pendingError } = await admin
      .from("polar_orders")
      .select("id, product, payload, polar_order_id")
      .eq("status", "pending")
      .ilike("email", user.email);

    if (pendingError) {
      return jsonResponse({ error: "Could not look up orders" }, 500);
    }

    let claimed = 0;
    for (const order of pending || []) {
      const payload = (order.payload || {}) as Record<string, unknown>;
      const data = (payload.data || {}) as Record<string, unknown>;
      const customer = (data.customer || {}) as Record<string, unknown>;
      const polarCustomerId = customer.id ? String(customer.id) : null;
      await grantAccess(admin, user.id, order.product, polarCustomerId);
      const { error } = await admin
        .from("polar_orders")
        .update({
          user_id: user.id,
          status: "applied",
          applied_at: new Date().toISOString()
        })
        .eq("id", order.id);
      if (error) throw error;
      claimed += 1;
    }

    return jsonResponse({ claimed });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected error";
    return jsonResponse({ error: message }, 500);
  }
});
