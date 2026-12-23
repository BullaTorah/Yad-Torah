import { createClient } from "npm:@supabase/supabase-js@2";

export async function requireLifetimeUser(jwt: string) {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnon = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !supabaseAnon) {
    return { error: "Supabase env not configured", status: 500 as const };
  }

  const supabase = createClient(supabaseUrl, supabaseAnon);
  const { data: userData, error: userError } = await supabase.auth.getUser(jwt);
  if (userError || !userData?.user) {
    return {
      error: "Unauthorized",
      detail: userError?.message || "No user",
      status: 401 as const
    };
  }

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceKey) {
    return { error: "Service role not configured", status: 500 as const };
  }

  const admin = createClient(supabaseUrl, serviceKey);
  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("access_tier")
    .eq("id", userData.user.id)
    .maybeSingle();

  if (profileError) {
    return { error: "Could not load access", status: 500 as const };
  }

  if (profile?.access_tier !== "lifetime") {
    return { error: "Lifetime access required", status: 403 as const };
  }

  return { user: userData.user };
}
