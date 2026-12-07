import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  AppState,
  Platform,
  StyleSheet,
  Text,
  View,
  type AppStateStatus,
} from 'react-native';
import {
  Stack,
  useRootNavigationState,
  useRouter,
} from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import * as FileSystem from 'expo-file-system';
import {
  getCallDetail,
  joinCall,
  declineCall,
  endCall,
  type CallDetailResponse,
  getStorageFileAccess,
  getSupabase,
  registerNativeUploader,
  resetUnauthorizedRequestNotification,
  subscribeUnauthorizedRequest,
} from '@beeapp/api-client';

registerNativeUploader(
  async ({ url, headers, fileUri }) => {
    const result = await FileSystem.uploadAsync(url, fileUri, {
      httpMethod: 'POST',
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers,
    });

    return {
      status: result.status,
      body: result.body,
    };
  },
  async (uri) => {
    const info = await FileSystem.getInfoAsync(uri);

    if (!info.exists || info.isDirectory) {
      return 0;
    }

    return info.size ?? 0;
  },
);

import '../src/services/authBootstrap';
import '../src/services/requestCacheSetup';
import AppDialogHost from '../src/components/feedback/AppDialogHost';
import AppLockScreen from '../src/components/security/AppLockScreen';
import { DowngradeRetentionHost } from '../src/components/profile/DowngradeRetentionModal';
import IncomingCallModal from '../src/components/chat/IncomingCallModal';
import PrivateChatPresenceController from '../src/components/chat/PrivateChatPresenceController';
import { offerInitialCallPermissions, checkCallPermissions, showCallPermissionSettings } from '../src/services/callPermissions';
import { setActiveCallCredentials, getActiveCallCredentials, subscribeActiveCall } from '../src/stores/activeCallStore';
import {
  completeNativeAnswer,
  dismissNativeCallUI,
  nativeCallAction,
  presentIosCall,
  setCallShowWhenLocked,
  subscribeNativeCallEvents,
  type NativeCallCredentials,
} from '../src/services/nativeCalls';
import {
  dismissIncomingCallNotification,
  initializePushNotifications,
  registerCurrentDeviceForPushNotifications,
  subscribePushNotifications,
} from '../src/services/pushNotifications';

initializePushNotifications();
import {
  clearAuthSession,
  getAuthSession,
  getValidAuthSession,
  getValidSessionCredentials,
  recoverAuthSessionAfterUnauthorized,
  subscribeAuthSession,
  validateStoredAuthSession,
} from '../src/services/authSession';
import {
  clearIncomingCall,
  getIncomingCall,
  setIncomingCall,
  subscribeIncomingCall,
  type IncomingCall,
} from '../src/stores/incomingCallStore';
import {
  parseChatPushEvent,
  getChatPushConversationId,
} from '../src/services/chatPushEvents';
import {
  applyChatRealtimeEvent,
} from '../src/stores/chatStore';
import {
  applyChatMessageIdPush,
  startChatRealtime,
  stopChatRealtime,
} from '../src/services/chatRealtime';

function isSessionRevokedPush(
  data: Record<string, unknown>,
  deviceSessionId: string | null,
): boolean {
  if (
    String(data.type || '').trim() !== 'session_revoked'
    || !deviceSessionId
  ) {
    return false;
  }

  const revokedSessionIds = data.revoked_device_session_ids;

  if (!Array.isArray(revokedSessionIds)) {
    return false;
  }

  return revokedSessionIds.some(
    (value) => String(value).trim() === deviceSessionId,
  );
}



const SESSION_REVOKED_MODAL_MS = 6_000;

function SessionRevocationHandler() {
  const router = useRouter();
  const handlingRef = useRef(false);
  const appStateRef = useRef<AppStateStatus>(
    AppState.currentState,
  );
  const [showRevokedModal, setShowRevokedModal] = useState(
    false,
  );

  const closeRevokedSession = useCallback(() => {
    if (handlingRef.current) {
      return;
    }

    handlingRef.current = true;

    void clearAuthSession()
      .catch(() => {
        // Aunque falle la limpieza local, se debe salir del área privada.
      })
      .finally(() => {
        if (appStateRef.current !== 'active') {
          router.replace('/(auth)/login');
          return;
        }

        setShowRevokedModal(true);
      });
  }, [router]);

  const validateSession = useCallback(async () => {
    if (handlingRef.current) {
      return;
    }

    const result = await validateStoredAuthSession();

    if (result === 'revoked') {
      closeRevokedSession();
    }
  }, [closeRevokedSession]);

  useEffect(() => {
    if (!showRevokedModal) {
      return;
    }

    const timeoutId = setTimeout(() => {
      setShowRevokedModal(false);
      router.replace('/(auth)/login');
    }, SESSION_REVOKED_MODAL_MS);

    return () => {
      clearTimeout(timeoutId);
    };
  }, [router, showRevokedModal]);

  useEffect(() => {
    resetUnauthorizedRequestNotification();
    handlingRef.current = false;

    void getValidAuthSession();
    void validateSession();

    const appStateSubscription = AppState.addEventListener(
      'change',
      (nextAppState: AppStateStatus) => {
        const wasActive = appStateRef.current === 'active';

        appStateRef.current = nextAppState;

        if (!wasActive && nextAppState === 'active') {
          void getValidAuthSession();
          void validateSession();
        }
      },
    );

    return () => {
      appStateSubscription.remove();
    };
  }, [validateSession]);

  useEffect(() => {
    return subscribeUnauthorizedRequest(() => {
      void (async () => {
        if (handlingRef.current) {
          return;
        }

        const recovered = await recoverAuthSessionAfterUnauthorized();

        if (recovered) {
          resetUnauthorizedRequestNotification();
          return;
        }

        const result = await validateStoredAuthSession();

        if (result === 'revoked') {
          closeRevokedSession();
          return;
        }

        resetUnauthorizedRequestNotification();
      })();
    });
  }, [closeRevokedSession]);

  useEffect(() => {
    const handleSessionRevokedPush = async (
      data: Record<string, unknown>,
    ) => {
      const authSession = await getAuthSession();

      if (
        isSessionRevokedPush(
          data,
          authSession?.deviceSessionId ?? null,
        )
      ) {
        closeRevokedSession();
      }
    };

    return subscribePushNotifications({
      onReceived: (data) => {
        void handleSessionRevokedPush(data);
      },
      onOpened: (data) => {
        void handleSessionRevokedPush(data);
      },
    });
  }, [closeRevokedSession]);

  if (!showRevokedModal) {
    return null;
  }

  return (
    <View
      pointerEvents="auto"
      style={sessionRevokedStyles.backdrop}
    >
      <View style={sessionRevokedStyles.card}>
        <View style={sessionRevokedStyles.iconWrap}>
          <Text style={sessionRevokedStyles.icon}>🔒</Text>
        </View>

        <Text style={sessionRevokedStyles.title}>
          Sesión cerrada
        </Text>

        <Text style={sessionRevokedStyles.description}>
          Tu sesión venció, fue revocada o ya no es válida. Por seguridad,
          cerramos esta sesión.
        </Text>

        <View style={sessionRevokedStyles.loadingRow}>
          <ActivityIndicator
            color="#6025D2"
            size="small"
          />
          <Text style={sessionRevokedStyles.loadingText}>
            Redirigiendo al inicio de sesión…
          </Text>
        </View>

        <View style={sessionRevokedStyles.progressTrack}>
          <View style={sessionRevokedStyles.progressFill} />
        </View>
      </View>
    </View>
  );
}

const sessionRevokedStyles = StyleSheet.create({
  backdrop: {
    alignItems: 'center',
    backgroundColor: 'rgba(20, 10, 45, 0.72)',
    bottom: 0,
    elevation: 999,
    justifyContent: 'center',
    left: 0,
    paddingHorizontal: 28,
    position: 'absolute',
    right: 0,
    top: 0,
    zIndex: 999,
  },
  card: {
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderColor: 'rgba(96, 37, 210, 0.12)',
    borderRadius: 28,
    borderWidth: 1,
    elevation: 12,
    maxWidth: 390,
    paddingHorizontal: 28,
    paddingVertical: 30,
    shadowColor: '#1B0B3A',
    shadowOffset: {
      width: 0,
      height: 12,
    },
    shadowOpacity: 0.28,
    shadowRadius: 24,
    width: '100%',
  },
  iconWrap: {
    alignItems: 'center',
    backgroundColor: '#F0EAFF',
    borderRadius: 36,
    height: 72,
    justifyContent: 'center',
    marginBottom: 18,
    width: 72,
  },
  icon: {
    fontSize: 31,
  },
  title: {
    color: '#24114A',
    fontSize: 23,
    fontWeight: '700',
    letterSpacing: -0.3,
    marginBottom: 10,
  },
  description: {
    color: '#685D7D',
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
  },
  loadingRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    marginTop: 25,
  },
  loadingText: {
    color: '#6025D2',
    fontSize: 13,
    fontWeight: '600',
  },
  progressTrack: {
    backgroundColor: '#EEE7FF',
    borderRadius: 3,
    height: 6,
    marginTop: 22,
    overflow: 'hidden',
    width: '100%',
  },
  progressFill: {
    backgroundColor: '#6025D2',
    borderRadius: 3,
    height: '100%',
    width: '100%',
  },
});

function parseIncomingCallFromPayload(
  data: Record<string, unknown>,
  ownUserId: string | null,
): IncomingCall | null {
  const callId = String(data.call_id || '').trim();
  const conversationId = String(data.conversation_id || '').trim();
  if (!callId || !conversationId) return null;

  const callerIdentityId = String(data.caller_identity_id || '').trim();
  if (ownUserId && callerIdentityId && callerIdentityId === ownUserId) return null;

  const rawExpiresMs = Number(data.ring_expires_at_ms);
  const parsedExpires = Number.isFinite(rawExpiresMs) && rawExpiresMs > 0
    ? rawExpiresMs
    : Date.parse(String(data.ring_expires_at || ''));
  if (Number.isFinite(parsedExpires) && parsedExpires <= Date.now()) return null;

  const expiresAt = Number.isFinite(parsedExpires)
    ? Math.min(parsedExpires, Date.now() + 65_000)
    : Date.now() + 55_000;
  const ticket = typeof data.call_ticket === 'string' && data.call_ticket.trim()
    ? data.call_ticket.trim()
    : undefined;

  return {
    callId,
    conversationId,
    callType: String(data.call_type || '').trim() === 'video' ? 'video' : 'voice',
    callerIdentityId,
    callerName: String(data.caller_name || '').trim() || 'Buddy AI',
    receivedAt: Date.now(),
    expiresAt,
    nativeTicket: ticket,
  };
}

function AppPushNotifications() {
  const router = useRouter();
  const navigationReady = Boolean(useRootNavigationState()?.key);
  const [identity, setIdentity] = useState<string | null>(null);
  const [incomingCall, setIncoming] = useState(getIncomingCall);
  const dismissed = useRef(new Map<string, number>());
  const handling = useRef(new Set<string>());

  const dismiss = useCallback((callId?: string) => {
    if (callId) {
      dismissed.current.set(callId, Date.now() + 60_000);
      dismissIncomingCallNotification(callId);
    }
    clearIncomingCall(callId);
  }, []);

  const showIncoming = useCallback((call: IncomingCall) => {
    for (const [id, expires] of dismissed.current) {
      if (expires <= Date.now()) dismissed.current.delete(id);
    }
    if (call.expiresAt <= Date.now() || dismissed.current.has(call.callId)
      || getActiveCallCredentials() || getIncomingCall()?.callId === call.callId) return;
    if (!presentIosCall(call)) setIncomingCall(call);
  }, []);

  const openConnectedCall = useCallback((call: IncomingCall, actor = identity, native = false) => {
    if (!actor) return;
    clearIncomingCall(call.callId);
    if (!native || Platform.OS !== 'ios') dismissIncomingCallNotification(call.callId);
    router.push({
      pathname: '/(main)/chat/call',
      params: {
        callId: call.callId,
        conversationId: call.conversationId,
        actorIdentityId: actor,
        callType: call.callType,
        name: call.callerName,
        avatarUrl: call.callerAvatarUrl || '',
        nativeAnswer: native && Platform.OS === 'ios' ? '1' : '',
      },
    });
  }, [identity, router]);

  useEffect(() => subscribeIncomingCall(() => setIncoming(getIncomingCall())), []);

  useEffect(() => {
    const syncLockScreenVisibility = () => {
      setCallShowWhenLocked(Boolean(getIncomingCall() || getActiveCallCredentials()));
    };
    syncLockScreenVisibility();
    const unsubIncoming = subscribeIncomingCall(syncLockScreenVisibility);
    const unsubActive = subscribeActiveCall(syncLockScreenVisibility);
    return () => {
      unsubIncoming();
      unsubActive();
      setCallShowWhenLocked(false);
    };
  }, []);

  useEffect(() => {
    if (!navigationReady) return;
    void offerInitialCallPermissions().then(() => registerCurrentDeviceForPushNotifications()).catch(() => undefined);
  }, [navigationReady]);

  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const applySession = (userId: string | null) => {
      if (disposed) return;
      setIdentity(userId);
      if (!userId) {
        clearIncomingCall();
        return;
      }
      void registerCurrentDeviceForPushNotifications();
    };
    const refresh = async (preserveIfPending = false) => {
      try {
        const session = await getAuthSession();
        if (disposed) return;
        if (!session && preserveIfPending) return;
        applySession(session?.user.id || null);
      } catch { /* La restauración de sesión puede seguir en curso. */ }
    };
    void refresh();
    const unsubscribeAuthSession = subscribeAuthSession((session) => {
      applySession(session?.user.id || null);
    });
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refresh();
        void offerInitialCallPermissions().then(() => registerCurrentDeviceForPushNotifications()).catch(() => undefined);
      }
    });
    const { data } = getSupabase().auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' && !session) {
        applySession(null);
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(() => { void refresh(Boolean(session?.user?.id)); }, 0);
    });
    return () => {
      disposed = true;
      clearTimeout(timer);
      unsubscribeAuthSession();
      appState.remove();
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!identity) return;
    void startChatRealtime();
    return () => { void stopChatRealtime(); };
  }, [identity]);

  const reconcile = useRef<() => void>(() => undefined);
  useEffect(() => {
    if (!identity) return;
    const supabase = getSupabase();
    let disposed = false;
    let checking = false;
    let recheck = false;

    const check = async () => {
      if (disposed || AppState.currentState !== 'active') return;
      if (checking) {
        recheck = true;
        return;
      }
      checking = true;
      try {
        const result = await supabase.rpc('find_live_call');
        let detail = result.data as (CallDetailResponse & { started_by?: string }) | null;
        if (result.error?.code === 'PGRST202' || result.error?.code === '42883') {
          const legacy = await supabase.from('calls')
            .select('id,started_by').in('status', ['ringing', 'active'])
            .contains('participants', [{ user_id: identity, status: 'invited' }])
            .gte('started_at', new Date(Date.now() - 60_000).toISOString())
            .order('started_at', { ascending: false }).limit(1).maybeSingle();
          if (legacy.data) {
            const old = await supabase.rpc('get_call_detail', { p_call_id: legacy.data.id });
            if (old.data) detail = { ...old.data, started_by: legacy.data.started_by };
          }
        } else if (result.error) return;
        if (disposed) return;
        if (!detail?.call || !detail.started_by) return;
        const { call } = detail;
        const callId = call.id;
        const rawExpiresAt = Date.parse(call.ring_expires_at || '') || Date.parse(call.started_at || '') + 60_000;
        if (!Number.isFinite(rawExpiresAt) || rawExpiresAt <= Date.now()) return;
        const expiresAt = Math.min(rawExpiresAt, Date.now() + 65_000);
        const next: IncomingCall = {
          callId,
          conversationId: call.conversation_id,
          callType: call.call_type,
          callerIdentityId: detail.started_by,
          callerName: detail.caller_name || detail.display_name || 'Buddy AI',
          receivedAt: Date.parse(call.started_at || '') || Date.now(),
          expiresAt,
        };
        showIncoming(next);
        const fileId = detail.caller_avatar_file_id || detail.avatar_file_id;
        if (Platform.OS !== 'ios' && fileId && getIncomingCall()?.callId === callId) {
          const auth = await getValidSessionCredentials();
          const avatar = auth ? await getStorageFileAccess(auth, fileId).catch(() => null) : null;
          if (!disposed && avatar?.url && getIncomingCall()?.callId === callId) {
            setIncomingCall({ ...next, callerAvatarUrl: avatar.url });
          }
        }
      } catch { /* La siguiente señal o consulta puede recuperar la invitación. */ }
      finally {
        checking = false;
        if (recheck && !disposed) {
          recheck = false;
          void check();
        }
      }
    };

    reconcile.current = () => { void check(); };
    const channel = supabase.channel('mobile-incoming-calls')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calls' }, (payload) => {
        const row = (payload.new || null) as Record<string, unknown> | null;
        const changedId = typeof row?.id === 'string' ? row.id : '';
        const changedStatus = typeof row?.status === 'string' ? row.status : '';
        if (changedId && ['ended', 'cancelled', 'declined', 'missed'].includes(changedStatus)) {
          if (getIncomingCall()?.callId === changedId) {
            dismiss(changedId);
          }
          return;
        }
        reconcile.current();
      })
      .subscribe((status) => { if (status === 'SUBSCRIBED') void check(); });
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
      if (Platform.OS === 'android' && state === 'background') clearIncomingCall();
    });
    const poll = setInterval(() => { void check(); }, 5000);
    void check();
    return () => {
      disposed = true;
      reconcile.current = () => undefined;
      clearInterval(poll);
      appState.remove();
      void supabase.removeChannel(channel);
    };
  }, [dismiss, identity, showIncoming]);

  useEffect(() => {
    if (!navigationReady) return;
    return subscribeNativeCallEvents((event) => {
      if (event.action === 'tokenChanged') {
        void registerCurrentDeviceForPushNotifications();
        return;
      }
      const callId = event.call_id;
      if (!callId) return;
      if (event.action === 'incoming') {
        const immediate = parseIncomingCallFromPayload(
          event as unknown as Record<string, unknown>,
          identity,
        );
        if (immediate) showIncoming(immediate);
        if (!identity) {
          void getAuthSession().then((session) => {
            if (session?.user?.id) setIdentity(session.user.id);
          }).catch(() => undefined);
        }
        reconcile.current();
        return;
      }
      if (event.action === 'expired') {
        clearIncomingCall(callId);
        return;
      }
      if (handling.current.has(callId)) return;
      handling.current.add(callId);
      void (async () => {
        const effectiveIdentity = identity || (await getAuthSession().catch(() => null))?.user.id || null;
        if (!identity && effectiveIdentity) setIdentity(effectiveIdentity);
        const credentials = getActiveCallCredentials();
        const ticket = event.call_ticket;
        const auth = ticket ? null : await getValidSessionCredentials();
        const answer = event.action === 'answer';
        try {
          if (event.action === 'end') {
            if (credentials?.call.id === callId && credentials.session_ticket) {
              await nativeCallAction(credentials.session_ticket, 'end');
            } else if (auth && effectiveIdentity) {
              await endCall(auth, callId, { actor_identity_id: effectiveIdentity });
            }
            dismiss(callId);
            return;
          }
          if (event.action === 'decline') {
            if (ticket) await nativeCallAction(ticket, 'decline');
            else if (auth && effectiveIdentity) await declineCall(auth, callId, { actor_identity_id: effectiveIdentity });
            dismiss(callId);
            return;
          }
          if (!answer && event.action !== 'open') return;
          const detail = ticket ? await nativeCallAction(ticket, 'status')
            : auth && effectiveIdentity ? await getCallDetail(auth, callId, effectiveIdentity) : null;
          if (!detail?.participant || detail.can_answer === false
            || !['ringing','active'].includes(detail.call.status)) {
            throw new Error('La invitación a esta llamada ya terminó.');
          }
          const rawExpiresAt = Date.parse(detail.call.ring_expires_at || event.ring_expires_at || '');
          if (!Number.isFinite(rawExpiresAt) || rawExpiresAt <= Date.now()) {
            throw new Error('La invitación a esta llamada ya terminó.');
          }
          const expiresAt = Math.min(rawExpiresAt, Date.now() + 65_000);
          const call: IncomingCall = {
            callId,
            conversationId: detail.call.conversation_id,
            callType: detail.call.call_type,
            callerIdentityId: event.caller_identity_id || '',
            callerName: event.caller_name || detail.caller_name || 'Buddy AI',
            receivedAt: Date.now(),
            expiresAt,
            nativeTicket: ticket,
          };
          if (!answer) {
            showIncoming(call);
            return;
          }
          const actor = detail.participant.identity_id;
          try {
            const foreground = AppState.currentState === 'active';
            await checkCallPermissions(call.callType === 'video' && Platform.OS !== 'ios', foreground);
          } catch (error) {
            if (AppState.currentState === 'active') {
              showCallPermissionSettings(error instanceof Error ? error.message : 'Revisa el permiso de micrófono.');
            }
            throw error;
          }
          const accepted = ticket ? await nativeCallAction<NativeCallCredentials>(ticket, 'accept')
            : await joinCall(auth!, callId, { actor_identity_id: actor });
          setActiveCallCredentials(accepted);
          openConnectedCall(call, actor, true);
        } catch {
          await completeNativeAnswer(callId, false).catch(() => undefined);
          dismissNativeCallUI(callId);
          clearIncomingCall(callId);
        } finally {
          handling.current.delete(callId);
        }
      })();
    });
  }, [dismiss, identity, navigationReady, openConnectedCall, showIncoming]);

  useEffect(() => {
    const handle = (data: Record<string, unknown>) => {
      const chatEvent = parseChatPushEvent(data);
      if (chatEvent) applyChatRealtimeEvent(chatEvent);
      else applyChatMessageIdPush(data);
      if (data.module === 'calls') {
        const pushType = String(data.type || '').trim();
        const pushCallId = String(data.call_id || '').trim();
        if (pushType === 'call_closed' && pushCallId) {
          dismiss(pushCallId);
          return;
        }
        if (pushType === 'incoming_call') {
          const immediate = parseIncomingCallFromPayload(data, identity);
          if (immediate) showIncoming(immediate);
          if (!identity) {
            void getAuthSession().then((session) => {
              if (session?.user?.id) setIdentity(session.user.id);
            }).catch(() => undefined);
          }
        }
        reconcile.current();
      }
    };
    return subscribePushNotifications({
      onReceived: handle,
      onOpened: (data) => {
        handle(data);
        const chatId = getChatPushConversationId(data);
        if (chatId) router.push({ pathname: '/(main)/chat/conversation', params: { id: chatId } });
        else if (data.module === 'mail' && data.message_id) {
          router.push({ pathname: '/(main)/mail/detail', params: { id: String(data.message_id) } });
        }
      },
    });
  }, [dismiss, identity, router, showIncoming]);

  return (
    <IncomingCallModal
      call={incomingCall}
      actorIdentityId={identity}
      identityLoading={false}
      onClose={dismiss}
      onAccepted={openConnectedCall}
    />
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <SessionRevocationHandler />
        <AppPushNotifications />
        <PrivateChatPresenceController />

        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: '#6025d2' },
          }}
        />

        <DowngradeRetentionHost />
        <AppLockScreen />
        <AppDialogHost />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
