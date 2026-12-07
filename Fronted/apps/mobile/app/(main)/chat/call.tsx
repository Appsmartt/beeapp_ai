import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { AuthCredentials } from '@beeapp/shared-types';
import {
  ActivityIndicator,
  Dimensions,
  Image,
  AppState,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  AudioSessionOperationRestriction,
  ChannelProfileType,
  ClientRoleType,
  createAgoraRtcEngine,
  IRtcEngine,
  RtcSurfaceView,
} from 'react-native-agora';
import {
  ApiRequestError,
  confirmCallJoined,
  endCall,
  getCallDetail,
  keepCallAlive,
  getStorageFileAccess,
  leaveCall,
  markCallMissed,
  refreshCallToken,
  type AgoraCallCredentials,
} from '@beeapp/api-client';
import { colors } from '@beeapp/design-system';
import {
  Mic,
  MicOff,
  PhoneOff,
  RotateCw,
  Video as VideoIcon,
  VideoOff,
  Volume2,
} from 'lucide-react-native';

import ScreenSafeArea from '../../../src/components/layout/ScreenSafeArea';
import {
  useModuleNav,
  useScreenParams,
} from '../../../src/components/embedded/EmbeddedNavContext';
import {
  getSessionCredentials,
  getValidSessionCredentials,
  refreshAuthSession,
} from '../../../src/services/authSession';
import {
  clearActiveCallCredentials,
  getActiveCallCredentials,
} from '../../../src/stores/activeCallStore';
import { checkCallPermissions } from '../../../src/services/callPermissions';
import { startCallTone, stopCallTone } from '../../../src/services/callRingtone';
import {
  completeNativeAnswer, dismissNativeCallUI, nativeCallAction,
  startOngoingCall, stopOngoingCall, type NativeCallCredentials,
} from '../../../src/services/nativeCalls';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

type RtcState =
  | 'idle'
  | 'requesting_permissions'
  | 'connecting'
  | 'connected'
  | 'ending'
  | 'ended'
  | 'error';

function getParam(
  value: string | string[] | undefined,
): string {
  return Array.isArray(value)
    ? String(value[0] || '').trim()
    : String(value || '').trim();
}

function getErrorMessage(
  error: unknown,
  fallback: string,
): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }

  return fallback;
}

async function withCallSessionRetry<T>(
  operation: (
    auth: AuthCredentials,
  ) => Promise<T>,
): Promise<T> {
  const auth = await getValidSessionCredentials();

  if (!auth) {
    throw new Error(
      'Tu sesión expiró. Inicia sesión nuevamente.',
    );
  }

  try {
    return await operation(auth);
  } catch (error) {
    if (
      !(
        error instanceof ApiRequestError
        && error.status === 401
      )
    ) {
      throw error;
    }

    const refreshedSession = await refreshAuthSession();

    if (!refreshedSession) {
      throw new Error(
        'Tu sesión expiró. Inicia sesión nuevamente.',
      );
    }

    return operation(
      getSessionCredentials(refreshedSession),
    );
  }
}

export default function CallScreen() {
  const router = useModuleNav();
  const params = useScreenParams();

  const engineRef = useRef<IRtcEngine | null>(null);
  const mountedRef = useRef(true);
  const endingRef = useRef(false);
  const terminatedRef = useRef(false);
  const joinedRef = useRef(false);

  const callId = getParam(params.callId);
  const actorIdentityId = getParam(params.actorIdentityId);
  const conversationId = getParam(params.conversationId);
  const callType = (
    getParam(params.callType) === 'video'
      ? 'video'
      : 'voice'
  );
  const isVideo = callType === 'video';

  const cachedAtMount = getActiveCallCredentials();
  const nativeAnswer = Platform.OS === 'ios' && getParam(params.nativeAnswer) === '1';
  const ticket = useRef(cachedAtMount?.call.id === callId ? cachedAtMount.session_ticket : undefined);
  const [serverCall, setServerCall] = useState(cachedAtMount?.call.id === callId ? cachedAtMount.call : null);
  const [appState, setAppState] = useState(AppState.currentState);
  const cameraMuted = useRef(false);
  const initialParamName = getParam(params.name);
  const initialAvatarUrl = getParam(params.avatarUrl);
  const initialName = (
    initialParamName
    || (cachedAtMount?.call.id === callId ? String(cachedAtMount.display_name || '').trim() : '')
  );

  const [resolvedName, setResolvedName] = useState(initialName);
  const [resolvedAvatarUrl, setResolvedAvatarUrl] = useState<string | null>(
    initialAvatarUrl || null,
  );
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [isCaller, setIsCaller] = useState<boolean>(
    cachedAtMount?.call.id === callId ? Boolean(cachedAtMount.can_end_call) : false,
  );
  const [conversationType, setConversationType] = useState<'direct' | 'group'>(
    cachedAtMount?.call.id === callId && cachedAtMount.call.conversation_type === 'group'
      ? 'group'
      : 'direct',
  );
  const avatarFetchedRef = useRef(false);

  const callerName = resolvedName || 'Buddy AI';

  const [rtcState, setRtcState] = useState<RtcState>('idle');
  const [statusText, setStatusText] = useState(
    'Preparando llamada...',
  );
  const [hasJoinedChannel, setHasJoinedChannel] = useState(false);
  const [remoteUid, setRemoteUid] = useState<number | null>(
    null,
  );
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(isVideo);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [seconds, setSeconds] = useState(0);

  const updateStatus = useCallback((
    nextState: RtcState,
    nextText: string,
  ) => {
    if (!mountedRef.current) {
      return;
    }

    setRtcState(nextState);
    setStatusText(nextText);
  }, []);

  const destroyEngine = useCallback(() => {
    const engine = engineRef.current;

    engineRef.current = null;
    joinedRef.current = false;

    if (mountedRef.current) {
      setHasJoinedChannel(false);
    }

    try {
      engine?.leaveChannel();
    } catch {
      // La pantalla debe poder cerrarse aunque Agora falle al salir.
    }

    try {
      engine?.release();
    } catch {
      // La liberación es una limpieza de mejor esfuerzo.
    }

    if (mountedRef.current) {
      setRemoteUid(null);
    }
  }, []);

  const closeCall = useCallback(async (
    options: {
      notifyBackend: boolean;
      statusText: string;
      action?: 'end' | 'leave' | 'miss';
    },
  ) => {
    if (endingRef.current) {
      return;
    }

    endingRef.current = true;
    terminatedRef.current = true;
    updateStatus('ending', options.statusText);
    void stopCallTone(callId);
    stopOngoingCall(callId);
    dismissNativeCallUI(callId);
    destroyEngine();

    try {
      if (
        options.notifyBackend
        && callId
        && actorIdentityId
      ) {
        const backendAction = options.action
          ?? (conversationType === 'group' && !isCaller ? 'leave' : 'end');
        if (ticket.current) {
          await nativeCallAction(ticket.current, backendAction === 'miss' ? 'cancel' : backendAction);
        } else await withCallSessionRetry((auth) => {
          if (backendAction === 'miss') {
            return markCallMissed(auth, callId, {
              actor_identity_id: actorIdentityId,
            });
          }
          if (backendAction === 'leave') {
            return leaveCall(auth, callId, {
              actor_identity_id: actorIdentityId,
            });
          }
          return endCall(auth, callId, {
            actor_identity_id: actorIdentityId,
          });
        });
      }
    } catch (error) {
      console.warn(
        '[VOX] No fue posible finalizar la llamada en backend.',
        error,
      );
    } finally {
      clearActiveCallCredentials(callId);

      if (mountedRef.current) {
        updateStatus('ended', 'Llamada finalizada.');
        router.back();
      }

      endingRef.current = false;
    }
  }, [
    actorIdentityId,
    callId,
    conversationType,
    destroyEngine,
    isCaller,
    router,
    updateStatus,
  ]);

  const connectToAgora = useCallback(async (
    credentials: AgoraCallCredentials,
  ) => {
    const engine = createAgoraRtcEngine();

    engineRef.current = engine;

    engine.initialize({
      appId: credentials.app_id,
      channelProfile: ChannelProfileType.ChannelProfileCommunication,
    });

    engine.registerEventHandler({
      onJoinChannelSuccess: () => {
        if (terminatedRef.current || !mountedRef.current) {
          return;
        }

        joinedRef.current = true;

        if (mountedRef.current) {
          setHasJoinedChannel(true);
        }

        console.log(
          '[VOX] onJoinChannelSuccess',
          {
            callId,
            channelName: credentials.channel_name,
            uid: credentials.uid,
          },
        );

        updateStatus(
          'connected',
          'Conectado. Esperando al otro participante...',
        );

        const confirm = ticket.current
          ? nativeCallAction(ticket.current, 'confirm')
          : withCallSessionRetry((auth) => confirmCallJoined(auth, callId, { actor_identity_id: actorIdentityId }));
        void confirm.catch(() => closeCall({
          notifyBackend: true,
          statusText: 'No fue posible conectar la llamada.',
        }));
      },

      onUserJoined: (_connection, joinedUid) => {
        console.log(
          '[VOX] onUserJoined',
          {
            callId,
            remoteUid: Number(joinedUid),
          },
        );

        if (!mountedRef.current) {
          return;
        }

        setRemoteUid(Number(joinedUid));
        void stopCallTone(callId);
        updateStatus('connected', 'Llamada conectada.');
      },

      onUserOffline: (_connection, offlineUid, reason) => {
        console.log(
          '[VOX] onUserOffline',
          {
            callId,
            remoteUid: Number(offlineUid),
            reason,
          },
        );

        if (!mountedRef.current || endingRef.current) {
          return;
        }

        setRemoteUid(null);

        void closeCall({
          notifyBackend: true,
          statusText: 'El otro participante finalizó la llamada.',
        });
      },

      onTokenPrivilegeWillExpire: () => {
        console.log(
          '[VOX] onTokenPrivilegeWillExpire',
          { callId },
        );

        const renewal = ticket.current
          ? nativeCallAction<NativeCallCredentials>(ticket.current, 'token')
          : withCallSessionRetry((auth) => {
          if (!callId || !actorIdentityId) {
            throw new Error(
              'No hay sesión activa para renovar el token.',
            );
          }

          return refreshCallToken(auth, callId, {
            actor_identity_id: actorIdentityId,
          });
        });
        void renewal.then((response) => {
            if ('session_ticket' in response && typeof response.session_ticket === 'string') {
              ticket.current = response.session_ticket;
            }
            engine.renewToken(response.agora.token);

            console.log(
              '[VOX] Token de Agora renovado.',
              { callId },
            );
          })
          .catch((error) => {
            console.warn(
              '[VOX] No se pudo renovar token de Agora.',
              error,
            );

            updateStatus(
              'error',
              'No se pudo renovar la conexión de llamada.',
            );
          });
      },

      onError: (errorCode, message) => {
        console.warn(
          '[VOX] onError',
          {
            callId,
            errorCode,
            message,
          },
        );

        updateStatus(
          'error',
          (
            `Error RTC: ${String(errorCode)} `
            + String(message || '')
          ).trim(),
        );
      },
    });

    if (nativeAnswer) {
      engine.setAudioSessionOperationRestriction(AudioSessionOperationRestriction.AudioSessionOperationRestrictionAll);
      if (!await completeNativeAnswer(callId, true)) throw new Error('El sistema no pudo activar el audio.');
    }
    if (!mountedRef.current || terminatedRef.current) return;
    startOngoingCall(callId);
    engine.enableAudio();
    engine.enableLocalAudio(true);
    engine.muteLocalAudioStream(false);

    const publishCamera = isVideo && AppState.currentState === 'active'
      && await checkCallPermissions(true, false).then(() => true, () => false);
    if (!mountedRef.current || terminatedRef.current) return;
    if (isVideo) {
      engine.enableVideo();
      engine.enableLocalVideo(publishCamera);
      if (publishCamera) engine.startPreview();
    }

    try {
      engine.setEnableSpeakerphone(isVideo);
    } catch (error) {
      console.warn(
        '[VOX] No se pudo configurar altavoz inicial.',
        error,
      );
    }

    console.log(
      '[VOX] joinChannel',
      {
        callId,
        channelName: credentials.channel_name,
        uid: credentials.uid,
        isVideo,
      },
    );

    const result = engine.joinChannel(
      credentials.token,
      credentials.channel_name,
      credentials.uid,
      {
        clientRoleType: ClientRoleType.ClientRoleBroadcaster,
        publishMicrophoneTrack: true,
        publishCameraTrack: publishCamera,
        autoSubscribeAudio: true,
        autoSubscribeVideo: isVideo,
      },
    );
    if (result < 0) throw new Error("No fue posible entrar al canal de audio.");
  }, [
    actorIdentityId,
    callId,
    isVideo,
    nativeAnswer,
    updateStatus,
  ]);

  const initializeCall = useCallback(async () => {
    if (!callId || !actorIdentityId) {
      updateStatus(
        'error',
        (
          'Esta pantalla necesita callId y actorIdentityId. '
          + 'Inicia la llamada desde una conversación de Buddy AI.'
        ),
      );
      return;
    }

    try {
      updateStatus(
        'requesting_permissions',
        'Solicitando permiso de micrófono...',
      );

      await checkCallPermissions(isVideo && !nativeAnswer, !nativeAnswer && AppState.currentState === 'active');

      if (!mountedRef.current || terminatedRef.current) {
        return;
      }

      updateStatus(
        'connecting',
        'Solicitando credenciales de llamada...',
      );

      const cachedCredentials = getActiveCallCredentials();

      const credentials = (
        cachedCredentials?.call.id === callId
        && cachedCredentials.participant.identity_id
          === actorIdentityId
          ? cachedCredentials.agora
          : (
              await withCallSessionRetry((auth) => (
                refreshCallToken(auth, callId, {
                  actor_identity_id: actorIdentityId,
                })
              ))
            ).agora
      );

      if (!mountedRef.current || terminatedRef.current) {
        return;
      }

      updateStatus(
        'connecting',
        'Conectando audio seguro...',
      );

      if (terminatedRef.current) {
        return;
      }

      await connectToAgora(credentials);
    } catch (error) {
      if (terminatedRef.current || !mountedRef.current) {
        return;
      }

      void stopCallTone(callId);
      stopOngoingCall(callId);
      dismissNativeCallUI(callId);
      destroyEngine();
      if (ticket.current) void nativeCallAction(ticket.current, 'cancel').catch(() => undefined);
      else void withCallSessionRetry((auth) => endCall(auth, callId, { actor_identity_id: actorIdentityId }))
        .catch(() => undefined);
      console.warn(
        '[VOX] No fue posible iniciar llamada RTC.',
        error,
      );

      updateStatus(
        'error',
        getErrorMessage(
          error,
          'No fue posible iniciar la llamada.',
        ),
      );
    }
  }, [
    actorIdentityId,
    callId,
    connectToAgora,
    destroyEngine,
    nativeAnswer,
    isVideo,
    updateStatus,
  ]);

  useEffect(() => {
    mountedRef.current = true;
    void initializeCall();

    return () => {
      mountedRef.current = false;

      /*
       * closeCall ya destruye el engine antes de navegar.
       * Al desmontar por otra razón, destroyEngine sigue siendo seguro
       * porque limpia engineRef antes de intentar salir del canal.
       */
      destroyEngine();
      void stopCallTone(callId);
      stopOngoingCall(callId);
      dismissNativeCallUI(callId);
      if (!terminatedRef.current && callId && actorIdentityId) {
        if (ticket.current) void nativeCallAction(ticket.current, 'end').catch(() => undefined);
        else void withCallSessionRetry((auth) => endCall(auth, callId, { actor_identity_id: actorIdentityId }))
          .catch(() => undefined);
      }
      clearActiveCallCredentials(callId);
    };
  }, [
    callId,
    destroyEngine,
    initializeCall,
  ]);

  useEffect(() => {
    if (rtcState !== 'connected' || remoteUid === null) {
      return;
    }

    const intervalId = setInterval(() => {
      setSeconds((current) => current + 1);
    }, 1000);

    return () => {
      clearInterval(intervalId);
    };
  }, [rtcState, remoteUid]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', setAppState);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    const engine = engineRef.current;
    if (!isVideo || !engine || !hasJoinedChannel) return;
    let current = true;
    void (async () => {
      const enabled = appState === 'active' && !cameraMuted.current
        && await checkCallPermissions(true, false).then(() => true, () => false);
      if (!current) return;
      engine.enableLocalVideo(enabled);
      engine.updateChannelMediaOptions({ publishCameraTrack: enabled });
      if (enabled) engine.startPreview();
      else engine.stopPreview();
      setIsVideoOff(!enabled);
    })();
    return () => { current = false; };
  }, [appState, hasJoinedChannel, isVideo]);

  useEffect(() => {
    if (!isCaller || remoteUid !== null || serverCall?.status !== 'ringing' || serverCall.answered_at ||
      ['ending', 'ended', 'error'].includes(rtcState)) return;
    if (appState === 'active') void startCallTone(callId, 'outgoing');
    const deadline = Date.parse(serverCall.ring_expires_at || '') ||
      Date.parse(serverCall.started_at || '') + 60_000;
    const timer = setTimeout(() => {
      void stopCallTone(callId);
      void withCallSessionRetry((auth) => markCallMissed(auth, callId, { actor_identity_id: actorIdentityId }))
        .then((detail) => {
          if (mountedRef.current && detail.call.status === 'missed') {
            void closeCall({ notifyBackend: false, statusText: 'Sin respuesta.' });
          }
        }).catch(() => undefined);
    }, Number.isFinite(deadline) ? Math.max(0, deadline - Date.now()) : 60_000);
    return () => {
      clearTimeout(timer);
      void stopCallTone(callId);
    };
  }, [actorIdentityId, appState, callId, closeCall, isCaller, remoteUid, rtcState,
    serverCall?.answered_at, serverCall?.ring_expires_at, serverCall?.started_at, serverCall?.status]);

  useEffect(() => {
    if (!hasJoinedChannel) return;
    const timer = setInterval(() => {
      const heartbeat = ticket.current
        ? nativeCallAction(ticket.current, 'heartbeat')
        : withCallSessionRetry((auth) => keepCallAlive(auth, callId, { actor_identity_id: actorIdentityId }));
      void heartbeat.catch(() => undefined);
    }, 25_000);
    return () => clearInterval(timer);
  }, [actorIdentityId, callId, hasJoinedChannel]);

  useEffect(() => {
    if (
      rtcState === 'ending'
      || rtcState === 'ended'
      || !callId
      || !actorIdentityId
    ) {
      return;
    }

    let cancelled = false;
    let inFlight = false;

    const terminalStatuses = new Set([
      'ended',
      'cancelled',
      'declined',
      'missed',
      'busy',
    ]);

    const reconcileCallStatus = async () => {
      if (
        cancelled
        || endingRef.current
        || inFlight
      ) {
        return;
      }

      inFlight = true;

      try {
        if (cancelled || endingRef.current) {
          return;
        }

        const detail = ticket.current
          ? await nativeCallAction(ticket.current, 'status')
          : await withCallSessionRetry((auth) => getCallDetail(auth, callId, actorIdentityId));

        if (!cancelled && mountedRef.current) {
          setServerCall(detail.call);
          setIsCaller(Boolean(detail.can_end_call));
          setConversationType(
            detail.call?.conversation_type === 'group' ? 'group' : 'direct',
          );
          const remoteName = String(
            detail.display_name || detail.caller_name || '',
          ).trim();
          if (remoteName) {
            setResolvedName((current) => (
              !current || current === 'Contacto' || current === 'Un contacto' || current === 'Contacto de Buddy'
                ? remoteName
                : current
            ));
          }
          const avatarFileId = detail.avatar_file_id || detail.caller_avatar_file_id;
          if (!resolvedAvatarUrl && avatarFileId && !avatarFetchedRef.current) {
            avatarFetchedRef.current = true;
            void withCallSessionRetry((auth) => getStorageFileAccess(auth, avatarFileId))
              .then((access) => {
                if (mountedRef.current && access?.url) {
                  setAvatarFailed(false);
                  setResolvedAvatarUrl(access.url);
                }
              })
              .catch(() => {
                avatarFetchedRef.current = false;
              });
          }
        }

        const callStatus = String(
          detail.call?.status || '',
        ).trim().toLowerCase();

        console.log('[VOX] Estado remoto de llamada', {
          callId,
          status: callStatus,
        });

        if (
          terminalStatuses.has(callStatus)
          && !cancelled
          && !endingRef.current
        ) {
          void closeCall({
            notifyBackend: false,
            statusText: 'La llamada fue finalizada.',
          });
        }
      } catch (error) {
        /*
         * Una falla temporal de red no debe colgar una llamada activa.
         * Agora continúa funcionando y el próximo ciclo reconciliará el
         * estado cuando vuelva la conexión HTTP.
         */
        console.warn(
          '[VOX] No se pudo consultar estado de llamada.',
          error,
        );
      } finally {
        inFlight = false;
      }
    };

    void reconcileCallStatus();

    const intervalId = setInterval(() => {
      void reconcileCallStatus();
    }, 3000);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [
    actorIdentityId,
    callId,
    closeCall,
    rtcState,
  ]);

  const formatTime = (value: number): string => {
    const minutes = Math.floor(value / 60);
    const remainingSeconds = value % 60;

    return (
      `${String(minutes).padStart(2, '0')}:`
      + String(remainingSeconds).padStart(2, '0')
    );
  };

  const toggleMute = () => {
    if (!engineRef.current || rtcState !== 'connected') {
      return;
    }

    const nextMuted = !isMuted;

    engineRef.current.muteLocalAudioStream(nextMuted);
    setIsMuted(nextMuted);

    console.log('[VOX] muteLocalAudioStream', {
      callId,
      muted: nextMuted,
    });
  };

  const toggleSpeaker = () => {
    if (!engineRef.current || rtcState !== 'connected') {
      return;
    }

    const nextSpeakerOn = !isSpeakerOn;

    try {
      engineRef.current.setEnableSpeakerphone(nextSpeakerOn);
      setIsSpeakerOn(nextSpeakerOn);

      console.log('[VOX] setEnableSpeakerphone', {
        callId,
        enabled: nextSpeakerOn,
      });
    } catch (error) {
      console.warn(
        '[VOX] No fue posible cambiar salida de audio.',
        error,
      );
    }
  };

  const toggleVideo = () => {
    if (
      !isVideo
      || !engineRef.current
      || rtcState !== 'connected'
    ) {
      return;
    }

    const nextVideoOff = !isVideoOff;

    cameraMuted.current = nextVideoOff;
    engineRef.current.enableLocalVideo(!nextVideoOff);
    engineRef.current.updateChannelMediaOptions({ publishCameraTrack: !nextVideoOff });
    if (nextVideoOff) engineRef.current.stopPreview();
    else engineRef.current.startPreview();
    setIsVideoOff(nextVideoOff);

    console.log('[VOX] muteLocalVideoStream', {
      callId,
      muted: nextVideoOff,
    });
  };

  const switchCamera = () => {
    if (
      !isVideo
      || !engineRef.current
      || rtcState !== 'connected'
    ) {
      return;
    }

    try {
      engineRef.current.switchCamera();
    } catch (error) {
      console.warn(
        '[VOX] No fue posible cambiar la cámara.',
        error,
      );
    }
  };

  const handleHangUp = () => {
    void closeCall({
      notifyBackend: true,
      statusText: 'Finalizando llamada...',
    });
  };

  const callIsReady = (
    rtcState === 'connected'
    && hasJoinedChannel
  );

  if (!callId || !actorIdentityId) {
    return (
      <ScreenSafeArea style={styles.errorContainer}>
        <View style={styles.errorContent}>
          <Text style={styles.errorTitle}>
            Llamada no disponible
          </Text>

          <Text style={styles.errorText}>
            Esta ruta aún no tiene una sesión de llamada creada.
            Inicia la llamada desde una conversación directa de Buddy AI.
          </Text>

          <TouchableOpacity
            style={styles.returnButton}
            onPress={() => router.back()}
          >
            <Text style={styles.returnButtonText}>
              Volver
            </Text>
          </TouchableOpacity>
        </View>
      </ScreenSafeArea>
    );
  }

  return (
    <ScreenSafeArea
      style={[
        styles.container,
        isVideo
          ? styles.videoContainer
          : styles.voiceContainer,
      ]}
    >
      <View style={styles.topMeta}>
        <Text style={styles.statusText}>
          {rtcState === 'connected'
            ? (
                remoteUid === null
                  ? serverCall?.answered_at || !isCaller ? 'Conectando...' : 'Llamando...'
                  : `En llamada · ${formatTime(seconds)}`
              )
            : statusText}
        </Text>

        <Text
          style={styles.callIdText}
          numberOfLines={1}
        >
          {conversationId
            ? 'Llamada segura de Buddy AI'
            : 'Llamada de Buddy AI'}
        </Text>
      </View>

      <View style={styles.mainContent}>
        {isVideo ? (
          <View style={styles.videoArea}>
            {remoteUid !== null ? (
              <RtcSurfaceView
                style={styles.remoteVideo}
                canvas={{
                  uid: remoteUid,
                }}
              />
            ) : (
              <View style={styles.remoteVideoPlaceholder}>
                <View style={styles.avatarCircle}>
                  {resolvedAvatarUrl && !avatarFailed ? (
                    <Image
                      source={{ uri: resolvedAvatarUrl }}
                      style={styles.avatarImage}
                      onError={() => setAvatarFailed(true)}
                    />
                  ) : (
                    <Text style={styles.avatarText}>
                      {callerName[0]?.toUpperCase() || '?'}
                    </Text>
                  )}
                </View>

                <Text style={styles.placeholderName}>
                  {callerName}
                </Text>

                <Text style={styles.placeholderText}>
                  Esperando video de {callerName}...
                </Text>
              </View>
            )}

            {!isVideoOff ? (
              <RtcSurfaceView
                style={styles.localVideo}
                canvas={{
                  uid: 0,
                }}
              />
            ) : (
              <View style={styles.localVideoOff}>
                <VideoOff
                  size={22}
                  color={colors.neutral.white}
                />
              </View>
            )}
          </View>
        ) : (
          <View style={styles.voiceArea}>
            <View style={styles.avatarCircleLarge}>
              {resolvedAvatarUrl && !avatarFailed ? (
                <Image
                  source={{ uri: resolvedAvatarUrl }}
                  style={styles.avatarImageLarge}
                  onError={() => setAvatarFailed(true)}
                />
              ) : (
                <Text style={styles.avatarTextLarge}>
                  {callerName[0]?.toUpperCase() || '?'}
                </Text>
              )}
            </View>

            <Text style={styles.callerName}>
              {callerName}
            </Text>

            <Text style={styles.voiceLabel}>
              {remoteUid === null
                ? (isCaller ? `Llamando a ${callerName}...` : `Conectando con ${callerName}...`)
                : 'Llamada de voz conectada'}
            </Text>
          </View>
        )}

        {rtcState === 'requesting_permissions'
        || rtcState === 'connecting' ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator
              size="small"
              color={colors.neutral.white}
            />

            <Text style={styles.loadingText}>
              {statusText}
            </Text>
          </View>
        ) : null}

        {rtcState === 'error' ? (
          <View style={styles.errorCard}>
            <Text style={styles.errorCardText}>
              {statusText}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.controlsBar}>
        <TouchableOpacity
          style={[
            styles.controlButton,
            isMuted && styles.controlButtonActive,
          ]}
          onPress={toggleMute}
          disabled={!callIsReady}
          activeOpacity={0.75}
          accessibilityLabel={
            isMuted
              ? 'Activar micrófono'
              : 'Silenciar micrófono'
          }
        >
          {isMuted ? (
            <MicOff
              size={23}
              color={colors.neutral.text}
            />
          ) : (
            <Mic
              size={23}
              color={colors.neutral.white}
            />
          )}
        </TouchableOpacity>

        {isVideo ? (
          <TouchableOpacity
            style={[
              styles.controlButton,
              isVideoOff && styles.controlButtonActive,
            ]}
            onPress={toggleVideo}
            disabled={!callIsReady}
            activeOpacity={0.75}
            accessibilityLabel={
              isVideoOff
                ? 'Activar cámara'
                : 'Apagar cámara'
            }
          >
            {isVideoOff ? (
              <VideoOff
                size={23}
                color={colors.neutral.text}
              />
            ) : (
              <VideoIcon
                size={23}
                color={colors.neutral.white}
              />
            )}
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={[
              styles.controlButton,
              isSpeakerOn && styles.controlButtonActive,
            ]}
            onPress={toggleSpeaker}
            disabled={!callIsReady}
            activeOpacity={0.75}
            accessibilityLabel={
              isSpeakerOn
                ? 'Desactivar altavoz'
                : 'Activar altavoz'
            }
          >
            <Volume2
              size={23}
              color={
                isSpeakerOn
                  ? colors.neutral.text
                  : colors.neutral.white
              }
            />
          </TouchableOpacity>
        )}

        {isVideo ? (
          <TouchableOpacity
            style={styles.controlButton}
            onPress={switchCamera}
            disabled={!callIsReady}
            activeOpacity={0.75}
            accessibilityLabel="Cambiar cámara"
          >
            <RotateCw
              size={23}
              color={colors.neutral.white}
            />
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity
          style={styles.hangUpButton}
          onPress={handleHangUp}
          disabled={rtcState === 'ending'}
          activeOpacity={0.8}
          accessibilityLabel="Finalizar llamada"
        >
          <PhoneOff
            size={25}
            color={colors.neutral.white}
          />
        </TouchableOpacity>
      </View>
    </ScreenSafeArea>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'space-between',
  },
  voiceContainer: {
    backgroundColor: '#5F52C5',
  },
  videoContainer: {
    backgroundColor: '#222B43',
  },
  errorContainer: {
    backgroundColor: '#222B43',
    flex: 1,
  },
  errorContent: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 30,
  },
  errorTitle: {
    color: colors.neutral.white,
    fontSize: 23,
    fontWeight: '800',
    textAlign: 'center',
  },
  errorText: {
    color: colors.neutral.gray300,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 12,
    textAlign: 'center',
  },
  returnButton: {
    alignItems: 'center',
    backgroundColor: colors.brand.primary,
    borderRadius: 14,
    justifyContent: 'center',
    marginTop: 24,
    minHeight: 48,
    paddingHorizontal: 20,
  },
  returnButtonText: {
    color: colors.neutral.white,
    fontSize: 14,
    fontWeight: '800',
  },
  topMeta: {
    alignItems: 'center',
    paddingHorizontal: 22,
    paddingTop: Platform.OS === 'ios' ? 16 : 24,
  },
  statusText: {
    color: colors.neutral.white,
    fontSize: 15,
    fontWeight: '800',
    textAlign: 'center',
  },
  callIdText: {
    color: 'rgba(255,255,255,0.68)',
    fontSize: 12,
    marginTop: 6,
    textAlign: 'center',
  },
  mainContent: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 18,
    paddingVertical: 22,
  },
  voiceArea: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarCircleLarge: {
    alignItems: 'center',
    backgroundColor: colors.neutral.white,
    borderColor: 'rgba(255,255,255,0.34)',
    borderRadius: 76,
    borderWidth: 5,
    height: 152,
    justifyContent: 'center',
    overflow: 'hidden',
    shadowColor: '#8D9ABE',
    shadowOffset: {
      height: 10,
      width: 0,
    },
    shadowOpacity: 0.24,
    shadowRadius: 18,
    width: 152,
  },
  avatarImageLarge: {
    height: 152,
    width: 152,
  },
  avatarTextLarge: {
    color: colors.brand.primary,
    fontSize: 58,
    fontWeight: '800',
  },
  callerName: {
    color: colors.neutral.white,
    fontSize: 27,
    fontWeight: '800',
    marginTop: 24,
    textAlign: 'center',
  },
  voiceLabel: {
    color: 'rgba(255,255,255,0.76)',
    fontSize: 14,
    fontWeight: '600',
    marginTop: 8,
    textAlign: 'center',
  },
  videoArea: {
    backgroundColor: '#303B5A',
    borderRadius: 22,
    height: '100%',
    maxHeight: 560,
    overflow: 'hidden',
    position: 'relative',
    width: '100%',
  },
  remoteVideo: {
    flex: 1,
  },
  remoteVideoPlaceholder: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
  },
  avatarCircle: {
    alignItems: 'center',
    backgroundColor: '#665AC0',
    borderRadius: 42,
    height: 84,
    justifyContent: 'center',
    overflow: 'hidden',
    width: 84,
  },
  avatarImage: {
    height: 84,
    width: 84,
  },
  avatarText: {
    color: colors.neutral.white,
    fontSize: 32,
    fontWeight: '800',
  },
  placeholderName: {
    color: colors.neutral.white,
    fontSize: 20,
    fontWeight: '800',
    marginTop: 15,
  },
  placeholderText: {
    color: colors.neutral.gray300,
    fontSize: 13,
    marginTop: 7,
  },
  localVideo: {
    backgroundColor: '#29334F',
    borderColor: colors.neutral.white,
    borderRadius: 13,
    borderWidth: 2,
    bottom: 14,
    height: 158,
    overflow: 'hidden',
    position: 'absolute',
    right: 14,
    width: Math.min(SCREEN_WIDTH * 0.29, 122),
  },
  localVideoOff: {
    alignItems: 'center',
    backgroundColor: '#3A4667',
    borderColor: colors.neutral.white,
    borderRadius: 13,
    borderWidth: 2,
    bottom: 14,
    height: 158,
    justifyContent: 'center',
    position: 'absolute',
    right: 14,
    width: Math.min(SCREEN_WIDTH * 0.29, 122),
  },
  loadingRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 9,
    marginTop: 24,
  },
  loadingText: {
    color: colors.neutral.white,
    fontSize: 13,
    fontWeight: '600',
  },
  errorCard: {
    backgroundColor: 'rgba(166, 54, 79, 0.78)',
    borderColor: 'rgba(255, 211, 221, 0.64)',
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 24,
    maxWidth: 430,
    padding: 13,
  },
  errorCardText: {
    color: '#FFE1E8',
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  controlsBar: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 14,
    justifyContent: 'center',
    paddingBottom: Platform.OS === 'ios' ? 24 : 30,
    paddingHorizontal: 16,
    paddingTop: 18,
  },
  controlButton: {
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderColor: 'rgba(255,255,255,0.30)',
    borderRadius: 28,
    borderWidth: 1,
    height: 56,
    justifyContent: 'center',
    opacity: 1,
    width: 56,
  },
  controlButtonActive: {
    backgroundColor: colors.neutral.white,
    borderColor: colors.neutral.white,
  },
  hangUpButton: {
    alignItems: 'center',
    backgroundColor: colors.semantic.error,
    borderRadius: 31,
    elevation: 5,
    height: 62,
    justifyContent: 'center',
    marginLeft: 4,
    shadowColor: '#8D9ABE',
    shadowOffset: {
      height: 5,
      width: 0,
    },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    width: 62,
  },
});
