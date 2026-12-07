'use client';

import { useEffect, useState } from 'react';
import { Check, Pencil } from 'lucide-react';
import { getAdminIsSuperadmin, listAdminPlans, updateAdminPlan } from '@beeapp/api-client';
import { showAdminSuccess } from '@/components/admin/AdminInfoDialog';
import type { Plan, PlanId } from '@/lib/admin/types';
import { toPlan } from '@/lib/admin/mapRecords';
import { formatCurrencyCOP, formatNumber } from '@/lib/admin/format';
import PlanEditor from './PlanEditor';

const CATEGORY_LABEL: Record<Plan['category'], string> = {
  personal: 'Personal',
  commercial: 'Comercial',
  enterprise: 'Empresarial',
};

function sanitizeEntitlementsForSave(plan: Plan): Record<string, unknown> {
  const ent: Record<string, unknown> = { ...plan.entitlements };
  if (plan.id === 'services_free') {
    delete ent.canStartCalls;
    for (const key of ['contacts', 'groups', 'groupMembers', 'mailAccounts', 'calendars', 'filesGb', 'mailStorageGb', 'signatures', 'documentJobs', 'transcriptionMinutes']) {
      if (ent[key] == null) delete ent[key];
    }
  } else if (plan.id === 'free' || plan.id === 'plus') {
    if (ent.catalogOffers == null) delete ent.catalogOffers;
  } else if (plan.id === 'pro') {
    if (ent.contacts == null) delete ent.contacts;
  }
  return ent;
}

export default function PlansSection() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [editingId, setEditingId] = useState<PlanId | null>(null);
  const [isSuperadmin, setIsSuperadmin] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      listAdminPlans(),
      getAdminIsSuperadmin().catch(() => false),
    ])
      .then(([rows, superadmin]) => {
        setPlans(rows.map(toPlan));
        setIsSuperadmin(superadmin);
      })
      .catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : 'No fue posible cargar los planes.');
      });
  }, []);

  const editingPlan = plans.find((plan) => plan.id === editingId) ?? null;

  const handleSave = async (updated: Plan) => {
    setError('');
    try {
      const saved = await updateAdminPlan({
        planId: updated.id,
        name: updated.nombre,
        description: updated.descripcion,
        monthlyPrice: updated.precioMensual,
        yearlyPrice: updated.precioAnual,
        storageGb: updated.entitlements.filesGb ?? 0,
        deviceLimit: updated.limites.dispositivos,
        offerLimit: updated.entitlements.catalogOffers ?? 0,
        features: updated.funciones,
        highlights: updated.caracteristicas,
        entitlements: sanitizeEntitlementsForSave(updated),
        purchasable: updated.purchasable,
        isActive: updated.isActive,
      });
      const nextPlan = toPlan(saved);
      setPlans((prev) => prev.map((plan) => (plan.id === nextPlan.id ? { ...nextPlan, usuariosActivos: plan.usuariosActivos } : plan)));
      setEditingId(null);
      void showAdminSuccess(`Los cambios del plan "${nextPlan.nombre}" se guardaron correctamente.`, 'Plan actualizado');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'No fue posible guardar el plan.');
    }
  };

  if (editingPlan) {
    return (
      <div className="page-section">
        {error ? <p className="page-toolbar-subtitle" style={{ color: '#DC2626', marginBottom: 12 }}>{error}</p> : null}
        <PlanEditor
          plan={editingPlan}
          isSuperadmin={isSuperadmin}
          onSave={handleSave}
          onCancel={() => setEditingId(null)}
        />
      </div>
    );
  }

  return (
    <div className="page-section" style={{ padding: 0, marginTop: 0 }}>
      <span className="panel-card-title">Gestión de planes (5 planes de producción)</span>
      <p className="form-hint" style={{ marginTop: 4 }}>
        Los planes personales y comerciales son independientes. Precios en COP (Factus Pay / Bre-B). Todos los cupos y capacidades son editables por Superadmin.
      </p>
      {error ? <p className="page-toolbar-subtitle" style={{ color: '#DC2626' }}>{error}</p> : null}
      <div className="plans-grid" style={{ marginTop: '16px' }}>
        {plans.map((plan) => (
          <div key={plan.id} className="plan-manage-card">
            <div className="plan-manage-card-top">
              <div>
                <span className="plan-manage-name">{plan.nombre}</span>
                <div style={{ display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: '#F3E8FF', color: '#6B21A8' }}>
                    {CATEGORY_LABEL[plan.category]}
                  </span>
                  <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: plan.purchasable ? '#ECFDF5' : '#F1F5F9', color: plan.purchasable ? '#047857' : '#475569' }}>
                    {plan.billingMode === 'custom_quote' ? 'Cotización' : plan.purchasable ? 'Comprable (Bre-B)' : 'Base / Manual'}
                  </span>
                  {!plan.isActive ? (
                    <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: '#FEF2F2', color: '#B91C1C' }}>
                      Oculto
                    </span>
                  ) : null}
                </div>
              </div>
              <span className="plan-manage-dot" style={{ backgroundColor: plan.color }} />
            </div>

            <div>
              <span className="plan-manage-price">
                {plan.billingMode === 'custom_quote'
                  ? 'Cotización'
                  : plan.precioMensual === 0
                    ? 'Gratis'
                    : formatCurrencyCOP(plan.precioMensual)}
              </span>
              {plan.precioMensual > 0 && plan.billingMode !== 'custom_quote' && (
                <span className="plan-manage-price-period"> / mes</span>
              )}
            </div>

            <p className="plan-manage-description">{plan.descripcion}</p>

            <div className="plan-manage-features">
              {plan.caracteristicas.slice(0, 6).map((feature) => (
                <div key={feature} className="plan-manage-feature-row">
                  <Check size={14} />
                  <span>{feature}</span>
                </div>
              ))}
              {plan.caracteristicas.length > 6 ? (
                <span className="form-hint">+{plan.caracteristicas.length - 6} beneficios más…</span>
              ) : null}
            </div>

            <div className="plan-manage-footer">
              <span className="plan-manage-active-count">{formatNumber(plan.usuariosActivos)} usuarios activos</span>
              <button className="panel-card-link plan-edit-btn" onClick={() => setEditingId(plan.id)}>
                <Pencil size={13} />
                <span>Editar</span>
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
