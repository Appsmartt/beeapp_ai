'use client';

import { useEffect, useState } from 'react';
import { BadgeCheck, ExternalLink, FileText, ShieldCheck, ShieldX, Store, UserCheck } from 'lucide-react';
import {
  getAdminVerificationDocumentUrl,
  listAdminBusinessVerifications,
  listAdminProfileVerifications,
  reviewAdminBusinessVerification,
  reviewAdminProfileVerification,
  type AdminBusinessVerificationDecision,
  type AdminBusinessVerificationRequest,
  type AdminProfileVerificationDecision,
  type AdminProfileVerificationRequest,
} from '@beeapp/api-client';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import { showAdminSuccess } from '@/components/admin/AdminInfoDialog';
import DataTable, { type DataTableColumn } from '@/components/admin/DataTable';
import { formatDate } from '@/lib/admin/format';

type VerificationTab = 'cuentas' | 'negocios';

const BUSINESS_STATUS_OPTIONS = [
  { value: 'pending_review', label: 'Pendientes' },
  { value: 'verified', label: 'Aprobadas' },
  { value: 'rejected', label: 'Rechazadas' },
  { value: 'requires_correction', label: 'Por corregir' },
  { value: 'suspended', label: 'Revocadas' },
  { value: '', label: 'Todas' },
];

const PROFILE_STATUS_OPTIONS = [
  { value: 'en_revision', label: 'En revisión' },
  { value: 'verificado', label: 'Verificadas' },
  { value: 'rechazado', label: 'Rechazadas' },
  { value: '', label: 'Todas' },
];

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  pending_review: { label: 'Pendiente', className: 'status-badge-warning' },
  en_revision: { label: 'En revisión', className: 'status-badge-warning' },
  verified: { label: 'Aprobada', className: 'status-badge-success' },
  verificado: { label: 'Verificada', className: 'status-badge-success' },
  rejected: { label: 'Rechazada', className: 'status-badge-error' },
  rechazado: { label: 'Rechazada', className: 'status-badge-error' },
  requires_correction: { label: 'Por corregir', className: 'status-badge-info' },
  suspended: { label: 'Revocada', className: 'status-badge-error' },
  no_solicitado: { label: 'Cancelada / Sin solicitud', className: 'status-badge-neutral' },
  draft: { label: 'Borrador', className: 'status-badge-neutral' },
};

const BUSINESS_ACTION_META: Record<AdminBusinessVerificationDecision, {
  title: string;
  description: string;
  confirmLabel: string;
  tone: 'default' | 'danger';
  needsReason: boolean;
}> = {
  approve: {
    title: 'Aprobar verificación',
    description: 'El negocio mostrará el check de verificado en la app.',
    confirmLabel: 'Aprobar',
    tone: 'default',
    needsReason: false,
  },
  reject: {
    title: 'Rechazar solicitud',
    description: 'El negocio no tendrá check. El dueño verá tu comentario y podrá corregir la solicitud.',
    confirmLabel: 'Rechazar',
    tone: 'danger',
    needsReason: true,
  },
  request_correction: {
    title: 'Pedir corrección',
    description: 'El negocio no tendrá check. El dueño verá tu comentario y podrá reenviar la solicitud.',
    confirmLabel: 'Pedir corrección',
    tone: 'danger',
    needsReason: true,
  },
  revoke: {
    title: 'Revocar verificación',
    description: 'El negocio perderá el check de verificado en la app.',
    confirmLabel: 'Revocar',
    tone: 'danger',
    needsReason: false,
  },
};

const PROFILE_ACTION_META: Record<AdminProfileVerificationDecision, {
  title: string;
  description: string;
  confirmLabel: string;
  tone: 'default' | 'danger';
  needsReason: boolean;
}> = {
  approve: {
    title: 'Aprobar Buddy Verify',
    description: 'La cuenta recibirá la insignia azul de verificado y una notificación.',
    confirmLabel: 'Aprobar cuenta',
    tone: 'default',
    needsReason: false,
  },
  reject: {
    title: 'Rechazar solicitud',
    description: 'El usuario verá el motivo en la app móvil y podrá subir nuevos documentos para reenviar.',
    confirmLabel: 'Rechazar',
    tone: 'danger',
    needsReason: true,
  },
  revoke: {
    title: 'Revocar verificación',
    description: 'La cuenta perderá la insignia azul de verificado y se le notificará el cambio.',
    confirmLabel: 'Revocar',
    tone: 'danger',
    needsReason: false,
  },
};

function RequestStatus({ status }: { status: string }) {
  const config = STATUS_BADGE[status] ?? {
    label: status,
    className: 'status-badge-neutral',
  };

  return (
    <span className={`status-badge ${config.className}`}>
      <span className="status-badge-dot" />
      {config.label}
    </span>
  );
}

function applicantLabel(type: string | null): string {
  if (type === 'legal') return 'Jurídica';
  if (type === 'natural') return 'Natural';
  return 'Sin dato';
}

function displayDate(value: string | null): string {
  if (!value) return 'Sin fecha';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return 'Sin fecha';
  return formatDate(value);
}

function ProfileVerificationsTab({ onReviewed }: { onReviewed?: () => void }) {
  const [status, setStatus] = useState('en_revision');
  const [items, setItems] = useState<AdminProfileVerificationRequest[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState('');
  const [action, setAction] = useState<AdminProfileVerificationDecision | null>(null);
  const [reason, setReason] = useState('');
  const [dialogError, setDialogError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [docError, setDocError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoadError('');
    listAdminProfileVerifications(status)
      .then((rows) => {
        if (!active) return;
        setItems(rows);
        setSelectedId((current) => (
          current && rows.some((row) => row.user_id === current) ? current : (rows[0]?.user_id ?? null)
        ));
      })
      .catch((error: unknown) => {
        if (!active) return;
        setItems([]);
        setSelectedId(null);
        setLoadError(
          error instanceof Error
            ? error.message
            : 'No fue posible cargar las solicitudes de cuentas.',
        );
      });

    return () => {
      active = false;
    };
  }, [reloadKey, status]);

  const selected = items.find((item) => item.user_id === selectedId) ?? null;
  const actionMeta = action ? PROFILE_ACTION_META[action] : null;
  const canApproveOrReject = Boolean(
    selected
    && (selected.verification_status === 'en_revision' || selected.verification_status === 'rechazado'),
  );
  const canRevoke = selected?.verification_status === 'verificado';

  const openAction = (next: AdminProfileVerificationDecision) => {
    setAction(next);
    setReason('');
    setDialogError('');
  };

  const confirmAction = async () => {
    if (!selected || !action || !actionMeta || isSaving) return;
    if (actionMeta.needsReason && !reason.trim()) {
      setDialogError('Escribe el motivo para que el usuario sepa qué corregir.');
      return;
    }

    setIsSaving(true);
    setDialogError('');
    try {
      await reviewAdminProfileVerification({
        userId: selected.user_id,
        decision: action,
        reason: reason.trim() || null,
      });
      setAction(null);
      setReloadKey((value) => value + 1);
      onReviewed?.();
      void showAdminSuccess(
        action === 'approve'
          ? `La cuenta de "${selected.full_name}" quedó verificada y se envió notificación.`
          : action === 'reject'
            ? `La solicitud de "${selected.full_name}" fue rechazada y se envió notificación.`
            : `Se revocó la verificación de "${selected.full_name}".`,
        'Buddy Verify actualizado',
      );
    } catch (error: unknown) {
      setDialogError(
        error instanceof Error ? error.message : 'No fue posible guardar la revisión.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const openDocument = async (bucket: string | null, path: string | null) => {
    if (!bucket || !path) {
      setDocError('Este archivo no tiene ruta de almacenamiento disponible.');
      return;
    }
    setDocError('');
    try {
      const url = await getAdminVerificationDocumentUrl(bucket, path);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (error: unknown) {
      setDocError(
        error instanceof Error ? error.message : 'No fue posible abrir el documento.',
      );
    }
  };

  const columns: DataTableColumn<AdminProfileVerificationRequest>[] = [
    {
      key: 'usuario',
      header: 'Usuario',
      render: (row) => (
        <div className="table-user-name-col">
          <span className="table-user-name">{row.full_name}</span>
          <span className="table-user-email">{row.email || 'Sin correo'}</span>
        </div>
      ),
    },
    {
      key: 'ocupacion',
      header: 'Ocupación / Teléfono',
      hideOnMobile: true,
      render: (row) => (
        <div className="table-user-name-col">
          <span className="table-user-name">{row.occupation || 'Sin ocupación'}</span>
          <span className="table-user-email">{row.phone_number || 'Sin teléfono'}</span>
        </div>
      ),
    },
    {
      key: 'documentos',
      header: 'Documentos',
      render: (row) => <span>{row.documents.length} archivo(s)</span>,
    },
    {
      key: 'estado',
      header: 'Estado',
      render: (row) => <RequestStatus status={row.verification_status} />,
    },
    {
      key: 'enviada',
      header: 'Enviada',
      hideOnMobile: true,
      render: (row) => displayDate(row.submitted_at),
    },
  ];

  return (
    <div>
      <div className="page-toolbar">
        <div className="page-toolbar-heading">
          <span className="page-toolbar-title">Solicitudes de cuentas (Buddy Verify)</span>
          <span className="page-toolbar-subtitle">
            Revisa los documentos cargados desde la app móvil y aprueba o rechaza la insignia azul.
          </span>
        </div>
        <select
          aria-label="Filtrar solicitudes de cuentas por estado"
          className="page-select"
          onChange={(event) => setStatus(event.target.value)}
          value={status}
        >
          {PROFILE_STATUS_OPTIONS.map((option) => (
            <option key={option.value || 'all'} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      {loadError ? (
        <p className="confirm-dialog-description" style={{ color: '#DC2626' }}>{loadError}</p>
      ) : null}

      <div className="panel-card" style={{ marginBottom: 16 }}>
        <DataTable
          columns={columns}
          data={items}
          emptyMessage="No hay solicitudes de Buddy Verify en este estado."
          keyExtractor={(row) => row.user_id}
          onRowClick={(row) => {
            setSelectedId(row.user_id);
            setDocError('');
          }}
        />
      </div>

      <div className="panel-card">
        <span className="panel-card-title">Detalle de la solicitud</span>
        {selected ? (
          <>
            <div className="detail-rows">
              <div className="detail-row">
                <span className="detail-row-label">Usuario</span>
                <span className="detail-row-value">
                  {selected.full_name}
                  {selected.email ? ` · ${selected.email}` : ''}
                </span>
              </div>
              <div className="detail-row">
                <span className="detail-row-label">Teléfono</span>
                <span className="detail-row-value">{selected.phone_number || 'Sin dato'}</span>
              </div>
              <div className="detail-row">
                <span className="detail-row-label">Ocupación</span>
                <span className="detail-row-value">{selected.occupation || 'Sin dato'}</span>
              </div>
              <div className="detail-row">
                <span className="detail-row-label">Estado</span>
                <span className="detail-row-value">
                  <RequestStatus status={selected.verification_status} />
                </span>
              </div>
              <div className="detail-row">
                <span className="detail-row-label">Nota del solicitante</span>
                <span className="detail-row-value">{selected.note || 'Sin comentario'}</span>
              </div>
              <div className="detail-row">
                <span className="detail-row-label">Motivo de revisión</span>
                <span className="detail-row-value">{selected.review_reason || 'Sin comentario'}</span>
              </div>
              <div className="detail-row">
                <span className="detail-row-label">Enviada</span>
                <span className="detail-row-value">{displayDate(selected.submitted_at)}</span>
              </div>
              <div className="detail-row">
                <span className="detail-row-label">Revisada</span>
                <span className="detail-row-value">{displayDate(selected.reviewed_at)}</span>
              </div>
            </div>

            <div style={{ marginTop: 16 }}>
              <span className="detail-row-label" style={{ display: 'block', marginBottom: 8 }}>
                Documentos adjuntos ({selected.documents.length})
              </span>
              {selected.documents.length > 0 ? (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {selected.documents.map((doc) => (
                    <button
                      key={doc.file_id}
                      type="button"
                      className="table-row-pill-btn"
                      onClick={() => void openDocument(doc.bucket, doc.path)}
                    >
                      <FileText size={14} />
                      <span>
                        {doc.doc_type ? `${doc.doc_type}: ` : ''}{doc.name}
                      </span>
                      <ExternalLink size={12} />
                    </button>
                  ))}
                </div>
              ) : (
                <span className="detail-row-label">Sin documentos adjuntos</span>
              )}
              {docError ? (
                <p className="confirm-dialog-description" style={{ color: '#DC2626', marginTop: 8 }}>
                  {docError}
                </p>
              ) : null}
            </div>

            <div className="account-actions-row" style={{ marginTop: 18 }}>
              {canApproveOrReject ? (
                <>
                  <button className="confirm-dialog-btn-confirm" onClick={() => openAction('approve')} type="button">
                    <BadgeCheck size={14} />
                    <span>Aprobar cuenta</span>
                  </button>
                  <button className="confirm-dialog-btn-confirm danger" onClick={() => openAction('reject')} type="button">
                    <ShieldX size={14} />
                    <span>Rechazar</span>
                  </button>
                </>
              ) : null}
              {canRevoke ? (
                <button className="confirm-dialog-btn-confirm danger" onClick={() => openAction('revoke')} type="button">
                  <ShieldX size={14} />
                  <span>Revocar verificación</span>
                </button>
              ) : null}
            </div>
          </>
        ) : (
          <p className="confirm-dialog-description">Selecciona una solicitud para revisarla.</p>
        )}
      </div>

      <ConfirmDialog
        confirmLabel={isSaving ? 'Guardando…' : actionMeta?.confirmLabel}
        description={actionMeta?.description || ''}
        onCancel={() => {
          if (!isSaving) setAction(null);
        }}
        onConfirm={() => {
          void confirmAction();
        }}
        open={Boolean(action)}
        title={actionMeta?.title || ''}
        tone={actionMeta?.tone}
      >
        {actionMeta?.needsReason || action === 'revoke' ? (
          <div className="form-field">
            <label className="form-field-label">
              {actionMeta?.needsReason ? 'Motivo de rechazo (visible para el usuario)' : 'Motivo (opcional)'}
            </label>
            <textarea
              className="form-field-textarea"
              onChange={(event) => setReason(event.target.value)}
              rows={3}
              value={reason}
              placeholder="Ej. El documento está borroso o incompleto, por favor súbelo nuevamente."
            />
          </div>
        ) : null}
        {dialogError ? <p className="confirm-dialog-description" style={{ color: '#DC2626' }}>{dialogError}</p> : null}
      </ConfirmDialog>
    </div>
  );
}

function BusinessVerificationsTab({ onReviewed }: { onReviewed?: () => void }) {
  const [status, setStatus] = useState('pending_review');
  const [items, setItems] = useState<AdminBusinessVerificationRequest[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState('');
  const [action, setAction] = useState<AdminBusinessVerificationDecision | null>(null);
  const [reason, setReason] = useState('');
  const [dialogError, setDialogError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoadError('');
    listAdminBusinessVerifications(status)
      .then((rows) => {
        if (!active) return;
        setItems(rows);
        setSelectedId((current) => (
          current && rows.some((row) => row.id === current) ? current : (rows[0]?.id ?? null)
        ));
      })
      .catch((error: unknown) => {
        if (!active) return;
        setItems([]);
        setSelectedId(null);
        setLoadError(
          error instanceof Error
            ? error.message
            : 'No fue posible cargar las solicitudes.',
        );
      });

    return () => {
      active = false;
    };
  }, [reloadKey, status]);

  const selected = items.find((item) => item.id === selectedId) ?? null;
  const actionMeta = action ? BUSINESS_ACTION_META[action] : null;
  const canReview = selected
    && selected.verification_status !== 'verified'
    && selected.verification_status !== 'suspended';
  const canRevoke = selected?.verification_status === 'verified';

  const openAction = (next: AdminBusinessVerificationDecision) => {
    setAction(next);
    setReason('');
    setDialogError('');
  };

  const confirmAction = async () => {
    if (!selected || !action || !actionMeta || isSaving) return;
    if (actionMeta.needsReason && !reason.trim()) {
      setDialogError('Escribe un comentario para el dueño.');
      return;
    }

    setIsSaving(true);
    setDialogError('');
    try {
      await reviewAdminBusinessVerification({
        businessId: selected.id,
        decision: action,
        reason: reason.trim() || null,
      });
      setAction(null);
      setReloadKey((value) => value + 1);
      onReviewed?.();
      void showAdminSuccess('La revisión de verificación se guardó correctamente.', 'Verificación actualizada');
    } catch (error: unknown) {
      setDialogError(
        error instanceof Error
          ? error.message
          : 'No fue posible guardar la revisión.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const openPdf = async () => {
    if (!selected?.document_bucket || !selected.document_path) return;
    setPdfError('');
    try {
      const url = await getAdminVerificationDocumentUrl(
        selected.document_bucket,
        selected.document_path,
      );
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (error: unknown) {
      setPdfError(
        error instanceof Error
          ? error.message
          : 'No fue posible abrir el PDF.',
      );
    }
  };

  const columns: DataTableColumn<AdminBusinessVerificationRequest>[] = [
    {
      key: 'negocio',
      header: 'Negocio',
      render: (row) => (
        <div className="table-user-name-col">
          <span className="table-user-name">{row.display_name}</span>
          <span className="table-user-email">{row.city || 'Sin ciudad'}</span>
        </div>
      ),
    },
    {
      key: 'dueno',
      header: 'Dueño',
      render: (row) => (
        <div className="table-user-name-col">
          <span className="table-user-name">{row.owner_name}</span>
          <span className="table-user-email">{row.owner_email || 'Sin correo'}</span>
        </div>
      ),
    },
    {
      key: 'estado',
      header: 'Estado',
      render: (row) => <RequestStatus status={row.verification_status} />,
    },
    {
      key: 'enviada',
      header: 'Enviada',
      hideOnMobile: true,
      render: (row) => displayDate(row.submitted_at),
    },
  ];

  return (
    <div>
      <div className="page-toolbar">
        <div className="page-toolbar-heading">
          <span className="page-toolbar-title">Solicitudes de negocios</span>
          <span className="page-toolbar-subtitle">
            Aprueba una solicitud para mostrar el check de negocio verificado en la app.
          </span>
        </div>
        <select
          aria-label="Filtrar solicitudes por estado"
          className="page-select"
          onChange={(event) => setStatus(event.target.value)}
          value={status}
        >
          {BUSINESS_STATUS_OPTIONS.map((option) => (
            <option key={option.value || 'all'} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      {loadError ? (
        <p className="confirm-dialog-description">{loadError}</p>
      ) : null}

      <div className="panel-card" style={{ marginBottom: 16 }}>
        <DataTable
          columns={columns}
          data={items}
          emptyMessage="No hay solicitudes en este estado."
          keyExtractor={(row) => row.id}
          onRowClick={(row) => {
            setSelectedId(row.id);
            setPdfError('');
          }}
        />
      </div>

      <div className="panel-card">
        <span className="panel-card-title">Detalle de la solicitud</span>
        {selected ? (
          <>
            <div className="detail-rows">
              <div className="detail-row">
                <span className="detail-row-label">Negocio</span>
                <span className="detail-row-value">{selected.display_name}</span>
              </div>
              <div className="detail-row">
                <span className="detail-row-label">Dueño</span>
                <span className="detail-row-value">
                  {selected.owner_name}
                  {selected.owner_email ? ` · ${selected.owner_email}` : ''}
                </span>
              </div>
              <div className="detail-row">
                <span className="detail-row-label">Estado</span>
                <span className="detail-row-value">
                  <RequestStatus status={selected.verification_status} />
                </span>
              </div>
              <div className="detail-row">
                <span className="detail-row-label">Tipo de persona</span>
                <span className="detail-row-value">{applicantLabel(selected.applicant_type)}</span>
              </div>
              <div className="detail-row">
                <span className="detail-row-label">Nombre o razón social</span>
                <span className="detail-row-value">{selected.legal_name || 'Sin dato'}</span>
              </div>
              <div className="detail-row">
                <span className="detail-row-label">Identificación</span>
                <span className="detail-row-value">{selected.tax_id || 'Sin dato'}</span>
              </div>
              <div className="detail-row">
                <span className="detail-row-label">Dirección</span>
                <span className="detail-row-value">{selected.business_address || 'Sin dato'}</span>
              </div>
              <div className="detail-row">
                <span className="detail-row-label">Nota del dueño</span>
                <span className="detail-row-value">{selected.review_note || 'Sin nota'}</span>
              </div>
              <div className="detail-row">
                <span className="detail-row-label">Comentario de revisión</span>
                <span className="detail-row-value">{selected.review_reason_text || 'Sin comentario'}</span>
              </div>
              <div className="detail-row">
                <span className="detail-row-label">Enviada</span>
                <span className="detail-row-value">{displayDate(selected.submitted_at)}</span>
              </div>
              <div className="detail-row">
                <span className="detail-row-label">Revisada</span>
                <span className="detail-row-value">{displayDate(selected.reviewed_at)}</span>
              </div>
            </div>

            <div className="account-actions-row" style={{ marginTop: 16 }}>
              {selected.document_bucket && selected.document_path ? (
                <button className="table-row-pill-btn" style={{ maxWidth: '100%', overflow: 'hidden' }} onClick={() => void openPdf()} type="button">
                  <FileText size={14} style={{ flexShrink: 0 }} />
                  <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{selected.document_name || 'Ver PDF'}</span>
                </button>
              ) : (
                <span className="detail-row-label">Sin PDF de soporte</span>
              )}
            </div>
            {pdfError ? <p className="confirm-dialog-description">{pdfError}</p> : null}

            <div className="account-actions-row" style={{ marginTop: 16 }}>
              {canReview ? (
                <>
                  <button className="confirm-dialog-btn-confirm" onClick={() => openAction('approve')} type="button">
                    <ShieldCheck size={14} />
                    <span>Aprobar</span>
                  </button>
                  <button className="confirm-dialog-btn-cancel" onClick={() => openAction('request_correction')} type="button">
                    <span>Pedir corrección</span>
                  </button>
                  <button className="confirm-dialog-btn-confirm danger" onClick={() => openAction('reject')} type="button">
                    <ShieldX size={14} />
                    <span>Rechazar</span>
                  </button>
                </>
              ) : null}
              {canRevoke ? (
                <button className="confirm-dialog-btn-confirm danger" onClick={() => openAction('revoke')} type="button">
                  <ShieldX size={14} />
                  <span>Revocar verificación</span>
                </button>
              ) : null}
            </div>
          </>
        ) : (
          <p className="confirm-dialog-description">Selecciona una solicitud para revisarla.</p>
        )}
      </div>

      <ConfirmDialog
        confirmLabel={isSaving ? 'Guardando…' : actionMeta?.confirmLabel}
        description={actionMeta?.description || ''}
        onCancel={() => {
          if (!isSaving) setAction(null);
        }}
        onConfirm={() => {
          void confirmAction();
        }}
        open={Boolean(action)}
        title={actionMeta?.title || ''}
        tone={actionMeta?.tone}
      >
        {actionMeta?.needsReason || action === 'revoke' ? (
          <div className="form-field">
            <label className="form-field-label">
              {actionMeta?.needsReason ? 'Comentario para el dueño' : 'Comentario (opcional)'}
            </label>
            <textarea
              className="form-field-textarea"
              onChange={(event) => setReason(event.target.value)}
              rows={3}
              value={reason}
            />
          </div>
        ) : null}
        {dialogError ? <p className="confirm-dialog-description">{dialogError}</p> : null}
      </ConfirmDialog>
    </div>
  );
}

export default function VerificacionesPage() {
  const [tab, setTab] = useState<VerificationTab>('cuentas');
  const [pendingCounts, setPendingCounts] = useState<{ cuentas: number; negocios: number }>({
    cuentas: 0,
    negocios: 0,
  });
  const [countsTick, setCountsTick] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([
      listAdminProfileVerifications('en_revision').catch(() => []),
      listAdminBusinessVerifications('pending_review').catch(() => []),
    ]).then(([profiles, businesses]) => {
      if (!active) return;
      setPendingCounts({
        cuentas: profiles.length,
        negocios: businesses.length,
      });
    });

    return () => {
      active = false;
    };
  }, [countsTick]);

  const refreshCounts = () => setCountsTick((value) => value + 1);

  return (
    <div>
      <div className="recipient-mode-tabs" style={{ marginBottom: 20 }}>
        <button
          type="button"
          className={`recipient-mode-tab ${tab === 'cuentas' ? 'active' : ''}`}
          onClick={() => setTab('cuentas')}
        >
          <UserCheck size={15} />
          <span>Cuentas (Buddy Verify)</span>
          {pendingCounts.cuentas > 0 ? (
            <span className="status-badge status-badge-warning" style={{ marginLeft: 4 }}>
              {pendingCounts.cuentas}
            </span>
          ) : null}
        </button>
        <button
          type="button"
          className={`recipient-mode-tab ${tab === 'negocios' ? 'active' : ''}`}
          onClick={() => setTab('negocios')}
        >
          <Store size={15} />
          <span>Negocios</span>
          {pendingCounts.negocios > 0 ? (
            <span className="status-badge status-badge-warning" style={{ marginLeft: 4 }}>
              {pendingCounts.negocios}
            </span>
          ) : null}
        </button>
      </div>

      {tab === 'cuentas' ? (
        <ProfileVerificationsTab onReviewed={refreshCounts} />
      ) : (
        <BusinessVerificationsTab onReviewed={refreshCounts} />
      )}
    </div>
  );
}
