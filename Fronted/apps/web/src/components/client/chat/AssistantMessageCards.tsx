'use client';

import type { AssistantCard } from '@beeapp/shared-types';
import { assistantDecision } from '@/lib/client/assistantChat';

interface AssistantMessageCardsProps {
  cards: AssistantCard[];
  busy: boolean;
  onConfirm: (card: AssistantCard, confirm: boolean) => void;
  onChooseProvider: (item: Record<string, unknown>) => void;
  onOpenChat: (conversationId: string) => void;
}

function providerName(item: Record<string, unknown>): string {
  return String(item.business_name || item.title || 'Proveedor');
}

function formatProviderPrice(item: Record<string, unknown>): string | null {
  const amount = Number(item.base_price_amount);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(amount);
}

export default function AssistantMessageCards({
  cards,
  busy,
  onConfirm,
  onChooseProvider,
  onOpenChat,
}: AssistantMessageCardsProps) {
  return (
    <div className="mt-2 space-y-2 max-w-[min(100%,28rem)]">
      {cards.map((card, index) => {
        if (card.type === 'confirm') {
          const decision = assistantDecision(card);
          const details = Array.isArray(card.details) ? card.details : [];
          return (
            <div
              key={`${card.action_id || index}-confirm`}
              className="rounded-2xl border border-neutral-200 bg-white p-3 text-xs shadow-sm"
            >
              <p className="font-semibold text-neutral-900">{String(card.title || 'Confirmar acción a realizar')}</p>
              <p className="mt-1 text-neutral-700">{String(card.summary || '')}</p>
              {details.length > 0 ? (
                <dl className="mt-2 space-y-1 rounded-xl bg-neutral-50 px-2.5 py-2">
                  {details.map((detail, detailIndex) => (
                    <div key={`${detail.label}-${detailIndex}`} className="flex gap-2">
                      <dt className="font-semibold text-neutral-500">{detail.label}:</dt>
                      <dd className="min-w-0 text-neutral-800">{detail.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {decision ? (
                <p className={`mt-3 inline-flex rounded-xl px-2.5 py-1.5 text-[12px] font-semibold ${
                  decision === 'confirmed'
                    ? 'bg-[#ECFDF5] text-[#047857]'
                    : 'bg-neutral-100 text-neutral-600'
                }`}>
                  {decision === 'confirmed' ? 'Acción ejecutada («Hazlo»)' : 'Acción cancelada («Cancela»)'}
                </p>
              ) : (
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onConfirm(card, false)}
                    className="flex-1 rounded-xl border border-neutral-200 py-2 font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
                  >
                    Cancela
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onConfirm(card, true)}
                    className="flex-1 rounded-xl bg-brand-primary py-2 font-medium text-white hover:opacity-90 disabled:opacity-50"
                  >
                    Hazlo
                  </button>
                </div>
              )}
            </div>
          );
        }

        if (card.type === 'providers') {
          const items = Array.isArray(card.items) ? card.items : [];
          return (
            <div
              key={`${card.action_id || index}-providers`}
              className="w-full rounded-2xl border border-[#E7DDF2] bg-white p-3.5 text-xs shadow-sm"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-extrabold text-[#5E1ABF]">Proveedores</p>
                <span className="rounded-full bg-[#F5F0FF] px-2 py-0.5 text-[10px] font-bold text-[#7427D5]">
                  {items.length}
                </span>
              </div>
              <div className="mt-2.5 space-y-2">
                {items.map((item, itemIndex) => {
                  const name = providerName(item);
                  const offerTitle = String(item.title || '').trim();
                  const showOfferTitle = Boolean(offerTitle && offerTitle !== name);
                  const city = item.city ? String(item.city).trim() : '';
                  const priceText = formatProviderPrice(item);
                  const isOpen = item.is_open_now === true;

                  return (
                    <div
                      key={`${String(item.offer_id || item.business_id || itemIndex)}-${itemIndex}`}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[#ECE5F7] bg-[#F9F7FD] p-2.5"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-bold text-neutral-900">{name}</p>
                          {isOpen ? (
                            <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                              Abierto
                            </span>
                          ) : null}
                        </div>
                        {showOfferTitle ? (
                          <p className="truncate text-neutral-700">{offerTitle}</p>
                        ) : null}
                        {city || priceText ? (
                          <p className="text-[11px] text-neutral-500">
                            {city}
                            {city && priceText ? ' · ' : ''}
                            {priceText ? <span className="font-semibold text-[#7427D5]">{priceText}</span> : null}
                          </p>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onChooseProvider(item)}
                        className="shrink-0 rounded-xl bg-brand-primary px-3.5 py-2 font-bold text-white hover:opacity-90 disabled:opacity-50"
                      >
                        Elegir
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        }

        if (card.type === 'event' || card.type === 'note') {
          const label = card.type === 'event' ? 'Agenda' : 'Nota';
          return (
            <div
              key={`${card.action_id || index}-${card.type}`}
              className="rounded-2xl border border-neutral-200 bg-white p-3 text-xs shadow-sm"
            >
              <p className="font-semibold text-neutral-900">{label}</p>
              <p className="mt-1 text-neutral-700">
                {String(card.title || card.summary || 'Listo')} · {String(card.action || '')}
              </p>
            </div>
          );
        }

        if (card.type === 'request' && card.conversation_id) {
          return (
            <button
              key={`${card.conversation_id}-request`}
              type="button"
              onClick={() => onOpenChat(String(card.conversation_id))}
              className="w-full rounded-2xl border border-brand-primary/30 bg-brand-primary/5 p-3 text-left text-xs hover:bg-brand-primary/10"
            >
              <p className="font-semibold text-brand-primary">Solicitud enviada</p>
              <p className="mt-1 text-neutral-700">Abrir el chat con el proveedor</p>
            </button>
          );
        }

        return null;
      })}
    </div>
  );
}
