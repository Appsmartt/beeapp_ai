import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

type PushRow = {
  id: string;
  user_id: string;
  title: string | null;
  body: string | null;
  kind: string | null;
  data: Record<string, unknown> | null;
};

type DeviceRow = {
  user_id: string;
  onesignal_subscription_id: string | null;
};

const INCOMING_CALL_EXISTING_CHANNEL_ID = "incoming-calls-v2";

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  return {};
}

function isIncomingCall(row: PushRow): boolean {
  const data = asRecord(row.data);
  const kind = String(row.kind || "").trim();

  return (
    kind === "call"
    || String(data.module || "").trim() === "calls"
    || String(data.type || "").trim() === "incoming_call"
  );
}

function outcome(
  responseOk: boolean,
  body: Record<string, unknown>,
): "sent" | "failed" | "skipped" {
  const errorText = JSON.stringify(body.errors ?? "").toLowerCase();
  const notificationId = String(body.id || "").trim();

  if (
    errorText.includes("not subscribed")
    || errorText.includes("invalid_aliases")
    || errorText.includes("no subscribed")
    || errorText.includes("all included players are not subscribed")
  ) {
    return "skipped";
  }

  if (!responseOk || (body.errors && !notificationId)) {
    return "failed";
  }

  if (!notificationId) {
    return "skipped";
  }

  return "sent";
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const appId = Deno.env.get("ONESIGNAL_APP_ID") ?? "";
  const apiKey = Deno.env.get("ONESIGNAL_REST_API_KEY") ?? "";
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  );

  const claimed = await supabase.rpc("claim_pending_push_notifications", {
    p_limit: 20,
  });

  if (claimed.error) {
    return jsonResponse({ error: claimed.error.message }, 400);
  }

  const rows = (claimed.data ?? []) as PushRow[];

  if (!appId || !apiKey) {
    if (rows.length > 0) {
      await supabase
        .from("notifications")
        .update({ push_status: "pending" })
        .in("id", rows.map((row) => row.id));
    }

    return jsonResponse({
      dispatched: 0,
      skipped: 0,
      failed: 0,
      queued: rows.length,
      message: "Define ONESIGNAL_APP_ID y ONESIGNAL_REST_API_KEY en los secretos para enviar push.",
    });
  }

  if (rows.length === 0) {
    return jsonResponse({
      dispatched: 0,
      skipped: 0,
      failed: 0,
      queued: 0,
      message: "No hay notificaciones pendientes.",
    });
  }

  const uniqueUserIds = Array.from(new Set(rows.map((row) => row.user_id).filter(Boolean)));
  const subscriptionsByUser = new Map<string, string[]>();

  if (uniqueUserIds.length > 0) {
    const { data: deviceRows } = await supabase
      .from("devices")
      .select("user_id, onesignal_subscription_id")
      .in("user_id", uniqueUserIds)
      .eq("is_active", true)
      .not("onesignal_subscription_id", "is", null);

    for (const device of (deviceRows ?? []) as DeviceRow[]) {
      const subId = String(device.onesignal_subscription_id || "").trim();
      if (!subId) continue;
      const list = subscriptionsByUser.get(device.user_id) ?? [];
      if (!list.includes(subId)) {
        list.push(subId);
        subscriptionsByUser.set(device.user_id, list);
      }
    }
  }

  let dispatched = 0;
  let skipped = 0;
  let failed = 0;

  for (const row of rows) {
    const incomingCall = isIncomingCall(row);
    const title = String(row.title || "Buddy AI").trim() || "Buddy AI";
    const body = String(row.body || title).trim() || title;
    const subscriptionIds = subscriptionsByUser.get(row.user_id) ?? [];

    const requestBody: Record<string, unknown> = {
      app_id: appId,
      target_channel: "push",
      headings: { en: title, es: title },
      contents: { en: body, es: body },
      data: asRecord(row.data),
    };

    if (subscriptionIds.length > 0) {
      requestBody.include_subscription_ids = subscriptionIds;
    } else {
      requestBody.include_aliases = {
        external_id: [row.user_id],
      };
    }

    if (incomingCall) {
      requestBody.existing_android_channel_id = INCOMING_CALL_EXISTING_CHANNEL_ID;
      requestBody.ios_sound = "incoming_call.mp3";
      requestBody.priority = 10;
    }

    const response = await fetch("https://api.onesignal.com/notifications", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Key ${apiKey}`,
      },
      body: JSON.stringify(requestBody),
    });
    const payload = asRecord(await response.json().catch(() => ({})));
    const status = outcome(response.ok, payload);

    await supabase
      .from("notifications")
      .update({ push_status: status })
      .eq("id", row.id);

    if (status === "sent") {
      dispatched += 1;
    } else if (status === "skipped") {
      skipped += 1;
    } else {
      failed += 1;
      console.error("push_dispatch_failed", {
        notificationId: row.id,
        userId: row.user_id,
        httpStatus: response.status,
        payload,
      });
    }
  }

  return jsonResponse({ dispatched, skipped, failed, queued: rows.length });
});
