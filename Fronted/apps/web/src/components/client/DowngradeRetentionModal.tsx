'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Check, Loader2, Search, X } from 'lucide-react';
import {
  getDowngradeOverlimits,
  resolveDowngradeSelection,
  type DowngradeOverLimitDetail,
} from '@beeapp/api-client';
import { useAuth } from '@/lib/auth/AuthProvider';

interface DowngradeRetentionModalProps {
  open: boolean;
  resources: DowngradeOverLimitDetail[];
  onClose: () => void;
  onResolved: () => Promise<void> | void;
}

export function DowngradeRetentionModal({
  open,
  resources,
  onClose,
  onResolved,
}: DowngradeRetentionModalProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const current = resources[activeIndex] ?? resources[0] ?? null;

  useEffect(() => {
    if (!open || !current) return;
    setQuery('');
    setError('');
    setFeedback('');
    setSelectedIds(current.items.slice(0, current.limit).map((item) => item.id));
  }, [open, current?.resource, current?.limit]);

  const filteredItems = useMemo(() => {
    if (!current) return [];
    const term = query.trim().toLowerCase();
    if (!term) return current.items;
    return current.items.filter(
      (item) =>
        item.title.toLowerCase().includes(term) ||
        item.subtitle.toLowerCase().includes(term),
    );
  }, [current, query]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const toggleItem = (id: string) => {
    if (!current) return;
    setError('');
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= current.limit) {
        setError(`Solo puedes conservar hasta ${current.limit} en ${current.label.toLowerCase()}. Desmarca otro si deseas elegir este.`);
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleConfirm = async () => {
    if (!current) return;
    setSaving(true);
    setError('');
    setFeedback('');
    try {
      const result = await resolveDowngradeSelection(current.resource, selectedIds);
      const paused = Number(result.pausedCount || 0);
      setFeedback(
        `Listo: conservaste ${selectedIds.length} en ${current.label}. ${paused} quedaron pausados de forma segura y podrás restaurarlos al renovar.`,
      );
      await onResolved();
      setActiveIndex(0);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'No se pudo guardar tu selección.');
    } finally {
      setSaving(false);
    }
  };

  if (!open || !current) return null;

  const toPauseCount = Math.max(current.used - selectedIds.length, 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Ajustar elementos según tu plan actual"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E7DDF2] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#F1EAF6] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-sm font-extrabold text-[#261743]">Ajusta tu plan actual</h3>
              <p className="text-[11px] text-[#786593]">
                Elige los elementos que deseas mantener activos. Los demás se pausan sin eliminarse.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#786593] hover:bg-[#F6EAFE] hover:text-[#261743]"
            aria-label="Cerrar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 overflow-y-auto p-5">
          {resources.length > 1 ? (
            <div className="flex flex-wrap gap-2">
              {resources.map((res, idx) => (
                <button
                  key={res.resource}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  className={`rounded-full border px-3 py-1 text-xs font-bold transition ${
                    idx === activeIndex
                      ? 'border-[#7427D5] bg-[#F6EAFE] text-[#54209E]'
                      : 'border-[#E7DDF2] bg-white text-[#5E506B] hover:bg-[#FAF7FF]'
                  }`}
                >
                  {res.label} ({res.used}/{res.limit})
                </button>
              ))}
            </div>
          ) : null}

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            <p className="font-extrabold">
              Tienes {current.used} en {current.label.toLowerCase()} (límite actual: {current.limit})
            </p>
            <p className="mt-1 leading-relaxed text-amber-800">
              Selecciona hasta {current.limit} elementos para conservar activos. Los {toPauseCount} restantes quedarán pausados de forma reversible y podrás reactivarlos cuando renueves o subas de plan.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#5E506B]">
              Seleccionados:{' '}
              <strong className="font-extrabold text-[#7427D5]">
                {selectedIds.length} / {current.limit}
              </strong>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedIds(current.items.slice(0, current.limit).map((i) => i.id))}
                className="rounded-lg border border-[#E7DDF2] bg-[#FAF7FF] px-2.5 py-1 text-[11px] font-bold text-[#54209E] hover:bg-[#F3E8FF]"
              >
                Elegir primeros {current.limit}
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="rounded-lg border border-[#E7DDF2] bg-white px-2.5 py-1 text-[11px] font-bold text-[#786593] hover:bg-slate-50"
              >
                Limpiar
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A72B2]" />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={`Buscar en ${current.label.toLowerCase()}…`}
              className="w-full rounded-xl border border-[#E7DDF2] bg-[#FAF7FF] py-2 pl-9 pr-3 text-xs text-[#261743] outline-none focus:border-[#7427D5]"
            />
          </div>

          {error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</div>
          ) : null}
          {feedback ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{feedback}</div>
          ) : null}

          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {filteredItems.map((item) => {
              const checked = selectedSet.has(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggleItem(item.id)}
                  className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition ${
                    checked
                      ? 'border-[#7427D5] bg-[#FAF5FF]'
                      : 'border-[#E7DDF2] bg-white hover:bg-[#FAF7FF]'
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                      checked
                        ? 'border-[#7427D5] bg-[#7427D5] text-white'
                        : 'border-[#D5C5E8] bg-white'
                    }`}
                  >
                    {checked ? <Check className="h-3.5 w-3.5" /> : null}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-extrabold text-[#261743]">{item.title}</p>
                    {item.subtitle ? (
                      <p className="truncate text-[11px] text-[#786593]">{item.subtitle}</p>
                    ) : null}
                  </div>
                </button>
              );
            })}
            {filteredItems.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#786593]">No hay coincidencias con tu búsqueda.</p>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#F1EAF6] bg-[#FAF7FF] px-5 py-3.5">
          <Link
            href="/app/profile/subscription"
            onClick={onClose}
            className="rounded-xl border border-[#7427D5] bg-white px-4 py-2 text-xs font-extrabold text-[#7427D5] hover:bg-[#F6EAFE]"
          >
            Renovar o subir de plan
          </Link>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleConfirm()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#7427D5] px-4 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-[#5E1ABF] disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            Conservar {selectedIds.length} y pausar {toPauseCount}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Banner global montado en el layout web de clientes.
 */
export function DowngradeRetentionBanner() {
  const { profile } = useAuth();
  const [resources, setResources] = useState<DowngradeOverLimitDetail[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const load = useCallback(async () => {
    if (!profile?.id) {
      setResources([]);
      return;
    }
    try {
      const data = await getDowngradeOverlimits();
      setResources(data.overLimitResources);
      if (data.overLimitResources.length === 0) {
        setModalOpen(false);
      }
    } catch {
      // Silencioso si no hay sesión lista
    }
  }, [profile?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (resources.length === 0) return null;
  const first = resources[0];

  return (
    <>
      {!dismissed ? (
        <div className="z-30 flex flex-wrap items-center justify-between gap-2 border-b border-amber-300 bg-amber-50 px-4 py-2 text-xs text-amber-950">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span className="font-semibold">
              Tu plan cambió: tienes <strong>{first.used}</strong> de <strong>{first.limit}</strong> en{' '}
              {first.label.toLowerCase()}
              {resources.length > 1 ? ` (+${resources.length - 1} más)` : ''}. Elige cuáles conservar activos o renueva tu plan.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="rounded-lg bg-amber-600 px-3 py-1 text-[11px] font-extrabold text-white hover:bg-amber-700"
            >
              Elegir qué conservar
            </button>
            <Link
              href="/app/profile/subscription"
              className="rounded-lg border border-amber-400 bg-white px-3 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
            >
              Renovar plan
            </Link>
            <button
              type="button"
              onClick={() => setDismissed(true)}
              className="rounded-md p-1 text-amber-700 hover:bg-amber-200/60"
              aria-label="Ocultar aviso"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : null}

      <DowngradeRetentionModal
        open={modalOpen}
        resources={resources}
        onClose={() => setModalOpen(false)}
        onResolved={load}
      />
    </>
  );
}
