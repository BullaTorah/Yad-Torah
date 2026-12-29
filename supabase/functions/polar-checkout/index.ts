import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";
import {
  allowedAppUrl,
  polarApiBase,
  productIdFor
} from "../_shared/polar.ts";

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
    const polarToken = Deno.env.get("POLAR_ACCESS_TOKEN");
    if (!supabaseUrl || !supabaseAnon) {
      return jsonResponse({ error: "Supabase env not configured" }, 500);
    }
    if (!polarToken) {
      return jsonResponse({ error: "POLAR_ACCESS_TOKEN not set" }, 503);
    }

    const supabase = createClient(supabaseUrl, supabaseAnon, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const { data: userData, error: userError } = await supabase.auth.getUser(jwt);
    if (userError || !userData?.user) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    const body = await req.json().catch(() => ({}));
    const product = body?.product === "patron" ? "patron" : "lifetime";
    const productId = productIdFor(product);
    if (!productId) {
      return jsonResponse({ error: "Polar product id not set" }, 503);
    }

    const appUrl = allowedAppUrl(body?.appUrl);
    const successUrl = `${appUrl}${appUrl.includes("?") ? "&" : "?"}checkout=success`;
    const user = userData.user;

    const polarRes = await fetch(`${polarApiBase()}/v1/checkouts/`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${polarToken}`,
        "Content-Type": "application/json",
        "Polar-Version": "2026-10"
      },
      body: JSON.stringify({
        products: [productId],
        external_customer_id: user.id,
        customer_email: user.email,
        metadata: {
          userId: user.id,
          product
        },
        success_url: successUrl,
        return_url: appUrl
      })
    });

    const polarJson = await polarRes.json().catch(() => ({}));
    if (!polarRes.ok || !polarJson?.url) {
      return jsonResponse(
        {
          error: "Could not start checkout",
          detail: polarJson?.detail || polarJson?.error || polarRes.status
        },
        502
      );
    }

    return jsonResponse({ url: polarJson.url });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected error";
    return jsonResponse({ error: message }, 500);
  }
});
