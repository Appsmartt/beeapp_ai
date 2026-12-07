import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { database, getAgora, issueTicket, verifyTicket } from "../_shared/call-push.ts";

const inviteActions = new Set(["status", "accept", "decline"]);
const connectedActions = new Set(["status", "confirm", "heartbeat", "token", "end", "leave", "cancel"]);

Deno.serve(async (request) => {
  if (request.method !== "POST") return Response.json({}, { status: 405 });
  const ticket = await verifyTicket(request.headers.get("authorization")?.replace(/^Bearer /i, "") ?? "");
  if (!ticket) return Response.json({ error: "La invitación de llamada venció." }, { status: 401 });
  const payload = await request.json().catch(() => null);
  const action = payload?.action;
  if (!(ticket.scope === "invite" ? inviteActions : connectedActions).has(action)) {
    return Response.json({ error: "Acción no permitida." }, { status: 403 });
  }
  const supabase = database();
  const apply = (op: string) => supabase.rpc("call_device_action", {
    p_call_id: ticket.call, p_action: op, p_user_id: ticket.user, p_device_id: ticket.device,
  });
  const result = await apply(action);
  if (result.error) return Response.json({ error: result.error.message }, { status: 409 });
  const detail = result.data;

  if (action === "accept" || action === "token") {
    if (!detail.device_can_connect) return Response.json({ error: "La llamada ya terminó." }, { status: 409 });
    try {
      const agora = await getAgora(detail.call.agora_channel_name, detail.participant.agora_uid);
      const session_ticket = await issueTicket({
        ...ticket, scope: "connected", exp: Date.now() + 2 * 60 * 60 * 1000,
      });
      return Response.json({ ...detail, agora, session_ticket });
    } catch {
      if (action === "accept") await apply("cancel");
      return Response.json({ error: "No fue posible conectar con el servicio de llamadas." }, { status: 502 });
    }
  }
  return Response.json(detail);
});
