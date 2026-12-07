'use client';

import { useState } from 'react';
import {
  CircleDollarSign,
  CreditCard,
  Download,
  FileSpreadsheet,
  Users,
} from 'lucide-react';
import { getAdminCostReport, listAdminTransactions, listAdminUsers } from '@beeapp/api-client';
import { showAdminSuccess } from '@/components/admin/AdminInfoDialog';
import { downloadExcel } from '@/lib/admin/excel';
import { formatDate } from '@/lib/admin/format';
import { toAdminUser, toTransaction } from '@/lib/admin/mapRecords';

type ReportKind = 'usuarios' | 'pagos' | 'costos';

async function allPages<T>(load: (page: number) => Promise<{ items: T[]; total: number }>) {
  const items: T[] = [];
  let page = 1;
  let total = 0;
  do {
    const result = await load(page);
    total = result.total;
    items.push(...result.items);
    page += 1;
  } while (items.length < total && page < 20);
  return items;
}

const REPORT_CARDS: Array<{
  kind: ReportKind;
  title: string;
  description: string;
  columnsHint: string;
  icon: typeof Users;
  accentBg: string;
  accentColor: string;
  filename: string;
}> = [
  {
    kind: 'usuarios',
    title: 'Usuarios registrados',
    description: 'Listado completo de cuentas de la plataforma con su estado actual y suscripción.',
    columnsHint: 'Nombre, Correo, Estado, Plan, Fecha de registro',
    icon: Users,
    accentBg: '#F3E8FF',
    accentColor: '#6025D2',
    filename: 'reporte-usuarios.xlsx',
  },
  {
    kind: 'pagos',
    title: 'Pagos y transacciones',
    description: 'Historial de cobros, renovaciones, montos y estados de pago registrados.',
    columnsHint: 'Usuario, Plan, Tipo, Estado, Monto, Fecha',
    icon: CreditCard,
    accentBg: '#E0F2FE',
    accentColor: '#0369A1',
    filename: 'reporte-pagos.xlsx',
  },
  {
    kind: 'costos',
    title: 'Costos por plan',
    description: 'Desglose operativo mensual de IA, llamadas y almacenamiento por cada plan.',
    columnsHint: 'Plan, Usuarios activos, Costos IA/Llamadas/Almacenamiento, Total',
    icon: CircleDollarSign,
    accentBg: '#ECFDF5',
    accentColor: '#059669',
    filename: 'reporte-costos.xlsx',
  },
];

export default function ReportesPage() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<ReportKind | ''>('');

  const run = async (kind: ReportKind) => {
    setBusy(kind);
    setError('');
    try {
      if (kind === 'usuarios') {
        const rows = await allPages((page) => listAdminUsers({ page, pageSize: 100 }));
        const mapped = rows.map(toAdminUser).map((user) => ({
          Nombre: user.nombreCompleto,
          Correo: user.email,
          Estado: user.estado,
          Plan: user.planId,
          'Fecha de registro': user.fechaRegistro ? formatDate(user.fechaRegistro) : 'Sin fecha',
        }));
        downloadExcel(
          'reporte-usuarios.xlsx',
          'Usuarios',
          mapped,
          ['Nombre', 'Correo', 'Estado', 'Plan', 'Fecha de registro'],
        );
        void showAdminSuccess(
          `Se descargó "reporte-usuarios.xlsx" con ${mapped.length} registro(s).`,
          'Excel generado',
        );
      }

      if (kind === 'pagos') {
        const rows = await allPages((page) => listAdminTransactions({ page, pageSize: 100 }));
        const mapped = rows.map(toTransaction).map((payment) => ({
          Usuario: payment.usuarioNombre,
          Plan: payment.planId,
          Tipo: payment.tipo,
          Estado: payment.estado,
          Monto: Number(payment.monto || 0),
          Fecha: payment.fecha ? formatDate(payment.fecha) : 'Sin fecha',
        }));
        downloadExcel(
          'reporte-pagos.xlsx',
          'Pagos',
          mapped,
          ['Usuario', 'Plan', 'Tipo', 'Estado', 'Monto', 'Fecha'],
        );
        void showAdminSuccess(
          `Se descargó "reporte-pagos.xlsx" con ${mapped.length} registro(s).`,
          'Excel generado',
        );
      }

      if (kind === 'costos') {
        const report = await getAdminCostReport();
        const mapped = report.plans.map((plan) => ({
          Plan: plan.planId,
          'Usuarios activos': Number(plan.activeUsers || 0),
          'Costo IA (USD)': Number(plan.aiCost || 0),
          'Costo llamadas (USD)': Number(plan.callCost || 0),
          'Costo almacenamiento (USD)': Number(plan.storageCost || 0),
          'Costo total (USD)': Number(plan.totalCost || 0),
          'Costo por usuario (USD)': Number(plan.costPerActiveUser || 0),
        }));
        downloadExcel(
          'reporte-costos.xlsx',
          'Costos',
          mapped,
          ['Plan', 'Usuarios activos', 'Costo IA (USD)', 'Costo llamadas (USD)', 'Costo almacenamiento (USD)', 'Costo total (USD)', 'Costo por usuario (USD)'],
        );
        void showAdminSuccess(
          `Se descargó "reporte-costos.xlsx" con ${mapped.length} registro(s).`,
          'Excel generado',
        );
      }
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : 'No se pudo generar el archivo Excel.');
    } finally {
      setBusy('');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-toolbar">
        <div className="page-toolbar-heading">
          <span className="page-toolbar-title">Reportes en Excel</span>
          <span className="page-toolbar-subtitle">
            Exporta la información operativa y financiera en archivos nativos de Excel (.xlsx) listos para analizar
          </span>
        </div>
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '6px 12px',
            borderRadius: 99,
            backgroundColor: '#ECFDF5',
            color: '#065F46',
            border: '1px solid #A7F3D0',
            fontSize: 12,
            fontWeight: 600,
          }}
        >
          <FileSpreadsheet size={15} />
          Formato .xlsx nativo
        </span>
      </div>

      {error ? (
        <div
          className="panel-card"
          style={{
            backgroundColor: '#FEF2F2',
            borderColor: '#FECACA',
            color: '#B91C1C',
            padding: '12px 16px',
            fontSize: 13,
          }}
        >
          {error}
        </div>
      ) : null}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
          gap: 16,
        }}
      >
        {REPORT_CARDS.map((card) => {
          const Icon = card.icon;
          const isBusy = busy === card.kind;
          return (
            <div
              key={card.kind}
              className="panel-card"
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 16,
                padding: 20,
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                  <div
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 12,
                      backgroundColor: card.accentBg,
                      color: card.accentColor,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Icon size={22} />
                  </div>
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      color: '#6B7280',
                      backgroundColor: '#F3F4F6',
                      padding: '4px 9px',
                      borderRadius: 99,
                    }}
                  >
                    .xlsx
                  </span>
                </div>

                <div>
                  <h3 style={{ fontSize: 16, fontWeight: 700, color: '#111827', margin: 0 }}>
                    {card.title}
                  </h3>
                  <p style={{ fontSize: 13, color: '#4B5563', lineHeight: 1.5, marginTop: 6 }}>
                    {card.description}
                  </p>
                </div>

                <div
                  style={{
                    backgroundColor: '#F9FAFB',
                    border: '1px solid #E5E7EB',
                    borderRadius: 10,
                    padding: '10px 12px',
                  }}
                >
                  <span style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#6B7280', marginBottom: 3 }}>
                    Columnas incluidas
                  </span>
                  <span style={{ fontSize: 12, color: '#374151', lineHeight: 1.4 }}>
                    {card.columnsHint}
                  </span>
                </div>
              </div>

              <button
                type="button"
                className="confirm-dialog-btn-confirm"
                disabled={busy !== ''}
                onClick={() => void run(card.kind)}
                style={{
                  width: '100%',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  padding: '11px 16px',
                }}
              >
                <Download size={16} />
                <span>{isBusy ? 'Generando Excel…' : `Descargar ${card.title}`}</span>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
