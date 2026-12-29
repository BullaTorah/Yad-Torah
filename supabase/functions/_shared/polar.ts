const ALLOWED_ORIGINS = [
  "https://yadtorah.com",
  "https://www.yadtorah.com",
  "https://yad-torah.dan-can-will.workers.dev",
  "https://bullatorah.github.io",
  "http://127.0.0.1:5173",
  "http://localhost:5173",
  "http://127.0.0.1:9876",
  "http://localhost:9876",
  "http://127.0.0.1:9877",
  "http://localhost:9877",
  "http://127.0.0.1:9878",
  "http://localhost:9878"
];

export function polarApiBase() {
  const env = (Deno.env.get("POLAR_ENVIRONMENT") || "sandbox").toLowerCase();
  return env === "production"
    ? "https://api.polar.sh"
    : "https://sandbox-api.polar.sh";
}

export function productIdFor(kind: "lifetime" | "patron") {
  return kind === "patron"
    ? Deno.env.get("POLAR_PATRON_PRODUCT_ID") || ""
    : Deno.env.get("POLAR_LIFETIME_PRODUCT_ID") || "";
}

export function productKindFromId(productId: string | null | undefined) {
  const id = String(productId || "");
  if (id && id === Deno.env.get("POLAR_PATRON_PRODUCT_ID")) return "patron";
  if (id && id === Deno.env.get("POLAR_LIFETIME_PRODUCT_ID")) return "lifetime";
  return null;
}

export function allowedAppUrl(raw: string | null | undefined, fallbackPath = "/") {
  const fallback = "https://yadtorah.com/";
  try {
    const url = new URL(String(raw || fallback));
    const originOk = ALLOWED_ORIGINS.some((origin) => url.origin === origin);
    if (!originOk) return fallback;
    return `${url.origin}${url.pathname || fallbackPath}`;
  } catch {
    return fallback;
  }
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary);
}

function decodeSecretKey(secret: string, scheme: "standard" | "legacy") {
  const trimmed = secret.trim();
  if (scheme === "legacy") {
    return new TextEncoder().encode(trimmed);
  }
  const raw = trimmed.startsWith("whsec_") ? trimmed.slice(6) : trimmed;
  try {
    const binary = atob(raw);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return new TextEncoder().encode(trimmed);
  }
}

async function hmacBase64(keyBytes: Uint8Array, message: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(message)
  );
  return bytesToBase64(new Uint8Array(sig));
}

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i += 1) {
    out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return out === 0;
}

export async function verifyPolarWebhook(
  rawBody: string,
  headers: Headers,
  secret: string
) {
  const id = headers.get("webhook-id") || "";
  const timestamp = headers.get("webhook-timestamp") || "";
  const signatureHeader = headers.get("webhook-signature") || "";
  if (!id || !timestamp || !signatureHeader || !secret) {
    return false;
  }

  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  const skew = Math.abs(Date.now() / 1000 - ts);
  if (skew > 60 * 5) return false;

  const signed = `${id}.${timestamp}.${rawBody}`;
  const candidates = signatureHeader
    .split(" ")
    .map((part) => part.trim())
    .filter((part) => part.startsWith("v1,"))
    .map((part) => part.slice(3));

  if (!candidates.length) return false;

  const keys = [
    decodeSecretKey(secret, "standard"),
    decodeSecretKey(secret, "legacy")
  ];

  for (const key of keys) {
    const expected = await hmacBase64(key, signed);
    if (candidates.some((got) => timingSafeEqual(got, expected))) {
      return true;
    }
  }

  return false;
}
