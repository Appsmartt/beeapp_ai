'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  FolderTree,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
  Briefcase,
  Layers,
} from 'lucide-react';
import {
  deleteAdminCategory,
  listAdminCategories,
  saveAdminCategory,
  type AdminCategory,
} from '@beeapp/api-client';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import { showAdminSuccess } from '@/components/admin/AdminInfoDialog';
import StatusBadge from '@/components/admin/StatusBadge';

type TypeFilter = 'all' | 'products' | 'services';

const EMPTY_CATEGORY_FORM = {
  id: '',
  name: '',
  offerType: 'products',
  sortOrder: '10',
  active: true,
};

const EMPTY_ITEM_FORM = {
  id: '',
  name: '',
  sortOrder: '10',
  active: true,
};

function offerTypeLabel(type: string): string {
  if (type === 'products') return 'Productos';
  if (type === 'services') return 'Servicios';
  return 'Mixto';
}

export default function CategoriasPage() {
  const [rows, setRows] = useState<AdminCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');

  const [catForm, setCatForm] = useState(EMPTY_CATEGORY_FORM);
  const [savingCat, setSavingCat] = useState(false);

  const [itemForm, setItemForm] = useState(EMPTY_ITEM_FORM);
  const [savingItem, setSavingItem] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<AdminCategory | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await listAdminCategories();
      setRows(data);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'No fue posible cargar las categorías.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const parentCategories = useMemo(
    () => rows.filter((row) => !row.parentId),
    [rows],
  );

  const itemsByParent = useMemo(() => {
    const map = new Map<string, AdminCategory[]>();
    for (const row of rows) {
      if (!row.parentId) continue;
      const list = map.get(row.parentId) ?? [];
      list.push(row);
      map.set(row.parentId, list);
    }
    return map;
  }, [rows]);

  const filteredCategories = useMemo(() => {
    const query = search.trim().toLowerCase();
    return parentCategories.filter((cat) => {
      if (typeFilter !== 'all' && cat.offerType !== typeFilter) return false;
      if (!query) return true;
      if (cat.name.toLowerCase().includes(query)) return true;
      const children = itemsByParent.get(cat.id) ?? [];
      return children.some((child) => child.name.toLowerCase().includes(query));
    });
  }, [parentCategories, itemsByParent, typeFilter, search]);

  useEffect(() => {
    if (filteredCategories.length === 0) {
      setSelectedCategoryId('');
      return;
    }
    if (!filteredCategories.some((cat) => cat.id === selectedCategoryId)) {
      setSelectedCategoryId(filteredCategories[0].id);
      setItemForm(EMPTY_ITEM_FORM);
    }
  }, [filteredCategories, selectedCategoryId]);

  const selectedCategory = useMemo(
    () => parentCategories.find((cat) => cat.id === selectedCategoryId) ?? null,
    [parentCategories, selectedCategoryId],
  );

  const selectedItems = useMemo(() => {
    if (!selectedCategory) return [];
    const list = itemsByParent.get(selectedCategory.id) ?? [];
    const query = search.trim().toLowerCase();
    if (!query || selectedCategory.name.toLowerCase().includes(query)) {
      return list;
    }
    return list.filter((item) => item.name.toLowerCase().includes(query));
  }, [selectedCategory, itemsByParent, search]);

  const handleSaveCategory = async () => {
    if (!catForm.name.trim()) {
      setError('Escribe el nombre de la categoría.');
      return;
    }
    setSavingCat(true);
    setError('');
    try {
      const saved = (await saveAdminCategory({
        id: catForm.id || null,
        parentId: null,
        name: catForm.name.trim(),
        offerType: catForm.offerType,
        sortOrder: Number(catForm.sortOrder) || 0,
        active: catForm.active,
      })) as { id?: string } | null;

      const wasEdit = Boolean(catForm.id);
      const savedName = catForm.name.trim();
      setCatForm(EMPTY_CATEGORY_FORM);
      await load();
      if (saved?.id) {
        setSelectedCategoryId(String(saved.id));
      }
      void showAdminSuccess(
        wasEdit
          ? `La categoría "${savedName}" se actualizó correctamente.`
          : `La categoría "${savedName}" se creó correctamente. Ahora puedes agregarle ítems.`,
        wasEdit ? 'Categoría actualizada' : 'Categoría creada',
      );
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'No se pudo guardar la categoría.');
    } finally {
      setSavingCat(false);
    }
  };

  const handleSaveItem = async () => {
    if (!selectedCategory) return;
    if (!itemForm.name.trim()) {
      setError('Escribe el nombre del ítem.');
      return;
    }
    setSavingItem(true);
    setError('');
    try {
      const wasEdit = Boolean(itemForm.id);
      const savedName = itemForm.name.trim();
      await saveAdminCategory({
        id: itemForm.id || null,
        parentId: selectedCategory.id,
        name: savedName,
        offerType: selectedCategory.offerType,
        sortOrder: Number(itemForm.sortOrder) || 0,
        active: itemForm.active,
      });
      setItemForm(EMPTY_ITEM_FORM);
      await load();
      void showAdminSuccess(
        wasEdit
          ? `El ítem "${savedName}" se actualizó correctamente.`
          : `El ítem "${savedName}" se agregó dentro de "${selectedCategory.name}".`,
        wasEdit ? 'Ítem actualizado' : 'Ítem agregado',
      );
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'No se pudo guardar el ítem.');
    } finally {
      setSavingItem(false);
    }
  };

  const handleToggleActive = async (target: AdminCategory) => {
    setError('');
    try {
      await saveAdminCategory({
        id: target.id,
        parentId: target.parentId,
        name: target.name,
        offerType: target.offerType,
        sortOrder: target.sortOrder,
        active: !target.isActive,
      });
      await load();
      const kindLabel = target.parentId ? 'El ítem' : 'La categoría';
      void showAdminSuccess(
        `${kindLabel} "${target.name}" quedó ${!target.isActive ? 'activa' : 'archivada'}.`,
        target.parentId ? 'Ítem actualizado' : 'Categoría actualizada',
      );
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : 'No se pudo cambiar el estado.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setError('');
    try {
      await deleteAdminCategory(deleteTarget.id);
      const label = deleteTarget.parentId ? 'El ítem' : 'La categoría';
      const targetName = deleteTarget.name;
      if (catForm.id === deleteTarget.id) setCatForm(EMPTY_CATEGORY_FORM);
      if (itemForm.id === deleteTarget.id) setItemForm(EMPTY_ITEM_FORM);
      setDeleteTarget(null);
      await load();
      void showAdminSuccess(
        `${label} "${targetName}" se eliminó definitivamente.`,
        deleteTarget.parentId ? 'Ítem eliminado' : 'Categoría eliminada',
      );
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'No se pudo eliminar.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="page-toolbar">
        <div className="page-toolbar-heading">
          <span className="page-toolbar-title">Categorías e Ítems</span>
          <span className="page-toolbar-subtitle">
            Organiza las categorías de Productos y Servicios y los ítems que los usuarios eligen al crear su negocio, producto o servicio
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

      {/* Filtros superiores */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
        <div className="recipient-mode-tabs">
          <button
            type="button"
            className={`recipient-mode-tab ${typeFilter === 'all' ? 'active' : ''}`}
            onClick={() => setTypeFilter('all')}
          >
            <Layers size={15} />
            <span>Todas ({parentCategories.length})</span>
          </button>
          <button
            type="button"
            className={`recipient-mode-tab ${typeFilter === 'products' ? 'active' : ''}`}
            onClick={() => setTypeFilter('products')}
          >
            <Package size={15} />
            <span>Productos ({parentCategories.filter((c) => c.offerType === 'products').length})</span>
          </button>
          <button
            type="button"
            className={`recipient-mode-tab ${typeFilter === 'services' ? 'active' : ''}`}
            onClick={() => setTypeFilter('services')}
          >
            <Briefcase size={15} />
            <span>Servicios ({parentCategories.filter((c) => c.offerType === 'services').length})</span>
          </button>
        </div>

        <div className="topbar-search-box" style={{ minWidth: 260 }}>
          <Search size={16} className="search-box-icon" />
          <input
            type="text"
            className="topbar-search-input"
            placeholder="Buscar categoría o ítem..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </div>

      {/* Layout maestro-detalle: Categorías (izq) + Ítems de la categoría seleccionada (der) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
          gap: 16,
          alignItems: 'start',
        }}
      >
        {/* Columna izquierda: Categorías principales */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="panel-card-title">
                {catForm.id ? 'Editar categoría' : 'Nueva categoría'}
              </span>
              {catForm.id ? (
                <button
                  type="button"
                  className="table-row-pill-btn"
                  onClick={() => setCatForm(EMPTY_CATEGORY_FORM)}
                >
                  Cancelar
                </button>
              ) : null}
            </div>
            <div className="plan-limits-grid">
              <div className="form-field">
                <label className="form-field-label">Nombre de la categoría</label>
                <input
                  className="form-field-input"
                  placeholder="Ej: Tecnología"
                  value={catForm.name}
                  onChange={(event) => setCatForm((curr) => ({ ...curr, name: event.target.value }))}
                />
              </div>
              <div className="form-field">
                <label className="form-field-label">Tipo</label>
                <select
                  className="form-field-input"
                  value={catForm.offerType}
                  onChange={(event) => setCatForm((curr) => ({ ...curr, offerType: event.target.value }))}
                >
                  <option value="products">Productos</option>
                  <option value="services">Servicios</option>
                </select>
              </div>
              <div className="form-field">
                <label className="form-field-label">Orden</label>
                <input
                  type="number"
                  className="form-field-input"
                  value={catForm.sortOrder}
                  onChange={(event) => setCatForm((curr) => ({ ...curr, sortOrder: event.target.value }))}
                />
              </div>
            </div>
            <button
              className="confirm-dialog-btn-confirm"
              type="button"
              disabled={savingCat}
              onClick={() => void handleSaveCategory()}
            >
              <Plus size={15} style={{ marginRight: 6, verticalAlign: 'middle' }} />
              {savingCat ? 'Guardando...' : catForm.id ? 'Guardar cambios' : 'Crear categoría'}
            </button>
          </div>

          <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span className="panel-card-title">Categorías principales ({filteredCategories.length})</span>
            {loading ? (
              <p className="page-toolbar-subtitle">Cargando categorías...</p>
            ) : filteredCategories.length === 0 ? (
              <p className="page-toolbar-subtitle">No hay categorías para este filtro.</p>
            ) : (
              filteredCategories.map((category) => {
                const itemsCount = (itemsByParent.get(category.id) ?? []).length;
                const isSelected = category.id === selectedCategoryId;
                return (
                  <div
                    key={category.id}
                    className="feature-edit-row"
                    onClick={() => {
                      setSelectedCategoryId(category.id);
                      setItemForm(EMPTY_ITEM_FORM);
                    }}
                    style={{
                      cursor: 'pointer',
                      borderColor: isSelected ? '#6025d2' : undefined,
                      backgroundColor: isSelected ? '#F5F0FF' : undefined,
                      flexWrap: 'wrap',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 160 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 600, color: '#111827', fontSize: 14 }}>
                          {category.name}
                        </span>
                        <StatusBadge status={category.isActive ? 'activo' : 'inactivo'} />
                      </div>
                      <span style={{ fontSize: 12, color: '#6B7280' }}>
                        {offerTypeLabel(category.offerType)} · {itemsCount} ítem(s)
                        {category.usageCount > 0 ? ` · En uso (${category.usageCount})` : ''}
                      </span>
                    </div>

                    <div
                      style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="table-row-pill-btn"
                        onClick={() => setCatForm({
                          id: category.id,
                          name: category.name,
                          offerType: category.offerType,
                          sortOrder: String(category.sortOrder),
                          active: category.isActive,
                        })}
                      >
                        <Pencil size={13} />
                        <span>Editar</span>
                      </button>
                      <button
                        type="button"
                        className={`table-row-pill-btn ${category.isActive ? '' : 'success'}`}
                        onClick={() => void handleToggleActive(category)}
                      >
                        {category.isActive ? <Archive size={13} /> : <CheckCircle2 size={13} />}
                        <span>{category.isActive ? 'Archivar' : 'Activar'}</span>
                      </button>
                      <button
                        type="button"
                        className="table-row-pill-btn danger"
                        onClick={() => setDeleteTarget(category)}
                      >
                        <Trash2 size={13} />
                        <span>Eliminar</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Columna derecha: Ítems dentro de la categoría seleccionada */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {selectedCategory ? (
            <>
              <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div>
                    <span className="panel-card-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <FolderTree size={16} />
                      {itemForm.id
                        ? `Editar ítem en ${selectedCategory.name}`
                        : `Agregar ítem a ${selectedCategory.name}`}
                    </span>
                    <span className="form-hint" style={{ display: 'block', marginTop: 2 }}>
                      Tipo heredado: {offerTypeLabel(selectedCategory.offerType)}
                    </span>
                  </div>
                  {itemForm.id ? (
                    <button
                      type="button"
                      className="table-row-pill-btn"
                      onClick={() => setItemForm(EMPTY_ITEM_FORM)}
                    >
                      Cancelar
                    </button>
                  ) : null}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 100px', gap: 10 }}>
                  <div className="form-field">
                    <label className="form-field-label">Nombre del ítem</label>
                    <input
                      className="form-field-input"
                      placeholder={
                        selectedCategory.offerType === 'products'
                          ? 'Ej: Celulares, Televisores, Audífonos'
                          : 'Ej: Reparación de celulares, Plomería'
                      }
                      value={itemForm.name}
                      onChange={(event) => setItemForm((curr) => ({ ...curr, name: event.target.value }))}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          void handleSaveItem();
                        }
                      }}
                    />
                  </div>
                  <div className="form-field">
                    <label className="form-field-label">Orden</label>
                    <input
                      type="number"
                      className="form-field-input"
                      value={itemForm.sortOrder}
                      onChange={(event) => setItemForm((curr) => ({ ...curr, sortOrder: event.target.value }))}
                    />
                  </div>
                </div>

                <button
                  className="confirm-dialog-btn-confirm"
                  type="button"
                  disabled={savingItem}
                  onClick={() => void handleSaveItem()}
                >
                  <Plus size={15} style={{ marginRight: 6, verticalAlign: 'middle' }} />
                  {savingItem ? 'Guardando...' : itemForm.id ? 'Guardar ítem' : 'Agregar ítem'}
                </button>
              </div>

              <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <span className="panel-card-title">
                  Ítems de &quot;{selectedCategory.name}&quot; ({selectedItems.length})
                </span>
                {selectedItems.length === 0 ? (
                  <p className="page-toolbar-subtitle">
                    Esta categoría aún no tiene ítems. Agrega el primero arriba.
                  </p>
                ) : (
                  selectedItems.map((item) => (
                    <div
                      key={item.id}
                      className="feature-edit-row"
                      style={{ flexWrap: 'wrap', gap: 8 }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 150 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 500, color: '#111827', fontSize: 14 }}>
                            {item.name}
                          </span>
                          <StatusBadge status={item.isActive ? 'activo' : 'inactivo'} />
                        </div>
                        {item.usageCount > 0 ? (
                          <span style={{ fontSize: 12, color: '#6B7280' }}>
                            En uso ({item.usageCount})
                          </span>
                        ) : null}
                      </div>

                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="table-row-pill-btn"
                          onClick={() => setItemForm({
                            id: item.id,
                            name: item.name,
                            sortOrder: String(item.sortOrder),
                            active: item.isActive,
                          })}
                        >
                          <Pencil size={13} />
                          <span>Editar</span>
                        </button>
                        <button
                          type="button"
                          className={`table-row-pill-btn ${item.isActive ? '' : 'success'}`}
                          onClick={() => void handleToggleActive(item)}
                        >
                          {item.isActive ? <Archive size={13} /> : <CheckCircle2 size={13} />}
                          <span>{item.isActive ? 'Archivar' : 'Activar'}</span>
                        </button>
                        <button
                          type="button"
                          className="table-row-pill-btn danger"
                          onClick={() => setDeleteTarget(item)}
                        >
                          <Trash2 size={13} />
                          <span>Eliminar</span>
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : (
            <div className="panel-card" style={{ padding: 24, textAlign: 'center' }}>
              <span className="page-toolbar-subtitle">
                Selecciona una categoría a la izquierda para ver o agregar sus ítems.
              </span>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget?.parentId ? 'Eliminar ítem' : 'Eliminar categoría'}
        description={
          deleteTarget
            ? deleteTarget.parentId
              ? `¿Seguro que deseas eliminar el ítem "${deleteTarget.name}"? Si está en uso por algún negocio u oferta, el sistema te avisará para que lo archives en su lugar.`
              : `¿Seguro que deseas eliminar la categoría "${deleteTarget.name}" junto con sus ítems sin uso? Si está asignada a negocios u ofertas, deberás archivarla.`
            : ''
        }
        confirmLabel={deleting ? 'Eliminando...' : 'Sí, eliminar'}
        tone="danger"
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
    </div>
  );
}
