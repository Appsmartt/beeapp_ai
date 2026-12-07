'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Search, Shield, UserCheck, UserMinus, UserPlus } from 'lucide-react';
import { listAdminStaff, listAdminUsers, setAdminStaff, type AdminStaffMember } from '@beeapp/api-client';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import { showAdminSuccess } from '@/components/admin/AdminInfoDialog';
import { toAdminUser } from '@/lib/admin/mapRecords';
import { useAuth } from '@/lib/auth/AuthProvider';

const PERMISSIONS = [
  ['usuarios', 'Usuarios'],
  ['verificaciones', 'Verificaciones'],
  ['suscripciones', 'Suscripciones'],
  ['notificaciones', 'Notificaciones'],
  ['configuracion', 'Configuración'],
  ['costos', 'Costos'],
  ['reportes', 'Reportes'],
  ['control_estado', 'Control de Estado'],
  ['categorias', 'Categorías'],
  ['equipo', 'Equipo'],
] as const;

const PERMISSION_LABELS = new Map<string, string>(PERMISSIONS);

type SelectedPerson = {
  id: string;
  name: string;
  email: string;
};

function normalizeRoleValue(raw: string): 'USER' | 'ADMIN' | 'SUPERADMIN' {
  const upper = String(raw || '').toUpperCase();
  if (upper === 'SUPER_ADMIN' || upper === 'SUPERADMIN') return 'SUPERADMIN';
  if (upper === 'ADMIN') return 'ADMIN';
  return 'USER';
}

function roleLabel(raw: string): string {
  const normalized = normalizeRoleValue(raw);
  if (normalized === 'SUPERADMIN') return 'Superadministrador';
  if (normalized === 'ADMIN') return 'Administrador';
  return 'Usuario';
}

export default function EquipoPage() {
  const { profile } = useAuth();
  const [staff, setStaff] = useState<AdminStaffMember[]>([]);
  const [loadingStaff, setLoadingStaff] = useState(true);

  const [search, setSearch] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchExecuted, setSearchExecuted] = useState(false);
  const [found, setFound] = useState<SelectedPerson[]>([]);

  const [selectedPerson, setSelectedPerson] = useState<SelectedPerson | null>(null);
  const [role, setRole] = useState<'USER' | 'ADMIN' | 'SUPERADMIN'>('ADMIN');
  const [permissions, setPermissions] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [removeTarget, setRemoveTarget] = useState<AdminStaffMember | null>(null);
  const [removing, setRemoving] = useState(false);

  const loadStaff = useCallback(async () => {
    setLoadingStaff(true);
    try {
      const list = await listAdminStaff();
      setStaff(list);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'No fue posible cargar el equipo.');
    } finally {
      setLoadingStaff(false);
    }
  }, []);

  useEffect(() => {
    void loadStaff();
  }, [loadStaff]);

  const staffById = useMemo(() => new Map(staff.map((m) => [m.id, m])), [staff]);

  const selectPerson = (person: SelectedPerson) => {
    setError('');
    setSelectedPerson(person);
    const existingStaff = staffById.get(person.id);
    if (existingStaff) {
      setRole(normalizeRoleValue(existingStaff.role));
      setPermissions(existingStaff.permissions ?? []);
    } else {
      setRole('ADMIN');
      setPermissions([]);
    }
  };

  const handleSearch = async () => {
    const query = search.trim();
    setError('');
    setSearching(true);
    setSearchExecuted(true);
    try {
      const result = await listAdminUsers({ search: query, page: 1, pageSize: 10 });
      setFound(
        result.items.map(toAdminUser).map((user) => ({
          id: user.id,
          name: user.nombreCompleto,
          email: user.email,
        })),
      );
    } catch (searchError) {
      setError(searchError instanceof Error ? searchError.message : 'No se pudo buscar usuarios.');
      setFound([]);
    } finally {
      setSearching(false);
    }
  };

  const handleSave = async () => {
    if (!selectedPerson) {
      setError('Primero busca y selecciona a una persona de la lista.');
      return;
    }
    if (saving) return;

    setError('');
    setSaving(true);
    try {
      const nextPermissions = role === 'ADMIN' ? permissions : [];
      await setAdminStaff({
        userId: selectedPerson.id,
        role,
        permissions: nextPermissions,
      });
      await loadStaff();
      const targetName = selectedPerson.name;
      const savedRoleLabel = roleLabel(role);
      if (role === 'USER') {
        setSelectedPerson(null);
        setPermissions([]);
      }
      void showAdminSuccess(
        `Se actualizó a "${targetName}" con el rol de ${savedRoleLabel}.`,
        'Rol actualizado',
      );
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'No se pudo cambiar el rol.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmRemove = async () => {
    if (!removeTarget || removing) return;
    setRemoving(true);
    setError('');
    try {
      await setAdminStaff({
        userId: removeTarget.id,
        role: 'USER',
        permissions: [],
      });
      const removedName = removeTarget.name;
      if (selectedPerson?.id === removeTarget.id) {
        setSelectedPerson(null);
        setPermissions([]);
      }
      setRemoveTarget(null);
      await loadStaff();
      void showAdminSuccess(
        `Se retiró el acceso administrativo a "${removedName}".`,
        'Acceso retirado',
      );
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : 'No se pudo retirar el rol.');
      setRemoveTarget(null);
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="page-toolbar">
        <div className="page-toolbar-heading">
          <span className="page-toolbar-title">Equipo administrativo</span>
          <span className="page-toolbar-subtitle">
            Gestiona quién tiene acceso al panel de control y qué módulos puede ver cada administrador
          </span>
        </div>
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

      {/* Lista de administradores actuales */}
      <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <span className="panel-card-title">Administradores actuales ({staff.length})</span>
        {loadingStaff ? (
          <p className="page-toolbar-subtitle">Cargando equipo...</p>
        ) : staff.length === 0 ? (
          <p className="page-toolbar-subtitle">No hay administradores registrados.</p>
        ) : (
          staff.map((member) => {
            const isSelected = selectedPerson?.id === member.id;
            const isSelf = profile?.id === member.id;
            const normalized = normalizeRoleValue(member.role);
            const permText = normalized === 'SUPERADMIN'
              ? 'Acceso total a todos los módulos'
              : member.permissions.length > 0
                ? member.permissions.map((p) => PERMISSION_LABELS.get(p) ?? p).join(', ')
                : 'Acceso general sin restricciones';

            return (
              <div
                key={member.id}
                className="feature-edit-row"
                style={{
                  borderColor: isSelected ? '#6025d2' : undefined,
                  backgroundColor: isSelected ? '#F5F0FF' : undefined,
                  flexWrap: 'wrap',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 200 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 600, fontSize: 14, color: '#111827' }}>
                      {member.name || member.email}
                    </span>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        padding: '2px 8px',
                        borderRadius: 99,
                        backgroundColor: normalized === 'SUPERADMIN' ? '#EDE9FE' : '#E0F2FE',
                        color: normalized === 'SUPERADMIN' ? '#5B21B6' : '#0369A1',
                      }}
                    >
                      {roleLabel(member.role)}
                    </span>
                    {isSelf ? (
                      <span style={{ fontSize: 11, color: '#6B7280' }}>(Tú)</span>
                    ) : null}
                  </div>
                  <span style={{ fontSize: 12, color: '#6B7280' }}>
                    {member.email} · {permText}
                  </span>
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="table-row-pill-btn"
                    onClick={() => selectPerson({
                      id: member.id,
                      name: member.name || member.email,
                      email: member.email,
                    })}
                  >
                    <Shield size={13} />
                    <span>Editar rol</span>
                  </button>
                  {!isSelf ? (
                    <button
                      type="button"
                      className="table-row-pill-btn danger"
                      onClick={() => setRemoveTarget(member)}
                    >
                      <UserMinus size={13} />
                      <span>Quitar acceso</span>
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Asignar o cambiar rol */}
      <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div>
          <span className="panel-card-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <UserPlus size={16} />
            Asignar o cambiar rol
          </span>
          <p className="form-hint" style={{ marginTop: 4 }}>
            Busca a un usuario registrado por nombre o correo, selecciónalo y elige su rol. Solo un Superadministrador puede guardar cambios de roles.
          </p>
        </div>

        <div className="feature-add-row">
          <div style={{ position: 'relative', flex: 1 }}>
            <input
              className="form-field-input"
              style={{ width: '100%' }}
              value={search}
              placeholder="Buscar por nombre o correo (ej. efrain@gmail.com)"
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void handleSearch();
                }
              }}
            />
          </div>
          <button
            className="confirm-dialog-btn-confirm"
            type="button"
            disabled={searching}
            onClick={() => void handleSearch()}
          >
            <Search size={14} style={{ marginRight: 6, verticalAlign: 'middle' }} />
            {searching ? 'Buscando...' : 'Buscar'}
          </button>
        </div>

        {searchExecuted && !searching && found.length === 0 ? (
          <p className="page-toolbar-subtitle">No encontramos usuarios que coincidan con &quot;{search.trim()}&quot;.</p>
        ) : null}

        {found.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="form-field-label">Resultados de búsqueda (haz clic para seleccionar):</span>
            {found.map((user) => {
              const isSelected = selectedPerson?.id === user.id;
              const existing = staffById.get(user.id);
              return (
                <button
                  key={user.id}
                  type="button"
                  className="feature-edit-row"
                  onClick={() => selectPerson(user)}
                  style={{
                    cursor: 'pointer',
                    borderColor: isSelected ? '#6025d2' : undefined,
                    backgroundColor: isSelected ? '#F5F0FF' : undefined,
                    justifyContent: 'space-between',
                  }}
                >
                  <span className="feature-edit-text">
                    {user.name} · {user.email}
                    {existing ? ` (${roleLabel(existing.role)})` : ''}
                  </span>
                  {isSelected ? (
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        fontSize: 12,
                        fontWeight: 600,
                        color: '#6025d2',
                      }}
                    >
                      <Check size={14} />
                      Seleccionado
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ) : null}

        {selectedPerson ? (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              padding: 14,
              borderRadius: 12,
              border: '1px solid #DDD6FE',
              backgroundColor: '#FAF8FF',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <UserCheck size={16} color="#6025d2" />
                <span style={{ fontWeight: 600, fontSize: 14, color: '#111827' }}>
                  Editando a: {selectedPerson.name} ({selectedPerson.email})
                </span>
              </div>
              <button
                type="button"
                className="table-row-pill-btn"
                onClick={() => {
                  setSelectedPerson(null);
                  setPermissions([]);
                }}
              >
                Limpiar selección
              </button>
            </div>

            <div className="form-field">
              <label className="form-field-label">Rol asignado</label>
              <select
                className="form-field-input"
                value={role}
                onChange={(event) => setRole(event.target.value as 'USER' | 'ADMIN' | 'SUPERADMIN')}
              >
                <option value="ADMIN">Administrador (con permisos por módulo)</option>
                <option value="SUPERADMIN">Superadministrador (acceso total)</option>
                <option value="USER">Usuario (sin acceso al panel admin)</option>
              </select>
            </div>

            {role === 'SUPERADMIN' ? (
              <p className="form-hint" style={{ color: '#5B21B6' }}>
                El rol <strong>Superadministrador</strong> tiene acceso completo a todos los módulos automáticamente.
              </p>
            ) : null}

            {role === 'USER' ? (
              <p className="form-hint" style={{ color: '#B91C1C' }}>
                Al guardar como <strong>Usuario</strong>, esta persona perderá acceso al panel administrativo.
              </p>
            ) : null}

            {role === 'ADMIN' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <span className="form-field-label">Módulos permitidos</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="table-row-pill-btn"
                      onClick={() => setPermissions(PERMISSIONS.map(([key]) => key))}
                    >
                      Seleccionar todos
                    </button>
                    <button
                      type="button"
                      className="table-row-pill-btn"
                      onClick={() => setPermissions([])}
                    >
                      Limpiar
                    </button>
                  </div>
                </div>
                <div className="feature-toggle-list">
                  {PERMISSIONS.map(([key, label]) => (
                    <label key={key} className="feature-edit-row" style={{ cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={permissions.includes(key)}
                        onChange={(event) => {
                          setPermissions((current) => (
                            event.target.checked
                              ? Array.from(new Set([...current, key]))
                              : current.filter((item) => item !== key)
                          ));
                        }}
                      />
                      <span className="feature-edit-text">{label}</span>
                    </label>
                  ))}
                </div>
              </div>
            ) : null}

            <button
              className="confirm-dialog-btn-confirm"
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
            >
              {saving ? 'Guardando...' : 'Guardar rol'}
            </button>
          </div>
        ) : (
          <p className="page-toolbar-subtitle">
            Selecciona un administrador arriba o busca un usuario para editar su rol y permisos.
          </p>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title="Quitar acceso administrativo"
        description={
          removeTarget
            ? `¿Seguro que deseas retirar el acceso al panel de control a "${removeTarget.name || removeTarget.email}"? Pasará a ser un usuario estándar.`
            : ''
        }
        confirmLabel={removing ? 'Retirando...' : 'Sí, quitar acceso'}
        tone="danger"
        onConfirm={() => void handleConfirmRemove()}
        onCancel={() => {
          if (!removing) setRemoveTarget(null);
        }}
      />
    </div>
  );
}
