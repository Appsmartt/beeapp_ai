import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Bell,
  BellOff,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  Clock,
  Globe,
  MapPin,
  MessageCircle,
  Paperclip,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  ShieldBan,
  ShieldCheck,
  Trash2,
  Video,
} from 'lucide-react-native';
import { colors } from '@beeapp/design-system';
import {
  contactTalkTime,
  type ContactCallRecord,
  getChatContactProfile,
  getChatMessageAttachmentAccess,
  loadContactActivity,
  removeSavedContact,
  setContactBlocked,
  startCall,
  updateChatConversationNotifications,
  getStorageFileAccess,
} from '@beeapp/api-client';
import type {
  ChatContactProfile,
} from '@beeapp/shared-types';

import ScreenSafeArea from '../../../src/components/layout/ScreenSafeArea';
import {
  checkCallPermissions,
  showCallPermissionSettings,
} from '../../../src/services/callPermissions';
import {
  useModuleNav,
  useScreenParams,
} from '../../../src/components/embedded/EmbeddedNavContext';
import {
  getValidSessionCredentials,
} from '../../../src/services/authSession';
import {
  getInitials,
} from '../../../src/services/chatService';


import { appAlert } from '../../../src/components/feedback/appAlert';
import { setActiveCallCredentials } from '../../../src/stores/activeCallStore';

const AVATAR_BACKGROUND = '#F3E8FF';
const CALLS_PAGE_SIZE = 5;
const SHARED_PAGE_SIZE = 5;

function formatCallDuration(call: ContactCallRecord): string | null {
  if (call.status !== 'ended' || !call.connected_at || !call.ended_at) {
    return null;
  }
  const secs = Math.floor((Date.parse(call.ended_at) - Date.parse(call.connected_at)) / 1000);
  if (!Number.isFinite(secs) || secs < 0) return null;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return mins > 0 ? `${mins} min ${rem} s` : `${rem} s`;
}

function formatCallDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('es-CO', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function describeCallStatus(
  call: ContactCallRecord,
  ownerId: string,
): {
  label: string;
  tone: 'success' | 'danger' | 'warning' | 'neutral';
  outgoing: boolean;
} {
  const outgoing = call.started_by === ownerId;
  const duration = formatCallDuration(call);
  switch (call.status) {
    case 'ended':
      return {
        label: duration ? `Completada · ${duration}` : 'Completada',
        tone: 'success',
        outgoing,
      };
    case 'active':
      return { label: 'En curso', tone: 'success', outgoing };
    case 'ringing':
      return { label: outgoing ? 'Llamando…' : 'Entrante', tone: 'warning', outgoing };
    case 'missed':
      return {
        label: outgoing ? 'Sin respuesta' : 'Perdida',
        tone: 'danger',
        outgoing,
      };
    case 'declined':
      return {
        label: outgoing ? 'Rechazada' : 'Rechazada por ti',
        tone: 'danger',
        outgoing,
      };
    case 'cancelled':
      return { label: 'Cancelada', tone: 'neutral', outgoing };
    default:
      return { label: call.status || 'Finalizada', tone: 'neutral', outgoing };
  }
}

function buildContactMeta(
  contact: ChatContactProfile,
): string | null {
  if (contact.occupation) {
    return contact.occupation;
  }

  if (contact.location) {
    return contact.location;
  }

  if (contact.identity_type === 'commercial_profile') {
    return 'Perfil comercial de Buddy';
  }

  return null;
}

export default function ContactDetailScreen() {
  const router = useModuleNav();
  const params = useScreenParams();

  const identityId = String(params.id || '').trim();
  const routeDisplayName = String(
    params.displayName || '',
  ).trim();
  const routeAvatarUrl = String(
    params.avatarUrl || '',
  ).trim();

  const [contact, setContact] =
    useState<ChatContactProfile | null>(null);

  const [avatarUrl, setAvatarUrl] =
    useState<string | null>(null);

  const [loading, setLoading] =
    useState(true);

  const [refreshing, setRefreshing] =
    useState(false);

  const [avatarFailed, setAvatarFailed] =
    useState(false);

  const [activity, setActivity] = useState<Awaited<ReturnType<typeof loadContactActivity>> | null>(null);
  const [activityError, setActivityError] = useState(false);
  const [callsPage, setCallsPage] = useState(1);
  const [sharedPage, setSharedPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const actionInProgress = useRef(false);

  const [error, setError] =
    useState<string | null>(null);

  const loadContact = useCallback(
    async (
      options: {
        refresh?: boolean;
      } = {},
    ) => {
      if (!identityId) {
        setContact(null);
        setAvatarUrl(null);
        setError(
          'No fue posible identificar el contacto.',
        );
        setLoading(false);
        setRefreshing(false);
        return;
      }

      if (options.refresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      setError(null);

      try {
        const auth = await getValidSessionCredentials();

        if (!auth) {
          throw new Error(
            'Tu sesión expiró. Inicia sesión nuevamente.',
          );
        }

        const nextContact = await getChatContactProfile(
          auth,
          identityId,
        );

        setContact({
          ...nextContact,
          display_name: (
            nextContact.display_name.trim()
            || routeDisplayName
            || 'Usuario Buddy'
          ),
        });
        setAvatarFailed(false);
        setAvatarUrl(routeAvatarUrl || null);
        setActivityError(false);
        setCallsPage(1);
        setSharedPage(1);
        try {
          setActivity(nextContact.identity_type === 'profile' && nextContact.profile_id
            ? await loadContactActivity(null, nextContact.profile_id)
            : null);
        } catch {
          setActivity(null);
          setActivityError(true);
        }

        if (!routeAvatarUrl && nextContact.avatar_file_id) {
          try {
            const avatarAccess = await getStorageFileAccess(
              auth,
              nextContact.avatar_file_id,
            );

            setAvatarUrl(avatarAccess.url);
          } catch {
            setAvatarUrl(null);
          }
        }
      } catch (loadError) {
        setContact(null);
        setAvatarUrl(null);
        setError(
          loadError instanceof Error
            ? loadError.message
            : 'No fue posible cargar el perfil del contacto.',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [
      identityId,
      routeAvatarUrl,
      routeDisplayName,
    ],
  );

  useEffect(() => {
    void loadContact();
  }, [loadContact]);

  const initials = useMemo(
    () => getInitials(contact?.display_name || ''),
    [contact?.display_name],
  );

  const contactMeta = contact
    ? buildContactMeta(contact)
    : null;

  const canRenderAvatar = Boolean(
    avatarUrl && !avatarFailed,
  );

  const directChat = activity?.conversations[0];
  const muted = Boolean(directChat && activity?.conversations.every((chat) => chat.muted));
  const blocked = activity?.blocked ?? false;

  const totalCalls = activity?.calls.length ?? 0;
  const totalCallsPages = Math.max(1, Math.ceil(totalCalls / CALLS_PAGE_SIZE));
  const safeCallsPage = Math.min(callsPage, totalCallsPages);
  const paginatedCalls = useMemo(() => {
    if (!activity?.calls.length) return [];
    const start = (safeCallsPage - 1) * CALLS_PAGE_SIZE;
    return activity.calls.slice(start, start + CALLS_PAGE_SIZE);
  }, [activity?.calls, safeCallsPage]);

  const totalShared = activity?.sharedMessages.length ?? 0;
  const totalSharedPages = Math.max(1, Math.ceil(totalShared / SHARED_PAGE_SIZE));
  const safeSharedPage = Math.min(sharedPage, totalSharedPages);
  const paginatedShared = useMemo(() => {
    if (!activity?.sharedMessages.length) return [];
    const start = (safeSharedPage - 1) * SHARED_PAGE_SIZE;
    return activity.sharedMessages.slice(start, start + SHARED_PAGE_SIZE);
  }, [activity?.sharedMessages, safeSharedPage]);

  const runAction = async (action: () => Promise<void>) => {
    if (actionInProgress.current) return;
    actionInProgress.current = true;
    setBusy(true);
    try {
      await action();
    } catch (actionError) {
      appAlert('No fue posible completar la acción', actionError instanceof Error ? actionError.message : 'Inténtalo nuevamente.');
    } finally {
      actionInProgress.current = false;
      setBusy(false);
    }
  };

  const requireSession = async () => {
    const auth = await getValidSessionCredentials();
    if (!auth) throw new Error('Tu sesión expiró. Inicia sesión nuevamente.');
    return auth;
  };

  const launchCall = (isVideo: boolean) => {
    if (!activity || !directChat || blocked) return;
    void runAction(async () => {
      const auth = await requireSession();
      try {
        await checkCallPermissions(isVideo, true);
      } catch (error) {
        showCallPermissionSettings(error instanceof Error ? error.message : 'Revisa los permisos de llamadas.');
        return;
      }
      const response = await startCall(auth, directChat.id, {
        actor_identity_id: activity.ownerId,
        call_type: isVideo ? 'video' : 'voice',
      });
      setActiveCallCredentials(response);
      router.push({
        pathname: '/(main)/chat/call',
        params: {
          callId: response.call.id,
          conversationId: directChat.id,
          actorIdentityId: activity.ownerId,
          callType: response.call.call_type,
          name: contact?.display_name || routeDisplayName || response.display_name || '',
          avatarUrl: avatarUrl || routeAvatarUrl || '',
        },
      });
    });
  };

  if (loading && !contact) {
    return (
      <ScreenSafeArea style={styles.safeArea}>
        <View style={styles.centerState}>
          <ActivityIndicator
            size="large"
            color={colors.brand.primary}
          />

          <Text style={styles.loadingText}>
            Cargando perfil del contacto...
          </Text>
        </View>
      </ScreenSafeArea>
    );
  }

  if (!contact) {
    return (
      <ScreenSafeArea style={styles.safeArea}>
        <View style={styles.centerState}>
          <Text style={styles.errorText}>
            {error || 'No fue posible cargar el contacto.'}
          </Text>

          <TouchableOpacity
            style={styles.retryButton}
            onPress={() => {
              void loadContact({
                refresh: true,
              });
            }}
            activeOpacity={0.75}
          >
            <Text style={styles.retryButtonText}>
              Reintentar
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.backLink}
            onPress={() => router.back()}
            activeOpacity={0.75}
          >
            <Text style={styles.backLinkText}>
              Volver
            </Text>
          </TouchableOpacity>
        </View>
      </ScreenSafeArea>
    );
  }

  return (
    <ScreenSafeArea style={styles.safeArea}>
      <View style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.backButton}
            activeOpacity={0.7}
          >
            <ChevronLeft
              size={24}
              color={colors.neutral.text}
            />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>
            Perfil del contacto
          </Text>

          <View style={styles.headerSpacer} />
        </View>

        <ScrollView
          style={styles.scrollView}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadContact({ refresh: true })} />}
        >
          <View style={styles.profileHeaderCard}>
            <View style={styles.avatarWrap}>
              {canRenderAvatar ? (
                <Image
                  source={{
                    uri: avatarUrl as string,
                  }}
                  style={styles.avatarImage}
                  onError={() => {
                    setAvatarFailed(true);
                  }}
                  accessibilityLabel={
                    `Foto de ${contact.display_name}`
                  }
                />
              ) : (
                <Text style={styles.avatarText}>
                  {initials}
                </Text>
              )}
            </View>

            <Text
              style={styles.profileName}
              numberOfLines={2}
            >
              {contact.display_name}
            </Text>

            {contactMeta ? (
              <Text
                style={styles.profileMeta}
                numberOfLines={2}
              >
                {contactMeta}
              </Text>
            ) : null}

            {contact.identity_type === 'commercial_profile' ? (
              <Text style={styles.profileType}>
                Perfil comercial
              </Text>
            ) : null}
          </View>

          <Text style={styles.sectionTitle}>
            Información general
          </Text>

          <View style={styles.infoCard}>
            {contact.occupation ? (
              <View style={styles.infoRow}>
                <Briefcase
                  size={16}
                  color={colors.neutral.gray600}
                />

                <View style={styles.infoTextColumn}>
                  <Text style={styles.infoLabel}>
                    Ocupación
                  </Text>

                  <Text style={styles.infoValue}>
                    {contact.occupation}
                  </Text>
                </View>
              </View>
            ) : null}

            {contact.location ? (
              <View style={styles.infoRow}>
                <MapPin
                  size={16}
                  color={colors.neutral.gray600}
                />

                <View style={styles.infoTextColumn}>
                  <Text style={styles.infoLabel}>
                    Ubicación
                  </Text>

                  <Text style={styles.infoValue}>
                    {contact.location}
                  </Text>
                </View>
              </View>
            ) : null}

            {!contact.occupation && !contact.location ? (
              <Text style={styles.emptyInfoText}>
                Este contacto no ha compartido información adicional.
              </Text>
            ) : null}
          </View>

          {contact.social_links.length > 0 ? (
            <>
              <Text style={styles.sectionTitle}>
                Redes y enlaces
              </Text>

              <View style={styles.infoCard}>
                {contact.social_links.map((link, index) => (
                  <View
                    key={`${link.platform}-${link.url}`}
                    style={[
                      styles.infoRow,
                      index === contact.social_links.length - 1
                        ? styles.lastInfoRow
                        : null,
                    ]}
                  >
                    <Globe
                      size={16}
                      color={colors.neutral.gray600}
                    />

                    <View style={styles.infoTextColumn}>
                      <Text style={styles.infoLabel}>
                        {link.platform}
                      </Text>

                      <Text
                        onPress={/^https?:\/\//i.test(link.url)
                          ? () => void runAction(() => Linking.openURL(link.url))
                          : undefined}
                        style={styles.linkValue}
                        numberOfLines={1}
                      >
                        {link.url}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            </>
          ) : null}

          {activityError && (
            <TouchableOpacity onPress={() => void loadContact({ refresh: true })} style={styles.retryButton}>
              <Text style={styles.retryButtonText}>No se pudo cargar la actividad. Reintentar</Text>
            </TouchableOpacity>
          )}

          {activity && (
            <>
              {directChat && !blocked && (
                <View style={styles.quickActionsBar}>
                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={busy}
                    style={[styles.quickActionCard, busy && styles.disabledOpacity]}
                    activeOpacity={0.75}
                    onPress={() => router.push({ pathname: '/(main)/chat/conversation', params: { id: directChat.id } })}
                  >
                    <View style={styles.quickActionIconCircle}>
                      <MessageCircle size={20} color={colors.brand.primary} />
                    </View>
                    <Text style={styles.quickActionLabel}>Mensaje</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={busy}
                    style={[styles.quickActionCard, busy && styles.disabledOpacity]}
                    activeOpacity={0.75}
                    onPress={() => launchCall(false)}
                  >
                    <View style={styles.quickActionIconCircle}>
                      <Phone size={20} color={colors.brand.primary} />
                    </View>
                    <Text style={styles.quickActionLabel}>Llamar</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={busy}
                    style={[styles.quickActionCard, busy && styles.disabledOpacity]}
                    activeOpacity={0.75}
                    onPress={() => launchCall(true)}
                  >
                    <View style={styles.quickActionIconCircle}>
                      <Video size={20} color={colors.brand.primary} />
                    </View>
                    <Text style={styles.quickActionLabel}>Videollamar</Text>
                  </TouchableOpacity>
                </View>
              )}

              <Text style={styles.sectionTitle}>Historial de llamadas</Text>
              <View style={styles.infoCard}>
                <View style={styles.statsGrid}>
                  <View style={styles.statBox}>
                    <Text style={styles.statLabel}>Total</Text>
                    <Text style={styles.statValue}>{totalCalls}</Text>
                  </View>
                  <View style={[styles.statBox, styles.statBoxMiddle]}>
                    <View style={styles.statLabelRow}>
                      <Clock size={12} color={colors.neutral.gray600} />
                      <Text style={styles.statLabel}>Tiempo hablado</Text>
                    </View>
                    <Text style={styles.statValue} numberOfLines={2}>
                      {contactTalkTime(activity.calls)}
                    </Text>
                  </View>
                </View>

                <View style={styles.lastCallBanner}>
                  <Text style={styles.lastCallLabel}>Última llamada:</Text>
                  <Text style={styles.lastCallValue}>
                    {activity.calls[0] ? formatCallDateTime(activity.calls[0].started_at) : '—'}
                  </Text>
                </View>

                {totalCalls === 0 ? (
                  <Text style={styles.emptyInfoText}>Aún no hay llamadas registradas con este contacto.</Text>
                ) : (
                  <>
                    <View style={styles.callList}>
                      {paginatedCalls.map((call, index) => {
                        const statusInfo = describeCallStatus(call, activity.ownerId);
                        const isVideoCall = call.kind === 'video';
                        const isDanger = statusInfo.tone === 'danger';
                        const isSuccess = statusInfo.tone === 'success';
                        const isWarning = statusInfo.tone === 'warning';
                        const iconColor = isDanger
                          ? '#DC2626'
                          : isSuccess
                            ? '#059669'
                            : isWarning
                              ? '#D97706'
                              : colors.brand.primary;

                        return (
                          <View
                            key={call.id}
                            style={[
                              styles.callRow,
                              index === paginatedCalls.length - 1 ? styles.lastInfoRow : null,
                            ]}
                          >
                            <View
                              style={[
                                styles.callIconCircle,
                                isDanger
                                  ? styles.callIconDanger
                                  : isSuccess
                                    ? styles.callIconSuccess
                                    : styles.callIconPrimary,
                              ]}
                            >
                              {isVideoCall ? (
                                <Video size={16} color={iconColor} />
                              ) : isDanger ? (
                                <PhoneMissed size={16} color={iconColor} />
                              ) : statusInfo.outgoing ? (
                                <PhoneOutgoing size={16} color={iconColor} />
                              ) : (
                                <PhoneIncoming size={16} color={iconColor} />
                              )}
                            </View>

                            <View style={styles.callBody}>
                              <View style={styles.callTopLine}>
                                <Text style={styles.callTitle}>
                                  {isVideoCall ? 'Videollamada' : 'Llamada de voz'}
                                  {' · '}
                                  {statusInfo.outgoing ? 'Saliente' : 'Entrante'}
                                </Text>
                              </View>
                              <Text style={styles.callDate}>
                                {formatCallDateTime(call.started_at)}
                              </Text>
                            </View>

                            <View
                              style={[
                                styles.statusBadge,
                                isDanger
                                  ? styles.statusBadgeDanger
                                  : isSuccess
                                    ? styles.statusBadgeSuccess
                                    : isWarning
                                      ? styles.statusBadgeWarning
                                      : styles.statusBadgeNeutral,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.statusBadgeText,
                                  isDanger
                                    ? styles.statusTextDanger
                                    : isSuccess
                                      ? styles.statusTextSuccess
                                      : isWarning
                                        ? styles.statusTextWarning
                                        : styles.statusTextNeutral,
                                ]}
                              >
                                {statusInfo.label}
                              </Text>
                            </View>
                          </View>
                        );
                      })}
                    </View>

                    {totalCalls > CALLS_PAGE_SIZE && (
                      <View style={styles.paginationBar}>
                        <TouchableOpacity
                          accessibilityRole="button"
                          disabled={safeCallsPage <= 1}
                          onPress={() => setCallsPage((p) => Math.max(1, p - 1))}
                          style={[styles.pageButton, safeCallsPage <= 1 && styles.pageButtonDisabled]}
                          activeOpacity={0.7}
                        >
                          <ChevronLeft
                            size={16}
                            color={safeCallsPage <= 1 ? colors.neutral.gray400 : colors.brand.primary}
                          />
                          <Text style={[styles.pageButtonText, safeCallsPage <= 1 && styles.pageButtonTextDisabled]}>
                            Anterior
                          </Text>
                        </TouchableOpacity>

                        <View style={styles.pageIndicator}>
                          <Text style={styles.pageCounterText}>
                            Página {safeCallsPage} de {totalCallsPages}
                          </Text>
                          <Text style={styles.pageRangeText}>
                            {(safeCallsPage - 1) * CALLS_PAGE_SIZE + 1}–{Math.min(safeCallsPage * CALLS_PAGE_SIZE, totalCalls)} de {totalCalls}
                          </Text>
                        </View>

                        <TouchableOpacity
                          accessibilityRole="button"
                          disabled={safeCallsPage >= totalCallsPages}
                          onPress={() => setCallsPage((p) => Math.min(totalCallsPages, p + 1))}
                          style={[styles.pageButton, safeCallsPage >= totalCallsPages && styles.pageButtonDisabled]}
                          activeOpacity={0.7}
                        >
                          <Text style={[styles.pageButtonText, safeCallsPage >= totalCallsPages && styles.pageButtonTextDisabled]}>
                            Siguiente
                          </Text>
                          <ChevronRight
                            size={16}
                            color={safeCallsPage >= totalCallsPages ? colors.neutral.gray400 : colors.brand.primary}
                          />
                        </TouchableOpacity>
                      </View>
                    )}
                  </>
                )}
              </View>

              <Text style={styles.sectionTitle}>Archivos compartidos</Text>
              <View style={styles.infoCard}>
                {totalShared === 0 && (
                  <Text style={styles.emptyInfoText}>No hay archivos compartidos en el chat directo.</Text>
                )}
                {paginatedShared.map((message, index) => (
                  <TouchableOpacity
                    key={message.id}
                    accessibilityRole="button"
                    disabled={busy}
                    style={[
                      styles.infoRow,
                      index === paginatedShared.length - 1 && totalShared <= SHARED_PAGE_SIZE
                        ? styles.lastInfoRow
                        : null,
                    ]}
                    onPress={() => void runAction(async () => {
                      const { url } = await getChatMessageAttachmentAccess(await requireSession(), message.id, activity.ownerId);
                      await Linking.openURL(url);
                    })}
                  >
                    <Paperclip size={16} color={colors.brand.primary} />
                    <View style={styles.infoTextColumn}>
                      <Text style={styles.linkValue} numberOfLines={1}>
                        {message.name || 'Adjunto'}
                      </Text>
                      <Text style={styles.callDate}>
                        {formatCallDateTime(message.created_at)}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))}
                {totalShared > SHARED_PAGE_SIZE && (
                  <View style={styles.paginationBar}>
                    <TouchableOpacity
                      accessibilityRole="button"
                      disabled={safeSharedPage <= 1}
                      onPress={() => setSharedPage((p) => Math.max(1, p - 1))}
                      style={[styles.pageButton, safeSharedPage <= 1 && styles.pageButtonDisabled]}
                      activeOpacity={0.7}
                    >
                      <ChevronLeft
                        size={16}
                        color={safeSharedPage <= 1 ? colors.neutral.gray400 : colors.brand.primary}
                      />
                      <Text style={[styles.pageButtonText, safeSharedPage <= 1 && styles.pageButtonTextDisabled]}>
                        Anterior
                      </Text>
                    </TouchableOpacity>

                    <View style={styles.pageIndicator}>
                      <Text style={styles.pageCounterText}>
                        Página {safeSharedPage} de {totalSharedPages}
                      </Text>
                      <Text style={styles.pageRangeText}>
                        {(safeSharedPage - 1) * SHARED_PAGE_SIZE + 1}–{Math.min(safeSharedPage * SHARED_PAGE_SIZE, totalShared)} de {totalShared}
                      </Text>
                    </View>

                    <TouchableOpacity
                      accessibilityRole="button"
                      disabled={safeSharedPage >= totalSharedPages}
                      onPress={() => setSharedPage((p) => Math.min(totalSharedPages, p + 1))}
                      style={[styles.pageButton, safeSharedPage >= totalSharedPages && styles.pageButtonDisabled]}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.pageButtonText, safeSharedPage >= totalSharedPages && styles.pageButtonTextDisabled]}>
                        Siguiente
                      </Text>
                      <ChevronRight
                        size={16}
                        color={safeSharedPage >= totalSharedPages ? colors.neutral.gray400 : colors.brand.primary}
                      />
                    </TouchableOpacity>
                  </View>
                )}
              </View>

              <Text style={styles.sectionTitle}>Opciones</Text>
              <View style={styles.infoCard}>
                {directChat && (
                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={busy}
                    style={[
                      styles.infoRow,
                      !contact.profile_id && !activity.contact ? styles.lastInfoRow : null,
                    ]}
                    onPress={() => void runAction(async () => {
                      const auth = await requireSession();
                      try {
                        for (const chat of activity.conversations) {
                          await updateChatConversationNotifications(auth, chat.id, { identity_id: activity.ownerId, notifications_enabled: muted });
                        }
                      } finally {
                        await loadContact({ refresh: true });
                      }
                    })}
                  >
                    {muted ? (
                      <Bell size={16} color={colors.brand.primary} />
                    ) : (
                      <BellOff size={16} color={colors.brand.primary} />
                    )}
                    <Text style={styles.linkValue}>{muted ? 'Activar notificaciones' : 'Silenciar notificaciones'}</Text>
                  </TouchableOpacity>
                )}
                {contact.profile_id && (
                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={busy}
                    style={[
                      styles.infoRow,
                      !activity.contact ? styles.lastInfoRow : null,
                    ]}
                    onPress={() => {
                      const peerId = contact.profile_id;
                      if (!peerId) return;
                      const toggle = () => void runAction(async () => {
                        await setContactBlocked(peerId, !blocked);
                        setActivity((current) => current && { ...current, blocked: !blocked });
                      });
                      if (blocked) toggle();
                      else appAlert('Bloquear contacto', '¿Quieres bloquear a este contacto?', [
                        { text: 'Cancelar', style: 'cancel' },
                        { text: 'Bloquear', style: 'destructive', onPress: toggle },
                      ]);
                    }}
                  >
                    {blocked ? (
                      <ShieldCheck size={16} color={colors.brand.primary} />
                    ) : (
                      <ShieldBan size={16} color="#DC2626" />
                    )}
                    <Text style={blocked ? styles.linkValue : styles.dangerText}>
                      {blocked ? 'Desbloquear contacto' : 'Bloquear contacto'}
                    </Text>
                  </TouchableOpacity>
                )}
                {activity.contact && (
                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={busy}
                    style={[styles.infoRow, styles.lastInfoRow]}
                    onPress={() => {
                      const id = activity.contact?.id;
                      if (!id) return;
                      appAlert('Eliminar contacto', '¿Quieres quitar a este contacto de tu agenda?', [
                        { text: 'Cancelar', style: 'cancel' },
                        { text: 'Eliminar', style: 'destructive', onPress: () => void runAction(async () => {
                          await removeSavedContact(id);
                          setActivity((current) => current && { ...current, contact: null });
                        }) },
                      ]);
                    }}
                  >
                    <Trash2 size={16} color="#DC2626" />
                    <Text style={styles.dangerText}>Eliminar contacto</Text>
                  </TouchableOpacity>
                )}
              </View>
            </>
          )}

          {refreshing ? (
            <ActivityIndicator
              size="small"
              color={colors.brand.primary}
              style={styles.refreshIndicator}
            />
          ) : null}

          <View style={styles.bottomSpacer} />
        </ScrollView>
      </View>
    </ScreenSafeArea>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    backgroundColor: colors.neutral.gray50,
    flex: 1,
  },
  container: {
    flex: 1,
  },
  header: {
    alignItems: 'center',
    backgroundColor: colors.neutral.white,
    borderBottomColor: colors.neutral.gray100,
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  backButton: {
    padding: 4,
  },
  headerTitle: {
    color: colors.neutral.text,
    fontSize: 16,
    fontWeight: '800',
  },
  headerSpacer: {
    width: 24,
  },
  scrollView: {
    flex: 1,
  },
  profileHeaderCard: {
    alignItems: 'center',
    backgroundColor: colors.neutral.white,
    borderBottomColor: colors.neutral.gray200,
    borderBottomWidth: 1,
    paddingHorizontal: 24,
    paddingVertical: 24,
  },
  avatarWrap: {
    alignItems: 'center',
    backgroundColor: AVATAR_BACKGROUND,
    borderRadius: 48,
    height: 96,
    justifyContent: 'center',
    marginBottom: 12,
    overflow: 'hidden',
    width: 96,
  },
  avatarImage: {
    height: '100%',
    width: '100%',
  },
  avatarText: {
    color: colors.brand.primary,
    fontSize: 30,
    fontWeight: '800',
  },
  profileName: {
    color: colors.neutral.text,
    fontSize: 19,
    fontWeight: '800',
    textAlign: 'center',
  },
  profileMeta: {
    color: colors.neutral.gray600,
    fontSize: 13,
    fontWeight: '600',
    marginTop: 5,
    textAlign: 'center',
  },
  profileType: {
    color: colors.brand.primary,
    fontSize: 11,
    fontWeight: '700',
    marginTop: 7,
    textTransform: 'uppercase',
  },
  sectionTitle: {
    color: colors.neutral.gray600,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginBottom: 8,
    marginHorizontal: 20,
    marginTop: 24,
    textTransform: 'uppercase',
  },
  infoCard: {
    backgroundColor: colors.neutral.white,
    borderColor: colors.neutral.gray200,
    borderRadius: 16,
    borderWidth: 1,
    marginHorizontal: 16,
    paddingHorizontal: 16,
    paddingVertical: 4,
  },
  quickActionsBar: {
    flexDirection: 'row',
    gap: 10,
    marginHorizontal: 16,
    marginTop: 18,
  },
  quickActionCard: {
    alignItems: 'center',
    backgroundColor: colors.neutral.white,
    borderColor: colors.neutral.gray200,
    borderRadius: 16,
    borderWidth: 1,
    flex: 1,
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 14,
  },
  quickActionIconCircle: {
    alignItems: 'center',
    backgroundColor: '#F3E8FF',
    borderRadius: 22,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  quickActionLabel: {
    color: colors.neutral.text,
    fontSize: 12,
    fontWeight: '700',
  },
  disabledOpacity: {
    opacity: 0.55,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 12,
  },
  statBox: {
    backgroundColor: colors.neutral.gray50,
    borderColor: colors.neutral.gray100,
    borderRadius: 12,
    borderWidth: 1,
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  statBoxMiddle: {
    flex: 1.5,
  },
  statLabelRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 4,
  },
  statLabel: {
    color: colors.neutral.gray600,
    fontSize: 11,
    fontWeight: '600',
  },
  statValue: {
    color: colors.neutral.text,
    fontSize: 14,
    fontWeight: '800',
    marginTop: 4,
  },
  lastCallBanner: {
    alignItems: 'center',
    borderBottomColor: colors.neutral.gray100,
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingBottom: 12,
  },
  lastCallLabel: {
    color: colors.neutral.gray600,
    fontSize: 12,
    fontWeight: '600',
  },
  lastCallValue: {
    color: colors.neutral.text,
    fontSize: 12,
    fontWeight: '700',
  },
  callList: {
    paddingTop: 2,
  },
  callRow: {
    alignItems: 'center',
    borderBottomColor: colors.neutral.gray100,
    borderBottomWidth: 1,
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 12,
  },
  callIconCircle: {
    alignItems: 'center',
    borderRadius: 18,
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  callIconPrimary: {
    backgroundColor: '#F3E8FF',
  },
  callIconSuccess: {
    backgroundColor: '#ECFDF5',
  },
  callIconDanger: {
    backgroundColor: '#FEF2F2',
  },
  callBody: {
    flex: 1,
    gap: 2,
  },
  callTopLine: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  callTitle: {
    color: colors.neutral.text,
    fontSize: 13,
    fontWeight: '700',
  },
  callDate: {
    color: colors.neutral.gray600,
    fontSize: 11,
    fontWeight: '500',
  },
  statusBadge: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  statusBadgeSuccess: {
    backgroundColor: '#ECFDF5',
  },
  statusBadgeDanger: {
    backgroundColor: '#FEF2F2',
  },
  statusBadgeWarning: {
    backgroundColor: '#FFFBEB',
  },
  statusBadgeNeutral: {
    backgroundColor: colors.neutral.gray100,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  statusTextSuccess: {
    color: '#047857',
  },
  statusTextDanger: {
    color: '#B91C1C',
  },
  statusTextWarning: {
    color: '#B45309',
  },
  statusTextNeutral: {
    color: colors.neutral.gray600,
  },
  paginationBar: {
    alignItems: 'center',
    borderTopColor: colors.neutral.gray100,
    borderTopWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
    paddingVertical: 12,
  },
  pageButton: {
    alignItems: 'center',
    backgroundColor: '#F3E8FF',
    borderRadius: 10,
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  pageButtonDisabled: {
    backgroundColor: colors.neutral.gray100,
  },
  pageButtonText: {
    color: colors.brand.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  pageButtonTextDisabled: {
    color: colors.neutral.gray400,
  },
  pageIndicator: {
    alignItems: 'center',
  },
  pageCounterText: {
    color: colors.neutral.text,
    fontSize: 12,
    fontWeight: '700',
  },
  pageRangeText: {
    color: colors.neutral.gray600,
    fontSize: 10,
    fontWeight: '600',
    marginTop: 1,
  },
  dangerText: {
    color: '#DC2626',
    fontSize: 13,
    fontWeight: '700',
  },
  infoRow: {
    alignItems: 'flex-start',
    borderBottomColor: colors.neutral.gray100,
    borderBottomWidth: 1,
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 13,
  },
  lastInfoRow: {
    borderBottomWidth: 0,
  },
  infoTextColumn: {
    flex: 1,
  },
  infoLabel: {
    color: colors.neutral.gray600,
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 2,
    textTransform: 'capitalize',
  },
  infoValue: {
    color: colors.neutral.text,
    fontSize: 13,
    fontWeight: '700',
  },
  linkValue: {
    color: colors.brand.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  emptyInfoText: {
    color: colors.neutral.gray600,
    fontSize: 13,
    paddingVertical: 14,
    textAlign: 'center',
  },
  centerState: {
    alignItems: 'center',
    flex: 1,
    gap: 12,
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  loadingText: {
    color: colors.neutral.gray600,
    fontSize: 14,
    fontWeight: '600',
  },
  errorText: {
    color: colors.neutral.text,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 21,
    textAlign: 'center',
  },
  retryButton: {
    backgroundColor: colors.brand.primary,
    borderRadius: 8,
    marginTop: 4,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  retryButtonText: {
    color: colors.neutral.white,
    fontSize: 13,
    fontWeight: '700',
  },
  backLink: {
    padding: 8,
  },
  backLinkText: {
    color: colors.brand.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  refreshIndicator: {
    marginTop: 20,
  },
  bottomSpacer: {
    height: 70,
  },
});
