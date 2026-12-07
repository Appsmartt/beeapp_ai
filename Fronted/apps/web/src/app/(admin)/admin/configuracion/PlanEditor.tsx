'use client';

import { useMemo, useState } from 'react';
import { ArrowLeft, Save, Users } from 'lucide-react';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import type { Plan } from '@/lib/admin/types';
import { formatNumber } from '@/lib/admin/format';
import PlanFeaturesEditor from './PlanFeaturesEditor';
import PlanPreviewCard from './PlanPreviewCard';

interface PlanEditorProps {
  plan: Plan;
  isSuperadmin?: boolean;
  onSave: (plan: Plan) => void;
  onCancel: () => void;
}

export default function PlanEditor({ plan, isSuperadmin = false, onSave, onCancel }: PlanEditorProps) {
  const [draft, setDraft] = useState<Plan>(plan);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const descuentoAnual = useMemo(() => {
    if (draft.precioMensual <= 0 || draft.precioAnual <= 0) return 0;
    return Math.max(0, Math.round((1 - draft.precioAnual / (draft.precioMensual * 12)) * 100));
  }, [draft.precioMensual, draft.precioAnual]);

  const setField = <K extends keyof Plan>(key: K, value: Plan[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <>
      <div
        className="plan-editor-header"
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <button type="button" className="back-link" onClick={onCancel}>
            <ArrowLeft size={15} />
            <span>Volver a los planes</span>
          </button>
          <span className="panel-card-title">Editar plan {plan.nombre}</span>
        </div>
        <button
          type="button"
          className="send-notification-btn"
          style={{ width: 'auto', padding: '10px 18px' }}
          disabled={!draft.nombre.trim()}
          onClick={() => setConfirmOpen(true)}
        >
          <Save size={16} />
          <span>Guardar cambios</span>
        </button>
      </div>

      <div className="user-detail-grid">
        <div className="user-detail-column" style={{ position: 'sticky', top: 20, alignSelf: 'start' }}>
          <div className="panel-card">
            <span className="panel-card-title">Información del plan</span>
            <div className="form-field">
              <label className="form-field-label">Nombre</label>
              <input className="form-field-input" value={draft.nombre} maxLength={40} onChange={(e) => setField('nombre', e.target.value)} />
            </div>
            <div className="form-field">
              <label className="form-field-label">Descripción</label>
              <textarea className="form-field-textarea" rows={3} value={draft.descripcion} onChange={(e) => setField('descripcion', e.target.value)} />
            </div>
            <div className="schedule-inputs">
              <div className="form-field">
                <label className="form-field-label">Precio mensual (COP)</label>
                <input type="number" min={0} className="form-field-input" value={draft.precioMensual} onChange={(e) => setField('precioMensual', Math.max(0, Number(e.target.value) || 0))} />
              </div>
              <div className="form-field">
                <label className="form-field-label">Precio anual (COP)</label>
                <input type="number" min={0} className="form-field-input" value={draft.precioAnual} onChange={(e) => setField('precioAnual', Math.max(0, Number(e.target.value) || 0))} />
              </div>
            </div>
            <p className="form-hint">
              {descuentoAnual > 0
                ? `El precio anual equivale a un descuento del ${descuentoAnual}% frente al pago mensual.`
                : 'El precio anual no ofrece descuento frente al pago mensual.'}
            </p>
            <div className="feature-toggle-list" style={{ marginTop: 12 }}>
              <div className="feature-toggle-row">
                <span className="feature-toggle-label">
                  Habilitar compra directa en la app/web (Bre-B){!isSuperadmin ? ' (Solo Superadmin)' : ''}
                </span>
                <button
                  type="button"
                  disabled={!isSuperadmin}
                  style={!isSuperadmin ? { opacity: 0.55, cursor: 'not-allowed' } : undefined}
                  className={`toggle-switch ${draft.purchasable ? 'on' : ''}`}
                  onClick={() => isSuperadmin && setField('purchasable', !draft.purchasable)}
                >
                  <span className="toggle-switch-knob" />
                </button>
              </div>
              <div className="feature-toggle-row">
                <span className="feature-toggle-label">
                  Visible en el catálogo público{!isSuperadmin ? ' (Solo Superadmin)' : ''}
                </span>
                <button
                  type="button"
                  disabled={!isSuperadmin}
                  style={!isSuperadmin ? { opacity: 0.55, cursor: 'not-allowed' } : undefined}
                  className={`toggle-switch ${draft.isActive ? 'on' : ''}`}
                  onClick={() => isSuperadmin && setField('isActive', !draft.isActive)}
                >
                  <span className="toggle-switch-knob" />
                </button>
              </div>
            </div>
          </div>

          <PlanFeaturesEditor
            planId={draft.id}
            entitlements={draft.entitlements}
            deviceLimit={draft.limites.dispositivos}
            caracteristicas={draft.caracteristicas}
            isSuperadmin={isSuperadmin}
            onEntitlementsChange={(value) => setField('entitlements', value)}
            onDeviceLimitChange={(value) => setField('limites', { ...draft.limites, dispositivos: value })}
            onCaracteristicasChange={(list) => setField('caracteristicas', list)}
          />
        </div>

        <div className="user-detail-column" style={{ position: 'sticky', top: 20, alignSelf: 'start' }}>
          <div className="panel-card">
            <span className="panel-card-title">Vista previa para el usuario</span>
            <PlanPreviewCard plan={draft} descuentoAnual={descuentoAnual} />
          </div>

          <div className="recipient-count-banner">
            <Users size={16} />
            <span>{formatNumber(plan.usuariosActivos)} usuarios tienen este plan actualmente.</span>
          </div>

          <button className="send-notification-btn" disabled={!draft.nombre.trim()} onClick={() => setConfirmOpen(true)}>
            <Save size={16} />
            <span>Guardar cambios</span>
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Guardar cambios del plan"
        description={`Los cambios en "${draft.nombre}" afectarán a los ${formatNumber(plan.usuariosActivos)} usuarios que tienen este plan y actualizarán la oferta visible en la app.`}
        confirmLabel="Guardar"
        onConfirm={() => {
          setConfirmOpen(false);
          onSave(draft);
        }}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  );
}
