'use client';

import { confirmAction, showNotice } from '@/components/AppDialogs';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, MessageSquare, Phone, Video, Mail, Briefcase, Layers, Heart, MapPin,
  VolumeX, Volume2, ShieldAlert, Trash2, ArrowDownLeft, ArrowUpRight,
  PhoneOff, CheckCircle2, X, Globe,
} from 'lucide-react';
import type { ChatContactProfile } from '@beeapp/shared-types';
import {
  contactTalkTime, getChatContactProfile, getChatMessageAttachmentAccess, loadContactActivity,
  removeSavedContact, setContactBlocked, updateChatConversationNotifications,
} from '@beeapp/api-client';
import { contactInitials, type ContactItem } from '@/lib/client/contacts';
import { resolveProfileAvatarUrl } from '@/lib/client/profileAvatarService';
import { getWebAuth } from '@/lib/client/webAuth';
import { ChatAvatar } from '../chat/ChatAvatar';

interface ContactDetailProps {
  contact: ContactItem;
  onBack: () => void;
  onSendMessage?: () => void;
  onStartCall?: (video: boolean) => void;
  onContactDeleted?: (contactId: string) => void;
}

export default function ContactDetail({
  contact,
  onBack,
  onSendMessage,
  onStartCall,
  onContactDeleted,
}: ContactDetailProps) {
  const detail = {
    ...contact,
    phone: contact.phone || '',
    email: contact.email || '',
    online: false,
  };
  const [activity, setActivity] = useState<Awaited<ReturnType<typeof loadContactActivity>> | null>(null);
  const [activityError, setActivityError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [avatar, setAvatar] = useState<{ userId: string; url: string } | null>(null);
  const [profileInfo, setProfileInfo] = useState<{ userId: string; profile: ChatContactProfile } | null>(null);
  const [actionModal, setActionModal] = useState<{
    title: string;
    message: string;
    copyValue?: string;
    copyLabel?: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const avatarViewer = useRef<HTMLDialogElement>(null);
  const linkedUserId = contact.linkedUserId;
  const providedAvatarUrl = contact.avatarUrl?.trim();
  const avatarUrl = providedAvatarUrl || (avatar?.userId === linkedUserId ? avatar?.url : null);
  const savedContactId = contact.isDiscovery ? null : contact.id;

  useEffect(() => {
    if (!linkedUserId) return;

    let active = true;
    void (async () => {
      const auth = await getWebAuth();
      const profile = await getChatContactProfile(auth, linkedUserId);
      if (active) setProfileInfo({ userId: linkedUserId, profile });
      if (providedAvatarUrl) return;
      const url = await resolveProfileAvatarUrl({
        avatar_url: null,
        avatar_file_id: profile.avatar_file_id,
      }, auth);

      if (active) setAvatar(url ? { userId: linkedUserId, url } : null);
    })().catch(() => {
      if (active) setAvatar(null);
    });
    return () => { active = false; };
  }, [linkedUserId, providedAvatarUrl]);

  useEffect(() => {
    let active = true;
    setActivityError(false);
    void loadContactActivity(savedContactId, linkedUserId ?? null)
      .then((result) => { if (active) setActivity(result); })
      .catch(() => {
        if (active) setActivityError(true);
      });
    return () => {
      active = false;
    };
  }, [savedContactId, linkedUserId, refresh]);

  const callLogs = activity?.calls ?? [];
  const talkDurationLabel = contactTalkTime(callLogs);
  const isMuted = Boolean(activity?.conversations.length && activity.conversations.every(({ muted }) => muted));
  const isBlocked = activity?.blocked ?? false;
  const removableContactId = activity?.contact?.id;
  const resolvedProfile = profileInfo && profileInfo.userId === linkedUserId ? profileInfo.profile : null;
  const occupation = resolvedProfile?.occupation || (contact.isDiscovery ? contact.profession : '');
  const location = resolvedProfile?.location ?? null;
  const socialLinks = resolvedProfile?.social_links ?? [];
  const displayName = resolvedProfile?.display_name?.trim() || contact.name;
  const contactAvatar = (
    <ChatAvatar
      name={contact.name}
      initials={contactInitials(contact.name)}
      avatarUrl={avatarUrl}
      size="lg"
    />
  );

  const renderCallIcon = (type: 'incoming' | 'outgoing' | 'missed') => {
    if (type === 'incoming') return <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-600" />;
    if (type === 'outgoing') return <ArrowUpRight className="w-3.5 h-3.5 text-blue-600" />;
    return <PhoneOff className="w-3.5 h-3.5 text-red-500" />;
  };

  const runAction = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      void showNotice(error instanceof Error ? error.message : 'No fue posible completar la acción.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleMuted = () => {
    if (!activity || !activity.conversations.length) return;
    void runAction(async () => {
      const auth = await getWebAuth();
      try {
        for (const conversation of activity.conversations) {
          await updateChatConversationNotifications(auth, conversation.id, {
            identity_id: activity.ownerId,
            notifications_enabled: isMuted,
          });
        }
      } finally {
        setRefresh((value) => value + 1);
      }
    });
  };

  const handleToggleBlocked = () => {
    if (!linkedUserId) return;
    void runAction(async () => {
      if (!isBlocked && !await confirmAction(`¿Bloquear a ${contact.name}?`)) return;
      await setContactBlocked(linkedUserId, !isBlocked);
      setActivity((current) => current && { ...current, blocked: !isBlocked });
    });
  };

  const handleOpenFile = (messageId: string) => {
    if (!activity) return;
    void runAction(async () => {
      const auth = await getWebAuth();
      const { url } = await getChatMessageAttachmentAccess(auth, messageId, activity.ownerId);
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
    });
  };

  const openInfoModal = (modal: { title: string; message: string; copyValue?: string; copyLabel?: string }) => {
    setCopied(false);
    setActionModal(modal);
  };

  const handleMessageClick = () => {
    if (linkedUserId && onSendMessage) {
      onSendMessage();
      return;
    }
    openInfoModal({
      title: 'Mensaje no disponible',
      message: `${contact.name} aún no tiene una cuenta de Buddy vinculada para recibir mensajes en la app.`,
    });
  };

  const handleCallClick = (video: boolean) => {
    if (linkedUserId && onStartCall) {
      onStartCall(video);
      return;
    }
    if (!video && detail.phone) {
      openInfoModal({
        title: 'Llamada telefónica',
        message: `${contact.name} no tiene una cuenta de Buddy vinculada. Puedes llamarlo al número ${detail.phone}.`,
        copyValue: detail.phone,
        copyLabel: 'Copiar número',
      });
      return;
    }
    openInfoModal({
      title: video ? 'Videollamada no disponible' : 'Llamada no disponible',
      message: `${contact.name} aún no tiene una cuenta de Buddy vinculada para ${video ? 'videollamadas' : 'llamadas'} en la app.`,
    });
  };

  const handleEmailClick = () => {
    if (detail.email) {
      openInfoModal({
        title: 'Correo electrónico',
        message: `Puedes escribirle a ${contact.name} a la dirección ${detail.email}.`,
        copyValue: detail.email,
        copyLabel: 'Copiar correo',
      });
      return;
    }
    openInfoModal({
      title: 'Sin correo registrado',
      message: `${contact.name} no tiene un correo electrónico registrado en su perfil.`,
    });
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-neutral-50 select-none">
      {avatarUrl && (
        <dialog
          key={`${contact.id}:${avatarUrl}`}
          ref={avatarViewer}
          aria-label={`Foto de perfil de ${contact.name}`}
          className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-neutral-950 p-0 text-white"
        >
          <div className="flex h-full flex-col p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
            <form method="dialog" className="flex justify-end">
              <button
                type="submit"
                aria-label="Cerrar foto"
                className="grid h-11 w-11 place-items-center rounded-full bg-white/10 hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                <X className="h-6 w-6" aria-hidden="true" />
              </button>
            </form>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={avatarUrl}
              alt={`Foto de perfil de ${contact.name}`}
              className="min-h-0 w-full flex-1 object-contain"
            />
          </div>
        </dialog>
      )}
      <div className="flex items-center px-4 py-3 border-b border-neutral-200 bg-white sticky top-0 z-10">
        <button type="button" onClick={onBack} className="p-1.5 rounded-full text-neutral-600 hover:bg-neutral-100"><ArrowLeft className="w-5 h-5" /></button>
        <h1 className="font-semibold text-sm text-neutral-900 ml-2">Perfil del Contacto</h1>
      </div>

      <div className="mx-auto min-h-0 w-full max-w-lg flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        <div className="bg-white rounded-2xl border border-neutral-200 p-5 text-center shadow-xs space-y-2">
          <div className="relative w-20 h-20 mx-auto">
            {avatarUrl ? (
              <button
                type="button"
                aria-label={`Ampliar foto de ${contact.name}`}
                aria-haspopup="dialog"
                onClick={() => avatarViewer.current?.showModal()}
                className="block cursor-zoom-in rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-primary"
              >
                {contactAvatar}
              </button>
            ) : contactAvatar}
            {detail.online && <div className="absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white" />}
          </div>
          <div className="space-y-0.5">
            <div className="flex items-center justify-center gap-1.5 font-semibold text-base text-neutral-900">
              <span className="min-w-0 break-words [overflow-wrap:anywhere]">{displayName}</span>
              {contact.verified && <CheckCircle2 className="w-4 h-4 text-brand-primary shrink-0" />}
              {contact.isFavorite && <span className="text-[9px] font-semibold bg-amber-100 text-amber-800 px-1 py-0.5 rounded">Fav</span>}
            </div>
            {occupation && <p className="text-xs font-normal text-neutral-500">{occupation}</p>}
            <p className="text-xs text-neutral-500 font-normal">{contact.company}</p>
            {resolvedProfile && (
              <div className="flex items-center justify-center gap-1.5 pt-1">
                <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${resolvedProfile.is_available ? 'bg-emerald-50 text-emerald-700' : 'bg-neutral-100 text-neutral-500'}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${resolvedProfile.is_available ? 'bg-emerald-500' : 'bg-neutral-400'}`} />
                  {resolvedProfile.is_available ? 'Disponible' : 'No disponible'}
                </span>
                {resolvedProfile.identity_type === 'commercial_profile' && (
                  <span className="rounded-full bg-brand-primary/10 px-2 py-0.5 text-[10px] font-medium text-brand-primary">
                    Perfil comercial
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {(linkedUserId || detail.email) && (
          <div className={`grid items-start gap-1 rounded-2xl border border-neutral-200 bg-white px-2 py-4 shadow-xs sm:px-4 ${linkedUserId ? 'grid-cols-4' : 'grid-cols-1'}`}>
            {linkedUserId && (
              <>
                <button type="button" disabled={isBlocked} onClick={handleMessageClick} className="flex flex-col items-center gap-1.5 disabled:opacity-50"><div className="w-10 h-10 rounded-full bg-neutral-100 text-brand-primary flex items-center justify-center hover:bg-brand-primary/10"><MessageSquare className="w-4.5 h-4.5" /></div><span className="text-[11px] font-normal text-neutral-800">Mensaje</span></button>
                <button type="button" disabled={isBlocked} onClick={() => handleCallClick(false)} className="flex flex-col items-center gap-1.5 disabled:opacity-50"><div className="w-10 h-10 rounded-full bg-neutral-100 text-brand-primary flex items-center justify-center hover:bg-brand-primary/10"><Phone className="w-4.5 h-4.5" /></div><span className="text-[11px] font-normal text-neutral-800">Llamar</span></button>
                <button type="button" disabled={isBlocked} onClick={() => handleCallClick(true)} className="flex flex-col items-center gap-1.5 disabled:opacity-50"><div className="w-10 h-10 rounded-full bg-neutral-100 text-brand-primary flex items-center justify-center hover:bg-brand-primary/10"><Video className="w-4.5 h-4.5" /></div><span className="text-[11px] font-normal text-neutral-800">Video</span></button>
              </>
            )}
            {(linkedUserId || detail.email) && (
              <button type="button" onClick={handleEmailClick} className="flex flex-col items-center gap-1.5"><div className={`w-10 h-10 rounded-full bg-neutral-100 flex items-center justify-center ${detail.email ? 'text-brand-primary hover:bg-brand-primary/10' : 'text-neutral-400'}`}><Mail className="w-4.5 h-4.5" /></div><span className="text-[11px] font-normal text-neutral-800">Correo</span></button>
            )}
          </div>
        )}

        {(detail.phone || detail.email || occupation || contact.company || location || detail.activity || contact.interests.length > 0 || socialLinks.length > 0) && <div className="space-y-1.5">
          <h3 className="text-[11px] uppercase tracking-wider font-semibold text-neutral-500 px-1">Información General</h3>
          <div className="rounded-2xl border border-neutral-200 bg-white p-4 divide-y divide-neutral-100 shadow-xs [overflow-wrap:anywhere] [&>div>div]:min-w-0">
            {detail.phone && <div className="py-2 flex items-start gap-3"><Phone className="w-4 h-4 text-neutral-500 shrink-0 mt-0.5" /><div><p className="text-[10px] text-neutral-400 font-normal">Teléfono</p><p className="text-xs text-neutral-900">{detail.phone}</p></div></div>}
            {detail.email && <div className="py-2 flex items-start gap-3"><Mail className="w-4 h-4 text-neutral-500 shrink-0 mt-0.5" /><div><p className="text-[10px] text-neutral-400 font-normal">Correo Electrónico</p><p className="text-xs text-neutral-900">{detail.email}</p></div></div>}
            {(occupation || contact.company) && <div className="py-2 flex items-start gap-3"><Briefcase className="w-4 h-4 text-neutral-500 shrink-0 mt-0.5" /><div><p className="text-[10px] text-neutral-400 font-normal">Ocupación y empresa</p><p className="text-xs text-neutral-900">{[occupation, contact.company].filter(Boolean).join(' — ')}</p></div></div>}
            {location && <div className="py-2 flex items-start gap-3"><MapPin className="w-4 h-4 text-neutral-500 shrink-0 mt-0.5" /><div><p className="text-[10px] text-neutral-400">Ubicación</p><p className="text-xs text-neutral-900">{location}</p></div></div>}
            {detail.activity && detail.activity !== occupation && <div className="py-2 flex items-start gap-3"><Layers className="w-4 h-4 text-neutral-500 shrink-0 mt-0.5" /><div><p className="text-[10px] text-neutral-400">Actividad económica</p><p className="text-xs text-neutral-900">{detail.activity}</p></div></div>}
            {contact.interests.length > 0 && <div className="py-2 flex items-start gap-3"><Heart className="w-4 h-4 text-neutral-500 shrink-0 mt-0.5" /><div><p className="mb-1 text-[10px] text-neutral-400">Intereses</p><div className="flex flex-wrap gap-1">{contact.interests.map((item) => <span key={item} className="rounded-md bg-neutral-100 px-2 py-0.5 text-[10px] text-neutral-600">{item}</span>)}</div></div></div>}
            {socialLinks.length > 0 && (
              <div className="py-2 flex items-start gap-3">
                <Globe className="w-4 h-4 text-neutral-500 shrink-0 mt-0.5" />
                <div>
                  <p className="mb-1 text-[10px] text-neutral-400">Redes sociales</p>
                  <div className="space-y-1">
                    {socialLinks.map((link) => (
                      <a
                        key={`${link.platform}:${link.url}`}
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block text-xs text-brand-primary hover:underline"
                      >
                        {link.platform}: {link.url}
                      </a>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>}

        <div className="space-y-1.5">
          <h3 className="text-[11px] uppercase tracking-wider font-semibold text-neutral-500 px-1">Historial de Llamadas</h3>
          {!activity || activityError ? (
            <div className="rounded-2xl border border-neutral-200 bg-white p-4 text-sm text-neutral-600">
              {activityError ? (
                <button type="button" onClick={() => setRefresh((value) => value + 1)}>No se pudo cargar la actividad. Reintentar</button>
              ) : 'Cargando actividad…'}
            </div>
          ) : (
          <div className="bg-white rounded-2xl border border-neutral-200 shadow-xs overflow-hidden">
            <div className="grid grid-cols-3 border-b border-neutral-100 p-3 text-center">
              <div><p className="text-sm font-semibold text-brand-primary">{callLogs.length}</p><p className="text-[10px] font-normal text-neutral-500">Total Llamadas</p></div>
              <div className="border-x border-neutral-100"><p className="text-sm font-semibold text-brand-primary">{talkDurationLabel}</p><p className="text-[10px] font-normal text-neutral-500">Tiempo Hablado</p></div>
              <div><p className="text-sm font-semibold text-brand-primary">{callLogs[0] ? new Date(callLogs[0].started_at).toLocaleDateString('es-CO') : '—'}</p><p className="text-[10px] font-normal text-neutral-500">Última Llamada</p></div>
            </div>
            <div className="p-3 divide-y divide-neutral-100">
              {callLogs.length === 0 ? (
                <p className="py-2 text-xs text-neutral-400 text-center">Sin llamadas registradas</p>
              ) : (
                callLogs.map((log) => {
                  const type = log.started_by === activity.ownerId ? 'outgoing'
                    : ['missed', 'declined'].includes(log.status) ? 'missed' : 'incoming';
                  return (
                    <div key={log.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                      <span className="flex items-center gap-2">{renderCallIcon(type)}{log.kind === 'video' ? 'Videollamada' : 'Llamada'} {type === 'incoming' ? 'entrante' : type === 'outgoing' ? 'saliente' : 'perdida'}</span>
                      <time dateTime={log.started_at} className="text-right text-neutral-500">{new Date(log.started_at).toLocaleString('es-CO')}</time>
                    </div>
                  );
                })
              )}
            </div>
          </div>
          )}
        </div>

        <div className="space-y-1.5">
          <h3 className="text-[11px] uppercase tracking-wider font-semibold text-neutral-500 px-1">Archivos compartidos</h3>
          <div className="bg-white rounded-2xl border border-neutral-200 p-4 text-xs text-neutral-500 shadow-xs">
            {!activity || activityError ? 'Archivos pendientes de cargar.'
              : activity.sharedMessages.length === 0 ? 'No hay archivos compartidos en el chat directo.'
                : activity.sharedMessages.map((message) => (
                  <button key={message.id} type="button" disabled={busy} onClick={() => handleOpenFile(message.id)}
                    className="block w-full rounded-lg px-2 py-2 text-left text-brand-primary hover:bg-brand-primary/5 disabled:opacity-50">
                    {message.name || `Abrir adjunto del ${new Date(message.created_at).toLocaleString('es-CO')}`}
                  </button>
                ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <h3 className="text-[11px] uppercase tracking-wider font-semibold text-neutral-500 px-1">Opciones</h3>
          <div className="bg-white rounded-2xl border border-neutral-200 divide-y divide-neutral-100 shadow-xs">
            {Boolean(activity?.conversations.length) && (
              <button type="button" disabled={busy} onClick={handleToggleMuted} className="flex w-full items-center gap-3 p-3 text-left text-xs text-neutral-800 hover:bg-neutral-50 disabled:opacity-50">{isMuted ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}{isMuted ? 'Activar notificaciones' : 'Silenciar notificaciones'}</button>
            )}
            {linkedUserId && (
              <button type="button" disabled={busy || !activity || activityError} onClick={handleToggleBlocked} className="flex w-full items-center gap-3 p-3 text-left text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"><ShieldAlert className="h-4 w-4" />{isBlocked ? 'Desbloquear contacto' : 'Bloquear contacto'}</button>
            )}
            {removableContactId && (
              <button type="button" disabled={busy} className="flex w-full items-center gap-3 p-3 text-left text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
                onClick={() => void runAction(async () => {
                  if (!await confirmAction(`¿Eliminar a ${contact.name} de tus contactos?`)) return;
                  await removeSavedContact(removableContactId);
                  onContactDeleted?.(removableContactId);
                  onBack();
                })}>
                <Trash2 className="h-4 w-4" />Eliminar contacto
              </button>
            )}
          </div>
        </div>
      </div>

      {actionModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="contact-action-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/50 p-4"
          onClick={() => setActionModal(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-6 text-neutral-900 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <h2 id="contact-action-modal-title" className="text-base font-semibold text-neutral-900">
                {actionModal.title}
              </h2>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={() => setActionModal(null)}
                className="rounded-full p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-sm text-neutral-600">{actionModal.message}</p>
            <div className="mt-5 flex justify-end gap-2">
              {actionModal.copyValue && (
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(actionModal.copyValue!);
                    setCopied(true);
                  }}
                  className="rounded-xl border border-neutral-200 px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
                >
                  {copied ? 'Copiado' : actionModal.copyLabel || 'Copiar'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setActionModal(null)}
                className="rounded-xl bg-brand-primary px-4 py-2 text-xs font-medium text-white hover:opacity-90"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
