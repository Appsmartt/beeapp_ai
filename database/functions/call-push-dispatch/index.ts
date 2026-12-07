import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { base64url, database, issueTicket } from "../_shared/call-push.ts";

type Row = {
  id: string;
  user_id: string;
  title: string | null;
  body: string | null;
  created_at: string;
  data: Record<string, string>;
};
type Device = { device_id: string; platform: "android" | "ios"; token: string; environment: string };
type Outcome = "sent" | "failed" | "retry" | "invalid";

const encoder = new TextEncoder();
const sendTimeout = 3500;
let apnsJwt: { value: string; refreshAt: number } | null = null;

async function appleToken(): Promise<string> {
  if (apnsJwt && Date.now() < apnsJwt.refreshAt) return apnsJwt.value;
  const keyId = Deno.env.get("APNS_VOIP_KEY_ID");
  const teamId = Deno.env.get("APNS_TEAM_ID");
  const pem = Deno.env.get("APNS_VOIP_PRIVATE_KEY");
  if (!keyId || !teamId || !pem) throw new Error("APNS_NOT_CONFIGURED");
  const bytes = Uint8Array.from(
    atob(pem.replaceAll("\\n", "\n").replace(/-----[^-]+-----|\s/g, "")), (c) => c.charCodeAt(0),
  );
  const key = await crypto.subtle.importKey("pkcs8", bytes, { name: "ECDSA", namedCurve: "P-256" },
    false, ["sign"]);
  const header = base64url(encoder.encode(JSON.stringify({ alg: "ES256", kid: keyId })));
  const issued = base64url(encoder.encode(JSON.stringify({ iss: teamId, iat: Math.floor(Date.now() / 1000) })));
  const payload = header + "." + issued;
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, encoder.encode(payload));
  apnsJwt = { value: payload + "." + base64url(new Uint8Array(signature)), refreshAt: Date.now() + 45 * 60_000 };
  return apnsJwt.value;
}

async function deliveryId(row: Row, device: Device): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(row.id + device.device_id)));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes.subarray(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

async function dispatch(row: Row, device: Device, expires: number): Promise<Outcome> {
  const closed = row.data.type === "call_closed";
  const idempotency = await deliveryId(row, device);
  const data = {
    ...row.data,
    device_session_id: device.device_id,
    caller_name: row.title ?? "Buddy AI",
    ring_expires_at_ms: expires,
  };
  const ticket = closed ? null : await issueTicket({
    call: row.data.call_id, user: row.user_id, device: device.device_id, scope: "invite", exp: expires,
  });
  try {
    let response: Response;
    if (device.platform === "ios") {
      const host = device.environment === "sandbox" ? "api.sandbox.push.apple.com" : "api.push.apple.com";
      response = await fetch("https://" + host + "/3/device/" + encodeURIComponent(device.token), {
        method: "POST",
        headers: {
          authorization: "bearer " + await appleToken(),
          "apns-topic": (Deno.env.get("APNS_BUNDLE_ID") ?? "com.beeapp.mobile") + ".voip",
          "apns-push-type": "voip",
          "apns-priority": "10",
          "apns-expiration": "0",
          "apns-id": idempotency,
          "content-type": "application/json",
        },
        body: JSON.stringify({ aps: {}, ...data, call_ticket: ticket }),
        signal: AbortSignal.timeout(sendTimeout),
      });
    } else {
      const appId = Deno.env.get("ONESIGNAL_APP_ID");
      const key = Deno.env.get("ONESIGNAL_REST_API_KEY");
      if (!appId || !key) throw new Error("ONESIGNAL_NOT_CONFIGURED");
      response = await fetch("https://api.onesignal.com/notifications", {
        method: "POST",
        headers: { authorization: "Key " + key, "content-type": "application/json" },
        body: JSON.stringify({
          app_id: appId,
          target_channel: "push",
          include_subscription_ids: [device.token],
          headings: { en: row.title ?? "Buddy AI" },
          contents: { en: row.body ?? "Llamada entrante" },
          data: { ...data, call_ticket: ticket },
          ttl: Math.max(0, Math.floor((expires - Date.now()) / 1000)),
          priority: 10,
          existing_android_channel_id: "incoming-calls-v2",
          idempotency_key: idempotency,
        }),
        signal: AbortSignal.timeout(sendTimeout),
      });
    }
    const body = await response.json().catch(() => ({}));
    if (response.ok) {
      if (device.platform === "ios" || body.id) return "sent";
      return "invalid";
    }
    if (response.status === 429 || response.status >= 500) return "retry";
    if (device.platform === "ios" && [410].includes(response.status)) return "invalid";
    console.warn("call_push_rejected", { platform: device.platform, status: response.status });
    return "failed";
  } catch (error) {
    const reason = error instanceof Error && error.message.endsWith("_NOT_CONFIGURED")
      ? error.message : "transport_error";
    console.warn("call_push_unavailable", { platform: device.platform, reason });
    return "retry";
  }
}

Deno.serve(async (request) => {
  const secret = Deno.env.get("CALL_PUSH_DISPATCH_SECRET");
  if (request.method !== "POST" || !secret || request.headers.get("x-push-dispatch-secret") !== secret) {
    return Response.json({}, { status: 403 });
  }
  if (!Deno.env.get("CALL_TICKET_SECRET")) return Response.json({ configured: false }, { status: 503 });
  const db = database();
  const { data, error } = await db.rpc("claim_call_push_notifications", { p_limit: 20 });
  if (error) return Response.json({ error: "No fue posible leer la cola de llamadas." }, { status: 503 });

  const settled = await Promise.allSettled(((data ?? []) as Row[]).map(async (row) => {
    const expires = row.data?.type === "call_closed"
      ? Date.parse(row.created_at) + 15_000
      : Date.parse(row.data?.ring_expires_at ?? "") || Date.parse(row.created_at) + 60_000;
    const targets = expires > Date.now()
      ? await db.rpc("call_push_targets", { p_notification_id: row.id }) : null;
    if (targets?.error) throw targets.error;
    const results = await Promise.all(((targets?.data ?? []) as Device[]).map(async (device) => {
      const args = { p_notification_id: row.id, p_device_id: device.device_id };
      const claim = await db.rpc("claim_call_push_delivery", args);
      if (claim.error) throw claim.error;
      if (!claim.data) return null;
      let result: Outcome = "retry";
      try { result = await dispatch(row, device, expires); } catch { /* La entrega se reintenta. */ }
      const finish = await db.rpc("finish_call_push_delivery", { ...args, p_status: result });
      if (finish.error) throw finish.error;
      return result;
    }));
    const summary = await db.rpc("summarize_call_push", { p_notification_id: row.id, p_expired: expires <= Date.now() });
    if (summary.error) throw summary.error;
    return { sent: results.filter((r) => r === "sent").length };
  }));
  return Response.json({
    processed: settled.length,
    delivered_to_providers: settled.reduce((total, r) => total + (r.status === "fulfilled" ? r.value.sent : 0), 0),
    retryable: settled.filter((r) => r.status === "rejected").length,
  });
});
