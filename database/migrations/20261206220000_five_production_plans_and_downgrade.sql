-- Arquitectura de 5 planes de producción (Buddy Free, Buddy Plus, Services Free, Services Pro, Business / Enterprise)
-- Moneda: COP (TRM base 3.478 COP = 1 USD, editable por Superadmin)
-- Soporte para suscripciones independientes (Personal + Comercial simultáneas o Enterprise)
-- Flujo reversible de selección de elementos al vencer o bajar de plan (downgrade retention)

-- ============================================================================
-- 1. ESQUEMA DE PLANES, SUSCRIPCIONES Y PAUSA REVERSIBLE POR DOWNGRADE
-- ============================================================================

ALTER TABLE public.plans
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'personal',
  ADD COLUMN IF NOT EXISTS is_default_free boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS billing_mode text NOT NULL DEFAULT 'standard';

DO $$
BEGIN
  ALTER TABLE public.plans
    ADD CONSTRAINT plans_category_check CHECK (category IN ('personal', 'commercial', 'enterprise'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.plans
    ADD CONSTRAINT plans_billing_mode_check CHECK (billing_mode IN ('free', 'standard', 'custom_quote'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'personal';

DO $$
BEGIN
  ALTER TABLE public.subscriptions
    ADD CONSTRAINT subscriptions_category_check CHECK (category IN ('personal', 'commercial', 'enterprise'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Columnas de pausa reversible para selección tras vencimiento / downgrade
ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS downgrade_paused_at timestamptz;

ALTER TABLE public.offers
  ADD COLUMN IF NOT EXISTS downgrade_paused_at timestamptz;

ALTER TABLE public.integrations
  ADD COLUMN IF NOT EXISTS downgrade_paused_at timestamptz;

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS downgrade_paused_at timestamptz;

-- Índices parciales para consultas activas y de pausa por downgrade
CREATE INDEX IF NOT EXISTS subscriptions_user_category_active_idx
  ON public.subscriptions (user_id, category, created_at DESC)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS contacts_owner_active_idx
  ON public.contacts (owner_id)
  WHERE kind = 'contact' AND downgrade_paused_at IS NULL;

CREATE INDEX IF NOT EXISTS contacts_owner_downgrade_paused_idx
  ON public.contacts (owner_id)
  WHERE kind = 'contact' AND downgrade_paused_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS offers_business_downgrade_paused_idx
  ON public.offers (business_id)
  WHERE downgrade_paused_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS integrations_user_downgrade_paused_idx
  ON public.integrations (user_id)
  WHERE downgrade_paused_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS conversations_owner_groups_active_idx
  ON public.conversations (owner_id)
  WHERE kind = 'group' AND downgrade_paused_at IS NULL;

-- ============================================================================
-- 2. SEMBRADO / ACTUALIZACIÓN DE LOS 5 PLANES DE PRODUCCIÓN (COP · TRM 3.478)
-- ============================================================================

INSERT INTO public.plans (
  id, name, description,
  monthly_price, yearly_price,
  storage_gb, device_limit, offer_limit,
  features, highlights, color, sort_order, is_active, purchasable,
  category, is_default_free, billing_mode, entitlements
)
VALUES
  (
    'free',
    'Buddy Free',
    'Plan personal gratuito con mensajería ilimitada, correo, calendario, agenda y asistente básico de IA.',
    0,
    0,
    1,
    3,
    5,
    jsonb_build_object(
      'sinPublicidad', false,
      'copiasNube', true,
      'chatsOcultos', false,
      'firmaDigital', false,
      'historialVersiones', false,
      'catalogoAvanzado', false,
      'perfilDestacado', false
    ),
    ARRAY[
      'Chats y mensajes ilimitados',
      'Contactos sin restricciones comerciales',
      'Hasta 30 grupos de chat y 50 integrantes por grupo',
      '60 minutos mensuales aproximados de llamadas y videollamadas',
      '1 cuenta de correo electrónico y 2 GB de almacenamiento de correo',
      '1 GB de almacenamiento de archivos',
      '1 integración de calendario externo',
      'Agenda, tareas y notas ilimitadas',
      'Asistente de IA básico con créditos limitados',
      'Acceso a Services Free'
    ],
    '#64748B',
    1,
    true,
    false,
    'personal',
    true,
    'free',
    jsonb_build_object(
      'contacts', null,
      'groups', 30,
      'groupMembers', 50,
      'callMinutes', 60,
      'mailAccounts', 1,
      'mailStorageGb', 2,
      'filesGb', 1,
      'calendars', 1,
      'aiCredits', 50,
      'signatures', 0,
      'documentJobs', 0,
      'transcriptionMinutes', 0,
      'aiLevel', 'basic',
      'automations', 'none',
      'transcription', false,
      'smartSummaries', false,
      'documentProcessing', false,
      'canStartCalls', true,
      'chatAutoReplyPersonal', false,
      'chatAutoReplyBusiness', false,
      'advancedProductivity', false,
      'greaterCustomization', false,
      'storageAddon', false,
      'extraAiCredits', false,
      'promotedSpaces', false,
      'commercialStats', false,
      'advancedClientManagement', false,
      'advancedCommercialTools', false,
      'promotionTools', false,
      'teamManagement', false,
      'centralizedAdmin', false,
      'sla', false
    )
  ),
  (
    'plus',
    'Buddy Plus',
    'Mayor capacidad personal, transcripción, resúmenes inteligentes, procesamiento de documentos y automatizaciones con IA.',
    17355,
    166527,
    10,
    5,
    5,
    jsonb_build_object(
      'sinPublicidad', true,
      'copiasNube', true,
      'chatsOcultos', true,
      'firmaDigital', true,
      'historialVersiones', true,
      'catalogoAvanzado', false,
      'perfilDestacado', false
    ),
    ARRAY[
      'Chats y mensajes ilimitados',
      'Contactos sin restricciones comerciales',
      'Hasta 100 grupos de chat y 500 integrantes por grupo',
      '300 minutos mensuales aproximados de llamadas y videollamadas',
      'Hasta 3 cuentas de correo electrónico y 10 GB de correo',
      '10 GB de almacenamiento de archivos',
      'Hasta 3 integraciones de calendarios externos',
      'Mayor cantidad de créditos de IA y respuestas automáticas en chats personales',
      'Transcripción de llamadas, resúmenes inteligentes y procesamiento de documentos',
      'Automatizaciones básicas con IA, productividad avanzada y mayor personalización',
      'Compra de créditos adicionales de IA y almacenamiento adicional',
      'Acceso a Services Free'
    ],
    '#7C3AED',
    2,
    true,
    true,
    'personal',
    false,
    'standard',
    jsonb_build_object(
      'contacts', null,
      'groups', 100,
      'groupMembers', 500,
      'callMinutes', 300,
      'mailAccounts', 3,
      'mailStorageGb', 10,
      'filesGb', 10,
      'calendars', 3,
      'aiCredits', 500,
      'signatures', 20,
      'documentJobs', 50,
      'transcriptionMinutes', 300,
      'aiLevel', 'expanded',
      'automations', 'basic',
      'transcription', true,
      'smartSummaries', true,
      'documentProcessing', true,
      'canStartCalls', true,
      'chatAutoReplyPersonal', true,
      'chatAutoReplyBusiness', false,
      'advancedProductivity', true,
      'greaterCustomization', true,
      'storageAddon', true,
      'extraAiCredits', true,
      'promotedSpaces', false,
      'commercialStats', false,
      'advancedClientManagement', false,
      'advancedCommercialTools', false,
      'promotionTools', false,
      'teamManagement', false,
      'centralizedAdmin', false,
      'sla', false
    )
  ),
  (
    'services_free',
    'Services Free',
    'Perfil comercial o profesional gratuito con catálogo inicial, inventario, disponibilidad y visibilidad orgánica.',
    0,
    0,
    1,
    3,
    5,
    jsonb_build_object(
      'sinPublicidad', false,
      'copiasNube', true,
      'chatsOcultos', false,
      'firmaDigital', false,
      'historialVersiones', false,
      'catalogoAvanzado', false,
      'perfilDestacado', false
    ),
    ARRAY[
      'Creación de perfil comercial o profesional',
      'Publicación de productos y servicios',
      'Catálogo de hasta 5 productos',
      'Gestión de inventario y disponibilidad',
      'Configuración de ubicación y cobertura comercial',
      'Recepción de solicitudes y conversaciones con clientes',
      'Aparición en resultados orgánicos de búsqueda'
    ],
    '#0EA5E9',
    3,
    true,
    false,
    'commercial',
    true,
    'free',
    jsonb_build_object(
      'catalogOffers', 5,
      'callMinutes', 0,
      'aiCredits', 0,
      'aiLevel', 'basic',
      'automations', 'none',
      'transcription', false,
      'smartSummaries', false,
      'documentProcessing', false,
      'canStartCalls', true,
      'chatAutoReplyPersonal', false,
      'chatAutoReplyBusiness', false,
      'commercialProfile', true,
      'organicSearch', true,
      'commercialStats', false,
      'advancedClientManagement', false,
      'advancedCommercialTools', false,
      'promotionTools', false,
      'promotedSpaces', false,
      'storageAddon', false,
      'extraAiCredits', false,
      'teamManagement', false,
      'centralizedAdmin', false,
      'sla', false
    )
  ),
  (
    'pro',
    'Services Pro',
    'Catálogo ilimitado, inteligencia artificial comercial, estadísticas, automatizaciones avanzadas y espacios promocionados.',
    34745,
    333471,
    20,
    10,
    999999,
    jsonb_build_object(
      'sinPublicidad', true,
      'copiasNube', true,
      'chatsOcultos', true,
      'firmaDigital', true,
      'historialVersiones', true,
      'catalogoAvanzado', true,
      'perfilDestacado', true
    ),
    ARRAY[
      'Todas las funcionalidades de Services Free',
      'Catálogo de productos y servicios ilimitado',
      'Inteligencia artificial comercial y respuestas automáticas en chats de negocio',
      'Estadísticas comerciales y gestión avanzada de clientes',
      'Automatizaciones y herramientas comerciales avanzadas',
      'Herramientas de promoción y espacios promocionados identificados en el buscador',
      'Hasta 100 grupos de chat y 500 integrantes por grupo',
      '600 minutos mensuales de llamadas y videollamadas (configurable)',
      'Hasta 5 cuentas de correo, 20 GB de correo y 20 GB de archivos',
      'Hasta 5 integraciones de calendarios externos',
      'Transcripción de llamadas, resúmenes inteligentes y procesamiento de documentos',
      'Compra de créditos adicionales de IA con descuento y almacenamiento adicional'
    ],
    '#2563EB',
    4,
    true,
    true,
    'commercial',
    false,
    'standard',
    jsonb_build_object(
      'groups', 100,
      'groupMembers', 500,
      'callMinutes', 600,
      'mailAccounts', 5,
      'mailStorageGb', 20,
      'filesGb', 20,
      'calendars', 5,
      'catalogOffers', null,
      'aiCredits', 1000,
      'signatures', 100,
      'documentJobs', 200,
      'transcriptionMinutes', 600,
      'aiLevel', 'commercial',
      'automations', 'advanced',
      'transcription', true,
      'smartSummaries', true,
      'documentProcessing', true,
      'canStartCalls', true,
      'chatAutoReplyPersonal', false,
      'chatAutoReplyBusiness', true,
      'commercialProfile', true,
      'organicSearch', true,
      'commercialStats', true,
      'advancedClientManagement', true,
      'advancedCommercialTools', true,
      'promotionTools', true,
      'promotedSpaces', 'identified',
      'advancedProductivity', true,
      'greaterCustomization', true,
      'storageAddon', true,
      'extraAiCredits', 'discount',
      'teamManagement', false,
      'centralizedAdmin', false,
      'sla', false
    )
  ),
  (
    'enterprise',
    'Business / Enterprise',
    'Solución empresarial a medida con gestión de equipos, administración centralizada, IA personalizada y acuerdos de nivel de servicio (SLA).',
    0,
    0,
    100,
    100,
    999999,
    jsonb_build_object(
      'sinPublicidad', true,
      'copiasNube', true,
      'chatsOcultos', true,
      'firmaDigital', true,
      'historialVersiones', true,
      'catalogoAvanzado', true,
      'perfilDestacado', true
    ),
    ARRAY[
      'Gestión de equipos de trabajo y administración centralizada',
      'Chats, mensajes y grupos ilimitados',
      'Integrantes por grupo, minutos de llamadas y cuentas de correo personalizados',
      'Almacenamiento, integraciones, IA y automatizaciones personalizadas',
      'Transcripción de llamadas, resúmenes inteligentes y procesamiento de documentos',
      'Catálogo de productos ilimitado y estadísticas comerciales',
      'Herramientas comerciales avanzadas y espacios promocionados identificados',
      'Acuerdos de nivel de servicio (SLA)'
    ],
    '#0F172A',
    5,
    true,
    false,
    'enterprise',
    false,
    'custom_quote',
    jsonb_build_object(
      'contacts', null,
      'groups', null,
      'groupMembers', null,
      'callMinutes', null,
      'mailAccounts', null,
      'mailStorageGb', null,
      'filesGb', null,
      'calendars', null,
      'catalogOffers', null,
      'aiCredits', null,
      'signatures', null,
      'documentJobs', null,
      'transcriptionMinutes', null,
      'aiLevel', 'custom',
      'automations', 'custom',
      'transcription', true,
      'smartSummaries', true,
      'documentProcessing', true,
      'canStartCalls', true,
      'chatAutoReplyPersonal', true,
      'chatAutoReplyBusiness', true,
      'commercialProfile', true,
      'organicSearch', true,
      'commercialStats', true,
      'advancedClientManagement', true,
      'advancedCommercialTools', true,
      'promotionTools', true,
      'promotedSpaces', 'identified',
      'advancedProductivity', true,
      'greaterCustomization', true,
      'storageAddon', 'included',
      'extraAiCredits', 'included',
      'teamManagement', true,
      'centralizedAdmin', true,
      'sla', true
    )
  )
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  monthly_price = EXCLUDED.monthly_price,
  yearly_price = EXCLUDED.yearly_price,
  storage_gb = EXCLUDED.storage_gb,
  device_limit = EXCLUDED.device_limit,
  offer_limit = EXCLUDED.offer_limit,
  features = EXCLUDED.features,
  highlights = EXCLUDED.highlights,
  color = EXCLUDED.color,
  sort_order = EXCLUDED.sort_order,
  is_active = EXCLUDED.is_active,
  purchasable = EXCLUDED.purchasable,
  category = EXCLUDED.category,
  is_default_free = EXCLUDED.is_default_free,
  billing_mode = EXCLUDED.billing_mode,
  entitlements = EXCLUDED.entitlements,
  updated_at = now();

-- Sincronizar subscriptions.category con plans.category
UPDATE public.subscriptions s
SET category = p.category
FROM public.plans p
WHERE p.id = s.plan_id
  AND s.category IS DISTINCT FROM p.category;

-- ============================================================================
-- 3. FUNCIONES DE COMBINACIÓN DE ENTITLEMENTS Y EXPIRACIÓN POR CATEGORÍA
-- ============================================================================

CREATE OR REPLACE FUNCTION public.merge_plan_entitlements(p_base jsonb, p_added jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $function$
DECLARE
  v_result jsonb := coalesce(p_base, '{}'::jsonb);
  v_right jsonb := coalesce(p_added, '{}'::jsonb);
  v_key text;
  v_left_has boolean;
  v_right_has boolean;
  v_left_val jsonb;
  v_right_val jsonb;
  v_left_num numeric;
  v_right_num numeric;
  v_left_rank int;
  v_right_rank int;
BEGIN
  IF v_right = '{}'::jsonb THEN
    RETURN v_result;
  END IF;
  IF v_result = '{}'::jsonb THEN
    RETURN v_right;
  END IF;

  -- 1. Límites estructurales: máximo (null = ilimitado prevalece cuando la clave existe)
  FOREACH v_key IN ARRAY ARRAY[
    'contacts', 'groups', 'groupMembers', 'mailAccounts', 'calendars',
    'filesGb', 'mailStorageGb', 'catalogOffers', 'signatures',
    'documentJobs', 'transcriptionMinutes'
  ]
  LOOP
    v_left_has := v_result ? v_key;
    v_right_has := v_right ? v_key;
    IF v_left_has AND v_right_has THEN
      v_left_val := v_result -> v_key;
      v_right_val := v_right -> v_key;
      IF jsonb_typeof(v_left_val) = 'null' OR jsonb_typeof(v_right_val) = 'null' THEN
        v_result := jsonb_set(v_result, ARRAY[v_key], 'null'::jsonb, true);
      ELSE
        v_left_num := public.entitlement_number(v_result, v_key);
        v_right_num := public.entitlement_number(v_right, v_key);
        IF v_left_num IS NULL OR v_right_num IS NULL THEN
          v_result := jsonb_set(v_result, ARRAY[v_key], 'null'::jsonb, true);
        ELSE
          v_result := jsonb_set(v_result, ARRAY[v_key], to_jsonb(GREATEST(v_left_num, v_right_num)), true);
        END IF;
      END IF;
    ELSIF v_right_has THEN
      v_result := jsonb_set(v_result, ARRAY[v_key], v_right -> v_key, true);
    END IF;
  END LOOP;

  -- 2. Cuotas consumibles mensuales: suma (null = ilimitado prevalece)
  FOREACH v_key IN ARRAY ARRAY['callMinutes', 'aiCredits']
  LOOP
    v_left_has := v_result ? v_key;
    v_right_has := v_right ? v_key;
    IF v_left_has AND v_right_has THEN
      v_left_val := v_result -> v_key;
      v_right_val := v_right -> v_key;
      IF jsonb_typeof(v_left_val) = 'null' OR jsonb_typeof(v_right_val) = 'null' THEN
        v_result := jsonb_set(v_result, ARRAY[v_key], 'null'::jsonb, true);
      ELSE
        v_left_num := public.entitlement_number(v_result, v_key);
        v_right_num := public.entitlement_number(v_right, v_key);
        IF v_left_num IS NULL OR v_right_num IS NULL THEN
          v_result := jsonb_set(v_result, ARRAY[v_key], 'null'::jsonb, true);
        ELSE
          v_result := jsonb_set(v_result, ARRAY[v_key], to_jsonb(v_left_num + v_right_num), true);
        END IF;
      END IF;
    ELSIF v_right_has THEN
      v_result := jsonb_set(v_result, ARRAY[v_key], v_right -> v_key, true);
    END IF;
  END LOOP;

  -- 3. Capacidades booleanas: unión (OR)
  FOREACH v_key IN ARRAY ARRAY[
    'transcription', 'smartSummaries', 'documentProcessing', 'canStartCalls',
    'chatAutoReplyPersonal', 'chatAutoReplyBusiness', 'commercialProfile',
    'organicSearch', 'commercialStats', 'advancedClientManagement',
    'advancedCommercialTools', 'promotionTools', 'advancedProductivity',
    'greaterCustomization', 'teamManagement', 'centralizedAdmin', 'sla'
  ]
  LOOP
    IF (v_result ? v_key) OR (v_right ? v_key) THEN
      v_result := jsonb_set(
        v_result,
        ARRAY[v_key],
        to_jsonb(
          coalesce((v_result ->> v_key)::boolean, false)
          OR coalesce((v_right ->> v_key)::boolean, false)
        ),
        true
      );
    END IF;
  END LOOP;

  -- 4. Niveles ordenados
  -- aiLevel: basic < expanded < commercial < custom
  IF (v_result ? 'aiLevel') OR (v_right ? 'aiLevel') THEN
    v_left_rank := CASE coalesce(v_result ->> 'aiLevel', 'basic')
      WHEN 'custom' THEN 4 WHEN 'commercial' THEN 3 WHEN 'expanded' THEN 2 ELSE 1 END;
    v_right_rank := CASE coalesce(v_right ->> 'aiLevel', 'basic')
      WHEN 'custom' THEN 4 WHEN 'commercial' THEN 3 WHEN 'expanded' THEN 2 ELSE 1 END;
    IF v_right_rank > v_left_rank THEN
      v_result := jsonb_set(v_result, ARRAY['aiLevel'], to_jsonb(v_right ->> 'aiLevel'), true);
    END IF;
  END IF;

  -- automations: none < basic < advanced < custom
  IF (v_result ? 'automations') OR (v_right ? 'automations') THEN
    v_left_rank := CASE coalesce(v_result ->> 'automations', 'none')
      WHEN 'custom' THEN 3 WHEN 'advanced' THEN 2 WHEN 'basic' THEN 1 ELSE 0 END;
    v_right_rank := CASE coalesce(v_right ->> 'automations', 'none')
      WHEN 'custom' THEN 3 WHEN 'advanced' THEN 2 WHEN 'basic' THEN 1 ELSE 0 END;
    IF v_right_rank > v_left_rank THEN
      v_result := jsonb_set(v_result, ARRAY['automations'], to_jsonb(v_right ->> 'automations'), true);
    END IF;
  END IF;

  -- storageAddon: false < true < included
  IF (v_result ? 'storageAddon') OR (v_right ? 'storageAddon') THEN
    v_left_rank := CASE lower(coalesce(v_result ->> 'storageAddon', 'false'))
      WHEN 'included' THEN 2 WHEN 'true' THEN 1 ELSE 0 END;
    v_right_rank := CASE lower(coalesce(v_right ->> 'storageAddon', 'false'))
      WHEN 'included' THEN 2 WHEN 'true' THEN 1 ELSE 0 END;
    IF v_right_rank > v_left_rank THEN
      v_result := jsonb_set(v_result, ARRAY['storageAddon'], v_right -> 'storageAddon', true);
    END IF;
  END IF;

  -- extraAiCredits: false < true < discount < included
  IF (v_result ? 'extraAiCredits') OR (v_right ? 'extraAiCredits') THEN
    v_left_rank := CASE lower(coalesce(v_result ->> 'extraAiCredits', 'false'))
      WHEN 'included' THEN 3 WHEN 'discount' THEN 2 WHEN 'true' THEN 1 ELSE 0 END;
    v_right_rank := CASE lower(coalesce(v_right ->> 'extraAiCredits', 'false'))
      WHEN 'included' THEN 3 WHEN 'discount' THEN 2 WHEN 'true' THEN 1 ELSE 0 END;
    IF v_right_rank > v_left_rank THEN
      v_result := jsonb_set(v_result, ARRAY['extraAiCredits'], v_right -> 'extraAiCredits', true);
    END IF;
  END IF;

  -- promotedSpaces: false < true < identified
  IF (v_result ? 'promotedSpaces') OR (v_right ? 'promotedSpaces') THEN
    v_left_rank := CASE lower(coalesce(v_result ->> 'promotedSpaces', 'false'))
      WHEN 'identified' THEN 2 WHEN 'true' THEN 1 ELSE 0 END;
    v_right_rank := CASE lower(coalesce(v_right ->> 'promotedSpaces', 'false'))
      WHEN 'identified' THEN 2 WHEN 'true' THEN 1 ELSE 0 END;
    IF v_right_rank > v_left_rank THEN
      v_result := jsonb_set(v_result, ARRAY['promotedSpaces'], v_right -> 'promotedSpaces', true);
    END IF;
  END IF;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.expire_lapsed_subscription(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_sub public.subscriptions;
  v_has_personal boolean := false;
  v_has_commercial boolean := false;
  v_has_enterprise boolean := false;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN;
  END IF;

  -- Expirar cualquier suscripción vencida sin afectar las demás categorías
  FOR v_sub IN
    SELECT s.*
    FROM public.subscriptions s
    JOIN public.plans p ON p.id = s.plan_id
    WHERE s.user_id = p_user_id
      AND s.status = 'active'
      AND p.is_default_free = false
      AND s.current_period_end IS NOT NULL
      AND s.current_period_end <= now()
    FOR UPDATE OF s
  LOOP
    UPDATE public.subscriptions
    SET status = 'expired',
        updated_at = now()
    WHERE id = v_sub.id;

    INSERT INTO public.subscription_events (
      user_id, subscription_id, plan_id, action, source,
      billing_period, starts_at, ends_at, reason
    ) VALUES (
      p_user_id, v_sub.id, v_sub.plan_id, 'expired', 'sistema',
      v_sub.billing_period, v_sub.started_at, v_sub.current_period_end,
      'El periodo terminó sin un pago nuevo.'
    );
  END LOOP;

  -- Verificar suscripciones activas por categoría
  SELECT
    EXISTS(SELECT 1 FROM public.subscriptions WHERE user_id = p_user_id AND status = 'active' AND category = 'personal'),
    EXISTS(SELECT 1 FROM public.subscriptions WHERE user_id = p_user_id AND status = 'active' AND category = 'commercial'),
    EXISTS(SELECT 1 FROM public.subscriptions WHERE user_id = p_user_id AND status = 'active' AND category = 'enterprise')
  INTO v_has_personal, v_has_commercial, v_has_enterprise;

  -- Si no tiene Enterprise activo, garantizar base gratuita en Personal y Comercial
  IF NOT v_has_enterprise THEN
    IF NOT v_has_personal THEN
      INSERT INTO public.subscriptions (
        user_id, plan_id, category, status, billing_period, source, started_at
      ) VALUES (
        p_user_id, 'free', 'personal', 'active', 'monthly', 'system', now()
      );
    END IF;
    IF NOT v_has_commercial THEN
      INSERT INTO public.subscriptions (
        user_id, plan_id, category, status, billing_period, source, started_at
      ) VALUES (
        p_user_id, 'services_free', 'commercial', 'active', 'monthly', 'system', now()
      );
    END IF;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.resolve_user_entitlements_base(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_entitlements jsonb := '{}'::jsonb;
  v_plan_entitlements jsonb;
  v_enterprise_sub public.subscriptions;
  v_personal_sub public.subscriptions;
  v_commercial_sub public.subscriptions;
BEGIN
  IF p_user_id IS NULL THEN
    SELECT public.merge_plan_entitlements(
      coalesce((SELECT entitlements FROM public.plans WHERE id = 'free'), '{}'::jsonb),
      coalesce((SELECT entitlements FROM public.plans WHERE id = 'services_free'), '{}'::jsonb)
    ) INTO v_entitlements;
    RETURN v_entitlements;
  END IF;

  -- 1. Si tiene Enterprise activo, Enterprise es la base completa
  SELECT * INTO v_enterprise_sub
  FROM public.subscriptions
  WHERE user_id = p_user_id
    AND status = 'active'
    AND category = 'enterprise'
    AND (current_period_end IS NULL OR current_period_end > now())
  ORDER BY created_at DESC
  LIMIT 1;

  IF FOUND THEN
    SELECT coalesce(entitlements, '{}'::jsonb)
    INTO v_entitlements
    FROM public.plans
    WHERE id = v_enterprise_sub.plan_id;
    RETURN v_entitlements;
  END IF;

  -- 2. Resolver plan Personal activo (default: free)
  SELECT * INTO v_personal_sub
  FROM public.subscriptions
  WHERE user_id = p_user_id
    AND status = 'active'
    AND category = 'personal'
    AND (current_period_end IS NULL OR current_period_end > now())
  ORDER BY created_at DESC
  LIMIT 1;

  SELECT coalesce(entitlements, '{}'::jsonb)
  INTO v_entitlements
  FROM public.plans
  WHERE id = coalesce(v_personal_sub.plan_id, 'free');

  -- 3. Resolver plan Comercial activo (default: services_free)
  SELECT * INTO v_commercial_sub
  FROM public.subscriptions
  WHERE user_id = p_user_id
    AND status = 'active'
    AND category = 'commercial'
    AND (current_period_end IS NULL OR current_period_end > now())
  ORDER BY created_at DESC
  LIMIT 1;

  SELECT coalesce(entitlements, '{}'::jsonb)
  INTO v_plan_entitlements
  FROM public.plans
  WHERE id = coalesce(v_commercial_sub.plan_id, 'services_free');

  RETURN public.merge_plan_entitlements(v_entitlements, v_plan_entitlements);
END;
$function$;

CREATE OR REPLACE FUNCTION public.resolve_user_entitlements(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_result jsonb;
  v_sub record;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN public.resolve_user_entitlements_base(NULL);
  END IF;

  PERFORM public.expire_lapsed_subscription(p_user_id);
  v_result := public.resolve_user_entitlements_base(p_user_id);

  -- Aplicar overrides de suscripciones activas (enterprise tiene prioridad final)
  FOR v_sub IN
    SELECT overrides
    FROM public.subscriptions
    WHERE user_id = p_user_id
      AND status = 'active'
      AND (current_period_end IS NULL OR current_period_end > now())
      AND overrides IS NOT NULL
      AND overrides <> '{}'::jsonb
    ORDER BY
      CASE category WHEN 'personal' THEN 1 WHEN 'commercial' THEN 2 WHEN 'enterprise' THEN 3 ELSE 4 END,
      created_at ASC
  LOOP
    v_result := v_result || v_sub.overrides;
  END LOOP;

  RETURN v_result;
END;
$function$;

-- ============================================================================
-- 4. TRIGGERS DE CUOTA (CONTACTOS, GRUPOS, CATÁLOGO, INTEGRACIONES)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.enforce_contact_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_cap numeric;
  v_used bigint;
BEGIN
  IF NEW.kind IS DISTINCT FROM 'contact' OR NEW.owner_id IS NULL OR NEW.downgrade_paused_at IS NOT NULL THEN
    RETURN NEW;
  END IF;

  v_cap := public.entitlement_limit(NEW.owner_id, 'contacts');
  IF v_cap IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT count(*) INTO v_used
  FROM public.contacts
  WHERE owner_id = NEW.owner_id
    AND kind = 'contact'
    AND downgrade_paused_at IS NULL
    AND id IS DISTINCT FROM NEW.id;

  IF v_used >= v_cap THEN
    RAISE EXCEPTION 'Límite: contactos (%). Elige cuáles conservar o actualiza al plan %.', v_cap::int, public.quota_upgrade_plan(NEW.owner_id, 'contacts');
  END IF;
  RETURN NEW;
END;
$function$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_enforce_contact_quota'
      AND tgrelid = 'public.contacts'::regclass
  ) THEN
    CREATE TRIGGER trg_enforce_contact_quota
      BEFORE INSERT OR UPDATE OF kind, downgrade_paused_at
      ON public.contacts
      FOR EACH ROW
      EXECUTE FUNCTION public.enforce_contact_quota();
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.enforce_conversation_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  cap numeric;
  used bigint;
BEGIN
  IF NEW.kind IS DISTINCT FROM 'group' OR NEW.owner_id IS NULL OR NEW.downgrade_paused_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  cap := public.entitlement_limit(NEW.owner_id, 'groups');
  IF cap IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT count(*) INTO used
  FROM public.conversations
  WHERE owner_id = NEW.owner_id
    AND kind = 'group'
    AND downgrade_paused_at IS NULL
    AND id IS DISTINCT FROM NEW.id;
  IF used >= cap THEN
    RAISE EXCEPTION 'Límite: grupos (%). Elige cuáles conservar o actualiza al plan %.', cap::int, public.quota_upgrade_plan(NEW.owner_id, 'groups');
  END IF;
  RETURN NEW;
END;
$function$;

-- ============================================================================
-- 5. FLUJO REVERSIBLE DE RETENCIÓN POR DOWNGRADE (SELECCIÓN Y RESTAURACIÓN)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_user_overlimits_summary(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_ent jsonb;
  v_over jsonb := '[]'::jsonb;
  v_paused jsonb := '[]'::jsonb;
  v_cap numeric;
  v_used bigint;
  v_paused_cnt bigint;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN jsonb_build_object('overLimitResources', '[]'::jsonb, 'pausedResources', '[]'::jsonb);
  END IF;

  v_ent := public.resolve_user_entitlements(p_user_id);

  -- 1. Contactos
  v_cap := public.entitlement_number(v_ent, 'contacts');
  SELECT count(*) INTO v_used
  FROM public.contacts
  WHERE owner_id = p_user_id AND kind = 'contact' AND downgrade_paused_at IS NULL;
  SELECT count(*) INTO v_paused_cnt
  FROM public.contacts
  WHERE owner_id = p_user_id AND kind = 'contact' AND downgrade_paused_at IS NOT NULL;
  IF v_cap IS NOT NULL AND v_used > v_cap THEN
    v_over := v_over || jsonb_build_object(
      'resource', 'contacts',
      'label', 'Contactos',
      'used', v_used,
      'limit', v_cap::int,
      'excess', (v_used - v_cap::bigint),
      'pausedCount', v_paused_cnt
    );
  ELSIF v_paused_cnt > 0 AND (v_cap IS NULL OR v_used < v_cap) THEN
    v_paused := v_paused || jsonb_build_object(
      'resource', 'contacts',
      'label', 'Contactos',
      'pausedCount', v_paused_cnt,
      'restorableCount', CASE WHEN v_cap IS NULL THEN v_paused_cnt ELSE LEAST(v_paused_cnt, (v_cap::bigint - v_used)) END
    );
  END IF;

  -- 2. Productos / servicios del catálogo
  v_cap := public.entitlement_number(v_ent, 'catalogOffers');
  SELECT count(*) INTO v_used
  FROM public.offers o
  JOIN public.businesses b ON b.id = o.business_id
  WHERE b.owner_id = p_user_id AND o.archived_at IS NULL;
  SELECT count(*) INTO v_paused_cnt
  FROM public.offers o
  JOIN public.businesses b ON b.id = o.business_id
  WHERE b.owner_id = p_user_id AND o.downgrade_paused_at IS NOT NULL;
  IF v_cap IS NOT NULL AND v_used > v_cap THEN
    v_over := v_over || jsonb_build_object(
      'resource', 'catalogOffers',
      'label', 'Productos del catálogo',
      'used', v_used,
      'limit', v_cap::int,
      'excess', (v_used - v_cap::bigint),
      'pausedCount', v_paused_cnt
    );
  ELSIF v_paused_cnt > 0 AND (v_cap IS NULL OR v_used < v_cap) THEN
    v_paused := v_paused || jsonb_build_object(
      'resource', 'catalogOffers',
      'label', 'Productos del catálogo',
      'pausedCount', v_paused_cnt,
      'restorableCount', CASE WHEN v_cap IS NULL THEN v_paused_cnt ELSE LEAST(v_paused_cnt, (v_cap::bigint - v_used)) END
    );
  END IF;

  -- 3. Cuentas de correo conectadas
  v_cap := public.entitlement_number(v_ent, 'mailAccounts');
  SELECT count(*) INTO v_used
  FROM public.integrations
  WHERE user_id = p_user_id
    AND status IN ('active', 'connected')
    AND public.integration_counts_as_mail(capabilities, granted_scopes);
  SELECT count(*) INTO v_paused_cnt
  FROM public.integrations
  WHERE user_id = p_user_id
    AND status = 'paused_downgrade'
    AND downgrade_paused_at IS NOT NULL
    AND public.integration_counts_as_mail(capabilities, granted_scopes);
  IF v_cap IS NOT NULL AND v_used > v_cap THEN
    v_over := v_over || jsonb_build_object(
      'resource', 'mailAccounts',
      'label', 'Cuentas de correo',
      'used', v_used,
      'limit', v_cap::int,
      'excess', (v_used - v_cap::bigint),
      'pausedCount', v_paused_cnt
    );
  ELSIF v_paused_cnt > 0 AND (v_cap IS NULL OR v_used < v_cap) THEN
    v_paused := v_paused || jsonb_build_object(
      'resource', 'mailAccounts',
      'label', 'Cuentas de correo',
      'pausedCount', v_paused_cnt,
      'restorableCount', CASE WHEN v_cap IS NULL THEN v_paused_cnt ELSE LEAST(v_paused_cnt, (v_cap::bigint - v_used)) END
    );
  END IF;

  -- 4. Calendarios externos conectados
  v_cap := public.entitlement_number(v_ent, 'calendars');
  SELECT count(*) INTO v_used
  FROM public.integrations
  WHERE user_id = p_user_id
    AND status IN ('active', 'connected')
    AND public.integration_counts_as_calendar(capabilities, granted_scopes);
  SELECT count(*) INTO v_paused_cnt
  FROM public.integrations
  WHERE user_id = p_user_id
    AND status = 'paused_downgrade'
    AND downgrade_paused_at IS NOT NULL
    AND public.integration_counts_as_calendar(capabilities, granted_scopes);
  IF v_cap IS NOT NULL AND v_used > v_cap THEN
    v_over := v_over || jsonb_build_object(
      'resource', 'calendars',
      'label', 'Calendarios externos',
      'used', v_used,
      'limit', v_cap::int,
      'excess', (v_used - v_cap::bigint),
      'pausedCount', v_paused_cnt
    );
  ELSIF v_paused_cnt > 0 AND (v_cap IS NULL OR v_used < v_cap) THEN
    v_paused := v_paused || jsonb_build_object(
      'resource', 'calendars',
      'label', 'Calendarios externos',
      'pausedCount', v_paused_cnt,
      'restorableCount', CASE WHEN v_cap IS NULL THEN v_paused_cnt ELSE LEAST(v_paused_cnt, (v_cap::bigint - v_used)) END
    );
  END IF;

  -- 5. Grupos propios
  v_cap := public.entitlement_number(v_ent, 'groups');
  SELECT count(*) INTO v_used
  FROM public.conversations
  WHERE owner_id = p_user_id AND kind = 'group' AND downgrade_paused_at IS NULL;
  SELECT count(*) INTO v_paused_cnt
  FROM public.conversations
  WHERE owner_id = p_user_id AND kind = 'group' AND downgrade_paused_at IS NOT NULL;
  IF v_cap IS NOT NULL AND v_used > v_cap THEN
    v_over := v_over || jsonb_build_object(
      'resource', 'groups',
      'label', 'Grupos de chat',
      'used', v_used,
      'limit', v_cap::int,
      'excess', (v_used - v_cap::bigint),
      'pausedCount', v_paused_cnt
    );
  ELSIF v_paused_cnt > 0 AND (v_cap IS NULL OR v_used < v_cap) THEN
    v_paused := v_paused || jsonb_build_object(
      'resource', 'groups',
      'label', 'Grupos de chat',
      'pausedCount', v_paused_cnt,
      'restorableCount', CASE WHEN v_cap IS NULL THEN v_paused_cnt ELSE LEAST(v_paused_cnt, (v_cap::bigint - v_used)) END
    );
  END IF;

  RETURN jsonb_build_object(
    'overLimitResources', v_over,
    'pausedResources', v_paused
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_downgrade_overlimits()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_summary jsonb;
  v_over jsonb := '[]'::jsonb;
  v_entry jsonb;
  v_resource text;
  v_items jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autorizado.';
  END IF;

  PERFORM public.expire_lapsed_subscription(v_uid);
  v_summary := public.get_user_overlimits_summary(v_uid);

  FOR v_entry IN SELECT value FROM jsonb_array_elements(v_summary -> 'overLimitResources')
  LOOP
    v_resource := v_entry ->> 'resource';
    IF v_resource = 'contacts' THEN
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id,
        'title', coalesce(nullif(btrim(c.display_name), ''), nullif(btrim(trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, ''))), ''), coalesce(c.email, c.phone, 'Contacto')),
        'subtitle', coalesce(nullif(btrim(c.phone), ''), nullif(btrim(c.email), ''), ''),
        'createdAt', c.created_at
      ) ORDER BY c.created_at DESC), '[]'::jsonb)
      INTO v_items
      FROM public.contacts c
      LEFT JOIN public.profiles p ON p.id = c.linked_user_id
      WHERE c.owner_id = v_uid
        AND c.kind = 'contact'
        AND c.downgrade_paused_at IS NULL;
    ELSIF v_resource = 'catalogOffers' THEN
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', o.id,
        'title', o.title,
        'subtitle', coalesce(b.display_name, '') || CASE WHEN o.base_price_amount IS NOT NULL THEN ' · $' || o.base_price_amount::text ELSE '' END,
        'createdAt', o.created_at
      ) ORDER BY o.created_at DESC), '[]'::jsonb)
      INTO v_items
      FROM public.offers o
      JOIN public.businesses b ON b.id = o.business_id
      WHERE b.owner_id = v_uid
        AND o.archived_at IS NULL;
    ELSIF v_resource = 'mailAccounts' THEN
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', i.id,
        'title', coalesce(nullif(btrim(i.provider_email), ''), nullif(btrim(i.provider_display_name), ''), initcap(i.provider)),
        'subtitle', initcap(i.provider),
        'createdAt', coalesce(i.connected_at, i.created_at)
      ) ORDER BY coalesce(i.connected_at, i.created_at) DESC), '[]'::jsonb)
      INTO v_items
      FROM public.integrations i
      WHERE i.user_id = v_uid
        AND i.status IN ('active', 'connected')
        AND public.integration_counts_as_mail(i.capabilities, i.granted_scopes);
    ELSIF v_resource = 'calendars' THEN
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', i.id,
        'title', coalesce(nullif(btrim(i.provider_email), ''), nullif(btrim(i.provider_display_name), ''), initcap(i.provider)),
        'subtitle', initcap(i.provider),
        'createdAt', coalesce(i.connected_at, i.created_at)
      ) ORDER BY coalesce(i.connected_at, i.created_at) DESC), '[]'::jsonb)
      INTO v_items
      FROM public.integrations i
      WHERE i.user_id = v_uid
        AND i.status IN ('active', 'connected')
        AND public.integration_counts_as_calendar(i.capabilities, i.granted_scopes);
    ELSIF v_resource = 'groups' THEN
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', g.id,
        'title', coalesce(nullif(btrim(g.name), ''), 'Grupo sin nombre'),
        'subtitle', coalesce(nullif(btrim(g.description), ''), 'Grupo de chat'),
        'createdAt', g.created_at
      ) ORDER BY g.created_at DESC), '[]'::jsonb)
      INTO v_items
      FROM public.conversations g
      WHERE g.owner_id = v_uid
        AND g.kind = 'group'
        AND g.downgrade_paused_at IS NULL;
    ELSE
      v_items := '[]'::jsonb;
    END IF;

    v_over := v_over || (v_entry || jsonb_build_object('items', v_items));
  END LOOP;

  RETURN jsonb_build_object(
    'overLimitResources', v_over,
    'pausedResources', v_summary -> 'pausedResources'
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.resolve_downgrade_selection(
  p_resource text,
  p_keep_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_keep uuid[] := coalesce(p_keep_ids, ARRAY[]::uuid[]);
  v_cap numeric;
  v_keep_count int;
  v_paused_now int := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autorizado.';
  END IF;

  IF p_resource NOT IN ('contacts', 'catalogOffers', 'mailAccounts', 'calendars', 'groups') THEN
    RAISE EXCEPTION 'Recurso no válido para ajuste de plan.';
  END IF;

  PERFORM public.expire_lapsed_subscription(v_uid);
  v_cap := public.entitlement_limit(v_uid, p_resource);

  IF v_cap IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'pausedCount', 0, 'summary', public.get_user_overlimits_summary(v_uid));
  END IF;

  -- Contar IDs únicos elegidos
  SELECT count(DISTINCT x) INTO v_keep_count FROM unnest(v_keep) AS x;
  IF v_keep_count > v_cap::int THEN
    RAISE EXCEPTION 'Solo puedes conservar hasta % elementos según tu plan actual.', v_cap::int;
  END IF;

  IF p_resource = 'contacts' THEN
    UPDATE public.contacts
    SET downgrade_paused_at = now(),
        updated_at = now()
    WHERE owner_id = v_uid
      AND kind = 'contact'
      AND downgrade_paused_at IS NULL
      AND NOT (id = ANY(v_keep));
    GET DIAGNOSTICS v_paused_now = ROW_COUNT;

  ELSIF p_resource = 'catalogOffers' THEN
    UPDATE public.offers o
    SET archived_at = coalesce(o.archived_at, now()),
        downgrade_paused_at = now(),
        updated_at = now()
    FROM public.businesses b
    WHERE b.id = o.business_id
      AND b.owner_id = v_uid
      AND o.archived_at IS NULL
      AND NOT (o.id = ANY(v_keep));
    GET DIAGNOSTICS v_paused_now = ROW_COUNT;

  ELSIF p_resource = 'mailAccounts' THEN
    UPDATE public.integrations
    SET status = 'paused_downgrade',
        downgrade_paused_at = now(),
        updated_at = now()
    WHERE user_id = v_uid
      AND status IN ('active', 'connected')
      AND public.integration_counts_as_mail(capabilities, granted_scopes)
      AND NOT (id = ANY(v_keep));
    GET DIAGNOSTICS v_paused_now = ROW_COUNT;

  ELSIF p_resource = 'calendars' THEN
    UPDATE public.integrations
    SET status = 'paused_downgrade',
        downgrade_paused_at = now(),
        updated_at = now()
    WHERE user_id = v_uid
      AND status IN ('active', 'connected')
      AND public.integration_counts_as_calendar(capabilities, granted_scopes)
      AND NOT (id = ANY(v_keep));
    GET DIAGNOSTICS v_paused_now = ROW_COUNT;

  ELSIF p_resource = 'groups' THEN
    UPDATE public.conversations
    SET downgrade_paused_at = now(),
        updated_at = now()
    WHERE owner_id = v_uid
      AND kind = 'group'
      AND downgrade_paused_at IS NULL
      AND NOT (id = ANY(v_keep));
    GET DIAGNOSTICS v_paused_now = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'resource', p_resource,
    'keptCount', v_keep_count,
    'pausedCount', v_paused_now,
    'summary', public.get_user_overlimits_summary(v_uid)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.restore_downgrade_paused_items(p_resource text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_ent jsonb;
  v_cap numeric;
  v_used bigint;
  v_slots bigint;
  v_restored jsonb := '{}'::jsonb;
  v_cnt int;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autorizado.';
  END IF;

  PERFORM public.expire_lapsed_subscription(v_uid);
  v_ent := public.resolve_user_entitlements(v_uid);

  -- Contactos
  IF p_resource IS NULL OR p_resource = 'contacts' THEN
    v_cap := public.entitlement_number(v_ent, 'contacts');
    SELECT count(*) INTO v_used FROM public.contacts WHERE owner_id = v_uid AND kind = 'contact' AND downgrade_paused_at IS NULL;
    v_slots := CASE WHEN v_cap IS NULL THEN 1000000 ELSE GREATEST(v_cap::bigint - v_used, 0) END;
    IF v_slots > 0 THEN
      WITH to_restore AS (
        SELECT id FROM public.contacts
        WHERE owner_id = v_uid AND kind = 'contact' AND downgrade_paused_at IS NOT NULL
        ORDER BY downgrade_paused_at DESC, created_at DESC
        LIMIT v_slots
      )
      UPDATE public.contacts c
      SET downgrade_paused_at = NULL, updated_at = now()
      FROM to_restore r
      WHERE c.id = r.id;
      GET DIAGNOSTICS v_cnt = ROW_COUNT;
      v_restored := v_restored || jsonb_build_object('contacts', v_cnt);
    END IF;
  END IF;

  -- Catálogo
  IF p_resource IS NULL OR p_resource = 'catalogOffers' THEN
    v_cap := public.entitlement_number(v_ent, 'catalogOffers');
    SELECT count(*) INTO v_used
    FROM public.offers o JOIN public.businesses b ON b.id = o.business_id
    WHERE b.owner_id = v_uid AND o.archived_at IS NULL;
    v_slots := CASE WHEN v_cap IS NULL THEN 1000000 ELSE GREATEST(v_cap::bigint - v_used, 0) END;
    IF v_slots > 0 THEN
      WITH to_restore AS (
        SELECT o.id FROM public.offers o JOIN public.businesses b ON b.id = o.business_id
        WHERE b.owner_id = v_uid AND o.downgrade_paused_at IS NOT NULL
        ORDER BY o.downgrade_paused_at DESC, o.created_at DESC
        LIMIT v_slots
      )
      UPDATE public.offers o
      SET archived_at = NULL, downgrade_paused_at = NULL, updated_at = now()
      FROM to_restore r
      WHERE o.id = r.id;
      GET DIAGNOSTICS v_cnt = ROW_COUNT;
      v_restored := v_restored || jsonb_build_object('catalogOffers', v_cnt);
    END IF;
  END IF;

  -- Correos
  IF p_resource IS NULL OR p_resource = 'mailAccounts' THEN
    v_cap := public.entitlement_number(v_ent, 'mailAccounts');
    SELECT count(*) INTO v_used
    FROM public.integrations
    WHERE user_id = v_uid AND status IN ('active', 'connected')
      AND public.integration_counts_as_mail(capabilities, granted_scopes);
    v_slots := CASE WHEN v_cap IS NULL THEN 1000000 ELSE GREATEST(v_cap::bigint - v_used, 0) END;
    IF v_slots > 0 THEN
      WITH to_restore AS (
        SELECT id FROM public.integrations
        WHERE user_id = v_uid AND status = 'paused_downgrade' AND downgrade_paused_at IS NOT NULL
          AND public.integration_counts_as_mail(capabilities, granted_scopes)
        ORDER BY downgrade_paused_at DESC
        LIMIT v_slots
      )
      UPDATE public.integrations i
      SET status = 'connected', downgrade_paused_at = NULL, updated_at = now()
      FROM to_restore r
      WHERE i.id = r.id;
      GET DIAGNOSTICS v_cnt = ROW_COUNT;
      v_restored := v_restored || jsonb_build_object('mailAccounts', v_cnt);
    END IF;
  END IF;

  -- Calendarios
  IF p_resource IS NULL OR p_resource = 'calendars' THEN
    v_cap := public.entitlement_number(v_ent, 'calendars');
    SELECT count(*) INTO v_used
    FROM public.integrations
    WHERE user_id = v_uid AND status IN ('active', 'connected')
      AND public.integration_counts_as_calendar(capabilities, granted_scopes);
    v_slots := CASE WHEN v_cap IS NULL THEN 1000000 ELSE GREATEST(v_cap::bigint - v_used, 0) END;
    IF v_slots > 0 THEN
      WITH to_restore AS (
        SELECT id FROM public.integrations
        WHERE user_id = v_uid AND status = 'paused_downgrade' AND downgrade_paused_at IS NOT NULL
          AND public.integration_counts_as_calendar(capabilities, granted_scopes)
        ORDER BY downgrade_paused_at DESC
        LIMIT v_slots
      )
      UPDATE public.integrations i
      SET status = 'connected', downgrade_paused_at = NULL, updated_at = now()
      FROM to_restore r
      WHERE i.id = r.id;
      GET DIAGNOSTICS v_cnt = ROW_COUNT;
      v_restored := v_restored || jsonb_build_object('calendars', v_cnt);
    END IF;
  END IF;

  -- Grupos
  IF p_resource IS NULL OR p_resource = 'groups' THEN
    v_cap := public.entitlement_number(v_ent, 'groups');
    SELECT count(*) INTO v_used FROM public.conversations WHERE owner_id = v_uid AND kind = 'group' AND downgrade_paused_at IS NULL;
    v_slots := CASE WHEN v_cap IS NULL THEN 1000000 ELSE GREATEST(v_cap::bigint - v_used, 0) END;
    IF v_slots > 0 THEN
      WITH to_restore AS (
        SELECT id FROM public.conversations
        WHERE owner_id = v_uid AND kind = 'group' AND downgrade_paused_at IS NOT NULL
        ORDER BY downgrade_paused_at DESC, created_at DESC
        LIMIT v_slots
      )
      UPDATE public.conversations g
      SET downgrade_paused_at = NULL, updated_at = now()
      FROM to_restore r
      WHERE g.id = r.id;
      GET DIAGNOSTICS v_cnt = ROW_COUNT;
      v_restored := v_restored || jsonb_build_object('groups', v_cnt);
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'restored', v_restored,
    'summary', public.get_user_overlimits_summary(v_uid)
  );
END;
$function$;

-- ============================================================================
-- 6. ACTUALIZACIÓN DE CONSULTAS DE SUSCRIPCIÓN, FACTUS PAY Y CANCELACIÓN
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_my_subscription_for(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_primary_sub public.subscriptions;
  v_primary_plan public.plans;
  v_personal_sub public.subscriptions;
  v_personal_plan public.plans;
  v_commercial_sub public.subscriptions;
  v_commercial_plan public.plans;
  v_enterprise_sub public.subscriptions;
  v_enterprise_plan public.plans;
  v_entitlements jsonb;
  v_overlimits jsonb;
  v_file_bytes bigint;
  v_mail_bytes bigint;
  v_groups_used bigint;
  v_contacts_used bigint;
  v_mail_used bigint;
  v_calendar_used bigint;
  v_catalog_used bigint;
  v_active_subs jsonb := '[]'::jsonb;
BEGIN
  IF p_user_id IS NOT NULL
    AND auth.role() IS DISTINCT FROM 'service_role'
    AND auth.uid() IS DISTINCT FROM p_user_id
    AND NOT public.is_plan_admin() THEN
    RAISE EXCEPTION 'No autorizado.';
  END IF;

  IF p_user_id IS NULL THEN
    SELECT * INTO v_primary_plan FROM public.plans WHERE id = 'free';
    RETURN jsonb_build_object(
      'subscription', NULL,
      'plan', to_jsonb(v_primary_plan),
      'entitlements', public.resolve_user_entitlements(NULL),
      'usage', '{}'::jsonb,
      'subscriptions', '[]'::jsonb,
      'subscriptionsByCategory', jsonb_build_object('personal', NULL, 'commercial', NULL, 'enterprise', NULL),
      'overLimitResources', '[]'::jsonb,
      'pausedResources', '[]'::jsonb
    );
  END IF;

  PERFORM public.expire_lapsed_subscription(p_user_id);
  v_entitlements := public.resolve_user_entitlements(p_user_id);
  v_overlimits := public.get_user_overlimits_summary(p_user_id);

  -- Enterprise activo
  SELECT * INTO v_enterprise_sub
  FROM public.subscriptions
  WHERE user_id = p_user_id AND status = 'active' AND category = 'enterprise'
  ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    SELECT * INTO v_enterprise_plan FROM public.plans WHERE id = v_enterprise_sub.plan_id;
    v_active_subs := v_active_subs || jsonb_build_object('subscription', to_jsonb(v_enterprise_sub), 'plan', to_jsonb(v_enterprise_plan));
  END IF;

  -- Personal activo
  SELECT * INTO v_personal_sub
  FROM public.subscriptions
  WHERE user_id = p_user_id AND status = 'active' AND category = 'personal'
  ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    SELECT * INTO v_personal_plan FROM public.plans WHERE id = v_personal_sub.plan_id;
    v_active_subs := v_active_subs || jsonb_build_object('subscription', to_jsonb(v_personal_sub), 'plan', to_jsonb(v_personal_plan));
  ELSE
    SELECT * INTO v_personal_plan FROM public.plans WHERE id = 'free';
  END IF;

  -- Comercial activo
  SELECT * INTO v_commercial_sub
  FROM public.subscriptions
  WHERE user_id = p_user_id AND status = 'active' AND category = 'commercial'
  ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    SELECT * INTO v_commercial_plan FROM public.plans WHERE id = v_commercial_sub.plan_id;
    v_active_subs := v_active_subs || jsonb_build_object('subscription', to_jsonb(v_commercial_sub), 'plan', to_jsonb(v_commercial_plan));
  ELSE
    SELECT * INTO v_commercial_plan FROM public.plans WHERE id = 'services_free';
  END IF;

  -- Plan primario de compatibilidad: Enterprise > Services Pro > Buddy Plus > Buddy Free
  IF v_enterprise_sub.id IS NOT NULL THEN
    v_primary_sub := v_enterprise_sub;
    v_primary_plan := v_enterprise_plan;
  ELSIF v_commercial_sub.id IS NOT NULL AND v_commercial_plan.is_default_free = false THEN
    v_primary_sub := v_commercial_sub;
    v_primary_plan := v_commercial_plan;
  ELSIF v_personal_sub.id IS NOT NULL AND v_personal_plan.is_default_free = false THEN
    v_primary_sub := v_personal_sub;
    v_primary_plan := v_personal_plan;
  ELSE
    v_primary_sub := v_personal_sub;
    v_primary_plan := v_personal_plan;
  END IF;

  SELECT count(*) INTO v_groups_used FROM public.conversations WHERE owner_id = p_user_id AND kind = 'group' AND downgrade_paused_at IS NULL;
  SELECT count(*) INTO v_contacts_used FROM public.contacts WHERE owner_id = p_user_id AND kind = 'contact' AND downgrade_paused_at IS NULL;
  SELECT count(*) INTO v_mail_used FROM public.integrations WHERE user_id = p_user_id AND status IN ('active', 'connected') AND public.integration_counts_as_mail(capabilities, granted_scopes);
  SELECT count(*) INTO v_calendar_used FROM public.integrations WHERE user_id = p_user_id AND status IN ('active', 'connected') AND public.integration_counts_as_calendar(capabilities, granted_scopes);
  SELECT coalesce(sum(size_bytes), 0) INTO v_file_bytes FROM public.files WHERE owner_id = p_user_id AND kind = 'file' AND trashed_at IS NULL;
  SELECT coalesce(sum(public.mail_message_bytes(body, attachments)), 0) INTO v_mail_bytes FROM public.mail_messages WHERE user_id = p_user_id;
  SELECT count(*) INTO v_catalog_used FROM public.offers o JOIN public.businesses b ON b.id = o.business_id WHERE b.owner_id = p_user_id AND o.archived_at IS NULL;

  RETURN jsonb_build_object(
    'subscription', to_jsonb(v_primary_sub),
    'plan', to_jsonb(v_primary_plan),
    'entitlements', v_entitlements,
    'subscriptions', v_active_subs,
    'subscriptionsByCategory', jsonb_build_object(
      'personal', CASE WHEN v_personal_sub.id IS NOT NULL THEN jsonb_build_object('subscription', to_jsonb(v_personal_sub), 'plan', to_jsonb(v_personal_plan)) ELSE NULL END,
      'commercial', CASE WHEN v_commercial_sub.id IS NOT NULL THEN jsonb_build_object('subscription', to_jsonb(v_commercial_sub), 'plan', to_jsonb(v_commercial_plan)) ELSE NULL END,
      'enterprise', CASE WHEN v_enterprise_sub.id IS NOT NULL THEN jsonb_build_object('subscription', to_jsonb(v_enterprise_sub), 'plan', to_jsonb(v_enterprise_plan)) ELSE NULL END
    ),
    'overLimitResources', v_overlimits -> 'overLimitResources',
    'pausedResources', v_overlimits -> 'pausedResources',
    'usage', jsonb_build_object(
      'contacts', v_contacts_used,
      'groups', v_groups_used,
      'mailAccounts', v_mail_used,
      'calendars', v_calendar_used,
      'filesBytes', v_file_bytes,
      'mailBytes', v_mail_bytes,
      'catalogOffers', v_catalog_used,
      'callMinutes', public.meter_used(p_user_id, 'callMinutes'),
      'aiCredits', public.meter_used(p_user_id, 'aiCredits')
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.apply_factus_payment(
  p_reference text,
  p_status text,
  p_amount numeric,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  payment_row public.payments;
  plan_row public.plans;
  current_row public.subscriptions;
  period_end timestamptz;
  starts_at timestamptz := now();
  action_name text := 'activated';
  new_subscription_id uuid;
  normalized_status text := lower(coalesce(p_status, ''));
  approved boolean := normalized_status IN ('paid', 'approved');
  failed boolean := normalized_status IN ('failed', 'declined', 'voided', 'error', 'expired');
  merged_meta jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'No autorizado.';
  END IF;

  SELECT * INTO payment_row
  FROM public.payments
  WHERE provider_reference = p_reference
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existe un pago con esa referencia.';
  END IF;

  SELECT * INTO plan_row
  FROM public.plans
  WHERE id = payment_row.plan_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Plan no encontrado.';
  END IF;

  merged_meta := coalesce(payment_row.provider_metadata, '{}'::jsonb) || coalesce(p_metadata, '{}'::jsonb);

  IF payment_row.status = 'pagado' THEN
    IF p_metadata IS NOT NULL AND p_metadata <> '{}'::jsonb THEN
      UPDATE public.payments
      SET provider_metadata = merged_meta,
          updated_at = now()
      WHERE id = payment_row.id;
    END IF;
    RETURN jsonb_build_object(
      'ok', true,
      'duplicate', true,
      'approved', true,
      'subscription_id', payment_row.subscription_id
    );
  END IF;

  IF NOT approved THEN
    UPDATE public.payments
    SET status = CASE WHEN failed THEN 'fallido' ELSE status END,
        raw_status = coalesce(nullif(p_status, ''), raw_status),
        provider_metadata = merged_meta,
        updated_at = now()
    WHERE id = payment_row.id;
    RETURN jsonb_build_object(
      'ok', true,
      'approved', false,
      'status', normalized_status
    );
  END IF;

  IF p_amount IS NULL OR round(p_amount, 2) IS DISTINCT FROM round(payment_row.amount, 2) THEN
    RAISE EXCEPTION 'El monto pagado no coincide con el plan.';
  END IF;

  PERFORM public.expire_lapsed_subscription(payment_row.user_id);

  -- Buscar suscripción activa SOLO de la misma categoría (Personal y Comercial son independientes)
  SELECT * INTO current_row
  FROM public.subscriptions
  WHERE user_id = payment_row.user_id
    AND status = 'active'
    AND category = plan_row.category
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF current_row.id IS NOT NULL
    AND current_row.plan_id = payment_row.plan_id
    AND current_row.current_period_end IS NOT NULL
    AND current_row.current_period_end > now() THEN
    starts_at := current_row.current_period_end;
    action_name := 'renewed';
  END IF;

  period_end := starts_at + CASE
    WHEN payment_row.billing_period = 'yearly' THEN interval '1 year'
    ELSE interval '1 month'
  END;

  IF action_name = 'renewed' THEN
    UPDATE public.subscriptions
    SET current_period_end = period_end,
        billing_period = coalesce(payment_row.billing_period, billing_period),
        source = 'factus_pay',
        cancelled_at = NULL,
        updated_at = now()
    WHERE id = current_row.id
    RETURNING id INTO new_subscription_id;
  ELSE
    IF current_row.id IS NOT NULL THEN
      UPDATE public.subscriptions
      SET status = 'replaced', updated_at = now()
      WHERE id = current_row.id;
    END IF;
    INSERT INTO public.subscriptions (
      user_id, plan_id, category, status, billing_period, started_at, current_period_end, source
    ) VALUES (
      payment_row.user_id,
      payment_row.plan_id,
      plan_row.category,
      'active',
      coalesce(payment_row.billing_period, 'monthly'),
      now(),
      period_end,
      'factus_pay'
    )
    RETURNING id INTO new_subscription_id;
  END IF;

  UPDATE public.payments
  SET status = 'pagado',
      payment_method = 'bre-b',
      provider = 'factus_pay',
      raw_status = 'paid',
      provider_transaction_id = coalesce(
        nullif(p_metadata->>'breb_key', ''),
        provider_transaction_id,
        p_reference
      ),
      provider_metadata = merged_meta,
      subscription_id = new_subscription_id,
      transaction_type = CASE WHEN action_name = 'renewed' THEN 'renovacion' ELSE 'alta' END,
      updated_at = now()
  WHERE id = payment_row.id;

  INSERT INTO public.subscription_events (
    user_id, subscription_id, payment_id, plan_id, action, source,
    billing_period, starts_at, ends_at, reason
  ) VALUES (
    payment_row.user_id,
    new_subscription_id,
    payment_row.id,
    payment_row.plan_id,
    action_name,
    'factus_pay',
    payment_row.billing_period,
    CASE WHEN action_name = 'renewed' THEN current_row.current_period_end ELSE now() END,
    period_end,
    'Pago aprobado en Factus Pay (Bre-B).'
  );

  RETURN jsonb_build_object(
    'ok', true,
    'approved', true,
    'subscription_id', new_subscription_id,
    'ends_at', period_end
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_subscription_plan(p_plan_id text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.subscriptions;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autorizado.';
  END IF;

  PERFORM public.expire_lapsed_subscription(v_uid);

  SELECT s.* INTO v_row
  FROM public.subscriptions s
  JOIN public.plans p ON p.id = s.plan_id
  WHERE s.user_id = v_uid
    AND s.status = 'active'
    AND p.is_default_free = false
    AND (p_plan_id IS NULL OR s.plan_id = p_plan_id)
  ORDER BY s.created_at DESC
  LIMIT 1
  FOR UPDATE OF s;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No tienes un plan de pago vigente para cancelar.';
  END IF;

  UPDATE public.subscriptions
  SET cancelled_at = now(), updated_at = now()
  WHERE id = v_row.id;

  INSERT INTO public.subscription_events (
    user_id, subscription_id, actor_id, plan_id, action, source,
    billing_period, starts_at, ends_at, reason
  ) VALUES (
    v_uid, v_row.id, v_uid, v_row.plan_id, 'cancel_scheduled', 'user',
    v_row.billing_period, v_row.started_at, v_row.current_period_end,
    'El acceso sigue hasta el final del periodo. No hay renovación automática.'
  );

  RETURN public.get_my_subscription();
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_subscription()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  RETURN public.cancel_subscription_plan(NULL);
END;
$function$;

CREATE OR REPLACE FUNCTION public.reactivate_subscription_plan(p_plan_id text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.subscriptions;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autorizado.';
  END IF;

  SELECT s.* INTO v_row
  FROM public.subscriptions s
  JOIN public.plans p ON p.id = s.plan_id
  WHERE s.user_id = v_uid
    AND s.status = 'active'
    AND p.is_default_free = false
    AND s.current_period_end > now()
    AND s.cancelled_at IS NOT NULL
    AND (p_plan_id IS NULL OR s.plan_id = p_plan_id)
  ORDER BY s.created_at DESC
  LIMIT 1
  FOR UPDATE OF s;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No hay un periodo vigente para reactivar. Debes pagar de nuevo.';
  END IF;

  UPDATE public.subscriptions
  SET cancelled_at = NULL, updated_at = now()
  WHERE id = v_row.id;

  INSERT INTO public.subscription_events (
    user_id, subscription_id, actor_id, plan_id, action, source,
    billing_period, starts_at, ends_at, reason
  ) VALUES (
    v_uid, v_row.id, v_uid, v_row.plan_id, 'reactivated', 'user',
    v_row.billing_period, v_row.started_at, v_row.current_period_end,
    'Se quitó la marca de cancelación. El acceso sigue hasta la fecha de fin.'
  );

  RETURN public.get_my_subscription();
END;
$function$;

CREATE OR REPLACE FUNCTION public.reactivate_subscription()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  RETURN public.reactivate_subscription_plan(NULL);
END;
$function$;

CREATE OR REPLACE FUNCTION public.quota_upgrade_plan(p_user_id uuid, p_metric text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  current_entitlements jsonb;
  candidate record;
  current_number numeric;
  candidate_number numeric;
  current_flag text;
  candidate_flag text;
BEGIN
  current_entitlements := public.resolve_user_entitlements(p_user_id);
  current_number := public.entitlement_number(current_entitlements, p_metric);
  current_flag := current_entitlements ->> p_metric;

  FOR candidate IN
    SELECT name, entitlements
    FROM public.plans
    WHERE is_active
    ORDER BY sort_order ASC
  LOOP
    candidate_number := public.entitlement_number(candidate.entitlements, p_metric);
    candidate_flag := candidate.entitlements ->> p_metric;

    IF p_metric IN (
      'contacts', 'groups', 'groupMembers', 'callMinutes', 'mailAccounts', 'calendars',
      'filesGb', 'mailStorageGb', 'catalogOffers', 'aiCredits'
    ) THEN
      IF (candidate.entitlements ? p_metric)
        AND current_number IS NOT NULL
        AND (candidate_number IS NULL OR candidate_number > current_number) THEN
        RETURN candidate.name;
      END IF;
    ELSIF p_metric = 'automations' THEN
      IF coalesce(current_flag, 'none') IN ('none', '')
        AND coalesce(candidate_flag, 'none') NOT IN ('none', '') THEN
        RETURN candidate.name;
      END IF;
      IF current_flag = 'basic' AND candidate_flag IN ('advanced', 'custom') THEN
        RETURN candidate.name;
      END IF;
    ELSIF coalesce(current_flag, 'false') IN ('false', 'no', '')
      AND coalesce(candidate_flag, 'false') NOT IN ('false', 'no', '') THEN
      RETURN candidate.name;
    END IF;
  END LOOP;

  RETURN 'Business / Enterprise';
END;
$function$;

-- ============================================================================
-- 7. FUNCIONES DE ADMINISTRACIÓN Y SUPERADMIN (5 PLANES COMPLETOS)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.admin_list_plans()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.assert_admin();
  RETURN coalesce(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', pl.id,
          'nombre', pl.name,
          'category', pl.category,
          'billingMode', pl.billing_mode,
          'isDefaultFree', pl.is_default_free,
          'isActive', pl.is_active,
          'precioMensual', pl.monthly_price,
          'precioAnual', pl.yearly_price,
          'descripcion', coalesce(pl.description, ''),
          'caracteristicas', to_jsonb(pl.highlights),
          'usuariosActivos', (
            SELECT count(*)
            FROM public.subscriptions s
            WHERE s.plan_id = pl.id
              AND s.status = 'active'
              AND (s.current_period_end IS NULL OR s.current_period_end > now())
          ),
          'color', coalesce(pl.color, '#6025d2'),
          'purchasable', pl.purchasable,
          'entitlements', pl.entitlements,
          'limites', jsonb_build_object(
            'almacenamientoGB', pl.storage_gb,
            'dispositivos', pl.device_limit,
            'ofertasPerfil', pl.offer_limit
          ),
          'funciones', pl.features
        )
        ORDER BY pl.sort_order ASC
      )
      FROM public.plans pl
    ),
    '[]'::jsonb
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_save_plan(
  p_plan_id text,
  p_name text,
  p_description text,
  p_monthly_price numeric,
  p_yearly_price numeric,
  p_storage_gb integer,
  p_device_limit integer,
  p_offer_limit integer,
  p_features jsonb,
  p_highlights text[],
  p_entitlements jsonb DEFAULT NULL,
  p_purchasable boolean DEFAULT NULL,
  p_is_active boolean DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_plan public.plans;
  v_existing jsonb;
  v_old_personal boolean;
  v_old_business boolean;
  v_new_personal boolean;
  v_new_business boolean;
  v_old_calls boolean;
  v_new_calls boolean;
BEGIN
  PERFORM public.assert_plan_admin();

  IF p_monthly_price < 0 OR p_yearly_price < 0 THEN
    RAISE EXCEPTION 'El precio no puede ser negativo.';
  END IF;

  SELECT * INTO v_plan FROM public.plans WHERE id = p_plan_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Plan no encontrado.';
  END IF;

  v_existing := coalesce(v_plan.entitlements, '{}'::jsonb);

  IF p_entitlements IS NOT NULL THEN
    v_old_personal := coalesce((v_existing->>'chatAutoReplyPersonal')::boolean, false);
    v_old_business := coalesce((v_existing->>'chatAutoReplyBusiness')::boolean, false);
    v_new_personal := coalesce((p_entitlements->>'chatAutoReplyPersonal')::boolean, v_old_personal);
    v_new_business := coalesce((p_entitlements->>'chatAutoReplyBusiness')::boolean, v_old_business);
    v_old_calls := coalesce((v_existing->>'canStartCalls')::boolean, true);
    v_new_calls := coalesce((p_entitlements->>'canStartCalls')::boolean, v_old_calls);

    IF v_new_personal IS DISTINCT FROM v_old_personal
      OR v_new_business IS DISTINCT FROM v_old_business
      OR v_new_calls IS DISTINCT FROM v_old_calls THEN
      PERFORM public.assert_superadmin();
    END IF;
  END IF;

  IF (p_purchasable IS NOT NULL AND p_purchasable IS DISTINCT FROM v_plan.purchasable)
    OR (p_is_active IS NOT NULL AND p_is_active IS DISTINCT FROM v_plan.is_active) THEN
    PERFORM public.assert_superadmin();
  END IF;

  UPDATE public.plans
  SET name = p_name,
      description = p_description,
      monthly_price = p_monthly_price,
      yearly_price = p_yearly_price,
      storage_gb = p_storage_gb,
      device_limit = p_device_limit,
      offer_limit = p_offer_limit,
      features = coalesce(p_features, features),
      highlights = coalesce(p_highlights, highlights),
      entitlements = coalesce(p_entitlements, entitlements),
      purchasable = coalesce(p_purchasable, purchasable),
      is_active = coalesce(p_is_active, is_active),
      updated_at = now()
  WHERE id = p_plan_id;

  RETURN (
    SELECT value
    FROM jsonb_array_elements(public.admin_list_plans()) AS value
    WHERE value->>'id' = p_plan_id
    LIMIT 1
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_update_plan(
  p_plan_id text,
  p_name text,
  p_description text,
  p_monthly_price numeric,
  p_yearly_price numeric,
  p_storage_gb integer,
  p_device_limit integer,
  p_offer_limit integer,
  p_features jsonb,
  p_highlights text[],
  p_entitlements jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  RETURN public.admin_save_plan(
    p_plan_id,
    p_name,
    p_description,
    p_monthly_price,
    p_yearly_price,
    p_storage_gb,
    p_device_limit,
    p_offer_limit,
    p_features,
    p_highlights,
    p_entitlements,
    NULL,
    NULL
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_subscription(
  p_user_id uuid,
  p_plan_id text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_reason text,
  p_overrides jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  plan_row public.plans;
  current_row public.subscriptions;
  new_id uuid;
  starts_at timestamptz := coalesce(p_starts_at, now());
  reason text := nullif(btrim(coalesce(p_reason, '')), '');
BEGIN
  PERFORM public.assert_plan_admin();

  IF reason IS NULL THEN
    RAISE EXCEPTION 'Escribe el motivo de este cambio.';
  END IF;

  SELECT * INTO plan_row FROM public.plans WHERE id = p_plan_id AND is_active;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Plan no encontrado.';
  END IF;

  IF plan_row.is_default_free = false AND (p_ends_at IS NULL OR p_ends_at <= starts_at) THEN
    RAISE EXCEPTION 'Indica una fecha de fin posterior al inicio.';
  END IF;

  -- Revocar solo la suscripción activa de la MISMA categoría (o enterprise si se está cortando a free)
  SELECT * INTO current_row
  FROM public.subscriptions
  WHERE user_id = p_user_id
    AND status = 'active'
    AND category = plan_row.category
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF current_row.id IS NOT NULL THEN
    UPDATE public.subscriptions
    SET status = 'revoked', updated_at = now(), cancelled_at = now()
    WHERE id = current_row.id;
  END IF;

  -- Si se asigna Enterprise, reemplazar también cualquier enterprise previa ya cubierta arriba
  -- Si se asigna un plan Free y el usuario tenía Enterprise, revocar Enterprise solo si se pidió 'free' explícitamente?
  -- No: el admin puede asignar/cortar cada categoría de forma limpia. Si asigna 'free' cuando tenía 'enterprise', también revocamos enterprise para poder volver a Free.
  IF plan_row.id = 'free' THEN
    UPDATE public.subscriptions
    SET status = 'revoked', updated_at = now(), cancelled_at = now()
    WHERE user_id = p_user_id AND status = 'active' AND category = 'enterprise';
  END IF;

  INSERT INTO public.subscriptions (
    user_id, plan_id, category, status, billing_period, started_at, current_period_end,
    source, overrides, reason, granted_by
  ) VALUES (
    p_user_id,
    plan_row.id,
    plan_row.category,
    'active',
    'monthly',
    starts_at,
    CASE WHEN plan_row.is_default_free THEN NULL ELSE p_ends_at END,
    'admin',
    coalesce(p_overrides, '{}'::jsonb),
    reason,
    auth.uid()
  )
  RETURNING id INTO new_id;

  INSERT INTO public.subscription_events (
    user_id, subscription_id, actor_id, plan_id, action, source, starts_at, ends_at, reason
  ) VALUES (
    p_user_id,
    new_id,
    auth.uid(),
    plan_row.id,
    CASE WHEN plan_row.is_default_free THEN 'revoked' ELSE 'manual_grant' END,
    'admin',
    starts_at,
    CASE WHEN plan_row.is_default_free THEN NULL ELSE p_ends_at END,
    reason
  );

  RETURN public.get_my_subscription_for(p_user_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_user_json(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  result jsonb;
BEGIN
  PERFORM public.assert_admin();
  SELECT jsonb_build_object(
    'id', p.id,
    'nombreCompleto', trim(p.first_name || ' ' || p.last_name),
    'email', coalesce(p.email, ''),
    'telefono', nullif(trim(coalesce(p.phone_dial_code, '') || ' ' || coalesce(p.phone_number, '')), ''),
    'iniciales', upper(left(coalesce(p.first_name, '?'), 1) || left(coalesce(p.last_name, ''), 1)),
    'estado', CASE p.account_status
      WHEN 'active' THEN 'activo'
      WHEN 'activo' THEN 'activo'
      WHEN 'inactive' THEN 'inactivo'
      WHEN 'inactivo' THEN 'inactivo'
      WHEN 'suspended' THEN 'suspendido'
      WHEN 'suspendido' THEN 'suspendido'
      WHEN 'blocked' THEN 'bloqueado'
      WHEN 'bloqueado' THEN 'bloqueado'
      WHEN 'pending' THEN 'pendiente'
      WHEN 'pendiente' THEN 'pendiente'
      ELSE coalesce(p.account_status, 'activo')
    END,
    'planId', coalesce(
      (
        SELECT s.plan_id
        FROM public.subscriptions s
        WHERE s.user_id = p.id
          AND s.status = 'active'
          AND (s.current_period_end IS NULL OR s.current_period_end > now())
        ORDER BY CASE s.plan_id
          WHEN 'enterprise' THEN 1
          WHEN 'pro' THEN 2
          WHEN 'plus' THEN 3
          WHEN 'free' THEN 4
          WHEN 'services_free' THEN 5
          ELSE 9
        END, s.started_at DESC
        LIMIT 1
      ),
      'free'
    ),
    'activePlanIds', coalesce(
      (
        SELECT jsonb_agg(DISTINCT s.plan_id)
        FROM public.subscriptions s
        WHERE s.user_id = p.id
          AND s.status = 'active'
          AND (s.current_period_end IS NULL OR s.current_period_end > now())
      ),
      '["free", "services_free"]'::jsonb
    ),
    'visibilidadRed', CASE p.network_visibility
      WHEN 'public' THEN 'publico'
      WHEN 'publico' THEN 'publico'
      WHEN 'private' THEN 'privado'
      WHEN 'privado' THEN 'privado'
      WHEN 'team' THEN 'solo_equipo'
      WHEN 'solo_equipo' THEN 'solo_equipo'
      ELSE coalesce(p.network_visibility, 'publico')
    END,
    'fechaRegistro', p.created_at,
    'ultimoAcceso', coalesce((SELECT max(d.last_seen_at) FROM public.devices d WHERE d.user_id = p.id), p.created_at),
    'departamento', p.location,
    'cargo', p.occupation,
    'onboarding', jsonb_build_object('completado', true, 'pasoActual', 1, 'totalPasos', 1, 'fechaInicio', p.created_at),
    'metricasUso', jsonb_build_object(
      'mensajesEnviados', (SELECT count(*) FROM public.messages m WHERE m.sender_id = p.id),
      'llamadasRealizadas', (SELECT count(*) FROM public.calls c WHERE c.started_by = p.id),
      'almacenamientoUsadoGB', round(p.storage_used_bytes / 1073741824.0, 2),
      'ultimaConexion', coalesce((SELECT max(d.last_seen_at) FROM public.devices d WHERE d.user_id = p.id), p.created_at)
    ),
    'integraciones', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id', i.id,
      'nombre', CASE lower(i.provider) WHEN 'google' THEN 'Google' WHEN 'microsoft' THEN 'Microsoft' ELSE initcap(i.provider) END,
      'correo', i.provider_email,
      'conectado', lower(i.status) IN ('connected', 'active'),
      'fechaConexion', i.connected_at
    ) ORDER BY i.provider) FROM public.integrations i WHERE i.user_id = p.id), '[]'::jsonb),
    'reportesCount', (SELECT count(*) FROM public.moderation r WHERE r.kind = 'report' AND r.user_id = p.id),
    'verificacionRed', CASE p.verification_status
      WHEN 'verified' THEN 'verificado'
      WHEN 'verificado' THEN 'verificado'
      WHEN 'pending' THEN 'en_revision'
      WHEN 'pendiente' THEN 'en_revision'
      WHEN 'en_revision' THEN 'en_revision'
      WHEN 'rejected' THEN 'rechazado'
      WHEN 'rechazado' THEN 'rechazado'
      WHEN 'unverified' THEN 'no_solicitado'
      WHEN 'no_solicitado' THEN 'no_solicitado'
      ELSE coalesce(p.verification_status, 'no_solicitado')
    END,
    'actividadComercial', coalesce((SELECT jsonb_build_object('tipo', CASE b.offer_type WHEN 'products' THEN 'productos' WHEN 'services' THEN 'servicios' WHEN 'mixed' THEN 'ambos' ELSE 'ninguno' END, 'rubro', c.name, 'descripcion', b.description, 'cantidadPublicaciones', (SELECT count(*) FROM public.offers o WHERE o.business_id = b.id AND o.archived_at IS NULL), 'estadoPerfil', CASE WHEN b.archived_at IS NOT NULL THEN 'archivado' WHEN b.is_available THEN 'activo' ELSE 'inactivo' END) FROM public.businesses b LEFT JOIN public.categories c ON c.id = b.category_id WHERE b.owner_id = p.id ORDER BY b.created_at LIMIT 1), jsonb_build_object('tipo', 'ninguno'))
  )
  INTO result
  FROM public.profiles p
  WHERE p.id = p_user_id;
  RETURN result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_user_detail(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_base jsonb;
  v_effective jsonb;
  v_overrides jsonb := '{}'::jsonb;
  v_sub record;
  v_plan_personal boolean;
  v_plan_business boolean;
  v_override_personal text := 'inherit';
  v_override_business text := 'inherit';
BEGIN
  PERFORM public.assert_admin();
  PERFORM public.expire_lapsed_subscription(p_user_id);

  v_base := public.resolve_user_entitlements_base(p_user_id);
  v_effective := public.resolve_user_entitlements(p_user_id);

  FOR v_sub IN
    SELECT overrides FROM public.subscriptions
    WHERE user_id = p_user_id
      AND status = 'active'
      AND (current_period_end IS NULL OR current_period_end > now())
      AND overrides IS NOT NULL AND overrides <> '{}'::jsonb
    ORDER BY CASE category WHEN 'personal' THEN 1 WHEN 'commercial' THEN 2 WHEN 'enterprise' THEN 3 ELSE 4 END, created_at ASC
  LOOP
    v_overrides := v_overrides || v_sub.overrides;
  END LOOP;

  v_plan_personal := coalesce((v_base->>'chatAutoReplyPersonal')::boolean, false);
  v_plan_business := coalesce((v_base->>'chatAutoReplyBusiness')::boolean, false);

  IF v_overrides ? 'chatAutoReplyPersonal' THEN
    v_override_personal := CASE WHEN coalesce((v_overrides->>'chatAutoReplyPersonal')::boolean, false) THEN 'allow' ELSE 'block' END;
  END IF;
  IF v_overrides ? 'chatAutoReplyBusiness' THEN
    v_override_business := CASE WHEN coalesce((v_overrides->>'chatAutoReplyBusiness')::boolean, false) THEN 'allow' ELSE 'block' END;
  END IF;

  RETURN public.admin_user_json(p_user_id) || jsonb_build_object(
    'isSuperadmin', public.is_superadmin(),
    'chatAutoReply', jsonb_build_object(
      'effectivePersonal', coalesce((v_effective->>'chatAutoReplyPersonal')::boolean, false),
      'effectiveBusiness', coalesce((v_effective->>'chatAutoReplyBusiness')::boolean, false),
      'planPersonal', v_plan_personal,
      'planBusiness', v_plan_business,
      'overridePersonal', v_override_personal,
      'overrideBusiness', v_override_business
    ),
    'transacciones', coalesce((SELECT jsonb_agg(jsonb_build_object('id', pay.id, 'usuarioId', pay.user_id, 'usuarioNombre', trim(p.first_name || ' ' || p.last_name), 'planId', coalesce(pay.plan_id, 'free'), 'tipo', pay.transaction_type, 'estado', pay.status, 'monto', pay.amount, 'fecha', pay.created_at, 'metodoPago', coalesce(pay.payment_method, ''))) FROM public.payments pay JOIN public.profiles p ON p.id = pay.user_id WHERE pay.user_id = p_user_id), '[]'::jsonb),
    'reportes', coalesce((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'usuarioReportadoId', m.user_id, 'reportadoPor', coalesce((SELECT trim(first_name || ' ' || last_name) FROM public.profiles WHERE id = m.reporter_id), 'Usuario'), 'motivo', coalesce(m.reason, 'otro'), 'detalle', coalesce(m.detail, ''), 'contenidoReportado', coalesce(m.reported_content, ''), 'fecha', m.created_at, 'estado', coalesce(m.status, 'pendiente'))) FROM public.moderation m WHERE m.kind = 'report' AND m.user_id = p_user_id), '[]'::jsonb),
    'sanciones', coalesce((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'usuarioId', m.user_id, 'tipo', coalesce(m.sanction_type, 'advertencia'), 'motivo', coalesce(m.reason, ''), 'fecha', m.created_at, 'adminResponsable', coalesce((SELECT trim(first_name || ' ' || last_name) FROM public.profiles WHERE id = m.admin_id), 'Administrador'))) FROM public.moderation m WHERE m.kind = 'sanction' AND m.user_id = p_user_id), '[]'::jsonb)
  );
END;
$function$;

-- Permisos explícitos de ejecución para RPCs nuevos (solo authenticated / service_role)
REVOKE ALL ON FUNCTION public.get_downgrade_overlimits() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_downgrade_overlimits() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.resolve_downgrade_selection(text, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_downgrade_selection(text, uuid[]) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.restore_downgrade_paused_items(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.restore_downgrade_paused_items(text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.cancel_subscription_plan(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_subscription_plan(text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.reactivate_subscription_plan(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reactivate_subscription_plan(text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_save_plan(text, text, text, numeric, numeric, integer, integer, integer, jsonb, text[], jsonb, boolean, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_save_plan(text, text, text, numeric, numeric, integer, integer, integer, jsonb, text[], jsonb, boolean, boolean) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_user_overlimits_summary(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_user_overlimits_summary(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.resolve_user_entitlements_base(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_user_entitlements_base(uuid) TO service_role;
