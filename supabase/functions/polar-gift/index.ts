import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";

function normalizeEmail(value: unknown) {
  return String(value || "")
    .trim()
    .toLowerCase();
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

    const body = await req.json().catch(() => ({}));
    const email = normalizeEmail(body?.email);
    if (!email || !email.includes("@")) {
      return jsonResponse({ error: "Enter a valid email address." }, 400);
    }
    if (normalizeEmail(user.email) === email) {
      return jsonResponse({ error: "You already have lifetime access." }, 400);
    }

    const admin = createClient(supabaseUrl, serviceKey);
    const { data: credits, error: creditError } = await admin
      .from("sponsor_credits")
      .select("id, remaining")
      .eq("user_id", user.id)
      .gt("remaining", 0)
      .limit(1);

    if (creditError) {
      return jsonResponse({ error: "Could not load gift licenses." }, 500);
    }
    const credit = credits?.[0];
    if (!credit) {
      return jsonResponse({ error: "No gift license left to give." }, 403);
    }

    const { data: recipientId, error: lookupError } = await admin.rpc(
      "user_id_for_confirmed_email",
      { p_email: email }
    );
    if (lookupError) {
      return jsonResponse({ error: "Could not look up that account." }, 500);
    }
    if (!recipientId) {
      return jsonResponse(
        { error: "That person needs a confirmed Yad Torah account first." },
        404
      );
    }

    const recipient = String(recipientId);
    const { data: profile } = await admin
      .from("profiles")
      .select("access_tier")
      .eq("id", recipient)
      .maybeSingle();

    if (profile?.access_tier === "lifetime") {
      return jsonResponse(
        { error: "That account already has lifetime access." },
        409
      );
    }

    const patch = {
      access_tier: "lifetime",
      entitled_at: new Date().toISOString()
    };
    const { data: updated, error: updateError } = await admin
      .from("profiles")
      .update(patch)
      .eq("id", recipient)
      .select("id");
    if (updateError) {
      return jsonResponse({ error: "Could not grant lifetime access." }, 500);
    }
    if (!updated?.length) {
      const { error: insertError } = await admin.from("profiles").insert({
        id: recipient,
        ...patch
      });
      if (insertError) {
        return jsonResponse({ error: "Could not grant lifetime access." }, 500);
      }
    }

    const { data: decremented, error: decrementError } = await admin
      .from("sponsor_credits")
      .update({ remaining: Number(credit.remaining) - 1 })
      .eq("id", credit.id)
      .gt("remaining", 0)
      .select("remaining");
    if (decrementError || !decremented?.length) {
      return jsonResponse({ error: "Could not update gift licenses." }, 500);
    }

    return jsonResponse({
      granted: true,
      remaining: Number(decremented[0].remaining) || 0
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected error";
    return jsonResponse({ error: message }, 500);
  }
});
