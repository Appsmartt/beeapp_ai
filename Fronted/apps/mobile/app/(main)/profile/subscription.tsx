import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { colors } from '@beeapp/design-system';
import {
  AlertTriangle,
  Briefcase,
  Building2,
  Check,
  ChevronLeft,
  Database,
  Receipt,
  RefreshCw,
  RotateCcw,
  Sparkles,
  User,
} from 'lucide-react-native';
import {
  cancelSubscriptionPlan,
  getDowngradeOverlimits,
  getMySubscription,
  getSupportConfig,
  listMyPayments,
  listPublicPlans,
  reactivateSubscriptionPlan,
  restoreDowngradePausedItems,
  startBillingCheckout,
  type ActiveCategorySubscription,
  type BillingCheckout,
  type DowngradeOverLimitDetail,
  type MyPaymentRecord,
  type MySubscriptionPayload,
  type OverLimitResourceSummary,
  type PausedResourceSummary,
  type PlanCategory,
  type PublicPlan,
} from '@beeapp/api-client';
import { appAlert } from '../../../src/components/feedback/appAlert';
import ScreenSafeArea from '../../../src/components/layout/ScreenSafeArea';
import FloatingTabBar from '../../../src/components/FloatingTabBar';
import FactusPayModal from '../../../src/components/profile/FactusPayModal';
import { DowngradeRetentionModal } from '../../../src/components/profile/DowngradeRetentionModal';

type CategoryTab = 'all' | PlanCategory;

const CATEGORY_TABS: Array<{ key: CategoryTab; label: string }> = [
  { key: 'all', label: 'Todos' },
  { key: 'personal', label: 'Personales' },
  { key: 'commercial', label: 'Comerciales' },
  { key: 'enterprise', label: 'Empresarial' },
];

function cop(value: number): string {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(value);
}

function gb(bytes: number): string {
  return `${(bytes / 1073741824).toFixed(2)} GB`;
}

function formatDate(value: unknown): string {
  if (!value) return '';
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('es-CO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function limitLabel(value: unknown, suffix = ''): string {
  if (value === null || value === undefined || value === '') return 'Ilimitado';
  const num = Number(value);
  if (!Number.isFinite(num)) return 'Ilimitado';
  return suffix ? `${num} ${suffix}` : String(num);
}

function categoryBadge(category?: PlanCategory): string {
  if (category === 'commercial') return 'COMERCIAL';
  if (category === 'enterprise') return 'EMPRESARIAL';
  return 'PERSONAL';
}

const PLAN_NAME_MAP: Record<string, string> = {
  free: 'Buddy Free',
  plus: 'Buddy Plus',
  services_free: 'Services Free',
  pro: 'Services Pro',
  enterprise: 'Business / Enterprise',
};

export default function SubscriptionScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [busyPlanId, setBusyPlanId] = useState<string | null>(null);
  const [plans, setPlans] = useState<PublicPlan[]>([]);
  const [payments, setPayments] = useState<MyPaymentRecord[]>([]);
  const [payload, setPayload] = useState<MySubscriptionPayload | null>(null);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [categoryTab, setCategoryTab] = useState<CategoryTab>('all');
  const [activeCheckout, setActiveCheckout] = useState<BillingCheckout | null>(null);
  const [overLimitDetails, setOverLimitDetails] = useState<DowngradeOverLimitDetail[]>([]);
  const [retentionModalOpen, setRetentionModalOpen] = useState(false);

  const load = useCallback(async () => {
    const [subscription, catalog, myPayments] = await Promise.all([
      getMySubscription(),
      listPublicPlans(),
      listMyPayments(10).catch(() => []),
    ]);
    setPayload(subscription);
    setPlans(catalog);
    setPayments(myPayments);
  }, []);

  useEffect(() => {
    load()
      .catch((error: unknown) => {
        appAlert('Planes', error instanceof Error ? error.message : 'No se pudo cargar tu suscripción.');
      })
      .finally(() => setLoading(false));
  }, [load]);

  const byCat = payload?.subscriptionsByCategory;
  const enterpriseSub = byCat?.enterprise ?? null;
  const personalSub = byCat?.personal ?? null;
  const commercialSub = byCat?.commercial ?? null;
  const entitlements = (payload?.entitlements ?? {}) as Record<string, unknown>;
  const usage = payload?.usage ?? {};
  const overLimitSummaries: OverLimitResourceSummary[] = payload?.overLimitResources ?? [];
  const pausedResources: PausedResourceSummary[] = payload?.pausedResources ?? [];

  const activePlanIds = useMemo(() => {
    const ids = new Set<string>();
    if (enterpriseSub?.plan?.id) ids.add(enterpriseSub.plan.id);
    if (personalSub?.plan?.id) ids.add(personalSub.plan.id);
    if (commercialSub?.plan?.id) ids.add(commercialSub.plan.id);
    if (ids.size === 0 && payload?.plan?.id) ids.add(payload.plan.id);
    return ids;
  }, [enterpriseSub, personalSub, commercialSub, payload?.plan?.id]);

  const combinedMonthlyCop = useMemo(() => {
    if (enterpriseSub?.plan) return null;
    const pPrice = Number(personalSub?.plan?.monthly_price ?? 0);
    const cPrice = Number(commercialSub?.plan?.monthly_price ?? 0);
    return pPrice + cPrice;
  }, [enterpriseSub, personalSub, commercialSub]);

  const openRetentionSelector = async () => {
    setBusy(true);
    try {
      const details = await getDowngradeOverlimits();
      if (details.overLimitResources.length === 0) {
        await load();
        appAlert('Todo al día', 'Tus elementos ya están dentro de los límites de tu plan actual.');
        return;
      }
      setOverLimitDetails(details.overLimitResources);
      setRetentionModalOpen(true);
    } catch (error) {
      appAlert('Ajuste de plan', error instanceof Error ? error.message : 'No se pudieron cargar los elementos.');
    } finally {
      setBusy(false);
    }
  };

  const restorePaused = async () => {
    setBusy(true);
    try {
      await restoreDowngradePausedItems(null);
      await load();
      appAlert('Elementos restaurados', 'Tus elementos pausados volvieron a estar activos según tu cupo actual.');
    } catch (error) {
      appAlert('Restaurar', error instanceof Error ? error.message : 'No se pudieron restaurar los elementos.');
    } finally {
      setBusy(false);
    }
  };

  const pay = async (plan: PublicPlan) => {
    setBusy(true);
    setBusyPlanId(plan.id);
    try {
      const checkout = await startBillingCheckout({
        planId: plan.id,
        billingPeriod: billingCycle,
      });
      setActiveCheckout(checkout);
      if (checkout.status === 'paid') {
        await load();
      }
    } catch (error) {
      appAlert('Pago', error instanceof Error ? error.message : 'No se pudo generar el cobro en Factus Pay.');
    } finally {
      setBusy(false);
      setBusyPlanId(null);
    }
  };

  const renewCheckout = async (currentCheckout: BillingCheckout) => {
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
      await load();
    }
  };

  const handlePaymentConfirmed = useCallback(async () => {
    setActiveCheckout((prev) => (prev ? { ...prev, status: 'paid' } : prev));
    await load();
  }, [load]);

  const requestEnterpriseQuote = async () => {
    try {
      const support = await getSupportConfig();
      const email = support.email || 'soporte@buddyai.co';
      const subject = encodeURIComponent('Cotización plan Business / Enterprise - Buddy AI');
      const body = encodeURIComponent('Hola equipo de Buddy AI, quiero solicitar una cotización para el plan Business / Enterprise.');
      const url = `mailto:${email}?subject=${subject}&body=${body}`;
      const canOpen = await Linking.canOpenURL(url);
      if (canOpen) {
        await Linking.openURL(url);
      } else {
        appAlert('Cotización Empresarial', `Escríbenos a ${email} para diseñar tu plan Business / Enterprise a medida.`);
      }
    } catch {
      appAlert('Cotización Empresarial', 'Comunícate con soporte comercial de Buddy AI para cotizar Business / Enterprise.');
    }
  };

  const cancelCategoryPlan = (entry: ActiveCategorySubscription) => {
    const plan = entry.plan;
    if (!plan) return;
    const endLabel = formatDate(entry.subscription?.current_period_end);
    appAlert(
      `Cancelar ${plan.name}`,
      endLabel
        ? `Mantendrás ${plan.name} hasta el ${endLabel}. Luego pasarás al plan gratuito de esa categoría.`
        : `Mantendrás ${plan.name} hasta el final del periodo pagado.`,
      [
        { text: 'Volver', style: 'cancel' },
        {
          text: 'Confirmar',
          style: 'destructive',
          onPress: () => {
            setBusy(true);
            cancelSubscriptionPlan(plan.id)
              .then(() => load())
              .catch((error: unknown) => {
                appAlert('Planes', error instanceof Error ? error.message : 'No se pudo cancelar.');
              })
              .finally(() => setBusy(false));
          },
        },
      ],
    );
  };

  const reactivateCategoryPlan = (planId: string) => {
    setBusy(true);
    reactivateSubscriptionPlan(planId)
      .then(() => load())
      .catch((error: unknown) => {
        appAlert('Planes', error instanceof Error ? error.message : 'No se pudo reactivar.');
      })
      .finally(() => setBusy(false));
  };

  const visiblePlans = useMemo(() => {
    if (categoryTab === 'all') return plans;
    return plans.filter((p) => (p.category || 'personal') === categoryTab);
  }, [plans, categoryTab]);

  const renderActiveSubRow = (title: string, entry: ActiveCategorySubscription | null, fallbackName: string) => {
    const plan = entry?.plan;
    const sub = entry?.subscription;
    const isPaid = Boolean(plan && !plan.is_default_free);
    const endLabel = formatDate(sub?.current_period_end);
    const isCancelled = Boolean(sub?.cancelled_at);

    return (
      <View style={styles.activeTrackBox}>
        <View style={styles.activeTrackTop}>
          <Text style={styles.activeTrackLabel}>{title}</Text>
          <View style={[styles.trackStatusPill, isPaid && styles.trackStatusPillPaid]}>
            <Text style={[styles.trackStatusPillText, isPaid && styles.trackStatusPillTextPaid]}>
              {plan?.name || fallbackName}
            </Text>
          </View>
        </View>
        {endLabel ? (
          <Text style={styles.trackDateText}>
            {isCancelled ? `Cancelado · acceso hasta ${endLabel}` : `Vigente hasta ${endLabel}`}
          </Text>
        ) : (
          <Text style={styles.trackDateText}>Plan base incluido sin vencimiento</Text>
        )}
        {isPaid && plan ? (
          <View style={styles.trackActionsRow}>
            {!isCancelled ? (
              <TouchableOpacity
                style={styles.trackDangerBtn}
                disabled={busy}
                onPress={() => cancelCategoryPlan(entry!)}
              >
                <Text style={styles.trackDangerText}>No renovar</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={styles.trackPrimaryBtn}
                disabled={busy}
                onPress={() => reactivateCategoryPlan(plan.id)}
              >
                <RefreshCw size={12} color={colors.neutral.white} style={{ marginRight: 5 }} />
                <Text style={styles.trackPrimaryText}>Reactivar</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <ScreenSafeArea style={styles.safeArea}>
      <View style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} activeOpacity={0.7}>
            <ChevronLeft size={24} color={colors.neutral.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Planes y Suscripción</Text>
          <View style={{ width: 32 }} />
        </View>

        {loading ? (
          <ActivityIndicator color={colors.brand.primary} style={{ marginTop: 40 }} />
        ) : (
          <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            {/* Alerta de elementos excedidos tras downgrade */}
            {overLimitSummaries.length > 0 ? (
              <View style={styles.overLimitCard}>
                <View style={styles.overLimitHeader}>
                  <AlertTriangle size={18} color="#D97706" />
                  <Text style={styles.overLimitTitle}>Acción requerida por cambio de plan</Text>
                </View>
                <Text style={styles.overLimitDesc}>
                  Superas el límite de tu plan actual en:{' '}
                  {overLimitSummaries.map((item) => `${item.label} (${item.used}/${item.limit})`).join(', ')}.
                  Elige cuáles conservar activos (los demás se pausan sin borrarse) o renueva tu plan.
                </Text>
                <TouchableOpacity
                  style={styles.overLimitBtn}
                  disabled={busy}
                  onPress={() => void openRetentionSelector()}
                  activeOpacity={0.85}
                >
                  <Text style={styles.overLimitBtnText}>Elegir qué conservar</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {/* Aviso de elementos pausados que ya se pueden restaurar */}
            {pausedResources.length > 0 ? (
              <View style={styles.restoreCard}>
                <View style={styles.overLimitHeader}>
                  <RotateCcw size={16} color={colors.brand.primary} />
                  <Text style={styles.restoreTitle}>Tienes elementos pausados listos para restaurar</Text>
                </View>
                <Text style={styles.restoreDesc}>
                  {pausedResources.map((item) => `${item.label}: ${item.restorableCount} disponibles`).join(' · ')}
                </Text>
                <TouchableOpacity
                  style={styles.restoreBtn}
                  disabled={busy}
                  onPress={() => void restorePaused()}
                  activeOpacity={0.85}
                >
                  <Text style={styles.restoreBtnText}>Restaurar elementos pausados</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {/* Resumen de planes activos combinados */}
            <Text style={styles.sectionHeader}>Tu combinación actual</Text>
            <View style={styles.planStatusCard}>
              {enterpriseSub?.plan ? (
                renderActiveSubRow('Plan Empresarial', enterpriseSub, 'Business / Enterprise')
              ) : (
                <>
                  {renderActiveSubRow('Plan Personal', personalSub, 'Buddy Free')}
                  <View style={styles.divider} />
                  {renderActiveSubRow('Plan Comercial', commercialSub, 'Services Free')}
                  <View style={styles.divider} />
                  <View style={styles.combinedTotalRow}>
                    <Text style={styles.combinedTotalLabel}>Total mensual combinado</Text>
                    <Text style={styles.combinedTotalValue}>
                      {combinedMonthlyCop === 0 ? 'Gratis' : `${cop(combinedMonthlyCop ?? 0)} / mes`}
                    </Text>
                  </View>
                </>
              )}

              <View style={styles.divider} />
              <View style={styles.usageGrid}>
                <View style={styles.usageChip}>
                  <Database size={13} color={colors.brand.primary} />
                  <Text style={styles.usageChipText}>
                    Archivos: {gb(Number(usage.filesBytes || 0))} / {limitLabel(entitlements.filesGb, 'GB')}
                  </Text>
                </View>
                <View style={styles.usageChip}>
                  <Text style={styles.usageChipText}>
                    Correo: {Number(usage.mailAccounts || 0)}/{limitLabel(entitlements.mailAccounts)} · {limitLabel(entitlements.mailStorageGb, 'GB')}
                  </Text>
                </View>
                <View style={styles.usageChip}>
                  <Text style={styles.usageChipText}>
                    Llamadas: {Number(usage.callMinutes || 0)} / {limitLabel(entitlements.callMinutes, 'min')}
                  </Text>
                </View>
                <View style={styles.usageChip}>
                  <Text style={styles.usageChipText}>
                    IA este mes: {Number(usage.aiCredits || 0)} / {limitLabel(entitlements.aiCredits, 'créd.')}
                  </Text>
                </View>
                <View style={styles.usageChip}>
                  <Text style={styles.usageChipText}>
                    Catálogo: {Number(usage.catalogOffers || 0)} / {limitLabel(entitlements.catalogOffers)}
                  </Text>
                </View>
                <View style={styles.usageChip}>
                  <Text style={styles.usageChipText}>
                    Grupos: {Number(usage.groups || 0)} / {limitLabel(entitlements.groups)}
                  </Text>
                </View>
                {entitlements.contacts !== null && entitlements.contacts !== undefined ? (
                  <View style={styles.usageChip}>
                    <Text style={styles.usageChipText}>
                      Contactos: {Number(usage.contacts || 0)} / {limitLabel(entitlements.contacts)}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>

            {/* Catálogo de 5 planes */}
            <Text style={[styles.sectionHeader, { marginTop: 26 }]}>Planes disponibles</Text>
            <Text style={styles.sectionHint}>
              Los planes personales y comerciales son independientes: puedes combinar Buddy Plus y Services Pro al mismo tiempo.
            </Text>

            {/* Ciclo Mensual / Anual */}
            <View style={styles.cycleSwitchContainer}>
              <TouchableOpacity
                style={[styles.cycleBtn, billingCycle === 'monthly' && styles.cycleBtnActive]}
                onPress={() => setBillingCycle('monthly')}
              >
                <Text style={[styles.cycleBtnText, billingCycle === 'monthly' && styles.cycleBtnTextActive]}>Mensual</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.cycleBtn, billingCycle === 'yearly' && styles.cycleBtnActive]}
                onPress={() => setBillingCycle('yearly')}
              >
                <View style={styles.yearlyBtnContent}>
                  <Text style={[styles.cycleBtnText, billingCycle === 'yearly' && styles.cycleBtnTextActive]}>Anual</Text>
                  <View style={styles.discountBadge}>
                    <Text style={styles.discountBadgeText}>-20%</Text>
                  </View>
                </View>
              </TouchableOpacity>
            </View>

            {/* Filtro de categoría */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.categoryScroll} contentContainerStyle={styles.categoryRow}>
              {CATEGORY_TABS.map((tab) => (
                <TouchableOpacity
                  key={tab.key}
                  style={[styles.catPill, categoryTab === tab.key && styles.catPillActive]}
                  onPress={() => setCategoryTab(tab.key)}
                >
                  <Text style={[styles.catPillText, categoryTab === tab.key && styles.catPillTextActive]}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <View style={styles.plansColumn}>
              {visiblePlans.map((plan) => {
                const isActive = activePlanIds.has(plan.id);
                const isPaid = Boolean(plan.purchasable && plan.billing_mode !== 'custom_quote');
                const isEnterprise = plan.billing_mode === 'custom_quote' || plan.category === 'enterprise';
                const price = billingCycle === 'yearly' ? Number(plan.yearly_price) : Number(plan.monthly_price);
                const highlights = Array.isArray(plan.highlights) ? plan.highlights : [];
                const accent = plan.color || colors.brand.primary;

                return (
                  <View
                    key={plan.id}
                    style={[
                      isPaid ? styles.premiumCard : styles.standardCard,
                      isPaid ? { backgroundColor: accent, borderColor: accent } : { borderColor: isActive ? accent : colors.neutral.gray200 },
                    ]}
                  >
                    <View style={styles.cardTopRow}>
                      <View style={[isPaid ? styles.premiumBadgeRow : styles.standardBadgeRow]}>
                        {plan.category === 'commercial' ? (
                          <Briefcase size={12} color={isPaid ? colors.neutral.white : accent} style={{ marginRight: 5 }} />
                        ) : plan.category === 'enterprise' ? (
                          <Building2 size={12} color={isPaid ? colors.neutral.white : accent} style={{ marginRight: 5 }} />
                        ) : (
                          <User size={12} color={isPaid ? colors.neutral.white : accent} style={{ marginRight: 5 }} />
                        )}
                        <Text style={[isPaid ? styles.premiumBadgeText : styles.standardBadgeText, !isPaid && { color: accent }]}>
                          {categoryBadge(plan.category)}
                        </Text>
                      </View>
                      {isActive ? (
                        <View style={[styles.activeTag, isPaid && styles.activeTagOnDark]}>
                          <Sparkles size={11} color={isPaid ? colors.neutral.white : colors.semantic.success} style={{ marginRight: 4 }} />
                          <Text style={[styles.activeTagText, isPaid && { color: colors.neutral.white }]}>Activo</Text>
                        </View>
                      ) : null}
                    </View>

                    <Text style={isPaid ? styles.planNameTextPremium : styles.planNameText}>{plan.name}</Text>
                    <Text style={isPaid ? styles.planDescTextPremium : styles.planDescText}>{plan.description || ''}</Text>

                    <View style={styles.priceRow}>
                      {isEnterprise ? (
                        <Text style={styles.priceNumber}>Personalizado</Text>
                      ) : price <= 0 ? (
                        <Text style={isPaid ? styles.priceNumberPremium : styles.priceNumber}>Gratis</Text>
                      ) : (
                        <>
                          <Text style={isPaid ? styles.priceNumberPremium : styles.priceNumber}>{cop(price)}</Text>
                          <Text style={isPaid ? styles.pricePeriodPremium : styles.pricePeriod}>
                            {billingCycle === 'yearly' ? '/ año' : '/ mes'}
                          </Text>
                        </>
                      )}
                    </View>

                    {isPaid ? (
                      <TouchableOpacity
                        style={styles.premiumBtn}
                        disabled={busy || price <= 0}
                        onPress={() => void pay(plan)}
                        activeOpacity={0.85}
                      >
                        <Text style={[styles.premiumBtnText, { color: accent }]}>
                          {busy && busyPlanId === plan.id
                            ? 'Generando cobro…'
                            : isActive
                              ? `Renovar ${plan.name} con Bre-B`
                              : `Contratar ${plan.name} con Bre-B`}
                        </Text>
                      </TouchableOpacity>
                    ) : isEnterprise ? (
                      <TouchableOpacity
                        style={styles.enterpriseBtn}
                        disabled={busy}
                        onPress={() => void requestEnterpriseQuote()}
                        activeOpacity={0.85}
                      >
                        <Text style={styles.enterpriseBtnText}>Solicitar cotización</Text>
                      </TouchableOpacity>
                    ) : (
                      <View style={styles.includedBadge}>
                        <Text style={styles.includedBadgeText}>
                          {isActive ? 'Plan gratuito activo' : 'Incluido en tu cuenta'}
                        </Text>
                      </View>
                    )}

                    <View style={isPaid ? styles.dividerPremium : styles.divider} />
                    <Text style={isPaid ? styles.beneficiosTitlePremium : styles.beneficiosTitle}>Incluye</Text>
                    <View style={styles.beneficiosList}>
                      {highlights.map((item) => (
                        <View key={item} style={styles.beneficioRow}>
                          <View style={isPaid ? styles.checkWrapPremium : styles.checkWrap}>
                            <Check size={10} color={isPaid ? accent : colors.brand.primary} strokeWidth={3} />
                          </View>
                          <Text style={isPaid ? styles.beneficioTextPremium : styles.beneficioText}>{item}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                );
              })}
            </View>

            {payments.length > 0 ? (
              <View style={styles.paymentsSection}>
                <View style={styles.paymentsHeader}>
                  <Receipt size={15} color={colors.brand.primary} />
                  <Text style={styles.paymentsTitle}>Historial de pagos</Text>
                </View>
                <View style={styles.paymentsCard}>
                  {payments.map((payment, idx) => {
                    const statusLower = payment.status.toLowerCase();
                    const isPaid = statusLower === 'pagado' || statusLower === 'paid';
                    const isFailed = statusLower === 'fallido' || statusLower === 'failed';
                    const isRefunded = statusLower === 'reembolsado' || statusLower === 'refunded';
                    const statusLabel = isPaid
                      ? 'Pagado'
                      : isFailed
                        ? 'Fallido'
                        : isRefunded
                          ? 'Reembolsado'
                          : 'Pendiente';
                    const badgeStyle = isPaid
                      ? styles.paymentBadgePaid
                      : isFailed
                        ? styles.paymentBadgeFailed
                        : isRefunded
                          ? styles.paymentBadgeRefunded
                          : styles.paymentBadgePending;
                    const badgeTextStyle = isPaid
                      ? styles.paymentBadgeTextPaid
                      : isFailed
                        ? styles.paymentBadgeTextFailed
                        : isRefunded
                          ? styles.paymentBadgeTextRefunded
                          : styles.paymentBadgeTextPending;
                    const planLabel = payment.planId
                      ? PLAN_NAME_MAP[payment.planId] || payment.planId
                      : 'Suscripción';
                    const cycleText = payment.billingPeriod === 'yearly' ? 'Anual' : 'Mensual';

                    return (
                      <View
                        key={payment.id}
                        style={[styles.paymentRow, idx > 0 && styles.paymentRowBorder]}
                      >
                        <View style={styles.paymentRowLeft}>
                          <View style={styles.paymentTitleRow}>
                            <Text style={styles.paymentPlanName}>
                              {planLabel} ({cycleText})
                            </Text>
                            <View style={[styles.paymentBadge, badgeStyle]}>
                              <Text style={[styles.paymentBadgeText, badgeTextStyle]}>
                                {statusLabel}
                              </Text>
                            </View>
                          </View>
                          <Text style={styles.paymentMeta} numberOfLines={1}>
                            {formatDate(payment.updatedAt || payment.createdAt)}
                            {payment.provider === 'factus_pay' ? ' · Factus Pay (Bre-B)' : ''}
                          </Text>
                        </View>
                        <Text style={styles.paymentAmount}>{cop(payment.amount)}</Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            ) : null}

            <View style={{ height: 100 }} />
          </ScrollView>
        )}

        <FloatingTabBar />

        <FactusPayModal
          checkout={activeCheckout}
          onClose={() => setActiveCheckout(null)}
          onRenew={renewCheckout}
          onPaid={handlePaymentConfirmed}
        />

        <DowngradeRetentionModal
          visible={retentionModalOpen}
          resources={overLimitDetails}
          onClose={() => setRetentionModalOpen(false)}
          onResolved={async () => {
            await load();
            const refreshed = await getDowngradeOverlimits();
            setOverLimitDetails(refreshed.overLimitResources);
            if (refreshed.overLimitResources.length === 0) {
              setRetentionModalOpen(false);
            }
          }}
        />
      </View>
    </ScreenSafeArea>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.neutral.gray50,
  },
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.neutral.white,
    borderBottomWidth: 1,
    borderColor: colors.neutral.gray100,
  },
  backBtn: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.neutral.text,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingVertical: 18,
  },
  overLimitCard: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#F59E0B',
    borderRadius: 18,
    padding: 14,
    marginBottom: 16,
  },
  overLimitHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  overLimitTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#92400E',
    flex: 1,
  },
  overLimitDesc: {
    fontSize: 12,
    color: '#B45309',
    lineHeight: 17,
    marginBottom: 12,
  },
  overLimitBtn: {
    backgroundColor: '#D97706',
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  overLimitBtnText: {
    color: colors.neutral.white,
    fontSize: 13,
    fontWeight: '800',
  },
  restoreCard: {
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    borderRadius: 18,
    padding: 14,
    marginBottom: 16,
  },
  restoreTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.brand.primary,
    flex: 1,
  },
  restoreDesc: {
    fontSize: 12,
    color: colors.neutral.gray700,
    marginBottom: 10,
  },
  restoreBtn: {
    backgroundColor: colors.brand.primary,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  restoreBtnText: {
    color: colors.neutral.white,
    fontSize: 12.5,
    fontWeight: '800',
  },
  sectionHeader: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.neutral.gray700,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  sectionHint: {
    fontSize: 12,
    color: colors.neutral.gray600,
    lineHeight: 17,
    marginBottom: 14,
  },
  planStatusCard: {
    backgroundColor: colors.neutral.white,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.neutral.gray200,
  },
  activeTrackBox: {
    gap: 5,
  },
  activeTrackTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  activeTrackLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.neutral.gray600,
  },
  trackStatusPill: {
    backgroundColor: colors.neutral.gray100,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  trackStatusPillPaid: {
    backgroundColor: '#F3E8FF',
  },
  trackStatusPillText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.neutral.text,
  },
  trackStatusPillTextPaid: {
    color: colors.brand.primary,
  },
  trackDateText: {
    fontSize: 11.5,
    color: colors.neutral.gray600,
  },
  trackActionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  trackDangerBtn: {
    borderWidth: 1,
    borderColor: colors.semantic.error,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  trackDangerText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.semantic.error,
  },
  trackPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.brand.primary,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  trackPrimaryText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.neutral.white,
  },
  combinedTotalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  combinedTotalLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.neutral.gray700,
  },
  combinedTotalValue: {
    fontSize: 15,
    fontWeight: '900',
    color: colors.neutral.text,
  },
  usageGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  usageChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.neutral.gray50,
    borderWidth: 1,
    borderColor: colors.neutral.gray200,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  usageChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.neutral.gray700,
  },
  cycleSwitchContainer: {
    flexDirection: 'row',
    backgroundColor: colors.neutral.white,
    borderRadius: 14,
    padding: 4,
    borderWidth: 1,
    borderColor: colors.neutral.gray200,
    alignSelf: 'center',
    marginBottom: 14,
  },
  cycleBtn: {
    paddingVertical: 8,
    paddingHorizontal: 20,
    borderRadius: 10,
  },
  cycleBtnActive: {
    backgroundColor: '#F3E8FF',
  },
  cycleBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.neutral.gray700,
  },
  cycleBtnTextActive: {
    color: colors.brand.primary,
    fontWeight: '700',
  },
  yearlyBtnContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  discountBadge: {
    backgroundColor: colors.brand.primary,
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1,
    marginLeft: 6,
  },
  discountBadgeText: {
    color: colors.neutral.white,
    fontSize: 9,
    fontWeight: '900',
  },
  categoryScroll: {
    marginBottom: 16,
  },
  categoryRow: {
    gap: 8,
    paddingVertical: 2,
  },
  catPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: colors.neutral.white,
    borderWidth: 1,
    borderColor: colors.neutral.gray200,
  },
  catPillActive: {
    backgroundColor: colors.brand.primary,
    borderColor: colors.brand.primary,
  },
  catPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.neutral.gray700,
  },
  catPillTextActive: {
    color: colors.neutral.white,
  },
  plansColumn: {
    gap: 16,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  premiumCard: {
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
  },
  standardCard: {
    backgroundColor: colors.neutral.white,
    borderRadius: 22,
    padding: 18,
    borderWidth: 1.5,
  },
  premiumBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderRadius: 8,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  premiumBadgeText: {
    color: colors.neutral.white,
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  standardBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.neutral.gray100,
    borderRadius: 8,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  standardBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  activeTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  activeTagOnDark: {
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  activeTagText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: colors.semantic.success,
  },
  planNameTextPremium: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.neutral.white,
    marginBottom: 4,
  },
  planDescTextPremium: {
    fontSize: 12.5,
    color: 'rgba(255,255,255,0.88)',
    lineHeight: 18,
    marginBottom: 14,
  },
  planNameText: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.neutral.text,
    marginBottom: 4,
  },
  planDescText: {
    fontSize: 12.5,
    color: colors.neutral.gray600,
    lineHeight: 18,
    marginBottom: 14,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginBottom: 14,
  },
  priceNumberPremium: {
    fontSize: 26,
    fontWeight: '900',
    color: colors.neutral.white,
  },
  pricePeriodPremium: {
    fontSize: 13,
    color: 'rgba(255,255,255,0.85)',
    marginLeft: 5,
  },
  priceNumber: {
    fontSize: 24,
    fontWeight: '900',
    color: colors.neutral.text,
  },
  pricePeriod: {
    fontSize: 13,
    color: colors.neutral.gray600,
    marginLeft: 5,
  },
  premiumBtn: {
    backgroundColor: colors.neutral.white,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  premiumBtnText: {
    fontSize: 14,
    fontWeight: '800',
  },
  enterpriseBtn: {
    backgroundColor: '#0F172A',
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
  },
  enterpriseBtnText: {
    color: colors.neutral.white,
    fontSize: 14,
    fontWeight: '800',
  },
  includedBadge: {
    backgroundColor: colors.neutral.gray100,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  includedBadgeText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.neutral.gray700,
  },
  divider: {
    height: 1,
    backgroundColor: colors.neutral.gray200,
    marginVertical: 14,
  },
  dividerPremium: {
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    marginVertical: 16,
  },
  beneficiosTitle: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.neutral.text,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 10,
  },
  beneficiosTitlePremium: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.neutral.white,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 10,
  },
  beneficiosList: {
    gap: 8,
  },
  beneficioRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  checkWrap: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#F3E8FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 9,
    marginTop: 1,
  },
  checkWrapPremium: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.neutral.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 9,
    marginTop: 1,
  },
  beneficioText: {
    fontSize: 12.5,
    color: colors.neutral.gray700,
    flex: 1,
    lineHeight: 17,
  },
  beneficioTextPremium: {
    fontSize: 12.5,
    color: 'rgba(255,255,255,0.92)',
    flex: 1,
    lineHeight: 17,
  },
  paymentsSection: {
    marginTop: 24,
  },
  paymentsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  paymentsTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.neutral.gray700,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  paymentsCard: {
    backgroundColor: colors.neutral.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.neutral.gray200,
    overflow: 'hidden',
  },
  paymentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  paymentRowBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.neutral.gray100,
  },
  paymentRowLeft: {
    flex: 1,
    gap: 3,
  },
  paymentTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  paymentPlanName: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.neutral.text,
  },
  paymentBadge: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  paymentBadgePaid: {
    backgroundColor: '#ECFDF5',
  },
  paymentBadgeFailed: {
    backgroundColor: '#FFF1F2',
  },
  paymentBadgeRefunded: {
    backgroundColor: '#F1F5F9',
  },
  paymentBadgePending: {
    backgroundColor: '#FFFBEB',
  },
  paymentBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  paymentBadgeTextPaid: {
    color: '#047857',
  },
  paymentBadgeTextFailed: {
    color: '#BE123C',
  },
  paymentBadgeTextRefunded: {
    color: '#475569',
  },
  paymentBadgeTextPending: {
    color: '#B45309',
  },
  paymentMeta: {
    fontSize: 11.5,
    color: colors.neutral.gray500,
  },
  paymentAmount: {
    fontSize: 13.5,
    fontWeight: '800',
    color: colors.neutral.text,
  },
});
