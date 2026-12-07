-- Agrega notificación in-app/push y registro de auditoría cuando un admin/superadmin
-- revisa una solicitud de verificación de negocio (admin_review_business_verification).

CREATE OR REPLACE FUNCTION public.admin_review_business_verification(
  p_business_id uuid,
  p_decision text,
  p_reason text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_business public.businesses%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_status text;
  v_badge boolean;
  v_editable boolean;
  v_verification jsonb;
  v_notif_title text;
  v_notif_body text;
BEGIN
  PERFORM public.assert_admin();

  IF p_decision NOT IN ('approve', 'reject', 'request_correction', 'revoke') THEN
    RAISE EXCEPTION 'Decisión no válida';
  END IF;

  IF p_decision IN ('reject', 'request_correction') AND v_reason IS NULL THEN
    RAISE EXCEPTION 'Escribe un comentario para el dueño del negocio';
  END IF;

  SELECT * INTO v_business
  FROM public.businesses
  WHERE id = p_business_id;

  IF v_business.id IS NULL THEN
    RAISE EXCEPTION 'No encontramos el negocio';
  END IF;

  v_status := CASE p_decision
    WHEN 'approve' THEN 'verified'
    WHEN 'reject' THEN 'rejected'
    WHEN 'request_correction' THEN 'requires_correction'
    ELSE 'suspended'
  END;
  v_badge := p_decision = 'approve';
  v_editable := p_decision IN ('reject', 'request_correction');
  v_verification := coalesce(v_business.verification, '{}'::jsonb) || jsonb_build_object(
    'status', v_status,
    'is_editable', v_editable,
    'reviewed_at', now(),
    'reviewed_by', auth.uid(),
    'review_reason_text', CASE WHEN p_decision = 'approve' THEN NULL ELSE v_reason END,
    'updated_at', now()
  );

  UPDATE public.businesses
  SET
    verification = v_verification,
    verification_status = v_status,
    verification_badge_visible = v_badge,
    updated_at = now()
  WHERE id = p_business_id;

  IF p_decision = 'approve' THEN
    v_notif_title := 'Negocio verificado';
    v_notif_body := format('Tu negocio "%s" fue verificado y ya muestra la insignia en Buddy Services.', v_business.display_name);
  ELSIF p_decision = 'request_correction' THEN
    v_notif_title := 'Corrección requerida en verificación';
    v_notif_body := format('Revisa la verificación de "%s": %s', v_business.display_name, v_reason);
  ELSIF p_decision = 'reject' THEN
    v_notif_title := 'Verificación de negocio rechazada';
    v_notif_body := format('Tu solicitud para "%s" no fue aprobada: %s', v_business.display_name, v_reason);
  ELSE
    v_notif_title := 'Verificación de negocio revocada';
    v_notif_body := coalesce(
      format('La verificación de "%s" fue revocada: %s', v_business.display_name, v_reason),
      format('La verificación de "%s" fue revocada por el equipo de Buddy.', v_business.display_name)
    );
  END IF;

  INSERT INTO public.notifications (user_id, title, body, kind, push_status, data)
  VALUES (
    v_business.owner_id,
    v_notif_title,
    v_notif_body,
    'business_verification',
    'pending',
    jsonb_build_object(
      'business_id', p_business_id,
      'status', v_status,
      'decision', p_decision,
      'reason', v_reason
    )
  );

  INSERT INTO public.activity_log (actor_id, entity, entity_id, action, payload)
  VALUES (
    auth.uid(),
    'businesses',
    p_business_id,
    'business_verification_review',
    jsonb_build_object(
      'business_id', p_business_id,
      'owner_id', v_business.owner_id,
      'decision', p_decision,
      'status', v_status,
      'reason', v_reason
    )
  );

  RETURN jsonb_build_object(
    'id', p_business_id,
    'verification_status', v_status,
    'verification_badge_visible', v_badge,
    'review_reason_text', v_verification ->> 'review_reason_text'
  );
END;
$function$;
