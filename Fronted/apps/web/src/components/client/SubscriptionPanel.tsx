'use client';

import { confirmAction } from '@/components/AppDialogs';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/lib/auth/AuthProvider';
import { contactInitials } from '@/lib/client/contacts';
import { getWebAuth } from '@/lib/client/liveData';
import {
  cancelSubscriptionPlan,
  getCurrentWebProfile,
  getCurrentWebStorageSummary,
  getDowngradeOverlimits,
  getMySubscription,
  getOwnedCommercialProfiles,
  getSupportConfig,
  listMyPayments,
  listPublicPlans,
  reactivateSubscriptionPlan,
  restoreDowngradePausedItems,
  startBillingCheckout,
  submitProfileVerification,
  type ActiveCategorySubscription,
  type BillingCheckout,
  type DowngradeOverLimitDetail,
  type MyPaymentRecord,
  type MySubscriptionPayload,
  type PlanCategory,
  type PublicPlan,
} from '@beeapp/api-client';
import FactusPayModal from './FactusPayModal';
import { DowngradeRetentionModal } from './DowngradeRetentionModal';
import type {
  CommercialOwnedProfile,
  CurrentUserProfile,
  ProfileVerificationStatus,
} from '@beeapp/shared-types';
import {
  AlertTriangle,
  BadgeCheck,
  Briefcase,
  Building2,
  Check,
  Clock,
  Database,
  Loader2,
  MessageCircle,
  Receipt,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  User,
} from 'lucide-react';

const VERIFY_BENEFITS = [
  { icon: ShieldCheck, title: 'Identidad confirmada', desc: 'La insignia azul aparece junto a tu nombre en chats, contactos y estados.' },
  { icon: Store, title: 'Más confianza al vender', desc: 'Los clientes ven que tu negocio fue revisado por el equipo de Buddy.' },
  { icon: Search, title: 'Mejor posición en la red', desc: 'Las cuentas verificadas se destacan en los resultados de búsqueda.' },
  { icon: MessageCircle, title: 'Menos suplantación', desc: 'La insignia distingue tu cuenta real de cualquier intento de imitación.' },
];

type RequirementItem = { text: string; done: boolean };
type CategoryTab = 'all' | PlanCategory;

const CATEGORY_TABS: Array<{ key: CategoryTab; label: string }> = [
  { key: 'all', label: 'Todos los planes' },
  { key: 'personal', label: 'Personales' },
  { key: 'commercial', label: 'Comerciales' },
  { key: 'enterprise', label: 'Empresarial' },
];

const PLAN_NAME_MAP: Record<string, string> = {
  free: 'Buddy Free',
  plus: 'Buddy Plus',
  services_free: 'Services Free',
  pro: 'Services Pro',
  enterprise: 'Business / Enterprise',
};

function cop(value: number): string {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(value);
}

function formatDate(value: unknown): string {
  if (!value) return '';
  const date = new Date(String(value));
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' });
}

function limitText(value: unknown, suffix = ''): string {
  if (value === null || value === undefined || value === '') return 'Ilimitado';
  const num = Number(value);
  if (!Number.isFinite(num)) return 'Ilimitado';
  return suffix ? `${num} ${suffix}` : String(num);
}

function planHighlights(plan: PublicPlan | null): string[] {
  if (!plan) return [];
  if (Array.isArray(plan.highlights) && plan.highlights.length > 0) {
    return plan.highlights;
  }
  const features = plan.features;
  if (Array.isArray(features)) {
    return features.map(String);
  }
  if (features && typeof features === 'object') {
    return Object.values(features as Record<string, unknown>).map(String);
  }
  return plan.description ? [plan.description] : [];
}

function categoryLabel(category?: PlanCategory): string {
  if (category === 'commercial') return 'Comercial';
  if (category === 'enterprise') return 'Empresarial';
  return 'Personal';
}

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function hasCompanyData(businesses: CommercialOwnedProfile[]): boolean {
  return businesses.some((business) => (
    Boolean(business.display_name?.trim())
    && Boolean(business.custom_activity_text?.trim() || business.description?.trim())
  ));
}

function buildRequirements(
  profile: CurrentUserProfile | null,
  businesses: CommercialOwnedProfile[] = [],
): RequirementItem[] {
  if (!profile) return [];
  const hasProfile = Boolean(
    profile.first_name?.trim()
    && profile.last_name?.trim()
    && profile.occupation?.trim()
    && profile.avatar_file_id,
  );
  const phoneVerified = Boolean(profile.phone_number?.trim());
  const createdAt = Date.parse(profile.created_at || '');
  const hasAge = Number.isFinite(createdAt) && Date.now() - createdAt >= THIRTY_DAYS_MS;
  const verificationRequest = profile.settings?.verification_request ?? null;
  const pendingFromApi = verificationRequest?.pending_requirements ?? [];

  const base: RequirementItem[] = [
    { text: 'Perfil completo: nombre, ocupación y foto de perfil', done: hasProfile },
    { text: 'Número de celular verificado por SMS', done: phoneVerified },
    { text: 'Datos de empresa registrados (nombre y actividad)', done: hasCompanyData(businesses) || Boolean(profile.occupation?.trim()) },
    { text: 'Al menos 30 días de actividad en Buddy', done: hasAge },
  ];

  const dynamic = pendingFromApi.map((text) => ({ text, done: false }));
  return [...base, ...dynamic];
}

export function SubscriptionPanel() {
  const { profile } = useAuth();
  const accountName = [profile?.firstName, profile?.lastName].filter(Boolean).join(' ') || 'Tu cuenta';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [subscriptionPayload, setSubscriptionPayload] = useState<MySubscriptionPayload | null>(null);
  const [allPlans, setAllPlans] = useState<PublicPlan[]>([]);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [categoryTab, setCategoryTab] = useState<CategoryTab>('all');
  const [storageLabel, setStorageLabel] = useState('');
  const [storagePercent, setStoragePercent] = useState(0);
  const [requirements, setRequirements] = useState<RequirementItem[]>([]);
  const [verificationStatus, setVerificationStatus] = useState<ProfileVerificationStatus>('no_solicitado');
  const [verifyError, setVerifyError] = useState('');
  const [verifySubmitting, setVerifySubmitting] = useState(false);
  const [planBusy, setPlanBusy] = useState(false);
  const [busyPlanId, setBusyPlanId] = useState<string | null>(null);
  const [activeCheckout, setActiveCheckout] = useState<BillingCheckout | null>(null);
  const [payments, setPayments] = useState<MyPaymentRecord[]>([]);
  const [overLimitDetails, setOverLimitDetails] = useState<DowngradeOverLimitDetail[]>([]);
  const [retentionModalOpen, setRetentionModalOpen] = useState(false);

  const loadData = useCallback(async (options?: { silent?: boolean }) => {
    if (!options?.silent) {
      setLoading(true);
    }
    setError('');
    try {
      const auth = await getWebAuth().catch(() => null);
      const [subPayload, plans, storageResponse, profileResponse, myPayments, ownedBusinesses] = await Promise.all([
        getMySubscription(),
        listPublicPlans(),
        getCurrentWebStorageSummary().catch(() => null),
        getCurrentWebProfile().catch(() => null),
        listMyPayments(10).catch(() => []),
        auth ? getOwnedCommercialProfiles(auth).catch(() => ({ profiles: [] })) : Promise.resolve({ profiles: [] }),
      ]);

      setSubscriptionPayload(subPayload);
      setAllPlans(plans);
      setPayments(myPayments);

      const storage = storageResponse?.storage;
      if (storage) {
        const usedBytes = Number(storage.used_bytes ?? 0);
        const quotaBytes = Number(storage.quota_bytes ?? 0);
        const pct = storage.usage_percentage ?? (quotaBytes ? Math.round((usedBytes / quotaBytes) * 100) : 0);
        setStoragePercent(Math.min(100, Math.max(0, pct)));
        const usedGb = usedBytes / (1024 ** 3);
        const quotaGb = quotaBytes / (1024 ** 3);
        setStorageLabel(
          quotaBytes
            ? `${usedGb.toFixed(1)} GB de ${quotaGb.toFixed(1)} GB (${Math.round(pct)}%)`
            : `${usedGb.toFixed(1)} GB en uso`,
        );
      } else {
        setStoragePercent(0);
        setStorageLabel('Almacenamiento no disponible');
      }

      setRequirements(buildRequirements(profileResponse?.profile ?? null, ownedBusinesses.profiles ?? []));
      const vStatus: ProfileVerificationStatus = profileResponse?.profile?.verification_status
        ?? profileResponse?.profile?.settings?.verification_request?.status
        ?? 'no_solicitado';
      setVerificationStatus(vStatus);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'No fue posible cargar tu suscripción.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const byCat = subscriptionPayload?.subscriptionsByCategory;
  const enterpriseSub = byCat?.enterprise ?? null;
  const personalSub = byCat?.personal ?? null;
  const commercialSub = byCat?.commercial ?? null;
  const entitlements = (subscriptionPayload?.entitlements ?? {}) as Record<string, unknown>;
  const usage = subscriptionPayload?.usage ?? {};
  const overLimitSummaries = subscriptionPayload?.overLimitResources ?? [];
  const pausedResources = subscriptionPayload?.pausedResources ?? [];

  const activePlanIds = useMemo(() => {
    const ids = new Set<string>();
    if (enterpriseSub?.plan?.id) ids.add(enterpriseSub.plan.id);
    if (personalSub?.plan?.id) ids.add(personalSub.plan.id);
    if (commercialSub?.plan?.id) ids.add(commercialSub.plan.id);
    if (ids.size === 0 && subscriptionPayload?.plan?.id) ids.add(subscriptionPayload.plan.id);
    return ids;
  }, [enterpriseSub, personalSub, commercialSub, subscriptionPayload?.plan?.id]);

  const combinedMonthlyCop = useMemo(() => {
    if (enterpriseSub?.plan) return null;
    return Number(personalSub?.plan?.monthly_price ?? 0) + Number(commercialSub?.plan?.monthly_price ?? 0);
  }, [enterpriseSub, personalSub, commercialSub]);

  const visiblePlans = useMemo(() => {
    if (categoryTab === 'all') return allPlans;
    return allPlans.filter((plan) => (plan.category || 'personal') === categoryTab);
  }, [allPlans, categoryTab]);

  const handlePaymentConfirmed = useCallback(async () => {
    setActiveCheckout((prev) => (prev ? { ...prev, status: 'paid' } : prev));
    await loadData({ silent: true });
  }, [loadData]);

  const handleOpenRetention = async () => {
    setPlanBusy(true);
    setError('');
    try {
      const data = await getDowngradeOverlimits();
      if (data.overLimitResources.length === 0) {
        await loadData({ silent: true });
        setNotice('Tus elementos ya cumplen los límites del plan actual.');
        return;
      }
      setOverLimitDetails(data.overLimitResources);
      setRetentionModalOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No fue posible cargar los elementos excedidos.');
    } finally {
      setPlanBusy(false);
    }
  };

  const handleRestorePaused = async () => {
    setPlanBusy(true);
    setError('');
    setNotice('');
    try {
      await restoreDowngradePausedItems(null);
      await loadData({ silent: true });
      setNotice('Tus elementos pausados fueron restaurados según tu cupo actual.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron restaurar los elementos.');
    } finally {
      setPlanBusy(false);
    }
  };

  const handleUpgrade = async (planId: string) => {
    setPlanBusy(true);
    setBusyPlanId(planId);
    setError('');
    try {
      const checkout = await startBillingCheckout({
        planId,
        billingPeriod: billingCycle,
      });
      setActiveCheckout(checkout);
      if (checkout.status === 'paid') {
        await loadData({ silent: true });
      }
    } catch (upgradeError) {
      setError(upgradeError instanceof Error ? upgradeError.message : 'No se pudo generar el cobro con Factus Pay.');
    } finally {
      setPlanBusy(false);
      setBusyPlanId(null);
    }
  };

  const handleRenewCheckout = async (currentCheckout: BillingCheckout) => {
    const renewed = await startBillingCheckout({
      planId: currentCheckout.planId,
      billingPeriod: currentCheckout.billingPeriod,
      renewReference: currentCheckout.reference,
    });
    const isStillExpired = renewed.expiresAt ? new Date(renewed.expiresAt).getTime() <= Date.now() : false;
    if (isStillExpired && renewed.status !== 'paid') {
      const fresh = await startBillingCheckout({
        planId: currentCheckout.planId,
        billingPeriod: currentCheckout.billingPeriod,
        forceNew: true,
      });
      setActiveCheckout(fresh);
      return;
    }
    setActiveCheckout(renewed);
    if (renewed.status === 'paid') {
      await loadData({ silent: true });
    }
  };

  const handleCancelPlan = async (entry: ActiveCategorySubscription) => {
    const plan = entry.plan;
    if (!plan) return;
    const endLabel = formatDate(entry.subscription?.current_period_end);
    const confirmed = await confirmAction(
      `¿Deseas desactivar la renovación de ${plan.name}? Mantendrás tus beneficios${endLabel ? ` hasta el ${endLabel}` : ' hasta el final del periodo'} y luego pasarás al plan gratuito de esa categoría.`,
    );
    if (!confirmed) return;
    setPlanBusy(true);
    setError('');
    try {
      await cancelSubscriptionPlan(plan.id);
      await loadData({ silent: true });
    } catch (cancelError) {
      setError(cancelError instanceof Error ? cancelError.message : 'No fue posible cancelar.');
    } finally {
      setPlanBusy(false);
    }
  };

  const handleReactivatePlan = async (planId: string) => {
    setPlanBusy(true);
    setError('');
    try {
      await reactivateSubscriptionPlan(planId);
      await loadData({ silent: true });
    } catch (reactivateError) {
      setError(reactivateError instanceof Error ? reactivateError.message : 'No fue posible reactivar.');
    } finally {
      setPlanBusy(false);
    }
  };

  const handleRequestEnterpriseQuote = async () => {
    try {
      const support = await getSupportConfig();
      const email = support.email || 'soporte@buddyai.co';
      const subject = encodeURIComponent('Cotización plan Business / Enterprise - Buddy AI');
      const body = encodeURIComponent('Hola equipo de Buddy AI, deseo solicitar una cotización personalizada para Business / Enterprise.');
      window.location.href = `mailto:${email}?subject=${subject}&body=${body}`;
    } catch {
      setNotice('Contáctanos por soporte comercial de Buddy AI para cotizar el plan Business / Enterprise.');
    }
  };

  const handleVerify = async () => {
    setVerifyError('');
    setVerifySubmitting(true);
    try {
      const auth = await getWebAuth();
      await submitProfileVerification(auth);
      setVerificationStatus('en_revision');
      await loadData({ silent: true });
    } catch (submitError) {
      setVerifyError(submitError instanceof Error ? submitError.message : 'No fue posible enviar la solicitud.');
    } finally {
      setVerifySubmitting(false);
    }
  };

  const pendingReqs = requirements.filter((r) => !r.done).length;

  const renderTrackCard = (label: string, entry: ActiveCategorySubscription | null, fallbackName: string) => {
    const plan = entry?.plan;
    const sub = entry?.subscription;
    const isPaid = Boolean(plan && !plan.is_default_free);
    const endLabel = formatDate(sub?.current_period_end);
    const isCancelled = Boolean(sub?.cancelled_at);

    return (
      <div className="rounded-xl border border-[#E8D1F1] bg-[#FFFCF9] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wide text-[#786593]">{label}</span>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
              isPaid ? 'bg-[#F3E8FF] text-[#6B21A8]' : 'bg-slate-100 text-slate-700'
            }`}
          >
            {plan?.name || fallbackName}
          </span>
        </div>
        <p className="mt-1.5 text-xs text-[#786593]">
          {endLabel
            ? isCancelled
              ? `Cancelado · acceso vigente hasta ${endLabel}`
              : `Vigente hasta ${endLabel}`
            : 'Plan gratuito base incluido'}
        </p>
        {isPaid && plan ? (
          <div className="mt-2.5 flex flex-wrap gap-2">
            {!isCancelled ? (
              <button
                type="button"
                disabled={planBusy}
                onClick={() => void handleCancelPlan(entry!)}
                className="rounded-lg border border-[#E8D1F1] bg-white px-3 py-1.5 text-[11px] font-extrabold text-[#5E506B] hover:border-rose-300 hover:text-rose-700 disabled:opacity-50"
              >
                No renovar
              </button>
            ) : (
              <button
                type="button"
                disabled={planBusy}
                onClick={() => void handleReactivatePlan(plan.id)}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                Quitar cancelación
              </button>
            )}
          </div>
        ) : null}
      </div>
    );
  };

  if (loading && !activeCheckout) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#E7DDF2] bg-white px-6 py-12 text-xs text-[#786593]">
        <Loader2 className="h-4 w-4 animate-spin text-[#7427D5]" />
        Cargando planes y almacenamiento…
      </div>
    );
  }

  return (
    <div className="select-none space-y-5">
      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">{error}</div>
      ) : null}
      {notice ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">{notice}</div>
      ) : null}

      {/* Alerta de elementos excedidos tras vencimiento */}
      {overLimitSummaries.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 shadow-xs">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-extrabold">Acción requerida: superas el límite de tu plan actual</p>
              <p className="mt-0.5 text-amber-800">
                Recursos excedidos:{' '}
                {overLimitSummaries.map((item) => `${item.label} (${item.used}/${item.limit})`).join(', ')}.
                Elige cuáles conservar activos (los demás se pausan de forma reversible) o renueva tu plan.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={planBusy}
            onClick={() => void handleOpenRetention()}
            className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-amber-700 disabled:opacity-60"
          >
            Elegir qué conservar
          </button>
        </div>
      ) : null}

      {/* Restaurar elementos pausados por downgrade */}
      {pausedResources.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DDD6FE] bg-[#F5F3FF] p-4 text-xs text-[#261743]">
          <div className="flex items-start gap-2.5">
            <RotateCcw className="mt-0.5 h-4 w-4 shrink-0 text-[#7427D5]" />
            <div>
              <p className="font-extrabold">Tienes elementos pausados listos para reactivar</p>
              <p className="mt-0.5 text-[#5E506B]">
                {pausedResources.map((item) => `${item.label}: ${item.restorableCount} disponibles`).join(' · ')}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={planBusy}
            onClick={() => void handleRestorePaused()}
            className="rounded-xl bg-[#7427D5] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#5E1ABF] disabled:opacity-60"
          >
            Restaurar elementos
          </button>
        </div>
      ) : null}

      <div className="flex gap-3 rounded-2xl border border-[#E8D1F1] bg-gradient-to-r from-[#FAF4FF] via-[#FFFCF9] to-white p-4 shadow-sm sm:p-5">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white text-[#7427D5] shadow-sm">
          <Sparkles className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-base font-extrabold text-[#261743]">Tus planes y beneficios</h2>
          <p className="mt-1 text-xs leading-relaxed text-[#786593]">
            Los planes personales y comerciales son independientes: puedes combinar Buddy Plus y Services Pro simultáneamente, pagar en COP vía Bre-B o solicitar Enterprise.
          </p>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)] xl:items-start">
        <div className="space-y-5">
          {/* Resumen combinado actual */}
          <section className="overflow-hidden rounded-2xl border border-[#E7DDF2] bg-white shadow-[0_10px_30px_rgba(116,39,213,0.08)]">
            <div className="border-b border-[#F1EAF6] bg-gradient-to-r from-[#FFFCF9] to-[#FAF4FF] px-4 py-4 sm:px-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden />
                  <span className="text-[11px] font-extrabold uppercase tracking-wide text-emerald-700">
                    Tu combinación activa
                  </span>
                </div>
                {combinedMonthlyCop !== null ? (
                  <span className="rounded-full border border-[#E8D1F1] bg-white px-3 py-0.5 text-xs font-extrabold text-[#261743]">
                    {combinedMonthlyCop === 0 ? 'Gratis' : `${cop(combinedMonthlyCop)} / mes`}
                  </span>
                ) : (
                  <span className="rounded-full bg-slate-900 px-3 py-0.5 text-[11px] font-extrabold text-white">
                    Business / Enterprise
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-4 p-4 sm:p-5">
              {enterpriseSub?.plan ? (
                renderTrackCard('Plan Empresarial', enterpriseSub, 'Business / Enterprise')
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {renderTrackCard('Plan Personal', personalSub, 'Buddy Free')}
                  {renderTrackCard('Plan Comercial', commercialSub, 'Services Free')}
                </div>
              )}

              <div className="rounded-2xl border border-[#E8D1F1] bg-[#FFFCF9] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-extrabold text-[#261743]">
                    <Database className="h-4 w-4 text-[#7427D5]" aria-hidden />
                    Almacenamiento de archivos
                  </div>
                  <span className="text-[#786593]">{storageLabel}</span>
                </div>
                <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-[#EDE5F5]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#7427D5] to-[#9B6DD7] transition-[width]"
                    style={{ width: `${storagePercent}%` }}
                  />
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-xl border border-[#F1EAF6] bg-[#FAF7FF] px-3 py-2 text-xs text-[#5E506B]">
                  <span className="block text-[10px] font-bold uppercase text-[#8A72B2]">Créditos IA (mes)</span>
                  <strong className="font-extrabold text-[#261743]">
                    {Number(usage.aiCredits || 0)} / {limitText(entitlements.aiCredits)}
                  </strong>
                </div>
                <div className="rounded-xl border border-[#F1EAF6] bg-[#FAF7FF] px-3 py-2 text-xs text-[#5E506B]">
                  <span className="block text-[10px] font-bold uppercase text-[#8A72B2]">Llamadas (mes)</span>
                  <strong className="font-extrabold text-[#261743]">
                    {Number(usage.callMinutes || 0)} / {limitText(entitlements.callMinutes, 'min')}
                  </strong>
                </div>
                <div className="rounded-xl border border-[#F1EAF6] bg-[#FAF7FF] px-3 py-2 text-xs text-[#5E506B]">
                  <span className="block text-[10px] font-bold uppercase text-[#8A72B2]">Catálogo comercial</span>
                  <strong className="font-extrabold text-[#261743]">
                    {Number(usage.catalogOffers || 0)} / {limitText(entitlements.catalogOffers)}
                  </strong>
                </div>
                <div className="rounded-xl border border-[#F1EAF6] bg-[#FAF7FF] px-3 py-2 text-xs text-[#5E506B]">
                  <span className="block text-[10px] font-bold uppercase text-[#8A72B2]">Correo · Calendarios</span>
                  <strong className="font-extrabold text-[#261743]">
                    {Number(usage.mailAccounts || 0)}/{limitText(entitlements.mailAccounts)} · {Number(usage.calendars || 0)}/{limitText(entitlements.calendars)}
                  </strong>
                </div>
                <div className="rounded-xl border border-[#F1EAF6] bg-[#FAF7FF] px-3 py-2 text-xs text-[#5E506B]">
                  <span className="block text-[10px] font-bold uppercase text-[#8A72B2]">Grupos de chat</span>
                  <strong className="font-extrabold text-[#261743]">
                    {Number(usage.groups || 0)} / {limitText(entitlements.groups)}
                  </strong>
                </div>
                {entitlements.contacts !== null && entitlements.contacts !== undefined ? (
                  <div className="rounded-xl border border-[#F1EAF6] bg-[#FAF7FF] px-3 py-2 text-xs text-[#5E506B]">
                    <span className="block text-[10px] font-bold uppercase text-[#8A72B2]">Contactos</span>
                    <strong className="font-extrabold text-[#261743]">
                      {Number(usage.contacts || 0)} / {limitText(entitlements.contacts)}
                    </strong>
                  </div>
                ) : null}
              </div>
            </div>
          </section>

          {/* Catálogo de los 5 planes */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-[#261743]">Planes disponibles</h3>
                <p className="mt-0.5 text-xs text-[#786593]">
                  Precios en pesos colombianos (COP). Paga al instante con QR o llave Bre-B vía Factus Pay.
                </p>
              </div>
              <div className="flex rounded-xl border border-[#E8D1F1] bg-[#F6EAFE]/50 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setBillingCycle('monthly')}
                  className={`rounded-lg px-3 py-1.5 font-extrabold transition ${
                    billingCycle === 'monthly' ? 'bg-[#7427D5] text-white shadow-sm' : 'text-[#786593]'
                  }`}
                >
                  Mensual
                </button>
                <button
                  type="button"
                  onClick={() => setBillingCycle('yearly')}
                  className={`rounded-lg px-3 py-1.5 font-extrabold transition ${
                    billingCycle === 'yearly' ? 'bg-[#7427D5] text-white shadow-sm' : 'text-[#786593]'
                  }`}
                >
                  Anual (-20%)
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {CATEGORY_TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setCategoryTab(tab.key)}
                  className={`rounded-full border px-3.5 py-1.5 text-xs font-extrabold transition ${
                    categoryTab === tab.key
                      ? 'border-[#7427D5] bg-[#7427D5] text-white'
                      : 'border-[#E7DDF2] bg-white text-[#5E506B] hover:bg-[#FAF7FF]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {visiblePlans.map((plan) => {
                const isActive = activePlanIds.has(plan.id);
                const isPaid = Boolean(plan.purchasable && plan.billing_mode !== 'custom_quote');
                const isEnterprise = plan.billing_mode === 'custom_quote' || plan.category === 'enterprise';
                const price = billingCycle === 'yearly' ? Number(plan.yearly_price) : Number(plan.monthly_price);
                const highlights = planHighlights(plan);
                const isThisBusy = planBusy && busyPlanId === plan.id;
                const accent = plan.color || '#7427D5';
                const CatIcon = plan.category === 'commercial' ? Briefcase : plan.category === 'enterprise' ? Building2 : User;

                return (
                  <article
                    key={plan.id}
                    className={`flex h-full flex-col overflow-hidden rounded-2xl border bg-white shadow-[0_8px_24px_rgba(116,39,213,0.06)] ${
                      isActive ? 'border-[#7427D5] ring-1 ring-[#7427D5]/20' : 'border-[#E7DDF2]'
                    }`}
                  >
                    <div className="h-1.5" style={{ backgroundColor: accent }} aria-hidden />
                    <div className="flex flex-1 flex-col space-y-3.5 p-4 sm:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F6EAFE] px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide text-[#54209E]">
                          <CatIcon className="h-3 w-3" aria-hidden />
                          {categoryLabel(plan.category)}
                        </span>
                        {isActive ? (
                          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-700">
                            Activo
                          </span>
                        ) : null}
                      </div>

                      <div>
                        <h4 className="text-base font-extrabold text-[#261743]">{plan.name}</h4>
                        {plan.description ? (
                          <p className="mt-1 text-xs leading-relaxed text-[#786593]">{plan.description}</p>
                        ) : null}
                      </div>

                      <div className="flex items-end gap-1">
                        {isEnterprise ? (
                          <span className="text-xl font-extrabold text-[#261743]">Cotización personalizada</span>
                        ) : price <= 0 ? (
                          <span className="text-2xl font-extrabold text-[#261743]">Gratis</span>
                        ) : (
                          <>
                            <span className="text-2xl font-extrabold tracking-tight text-[#261743] sm:text-3xl">
                              {cop(price)}
                            </span>
                            <span className="pb-1 text-xs font-semibold text-[#8A72B2]">
                              {billingCycle === 'yearly' ? '/ año' : '/ mes'}
                            </span>
                          </>
                        )}
                      </div>

                      {isPaid ? (
                        <button
                          type="button"
                          disabled={planBusy || price <= 0}
                          onClick={() => void handleUpgrade(plan.id)}
                          className="w-full rounded-xl py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:opacity-95 disabled:opacity-50"
                          style={{ backgroundColor: accent }}
                        >
                          {isThisBusy
                            ? 'Generando cobro…'
                            : isActive
                              ? `Renovar ${plan.name} con Bre-B`
                              : `Contratar ${plan.name} con Bre-B`}
                        </button>
                      ) : isEnterprise ? (
                        <button
                          type="button"
                          onClick={() => void handleRequestEnterpriseQuote()}
                          className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-extrabold text-white hover:bg-slate-800"
                        >
                          Solicitar cotización
                        </button>
                      ) : (
                        <div className="rounded-xl border border-[#F1EAF6] bg-[#FAF7FF] py-2 text-center text-xs font-bold text-[#786593]">
                          {isActive ? 'Incluido y activo' : 'Incluido en tu cuenta'}
                        </div>
                      )}

                      {highlights.length > 0 ? (
                        <ul className="space-y-2 border-t border-[#F1EAF6] pt-3 text-xs text-[#5E506B]">
                          {highlights.map((item) => (
                            <li key={item} className="flex items-start gap-2">
                              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#7427D5]" aria-hidden />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>

            <p className="text-center text-[11px] text-[#8A72B2]">
              La visibilidad orgánica de los negocios es independiente del plan. Si un plan pago vence, podrás elegir qué elementos conservar activos sin perder información.
            </p>
          </section>

          {payments.length > 0 ? (
            <section className="overflow-hidden rounded-2xl border border-[#E7DDF2] bg-white shadow-[0_8px_24px_rgba(116,39,213,0.06)]">
              <div className="flex items-center gap-2 border-b border-[#F1EAF6] bg-[#FAF7FF] px-4 py-3 sm:px-5">
                <Receipt className="h-4 w-4 text-[#7427D5]" aria-hidden />
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#261743]">
                  Historial de pagos
                </h3>
              </div>
              <ul className="divide-y divide-[#F1EAF6]">
                {payments.map((payment) => {
                  const statusLower = payment.status.toLowerCase();
                  const isPaid = statusLower === 'pagado' || statusLower === 'paid';
                  const isFailed = statusLower === 'fallido' || statusLower === 'failed';
                  const isRefunded = statusLower === 'reembolsado' || statusLower === 'refunded';
                  const badgeClass = isPaid
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : isFailed
                      ? 'border-rose-200 bg-rose-50 text-rose-700'
                      : isRefunded
                        ? 'border-slate-200 bg-slate-100 text-slate-700'
                        : 'border-amber-200 bg-amber-50 text-amber-800';
                  const statusLabel = isPaid
                    ? 'Pagado'
                    : isFailed
                      ? 'Fallido'
                      : isRefunded
                        ? 'Reembolsado'
                        : 'Pendiente';
                  const planLabel = payment.planId
                    ? PLAN_NAME_MAP[payment.planId] || payment.planId
                    : 'Suscripción';
                  const cycleText = payment.billingPeriod === 'yearly' ? 'Anual' : 'Mensual';
                  const dateText = payment.updatedAt || payment.createdAt
                    ? new Date(payment.updatedAt || payment.createdAt).toLocaleString('es-CO', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : '';
                  return (
                    <li key={payment.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-extrabold text-[#261743]">
                            {planLabel} ({cycleText})
                          </span>
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${badgeClass}`}>
                            {statusLabel}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#786593]">
                          {dateText}
                          {payment.provider === 'factus_pay' ? ' · Factus Pay (Bre-B)' : ''}
                          {payment.reference ? ` · Ref: ${payment.reference}` : ''}
                        </p>
                      </div>
                      <span className="text-sm font-extrabold text-[#261743]">
                        {cop(payment.amount)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </div>

        {/* Buddy Verify */}
        <section className="overflow-hidden rounded-2xl border border-[#E7DDF2] bg-gradient-to-br from-white via-[#FFFCF9] to-[#F6EAFE] shadow-[0_10px_30px_rgba(116,39,213,0.08)] xl:sticky xl:top-24">
          <div className="border-b border-[#F1EAF6] bg-white/90 px-4 py-4 backdrop-blur sm:px-5">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#F6EAFE] text-[#7427D5]">
                <BadgeCheck className="h-6 w-6" aria-hidden />
              </span>
              <div>
                <h3 className="text-base font-extrabold text-[#261743]">Buddy Verify</h3>
                <p className="mt-0.5 text-xs text-[#786593]">Insignia oficial de cuenta verificada.</p>
              </div>
            </div>
          </div>

          <div className="space-y-4 p-4 sm:p-5">
            <div className="rounded-2xl border border-[#E8D1F1] bg-white p-4">
              <p className="text-[10px] font-extrabold uppercase tracking-wide text-[#8A72B2]">Vista previa</p>
              <div className="mt-3 flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#7427D5] text-sm font-extrabold text-white">
                  {contactInitials(accountName)}
                </div>
                <div className="flex min-w-0 items-center gap-1.5 text-sm font-extrabold text-[#261743]">
                  <span className="truncate">{accountName}</span>
                  <BadgeCheck className="h-4 w-4 shrink-0 text-[#7427D5]" aria-hidden />
                </div>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-1">
              {VERIFY_BENEFITS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="rounded-xl border border-[#F1EAF6] bg-white p-3"
                  >
                    <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#54209E]">
                      <Icon className="h-3.5 w-3.5 text-[#7427D5]" aria-hidden />
                      {item.title}
                    </div>
                    <p className="mt-1 text-[10px] leading-relaxed text-[#786593]">{item.desc}</p>
                  </div>
                );
              })}
            </div>

            <div>
              <p className="text-[11px] font-extrabold text-[#4E3B68]">Requisitos para solicitar</p>
              {requirements.length === 0 ? (
                <p className="mt-2 text-xs text-[#786593]">No hay requisitos disponibles.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {requirements.map((r) => (
                    <li key={r.text} className="flex items-start gap-2 text-xs text-[#5E506B]">
                      {r.done ? (
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
                      ) : (
                        <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden />
                      )}
                      <span className={r.done ? 'text-[#261743]' : 'text-[#786593]'}>{r.text}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {verifyError ? <p className="text-xs text-rose-600">{verifyError}</p> : null}

            <button
              type="button"
              onClick={() => void handleVerify()}
              disabled={
                verificationStatus === 'en_revision'
                || verificationStatus === 'verificado'
                || verifySubmitting
                || pendingReqs > 0
              }
              className={`flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-extrabold transition ${
                verificationStatus === 'en_revision' || verificationStatus === 'verificado'
                  ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'bg-[#7427D5] text-white hover:bg-[#5E1ABF] disabled:cursor-not-allowed disabled:opacity-50'
              }`}
            >
              <ShieldCheck className="h-4 w-4" aria-hidden />
              {verificationStatus === 'verificado'
                ? 'Cuenta verificada'
                : verificationStatus === 'en_revision'
                  ? 'Solicitud en revisión'
                  : verifySubmitting
                    ? 'Enviando…'
                    : pendingReqs > 0
                      ? `Solicitar verificación (${pendingReqs} pendientes)`
                      : 'Solicitar verificación'}
            </button>
          </div>
        </section>
      </div>

      <FactusPayModal
        checkout={activeCheckout}
        onClose={() => setActiveCheckout(null)}
        onRenew={handleRenewCheckout}
        onPaid={handlePaymentConfirmed}
      />

      <DowngradeRetentionModal
        open={retentionModalOpen}
        resources={overLimitDetails}
        onClose={() => setRetentionModalOpen(false)}
        onResolved={async () => {
          await loadData({ silent: true });
          const refreshed = await getDowngradeOverlimits();
          setOverLimitDetails(refreshed.overLimitResources);
          if (refreshed.overLimitResources.length === 0) {
            setRetentionModalOpen(false);
          }
        }}
      />
    </div>
  );
}
