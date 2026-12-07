import { createClient } from "npm:@supabase/supabase-js@2";

export const database = () => createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  { auth: { persistSession: false } },
);

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function decode(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
}

export type CallTicket = {
  call: string;
  user: string;
  device: string;
  exp: number;
  scope: "invite" | "connected";
};

async function ticketKey() {
  const secret = Deno.env.get("CALL_TICKET_SECRET");
  if (!secret || secret.length < 32) throw new Error("CALL_TICKET_SECRET_NOT_CONFIGURED");
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" },
    false, ["sign", "verify"]);
}

export async function issueTicket(ticket: CallTicket): Promise<string> {
  const payload = base64url(encoder.encode(JSON.stringify(ticket)));
  const signature = await crypto.subtle.sign("HMAC", await ticketKey(), encoder.encode(payload));
  return payload + "." + base64url(new Uint8Array(signature));
}

export async function verifyTicket(input: string): Promise<CallTicket | null> {
  if (input.length > 1024 || !/^[\w-]+\.[\w-]+$/.test(input)) return null;
  const [payload, signature] = input.split(".");
  try {
    if (!await crypto.subtle.verify("HMAC", await ticketKey(), decode(signature), encoder.encode(payload))) return null;
    const ticket = JSON.parse(decoder.decode(decode(payload))) as CallTicket;
    if (![ticket.call, ticket.user, ticket.device].every((value) => typeof value === "string" && uuid.test(value))
      || !Number.isFinite(ticket.exp) || Date.now() >= ticket.exp
      || !["invite", "connected"].includes(ticket.scope)) return null;
    return ticket;
  } catch {
    return null;
  }
}

export async function getAgora(channel: string, uid: number) {
  const appId = Deno.env.get("AGORA_APP_ID");
  const certificate = Deno.env.get("AGORA_APP_CERTIFICATE");
  if (!appId || !certificate) throw new Error("AGORA_NOT_CONFIGURED");
  if (!/^call_[a-f0-9]{32}$/i.test(channel) || !Number.isInteger(uid) || uid < 1) {
    throw new Error("INVALID_AGORA_ASSIGNMENT");
  }
  const { RtcTokenBuilder, RtcRole } = await import("npm:agora-token@2.0.5");
  const duration = 3600;
  return {
    app_id: appId,
    channel_name: channel,
    uid,
    token: RtcTokenBuilder.buildTokenWithUid(appId, certificate, channel, uid, RtcRole.PUBLISHER, duration, duration),
    expires_at: duration,
  };
}
