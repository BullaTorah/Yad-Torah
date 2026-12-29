import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";
import { productKindFromId, verifyPolarWebhook } from "../_shared/polar.ts";

function textResponse(status: number) {
  return new Response("", { status, headers: corsHeaders });
}

function asRecord(value: unknown) {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

async function grantAccess(
  admin: ReturnType<typeof createClient>,
  userId: string,
  product: "lifetime" | "patron",
  polarCustomerId: string | null
) {
  const { data: profile } = await admin
    .from("profiles")
    .select("access_tier, is_patron, polar_customer_id")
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
  if (req.method !== "POST") return textResponse(405);

  const secret = Deno.env.get("POLAR_WEBHOOK_SECRET") || "";
  const rawBody = await req.text();
  const ok = await verifyPolarWebhook(rawBody, req.headers, secret);
  if (!ok) return textResponse(403);

  let event: Record<string, unknown>;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return textResponse(400);
  }

  const type = String(event.type || "");
  if (type !== "order.paid") return textResponse(202);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return textResponse(500);

  const admin = createClient(supabaseUrl, serviceKey);
  const data = asRecord(event.data);
  const customer = asRecord(data.customer);
  const productObj = asRecord(data.product);
  const metadata = asRecord(data.metadata);
  const polarOrderId = String(data.id || "");
  if (!polarOrderId) return textResponse(202);

  const productId = String(
    data.product_id || productObj.id || metadata.productId || ""
  );
  const product =
    productKindFromId(productId) ||
    (metadata.product === "patron" ? "patron" : "lifetime");
  const email = String(
    customer.email || data.customer_email || data.email || ""
  ).trim();
  const polarCustomerId = String(customer.id || data.customer_id || "") || null;
  const externalId = String(
    customer.external_id || metadata.userId || ""
  ).trim();

  const { data: existing } = await admin
    .from("polar_orders")
    .select("id, status, user_id")
    .eq("polar_order_id", polarOrderId)
    .maybeSingle();

  if (existing?.status === "applied") return textResponse(202);

  const uuidOk = (value: string | null | undefined) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      String(value || "")
    );

  let userId =
    (uuidOk(externalId) ? externalId : null) || existing?.user_id || null;
  if (!userId && email) {
    const { data: matched } = await admin.rpc("user_id_for_confirmed_email", {
      p_email: email
    });
    if (matched) userId = String(matched);
  }

  const row = {
    polar_order_id: polarOrderId,
    user_id: userId,
    email: email || null,
    product,
    status: userId ? "applied" : "pending",
    payload: event,
    applied_at: userId ? new Date().toISOString() : null
  };

  if (existing?.id) {
    const { error } = await admin
      .from("polar_orders")
      .update(row)
      .eq("id", existing.id);
    if (error) return textResponse(500);
  } else {
    const { error } = await admin.from("polar_orders").insert(row);
    if (error) return textResponse(500);
  }

  if (userId) {
    try {
      await grantAccess(admin, userId, product, polarCustomerId);
    } catch {
      return textResponse(500);
    }
  }

  return textResponse(202);
});
