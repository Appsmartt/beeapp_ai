'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Users, Store, Package, Briefcase, Ban, CheckCircle2 } from 'lucide-react';
import {
  listAdminBusinessesControl,
  listAdminOffersControl,
  listAdminUsers,
  setAdminBusinessPublication,
  setAdminOfferVisibility,
  setAdminUserStatus,
  type AdminBusinessControlItem,
  type AdminOfferControlItem,
} from '@beeapp/api-client';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import { showAdminSuccess } from '@/components/admin/AdminInfoDialog';
import DataTable, { type DataTableColumn } from '@/components/admin/DataTable';
import FilterBar, { type FilterConfig } from '@/components/admin/FilterBar';
import Pagination from '@/components/admin/Pagination';
import StatusBadge from '@/components/admin/StatusBadge';
import { formatCurrencyCOP, formatDate } from '@/lib/admin/format';
import { toAdminUser } from '@/lib/admin/mapRecords';
import type { AdminUser } from '@/lib/admin/types';
import { useAuth } from '@/lib/auth/AuthProvider';

type ControlTab = 'usuarios' | 'negocios' | 'productos' | 'servicios';

type PendingAction = {
  entityType: ControlTab;
  id: string;
  name: string;
  action: 'suspend' | 'enable';
};

const PAGE_SIZE = 10;

const TABS: Array<{ id: ControlTab; label: string; icon: typeof Users }> = [
  { id: 'usuarios', label: 'Usuarios', icon: Users },
  { id: 'negocios', label: 'Negocios', icon: Store },
  { id: 'productos', label: 'Productos', icon: Package },
  { id: 'servicios', label: 'Servicios', icon: Briefcase },
];

function mapPublicationBadge(status: string): string {
  const normalized = String(status || '').toLowerCase();
  if (normalized === 'published') return 'activo';
  if (normalized === 'suspended') return 'suspendido';
  if (normalized === 'paused' || normalized === 'archived') return 'inactivo';
  if (normalized === 'draft') return 'pendiente';
  return normalized || 'inactivo';
}

function entitySingular(tab: ControlTab): string {
  if (tab === 'usuarios') return 'usuario';
  if (tab === 'negocios') return 'negocio';
  if (tab === 'productos') return 'producto';
  return 'servicio';
}

export default function ControlEstadoPage() {
  const { profile } = useAuth();
  const [tab, setTab] = useState<ControlTab>('usuarios');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [businesses, setBusinesses] = useState<AdminBusinessControlItem[]>([]);
  const [offers, setOffers] = useState<AdminOfferControlItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (tab === 'usuarios') {
        const res = await listAdminUsers({ page: 1, pageSize: 200 });
        setUsers(res.items.map(toAdminUser));
      } else if (tab === 'negocios') {
        const rows = await listAdminBusinessesControl({ search, status: statusFilter });
        setBusinesses(rows);
      } else {
        const rows = await listAdminOffersControl({
          kind: tab === 'productos' ? 'product' : 'service',
          search,
          status: statusFilter,
        });
        setOffers(rows);
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'No fue posible cargar los registros.');
    } finally {
      setLoading(false);
    }
  }, [tab, search, statusFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleTabChange = (nextTab: ControlTab) => {
    setTab(nextTab);
    setPage(1);
    setSearch('');
    setStatusFilter('');
    setError('');
  };

  const filteredUsers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return users.filter((u) => {
      const matchesSearch = !query
        || u.nombreCompleto.toLowerCase().includes(query)
        || u.email.toLowerCase().includes(query);
      const isSuspended = u.estado === 'suspendido' || u.estado === 'bloqueado' || u.estado === 'inactivo';
      const matchesStatus = !statusFilter
        || (statusFilter === 'suspended' ? isSuspended : !isSuspended);
      return matchesSearch && matchesStatus;
    });
  }, [users, search, statusFilter]);

  const activeItems = useMemo(() => {
    if (tab === 'usuarios') return filteredUsers;
    if (tab === 'negocios') return businesses;
    return offers;
  }, [tab, filteredUsers, businesses, offers]);

  const totalPages = Math.max(1, Math.ceil(activeItems.length / PAGE_SIZE));
  const pagedUsers = filteredUsers.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const pagedBusinesses = businesses.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const pagedOffers = offers.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const filters: FilterConfig[] = [
    {
      id: 'status',
      label: 'Estado',
      value: statusFilter,
      options: [
        { value: 'enabled', label: 'Habilitados' },
        { value: 'suspended', label: 'Suspendidos' },
      ],
    },
  ];

  const openAction = (item: PendingAction) => {
    setReason('');
    setPendingAction(item);
  };

  const handleConfirm = async () => {
    if (!pendingAction || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const cleanReason = reason.trim() || null;
      const isSuspend = pendingAction.action === 'suspend';

      if (pendingAction.entityType === 'usuarios') {
        await setAdminUserStatus({
          userId: pendingAction.id,
          status: isSuspend ? 'suspendido' : 'activo',
          reason: isSuspend ? cleanReason : null,
        });
      } else if (pendingAction.entityType === 'negocios') {
        await setAdminBusinessPublication(
          pendingAction.id,
          isSuspend ? 'suspended' : 'published',
          isSuspend ? cleanReason : null,
        );
      } else {
        await setAdminOfferVisibility(
          pendingAction.id,
          isSuspend ? 'suspended' : 'published',
          isSuspend ? cleanReason : null,
        );
      }

      const label = entitySingular(pendingAction.entityType);
      const targetName = pendingAction.name;
      setPendingAction(null);
      setReason('');
      await loadData();
      void showAdminSuccess(
        isSuspend
          ? `El ${label} "${targetName}" quedó suspendido y oculto de la aplicación.`
          : `El ${label} "${targetName}" fue habilitado nuevamente.`,
        isSuspend ? 'Suspensión aplicada' : 'Habilitación aplicada',
      );
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'No fue posible actualizar el estado.');
      setPendingAction(null);
    } finally {
      setSubmitting(false);
    }
  };

  const renderStateAction = (
    entityType: ControlTab,
    id: string,
    name: string,
    isSuspended: boolean,
    disabled = false,
    disabledTitle?: string,
  ) => (
    <button
      type="button"
      className={`table-row-pill-btn ${isSuspended ? 'success' : 'danger'}`}
      disabled={disabled}
      title={disabled ? disabledTitle : undefined}
      onClick={() => openAction({
        entityType,
        id,
        name,
        action: isSuspended ? 'enable' : 'suspend',
      })}
    >
      {isSuspended ? <CheckCircle2 size={14} /> : <Ban size={14} />}
      <span>{isSuspended ? 'Habilitar' : 'Suspender'}</span>
    </button>
  );

  const userColumns: DataTableColumn<AdminUser>[] = [
    {
      key: 'usuario',
      header: 'Usuario',
      render: (u) => (
        <div className="user-cell">
          <div className="user-cell-info">
            <span className="user-cell-name">{u.nombreCompleto}</span>
            <span className="user-cell-email">{u.email}</span>
          </div>
        </div>
      ),
    },
    {
      key: 'plan',
      header: 'Plan',
      render: (u) => <span style={{ textTransform: 'capitalize' }}>{u.planId}</span>,
    },
    {
      key: 'estado',
      header: 'Estado',
      render: (u) => <StatusBadge status={u.estado} />,
    },
    {
      key: 'registro',
      header: 'Registro',
      render: (u) => <span>{formatDate(u.fechaRegistro)}</span>,
    },
    {
      key: 'acciones',
      header: 'Acción',
      align: 'right',
      render: (u) => {
        const isSelf = profile?.id === u.id;
        const isSuspended = u.estado === 'suspendido' || u.estado === 'bloqueado' || u.estado === 'inactivo';
        return renderStateAction(
          'usuarios',
          u.id,
          u.nombreCompleto,
          isSuspended,
          isSelf,
          'No puedes suspender tu propia cuenta',
        );
      },
    },
  ];

  const businessColumns: DataTableColumn<AdminBusinessControlItem>[] = [
    {
      key: 'negocio',
      header: 'Negocio',
      render: (b) => (
        <div className="user-cell-info">
          <span className="user-cell-name">{b.displayName}</span>
          <span className="user-cell-email">{b.city || 'Sin ciudad'} · {b.offersCount} oferta(s)</span>
        </div>
      ),
    },
    {
      key: 'owner',
      header: 'Propietario',
      render: (b) => (
        <div className="user-cell-info">
          <span className="user-cell-name">{b.ownerName}</span>
          <span className="user-cell-email">{b.ownerEmail}</span>
        </div>
      ),
    },
    {
      key: 'estado',
      header: 'Estado',
      render: (b) => (
        <div className="user-cell-info">
          <StatusBadge status={mapPublicationBadge(b.publicationStatus)} />
          {b.publicationStatus === 'suspended' && b.suspensionReason ? (
            <span className="user-cell-email">Motivo: {b.suspensionReason}</span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'actualizado',
      header: 'Actualizado',
      render: (b) => <span>{formatDate(b.updatedAt)}</span>,
    },
    {
      key: 'acciones',
      header: 'Acción',
      align: 'right',
      render: (b) => {
        const isSuspended = b.publicationStatus === 'suspended' || b.publicationStatus === 'paused' || !b.isAvailable;
        return renderStateAction('negocios', b.id, b.displayName, isSuspended);
      },
    },
  ];

  const offerColumns: DataTableColumn<AdminOfferControlItem>[] = [
    {
      key: 'titulo',
      header: tab === 'productos' ? 'Producto' : 'Servicio',
      render: (o) => (
        <div className="user-cell-info">
          <span className="user-cell-name">{o.title}</span>
          <span className="user-cell-email">{o.businessName}</span>
        </div>
      ),
    },
    {
      key: 'owner',
      header: 'Propietario',
      render: (o) => (
        <div className="user-cell-info">
          <span className="user-cell-name">{o.ownerName}</span>
          <span className="user-cell-email">{o.ownerEmail}</span>
        </div>
      ),
    },
    {
      key: 'precio',
      header: 'Precio',
      render: (o) => (
        <span>
          {o.basePriceAmount !== null ? formatCurrencyCOP(Number(o.basePriceAmount)) : 'A convenir'}
        </span>
      ),
    },
    {
      key: 'estado',
      header: 'Estado',
      render: (o) => (
        <div className="user-cell-info">
          <StatusBadge status={mapPublicationBadge(o.status)} />
          {o.status === 'suspended' && o.suspensionReason ? (
            <span className="user-cell-email">Motivo: {o.suspensionReason}</span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'acciones',
      header: 'Acción',
      align: 'right',
      render: (o) => {
        const isSuspended = o.status === 'suspended' || o.status === 'paused' || !o.isAvailable;
        return renderStateAction(tab, o.id, o.title, isSuspended);
      },
    },
  ];

  return (
    <div>
      <div className="page-toolbar">
        <div className="page-toolbar-heading">
          <span className="page-toolbar-title">Control de Estado</span>
          <span className="page-toolbar-subtitle">
            Suspende o habilita usuarios, negocios, productos y servicios visibles en la plataforma
          </span>
        </div>
      </div>

      {error ? <p className="page-toolbar-subtitle" style={{ color: '#DC2626', marginBottom: 12 }}>{error}</p> : null}

      <div className="recipient-mode-tabs" style={{ marginBottom: 20 }}>
        {TABS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              className={`recipient-mode-tab ${tab === item.id ? 'active' : ''}`}
              onClick={() => handleTabChange(item.id)}
            >
              <Icon size={15} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      <FilterBar
        searchValue={search}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        searchPlaceholder={
          tab === 'usuarios'
            ? 'Buscar usuario por nombre o correo...'
            : tab === 'negocios'
              ? 'Buscar negocio, propietario o ciudad...'
              : `Buscar ${entitySingular(tab)}, negocio o propietario...`
        }
        filters={filters}
        onFilterChange={(_, val) => {
          setStatusFilter(val);
          setPage(1);
        }}
      />

      {loading ? (
        <div className="panel-card" style={{ padding: 24, textAlign: 'center' }}>
          <span className="page-toolbar-subtitle">Cargando {tab}...</span>
        </div>
      ) : (
        <>
          {tab === 'usuarios' && (
            <DataTable
              columns={userColumns}
              data={pagedUsers}
              keyExtractor={(u) => u.id}
              emptyMessage="No se encontraron usuarios con esos filtros."
            />
          )}
          {tab === 'negocios' && (
            <DataTable
              columns={businessColumns}
              data={pagedBusinesses}
              keyExtractor={(b) => b.id}
              emptyMessage="No se encontraron negocios con esos filtros."
            />
          )}
          {(tab === 'productos' || tab === 'servicios') && (
            <DataTable
              columns={offerColumns}
              data={pagedOffers}
              keyExtractor={(o) => o.id}
              emptyMessage={`No se encontraron ${tab} con esos filtros.`}
            />
          )}
          <Pagination
            currentPage={page}
            totalPages={totalPages}
            totalItems={activeItems.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        </>
      )}

      <ConfirmDialog
        open={Boolean(pendingAction)}
        title={
          pendingAction
            ? `${pendingAction.action === 'suspend' ? 'Suspender' : 'Habilitar'} ${entitySingular(pendingAction.entityType)}`
            : ''
        }
        description={
          pendingAction?.action === 'suspend'
            ? `¿Seguro que deseas suspender "${pendingAction.name}"? ${
              pendingAction.entityType === 'usuarios'
                ? 'Su cuenta quedará suspendida y no podrá iniciar sesión hasta que lo habilites.'
                : 'Dejará de mostrarse en la aplicación pública hasta que lo habilites.'
            }`
            : `¿Seguro que deseas habilitar "${pendingAction?.name ?? ''}" nuevamente?`
        }
        confirmLabel={
          submitting
            ? 'Guardando...'
            : pendingAction?.action === 'suspend'
              ? 'Sí, suspender'
              : 'Sí, habilitar'
        }
        tone={pendingAction?.action === 'suspend' ? 'danger' : 'default'}
        onConfirm={() => void handleConfirm()}
        onCancel={() => {
          if (!submitting) {
            setPendingAction(null);
            setReason('');
          }
        }}
      >
        {pendingAction?.action === 'suspend' ? (
          <div style={{ width: '100%', marginTop: 8 }}>
            <label
              htmlFor="suspension-reason-input"
              className="form-field-label"
              style={{ display: 'block', textAlign: 'left', marginBottom: 6 }}
            >
              Motivo de suspensión (opcional)
            </label>
            <textarea
              id="suspension-reason-input"
              className="form-field-input"
              rows={3}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Ej: Incumplimiento de políticas o solicitud del propietario"
              style={{ width: '100%', resize: 'vertical' }}
            />
          </div>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
