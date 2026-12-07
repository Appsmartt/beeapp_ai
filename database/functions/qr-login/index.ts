import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((item) => item.toString(16).padStart(2, "0")).join("");
}

function upperStatus(status: string): string {
  return status.toUpperCase();
}

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  );
  const url = new URL(request.url);
  const body = request.method === "POST" ? await request.json().catch(() => ({})) : {};
  const action = url.searchParams.get("action") || String(body.action || "create");

  if (action === "create") {
    const token = crypto.randomUUID() + crypto.randomUUID();
    const nonce = crypto.randomUUID() + crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 2 * 60 * 1000).toISOString();
    const { error } = await supabase.from("qr_logins").insert({
      token_hash: await sha256(token),
      browser_nonce_hash: await sha256(nonce),
      status: "pending",
      expires_at: expiresAt,
    });
    if (error) return json({ error: error.message }, 400);
    return json({ challenge_token: token, browser_nonce: nonce, expires_at: expiresAt });
  }

  if (action === "status") {
    const token = url.searchParams.get("token") || String(body.challenge_token || "");
    const { data, error } = await supabase
      .from("qr_logins")
      .select("status, expires_at")
      .eq("token_hash", await sha256(token))
      .maybeSingle();
    if (error || !data) return json({ error: "NOT_FOUND", message: "No encontramos el código." }, 404);
    if (data.status !== "consumed" && new Date(String(data.expires_at)).getTime() <= Date.now()) {
      return json({ status: "EXPIRED", expires_at: data.expires_at });
    }
    return json({ status: upperStatus(String(data.status)), expires_at: data.expires_at });
  }

  if (action === "scan") {
    const authHeader = request.headers.get("Authorization") || "";
    const userClient = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_ANON_KEY") ?? "",
      { global: { headers: { Authorization: authHeader } } },
    );
    const user = await userClient.auth.getUser();
    if (user.error || !user.data.user) return json({ error: "NOT_AUTHENTICATED", message: "Inicia sesión en la app para escanear el código." }, 401);
    const token = String(body.challenge_token || "");
    const pending = await supabase
      .from("qr_logins")
      .select("id, status, expires_at")
      .eq("token_hash", await sha256(token))
      .maybeSingle();
    if (pending.error || !pending.data) {
      return json({ error: "CHALLENGE_NOT_PENDING", message: "El código QR no es válido." }, 400);
    }
    if (new Date(String(pending.data.expires_at)).getTime() < Date.now() || pending.data.status === "expired") {
      await supabase.from("qr_logins").update({ status: "expired" }).eq("id", pending.data.id).eq("status", "pending");
      return json({ error: "EXPIRED", message: "El código QR venció." }, 400);
    }
    if (pending.data.status !== "pending") {
      return json({ error: "CHALLENGE_NOT_PENDING", message: "Este código ya se usó." }, 400);
    }
    const { data, error } = await supabase
      .from("qr_logins")
      .update({
        status: "approved",
        approved_at: new Date().toISOString(),
        approved_by: user.data.user.id,
      })
      .eq("id", pending.data.id)
      .eq("status", "pending")
      .gt("expires_at", new Date().toISOString())
      .select("id, status")
      .maybeSingle();
    if (error || !data) return json({ error: "CHALLENGE_NOT_PENDING", message: "El código QR no es válido." }, 400);
    return json({
      message: "Aprobaste el acceso. Continúa en la pantalla de Buddy Web.",
      device: data,
    });
  }

  if (action === "activate") {
    const token = String(body.challenge_token || "");
    const nonce = String(body.browser_nonce || "");
    if (!token || !nonce) return json({ error: "INVALID_CHALLENGE", message: "Genera un QR nuevo en este navegador." }, 400);
    const nonceHash = await sha256(nonce);
    const found = await supabase
      .from("qr_logins")
      .select("id, status, expires_at, approved_by, consumed_at")
      .eq("token_hash", await sha256(token))
      .eq("browser_nonce_hash", nonceHash)
      .maybeSingle();
    const row = found.data;
    if (found.error || !row) return json({ error: "NOT_FOUND", message: "El código no existe." }, 404);
    if (row.consumed_at) return json({ error: "CONSUMED", message: "Este código ya se usó." }, 400);
    if (row.status !== "approved" || !row.approved_by) {
      return json({ error: "NOT_APPROVED", message: "Todavía no se aprobó el acceso." }, 400);
    }
    if (new Date(row.expires_at).getTime() < Date.now()) {
      return json({ error: "EXPIRED", message: "El código venció." }, 400);
    }

    const account = await supabase.auth.admin.getUserById(row.approved_by);
    if (account.error || !account.data.user) {
      return json({ error: "ACCOUNT_LOOKUP_FAILED", message: "No fue posible consultar la cuenta. Intenta con un código nuevo." }, 502);
    }
    const user = account.data.user;
    const anon = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_ANON_KEY") ?? "",
      { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
    );

    const challengeId = row.id;
    async function consumeApproval(): Promise<boolean> {
      const now = new Date().toISOString();
      const result = await supabase.from("qr_logins")
        .update({ status: "consumed", consumed_at: now })
        .eq("id", challengeId).eq("status", "approved").eq("approved_by", user.id)
        .eq("browser_nonce_hash", nonceHash).is("consumed_at", null).gt("expires_at", now)
        .select("id").maybeSingle();
      return !result.error && Boolean(result.data);
    }

    const unavailable = () => json({ error: "CHALLENGE_UNAVAILABLE", message: "Este QR ya terminó. Genera uno nuevo." }, 409);
    const failed = () => json({ error: "SESSION_FAILED", message: "No pudimos abrir la sesión. Genera un QR nuevo." }, 400);
    let verified: Awaited<ReturnType<typeof anon.auth.verifyOtp>>;
    if (user.email && user.email_confirmed_at) {
      if (!await consumeApproval()) return unavailable();
      const link = await supabase.auth.admin.generateLink({ type: "magiclink", email: user.email });
      const hash = link.data.properties?.hashed_token;
      if (link.error || !hash || link.data.user?.id !== user.id) return failed();
      verified = await anon.auth.verifyOtp({ type: "magiclink", token_hash: hash });
    } else if (user.phone && user.phone_confirmed_at) {
      const phone = "+" + user.phone.replace(/^\+/, "");
      if (body.phone_code === undefined) {
        const { error } = await anon.auth.signInWithOtp({ phone, options: { shouldCreateUser: false } });
        if (error && error.code !== "over_sms_send_rate_limit") {
          return json({ error: "SMS_FAILED", message: "No pudimos enviar el SMS. Espera un momento e inténtalo de nuevo." }, 400);
        }
        return json({ status: "PHONE_OTP_REQUIRED", phone_hint: phone.slice(-4) });
      }
      const code = String(body.phone_code);
      if (!/^\d{6}$/.test(code)) return json({ error: "INVALID_CODE", message: "Ingresa los seis dígitos del SMS." }, 400);
      verified = await anon.auth.verifyOtp({ type: "sms", phone, token: code });
      if (verified.error || !verified.data.session) {
        return json({ error: "INVALID_CODE", message: "Revisa el código SMS o solicita uno nuevo." }, 400);
      }
      if (verified.data.session.user.id === user.id && !await consumeApproval()) {
        await anon.auth.signOut({ scope: "local" });
        return unavailable();
      }
    } else {
      return json({ error: "UNVERIFIED_ACCOUNT", message: "Verifica un correo o un celular en tu cuenta y escanea un QR nuevo." }, 400);
    }

    const session = verified.data.session;
    if (verified.error || !session || session.user.id !== row.approved_by) {
      if (session) await anon.auth.signOut({ scope: "local" });
      return failed();
    }
    return json({ session: { access_token: session.access_token, refresh_token: session.refresh_token } });
  }

  return json({ error: "UNSUPPORTED" }, 400);
});
