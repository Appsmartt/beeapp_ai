import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { getAgora } from "../_shared/call-push.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (request) => {
  const respond = (body: unknown, status = 200) => Response.json(body, { status, headers });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return respond({}, 405);
  const bearer = request.headers.get("Authorization");
  if (!bearer) return respond({}, 401);
  const { channel_name, uid } = await request.json().catch(() => ({}));
  const match = /^call_([a-f0-9]{8})([a-f0-9]{4})([a-f0-9]{4})([a-f0-9]{4})([a-f0-9]{12})$/i.exec(channel_name);
  if (!match) return respond({ error: "Canal inválido." }, 400);
  const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
    global: { headers: { Authorization: bearer } }, auth: { persistSession: false },
  });
  const { data, error } = await db.rpc("call_action", { p_call_id: match.slice(1).join("-"), p_action: "token" });
  if (error || !data?.device_can_connect || Number(uid) !== data.participant?.agora_uid) {
    return respond({ error: "Esta sesión no puede conectar con la llamada." }, 403);
  }
  try {
    const token = await getAgora(channel_name, data.participant.agora_uid);
    return respond({ ...token, expires_in: token.expires_at });
  } catch {
    return respond({ error: "No fue posible emitir el token de llamada." }, 503);
  }
});
