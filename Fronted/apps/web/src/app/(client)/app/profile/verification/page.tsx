'use client';

import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  cancelProfileVerification,
  getCurrentProfile,
  getOwnedCommercialProfiles,
  submitProfileVerification,
  uploadCurrentWebStorageFiles,
} from '@beeapp/api-client';
import type {
  CommercialOwnedProfile,
  CurrentUserProfile,
  ProfileVerificationDocument,
  ProfileVerificationStatus,
} from '@beeapp/shared-types';
import { getWebAuth } from '@/lib/client/webAuth';
import { contactInitials } from '@/lib/client/contacts';
import {
  CommercialShell,
  primaryButtonClass,
  secondaryButtonClass,
} from '@/components/client/beeservices/CommercialShell';
import {
  BadgeCheck,
  Check,
  Clock,
  FileText,
  Image as ImageIcon,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_DOCUMENTS = 5;
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
]);
const DOC_TYPES = [
  'Documento de identidad',
  'RUT',
  'Cámara de Comercio',
  'Otro soporte',
] as const;

type RequirementItem = { text: string; done: boolean };

type DraftDocument = {
  key: string;
  docType: string;
  name: string;
  mimeType: string | null;
  uploadedFileId?: string;
  localFile?: File;
};

function requirements(
  profile: CurrentUserProfile | null,
  businesses: CommercialOwnedProfile[],
  hasDocuments: boolean,
): RequirementItem[] {
  const createdAt = Date.parse(profile?.created_at || '');
  return [
    {
      text: 'Documento de identidad o soporte legal (obligatorio)',
      done: hasDocuments,
    },
    {
      text: 'Perfil completo: nombre, ocupación y foto',
      done: Boolean(
        profile?.first_name?.trim()
          && profile?.last_name?.trim()
          && profile?.occupation?.trim()
          && profile?.avatar_file_id,
      ),
    },
    { text: 'Número de celular registrado', done: Boolean(profile?.phone_number?.trim()) },
    {
      text: 'Datos de empresa: nombre y actividad',
      done: businesses.some(
        (business) => business.display_name.trim() && (business.description.trim() || business.custom_activity_text?.trim()),
      ),
    },
    {
      text: 'Al menos 30 días en Buddy (referencia)',
      done: Number.isFinite(createdAt) && Date.now() - createdAt >= THIRTY_DAYS_MS,
    },
  ];
}

function extractSavedDocuments(profile: CurrentUserProfile | null): DraftDocument[] {
  const req = profile?.settings?.verification_request;
  if (!req) return [];

  if (Array.isArray(req.documents) && req.documents.length > 0) {
    return req.documents
      .filter((doc) => Boolean(doc?.file_id))
      .map((doc, idx) => ({
        key: `saved-${doc.file_id}-${idx}`,
        docType: doc.doc_type || 'Documento',
        name: doc.name || 'Documento adjunto',
        mimeType: doc.mime_type ?? null,
        uploadedFileId: doc.file_id,
      }));
  }

  if (req.document_file_id) {
    return [
      {
        key: `saved-${req.document_file_id}`,
        docType: 'Documento de identidad',
        name: 'Documento adjunto',
        mimeType: null,
        uploadedFileId: req.document_file_id,
      },
    ];
  }

  return [];
}

function isImageMime(mimeType: string | null, name: string): boolean {
  const lowerMime = String(mimeType || '').toLowerCase();
  const lowerName = name.toLowerCase();
  return lowerMime.startsWith('image/') || /\.(jpg|jpeg|png)$/.test(lowerName);
}

function identityVerificationPresentation(status: ProfileVerificationStatus) {
  switch (status) {
    case 'verificado':
      return {
        label: 'Verificado',
        hint: 'Tu insignia ya está activa en chats y en la red Buddy.',
        className: 'bg-[#C6F6D5] text-[#276749]',
        icon: ShieldCheck,
      };
    case 'en_revision':
      return {
        label: 'En revisión',
        hint: 'Estamos revisando tu solicitud. Te avisaremos cuando haya novedades.',
        className: 'bg-[#FEEBC8] text-[#C05621]',
        icon: Clock,
      };
    case 'rechazado':
      return {
        label: 'Rechazado',
        hint: 'Revisa el motivo, actualiza tus documentos y vuelve a enviar la solicitud.',
        className: 'bg-[#FED7D7] text-[#9B1C1C]',
        icon: ShieldAlert,
      };
    default:
      return {
        label: 'Sin solicitar',
        hint: 'Adjunta al menos un documento y envía tu solicitud para revisión.',
        className: 'bg-[#F3E8FF] text-[#54209E]',
        icon: BadgeCheck,
      };
  }
}

export default function IdentityVerificationPage() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [profile, setProfile] = useState<CurrentUserProfile | null>(null);
  const [businesses, setBusinesses] = useState<CommercialOwnedProfile[]>([]);
  const [selectedDocType, setSelectedDocType] = useState<string>(DOC_TYPES[0]);
  const [documents, setDocuments] = useState<DraftDocument[]>([]);
  const [note, setNote] = useState('');

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    getWebAuth()
      .then(async (auth) => {
        const [me, owned] = await Promise.all([
          getCurrentProfile(auth),
          getOwnedCommercialProfiles(auth).catch(() => ({ profiles: [] as CommercialOwnedProfile[] })),
        ]);
        setProfile(me.profile);
        setBusinesses(owned.profiles);
        setDocuments(extractSavedDocuments(me.profile));
        setNote(me.profile?.settings?.verification_request?.note || '');
      })
      .catch((loadError) => {
        setError(loadError instanceof Error ? loadError.message : 'No fue posible cargar la verificación.');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const status: ProfileVerificationStatus = profile?.verification_status || 'no_solicitado';
  const reviewReason = profile?.settings?.verification_request?.review_reason || null;
  const presentation = identityVerificationPresentation(status);
  const StatusIcon = presentation.icon;
  const canRequest = status === 'no_solicitado' || status === 'rechazado';
  const isInReview = status === 'en_revision';
  const items = requirements(profile, businesses, documents.length > 0);
  const doneCount = items.filter((item) => item.done).length;
  const progressPercent = items.length ? Math.round((doneCount / items.length) * 100) : 0;

  const accountName = useMemo(
    () => [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || 'Tu cuenta',
    [profile],
  );

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (files.length === 0 || !canRequest || busy) return;

    setError('');
    setNotice('');

    const nextDocs: DraftDocument[] = [];
    for (const file of files) {
      if (documents.length + nextDocs.length >= MAX_DOCUMENTS) {
        setError(`Puedes adjuntar máximo ${MAX_DOCUMENTS} documentos por solicitud.`);
        break;
      }
      const lowerName = file.name.toLowerCase();
      const lowerMime = file.type.toLowerCase();
      const validExt = /\.(pdf|jpg|jpeg|png)$/.test(lowerName);
      if (!ALLOWED_MIME_TYPES.has(lowerMime) && !validExt) {
        setError('Solo se permiten archivos PDF o imágenes JPG/PNG.');
        continue;
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        setError(`El archivo "${file.name}" supera el límite de 10 MB.`);
        continue;
      }
      nextDocs.push({
        key: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        docType: selectedDocType,
        name: file.name,
        mimeType: file.type || null,
        localFile: file,
      });
    }

    if (nextDocs.length > 0) {
      setDocuments((curr) => [...curr, ...nextDocs]);
    }
  };

  const removeDocument = (key: string) => {
    if (!canRequest || busy) return;
    setDocuments((curr) => curr.filter((doc) => doc.key !== key));
  };

  const submit = async () => {
    if (!canRequest || busy) return;
    if (documents.length === 0) {
      setError('Adjunta al menos un documento (PDF o imagen JPG/PNG) para enviar la solicitud.');
      return;
    }

    setBusy(true);
    setError('');
    setNotice('');
    try {
      const auth = await getWebAuth();
      const uploadedDocs: ProfileVerificationDocument[] = [];

      for (const doc of documents) {
        if (doc.uploadedFileId) {
          uploadedDocs.push({
            file_id: doc.uploadedFileId,
            name: doc.name,
            mime_type: doc.mimeType,
            doc_type: doc.docType,
          });
        } else if (doc.localFile) {
          const formData = new FormData();
          formData.append('files', doc.localFile);
          const uploaded = await uploadCurrentWebStorageFiles(formData);
          const first = uploaded.files?.[0];
          if (!first?.id) {
            throw new Error(
              uploaded.failed_files?.[0]?.detail
              || `No se pudo subir el archivo "${doc.name}".`,
            );
          }
          uploadedDocs.push({
            file_id: first.id,
            name: first.display_name || doc.name,
            mime_type: first.mime_type || doc.mimeType,
            doc_type: doc.docType,
          });
        }
      }

      const response = await submitProfileVerification(auth, {
        documents: uploadedDocs,
        note: note.trim() || null,
      });
      setProfile(response.profile);
      setDocuments(extractSavedDocuments(response.profile));
      setNote(response.profile?.settings?.verification_request?.note || '');
      setNotice('Solicitud enviada a revisión. El equipo de Buddy la revisará pronto.');
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'No fue posible enviar la solicitud.');
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!isInReview || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const auth = await getWebAuth();
      const response = await cancelProfileVerification(auth);
      setProfile(response.profile);
      setDocuments(extractSavedDocuments(response.profile));
      setNotice('Solicitud cancelada. Puedes actualizar los documentos y reenviarla cuando quieras.');
    } catch (cancelError) {
      setError(cancelError instanceof Error ? cancelError.message : 'No fue posible cancelar la solicitud.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <CommercialShell
      title="Verificación de identidad"
      description="Insignia de tu cuenta (Buddy Verify)"
      backHref="/app"
      wide
      compact
    >
      <div className="mx-auto w-full max-w-5xl space-y-5">
        <div className="flex gap-3 rounded-2xl border border-[#E8D1F1] bg-gradient-to-r from-[#FAF4FF] via-[#FFFCF9] to-white p-4 shadow-sm sm:p-5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white text-[#7427D5] shadow-sm">
            <Sparkles className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-extrabold text-[#261743]">Insignia de identidad (Buddy Verify)</h2>
            <p className="mt-1 text-xs leading-relaxed text-[#786593]">
              Sube tus documentos de soporte (cédula, RUT o Cámara de Comercio) para que el equipo de Buddy valide tu identidad.
            </p>
          </div>
          <div className="hidden shrink-0 flex-col items-end sm:flex">
            <span className="text-2xl font-extrabold leading-none text-[#7427D5]">
              {loading ? '…' : `${doneCount}/${items.length}`}
            </span>
            <span className="mt-0.5 text-[10px] font-extrabold uppercase tracking-wide text-[#8A72B2]">
              Requisitos
            </span>
          </div>
        </div>

        {error ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>
        ) : null}

        {status === 'rechazado' && reviewReason ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
            <span className="font-extrabold">Motivo de rechazo:</span> {reviewReason}
          </div>
        ) : null}

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(260px,300px)] lg:items-start">
          <div className="order-2 space-y-5 lg:order-1">
            {/* Documentos de soporte */}
            {status !== 'verificado' ? (
              <section className="overflow-hidden rounded-2xl border border-[#E7DDF2] bg-white shadow-[0_10px_30px_rgba(116,39,213,0.06)]">
                <div className="border-b border-[#F1EAF6] bg-gradient-to-r from-[#FFFCF9] to-[#FAF4FF] px-4 py-4 sm:px-5">
                  <h3 className="text-sm font-extrabold text-[#261743]">Documentos de soporte</h3>
                  <p className="mt-0.5 text-xs text-[#786593]">
                    {canRequest
                      ? 'Adjunta al menos 1 archivo (PDF o imagen JPG/PNG, máx. 10 MB c/u) para enviar la solicitud.'
                      : 'Documentos enviados en tu solicitud actual:'}
                  </p>
                </div>

                <div className="space-y-4 p-4 sm:p-5">
                  {canRequest ? (
                    <>
                      <div>
                        <p className="mb-2 text-xs font-bold text-[#4E3B68]">Tipo de documento a adjuntar</p>
                        <div className="flex flex-wrap gap-2">
                          {DOC_TYPES.map((type) => {
                            const active = selectedDocType === type;
                            return (
                              <button
                                key={type}
                                type="button"
                                disabled={busy}
                                onClick={() => setSelectedDocType(type)}
                                className={`rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                                  active
                                    ? 'border-[#7427D5] bg-[#7427D5] text-white'
                                    : 'border-[#DCCBEE] bg-[#FAF7FD] text-[#4E3B68] hover:border-[#7427D5]'
                                }`}
                              >
                                {type}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <input
                        ref={fileInputRef}
                        type="file"
                        multiple
                        accept=".pdf,application/pdf,image/jpeg,image/png"
                        className="hidden"
                        onChange={handleFileChange}
                      />

                      <button
                        type="button"
                        disabled={busy || documents.length >= MAX_DOCUMENTS}
                        onClick={() => fileInputRef.current?.click()}
                        className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#7427D5] bg-[#F8F4FF] px-4 py-3 text-xs font-extrabold text-[#7427D5] transition hover:bg-[#EFE6FD] disabled:opacity-50"
                      >
                        <Upload className="h-4 w-4" aria-hidden />
                        <span>Adjuntar documento ({documents.length}/{MAX_DOCUMENTS})</span>
                      </button>
                    </>
                  ) : null}

                  {documents.length > 0 ? (
                    <ul className="space-y-2">
                      {documents.map((doc) => {
                        const isImg = isImageMime(doc.mimeType, doc.name);
                        return (
                          <li
                            key={doc.key}
                            className="flex items-center gap-3 rounded-xl border border-[#E7DDF2] bg-[#FAF8FC] px-3 py-2.5"
                          >
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EFE6FD] text-[#7427D5]">
                              {isImg ? <ImageIcon className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-bold text-[#261743]">{doc.name}</p>
                              <p className="text-[11px] text-[#786593]">
                                {doc.docType} · {doc.uploadedFileId ? 'Subido' : 'Listo para enviar'}
                              </p>
                            </div>
                            {canRequest ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => removeDocument(doc.key)}
                                className="rounded-lg p-1.5 text-rose-600 transition hover:bg-rose-50"
                                title="Quitar documento"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="text-center text-xs text-[#8A72B2]">
                      Aún no has adjuntado documentos.
                    </p>
                  )}

                  {canRequest ? (
                    <div>
                      <label htmlFor="verify-note" className="mb-1.5 block text-xs font-bold text-[#4E3B68]">
                        Comentario opcional para el revisor
                      </label>
                      <textarea
                        id="verify-note"
                        rows={3}
                        maxLength={400}
                        disabled={busy}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="Ej. Adjunto mi cédula y el RUT actualizado de mi empresa..."
                        className="w-full rounded-xl border border-[#E7DDF2] bg-[#FFFCF9] px-3 py-2 text-xs text-[#261743] outline-none focus:border-[#7427D5]"
                      />
                    </div>
                  ) : note.trim() ? (
                    <div className="border-t border-[#F1EAF6] pt-3">
                      <p className="text-[11px] font-bold text-[#4E3B68]">Comentario enviado</p>
                      <p className="mt-1 text-xs text-[#786593]">{note}</p>
                    </div>
                  ) : null}
                </div>
              </section>
            ) : null}

            {/* Checklist guía */}
            <section className="overflow-hidden rounded-2xl border border-[#E7DDF2] bg-white shadow-[0_10px_30px_rgba(116,39,213,0.06)]">
              <div className="border-b border-[#F1EAF6] bg-gradient-to-r from-[#FFFCF9] to-[#FAF4FF] px-4 py-4 sm:px-5">
                <h3 className="text-sm font-extrabold text-[#261743]">Guía de requisitos</h3>
                <p className="mt-0.5 text-xs text-[#786593]">
                  {loading ? 'Cargando requisitos…' : `${doneCount} de ${items.length} completados (${progressPercent}%)`}
                </p>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#EDE5F5]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#7427D5] to-[#9B6DD7] transition-[width]"
                    style={{ width: loading ? '0%' : `${progressPercent}%` }}
                  />
                </div>
              </div>

              <ul className="space-y-2 p-4 sm:p-5">
                {items.map((item) => (
                  <li
                    key={item.text}
                    className={`flex items-start gap-3 rounded-xl border px-3 py-3 text-sm transition ${
                      item.done
                        ? 'border-[#D4EDDA] bg-[#F6FFF8]'
                        : 'border-[#F1EAF6] bg-[#FFFCF9]'
                    }`}
                  >
                    {item.done ? (
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
                    ) : (
                      <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden />
                    )}
                    <div className="min-w-0">
                      <span
                        className={`text-[10px] font-extrabold uppercase tracking-wide ${
                          item.done ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {item.done ? 'Listo' : 'Referencia'}
                      </span>
                      <p className="mt-0.5 text-xs leading-relaxed text-[#5E506B] [overflow-wrap:anywhere]">
                        {item.text}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <aside className="order-1 space-y-4 lg:sticky lg:top-20 lg:order-2">
            <div className="overflow-hidden rounded-2xl border border-[#E7DDF2] bg-white p-4 shadow-sm sm:p-5">
              <p className="text-[10px] font-extrabold uppercase tracking-wide text-[#8A72B2]">Estado actual</p>
              <div className="mt-3 flex items-start gap-3">
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${presentation.className}`}>
                  <StatusIcon className="h-5 w-5" aria-hidden />
                </span>
                <div className="min-w-0">
                  <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-extrabold ${presentation.className}`}>
                    {presentation.label}
                  </span>
                  <p className="mt-2 text-xs leading-relaxed text-[#786593]">{presentation.hint}</p>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-[#E8D1F1] bg-[#FFFCF9] p-4">
              <p className="text-[10px] font-extrabold uppercase tracking-wide text-[#8A72B2]">Vista previa</p>
              <div className="mt-3 flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#7427D5] text-sm font-extrabold text-white">
                  {contactInitials(accountName)}
                </span>
                <div className="flex min-w-0 items-center gap-1.5 text-sm font-extrabold text-[#261743]">
                  <span className="truncate">{accountName}</span>
                  {status === 'verificado' ? (
                    <BadgeCheck className="h-4 w-4 shrink-0 text-[#7427D5]" aria-hidden />
                  ) : (
                    <BadgeCheck className="h-4 w-4 shrink-0 text-[#D8C4F0]" aria-hidden />
                  )}
                </div>
              </div>
              <p className="mt-2 text-[10px] text-[#B8A5D6]">
                {status === 'verificado'
                  ? 'La insignia azul aparece junto a tu nombre.'
                  : 'La insignia se activa al aprobar la verificación.'}
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row lg:flex-col">
              {canRequest ? (
                <button
                  type="button"
                  className={`${primaryButtonClass} w-full gap-2`}
                  disabled={busy || documents.length === 0}
                  onClick={() => void submit()}
                >
                  <ShieldCheck className="h-4 w-4" aria-hidden />
                  {busy
                    ? 'Enviando…'
                    : status === 'rechazado'
                      ? 'Reenviar solicitud'
                      : 'Enviar solicitud de verificación'}
                </button>
              ) : isInReview ? (
                <button
                  type="button"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-extrabold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                  disabled={busy}
                  onClick={() => void cancel()}
                >
                  <XCircle className="h-4 w-4" aria-hidden />
                  {busy ? 'Cancelando…' : 'Cancelar solicitud'}
                </button>
              ) : (
                <button type="button" className={`${primaryButtonClass} w-full gap-2`} disabled>
                  <ShieldCheck className="h-4 w-4" aria-hidden />
                  Cuenta verificada
                </button>
              )}

              <Link href="/app/profile/subscription" className={`${secondaryButtonClass} w-full text-center`}>
                Ver suscripción
              </Link>
            </div>

            {notice ? (
              <p className="rounded-xl border border-[#E8D1F1] bg-[#FAF4FF] px-3 py-2 text-xs font-semibold text-[#5E1ABF]">
                {notice}
              </p>
            ) : null}
          </aside>
        </div>
      </div>
    </CommercialShell>
  );
}
