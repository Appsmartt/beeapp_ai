'use client';

import { useState, useEffect, useRef } from 'react';
import { PhoneOff, Mic, MicOff, Volume2, VolumeX, Video, VideoOff, CheckCircle2, RefreshCw } from 'lucide-react';
import {
  cancelCallJoinAttempt,
  confirmCallJoined,
  getCallDetail,
  leaveCall,
  markCallMissed,
  refreshCallToken,
  type AgoraCallCredentials,
} from '@beeapp/api-client';
import {
  joinAgoraCall,
  leaveAgoraCall,
  switchAgoraCamera,
  type AgoraCallSession,
} from '@/lib/client/agoraSession';
import { resolveProfileAvatarUrl } from '@/lib/client/profileAvatarService';
import { getWebAuth } from '@/lib/client/liveData';

interface CallOverlayProps {
  contactName: string;
  contactAvatarUrl?: string | null;
  isVideo?: boolean;
  isVerified?: boolean;
  isCaller?: boolean;
  agora: AgoraCallCredentials | null;
  callId?: string;
  actorIdentityId?: string;
  onHangUp: () => void;
}

export default function CallOverlay({
  contactName,
  contactAvatarUrl,
  isVideo = false,
  isVerified = false,
  isCaller = false,
  agora,
  callId,
  actorIdentityId,
  onHangUp,
}: CallOverlayProps) {
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(isVideo);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [connectError, setConnectError] = useState('');
  const [mediaWarning, setMediaWarning] = useState('');
  const [connected, setConnected] = useState(false);
  const [remoteConnected, setRemoteConnected] = useState(false);
  const [resolvedName, setResolvedName] = useState(contactName);
  const [resolvedAvatarUrl, setResolvedAvatarUrl] = useState<string | null>(contactAvatarUrl || null);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const sessionRef = useRef<AgoraCallSession | null>(null);
  const localVideoRef = useRef<HTMLDivElement>(null);
  const remoteVideoRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const hangUpRef = useRef(onHangUp);
  const closedRef = useRef(false);
  const avatarFetchedRef = useRef(false);
  hangUpRef.current = onHangUp;

  const displayName = resolvedName || contactName || 'Buddy AI';

  useEffect(() => {
    if (contactName) setResolvedName(contactName);
  }, [contactName]);

  useEffect(() => {
    if (contactAvatarUrl) {
      setAvatarFailed(false);
      setResolvedAvatarUrl(contactAvatarUrl);
    }
  }, [contactAvatarUrl]);

  const agoraAppId = agora?.app_id ?? '';
  const agoraChannel = agora?.channel_name ?? '';
  const agoraToken = agora?.token ?? '';
  const agoraUid = agora?.uid;
  const agoraExpiresAt = agora?.expires_at ?? 3600;

  useEffect(() => {
    if (!agoraAppId || !agoraChannel || !agoraToken || agoraUid == null) return;
    let active = true;
    setConnectError('');
    setMediaWarning('');
    const credentials: AgoraCallCredentials = {
      app_id: agoraAppId,
      channel_name: agoraChannel,
      token: agoraToken,
      uid: agoraUid,
      expires_at: agoraExpiresAt,
    };

    void joinAgoraCall(credentials, isVideo, {
      localVideo: localVideoRef.current,
      remoteVideo: remoteVideoRef.current,
      isCancelled: () => !active,
      onMediaWarning: (warning) => {
        if (!active) return;
        setMediaWarning(warning);
        if (warning.toLowerCase().includes('cámara')) {
          setIsVideoOff(true);
        }
      },
      onRemoteJoined: () => {
        if (!active) return;
        setRemoteConnected(true);
      },
      onRemoteLeft: () => {
        if (!active || closedRef.current) return;
        closedRef.current = true;
        void leaveAgoraCall(sessionRef.current);
        sessionRef.current = null;
        hangUpRef.current();
      },
    })
      .then((session) => {
        if (!session) return;
        if (!active) {
          void leaveAgoraCall(session);
          return;
        }
        sessionRef.current = session;
        setConnected(true);
        if (callId && actorIdentityId) {
          void getWebAuth()
            .then((auth) => confirmCallJoined(auth, callId, { actor_identity_id: actorIdentityId }))
            .catch(() => undefined);
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        const message = error instanceof Error ? error.message : 'No fue posible conectar la llamada.';
        setConnectError(message);
        if (callId && actorIdentityId) {
          void getWebAuth()
            .then((auth) =>
              cancelCallJoinAttempt(auth, callId, {
                actor_identity_id: actorIdentityId,
                failure_reason: message,
              }),
            )
            .catch(() => undefined);
        }
      });

    return () => {
      active = false;
      const toLeave = sessionRef.current;
      sessionRef.current = null;
      if (toLeave) {
        void leaveAgoraCall(toLeave);
      }
    };
  }, [agoraAppId, agoraChannel, agoraToken, agoraUid, agoraExpiresAt, isVideo, callId, actorIdentityId]);

  useEffect(() => {
    if (!connected || !callId || !actorIdentityId) return;
    const refreshInterval = window.setInterval(() => {
      void getWebAuth()
        .then((auth) => refreshCallToken(auth, callId, { actor_identity_id: actorIdentityId }))
        .then((res) => {
          if (res.agora?.token && sessionRef.current?.client) {
            void sessionRef.current.client.renewToken(res.agora.token).catch(() => undefined);
          }
        })
        .catch(() => undefined);
    }, 10 * 60 * 1000);
    return () => window.clearInterval(refreshInterval);
  }, [connected, callId, actorIdentityId]);

  useEffect(() => {
    if (!connected || !remoteConnected) return;
    timerRef.current = setInterval(() => {
      setSeconds((prev) => prev + 1);
    }, 1000);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [connected, remoteConnected]);

  useEffect(() => {
    if (!callId || !actorIdentityId) return;
    let cancelled = false;
    const terminalStatuses = new Set(['ended', 'cancelled', 'declined', 'missed', 'busy']);

    const pollCallStatus = async () => {
      if (cancelled || closedRef.current) return;
      try {
        const auth = await getWebAuth();
        const detail = await getCallDetail(auth, callId, actorIdentityId);
        if (cancelled || closedRef.current) return;

        const remoteName = String(detail.display_name || detail.caller_name || '').trim();
        if (remoteName) {
          setResolvedName((curr) => (
            !curr || curr === 'Contacto' || curr === 'Llamada entrante'
              ? remoteName
              : curr
          ));
        }
        const avatarFileId = detail.avatar_file_id || detail.caller_avatar_file_id;
        if (!resolvedAvatarUrl && avatarFileId && !avatarFetchedRef.current) {
          avatarFetchedRef.current = true;
          void resolveProfileAvatarUrl({ avatar_url: null, avatar_file_id: avatarFileId }, auth)
            .then((url) => {
              if (!cancelled && url) {
                setAvatarFailed(false);
                setResolvedAvatarUrl(url);
              }
            })
            .catch(() => {
              avatarFetchedRef.current = false;
            });
        }

        const status = String(detail.call?.status || '').trim().toLowerCase();
        if (terminalStatuses.has(status)) {
          closedRef.current = true;
          void leaveAgoraCall(sessionRef.current);
          sessionRef.current = null;
          hangUpRef.current();
        }
      } catch {
        // Ignore transient network errors during status reconciliation.
      }
    };

    void pollCallStatus();
    const interval = window.setInterval(() => {
      void pollCallStatus();
    }, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [callId, actorIdentityId, resolvedAvatarUrl]);

  useEffect(() => {
    if (!isCaller || !connected || remoteConnected || !callId || !actorIdentityId) return;
    const timeoutId = window.setTimeout(() => {
      if (closedRef.current) return;
      closedRef.current = true;
      void leaveAgoraCall(sessionRef.current);
      sessionRef.current = null;
      void getWebAuth()
        .then((auth) => markCallMissed(auth, callId, { actor_identity_id: actorIdentityId }))
        .catch(() => undefined);
      hangUpRef.current();
    }, 50_000);
    return () => window.clearTimeout(timeoutId);
  }, [isCaller, connected, remoteConnected, callId, actorIdentityId]);

  useEffect(() => {
    const track = sessionRef.current?.localAudioTrack;
    if (!track) return;
    void track.setEnabled(!isMuted);
  }, [isMuted]);

  useEffect(() => {
    const track = sessionRef.current?.localVideoTrack;
    if (!track) return;
    void track.setEnabled(!isVideoOff);
  }, [isVideoOff]);

  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const handleHangUp = () => {
    if (closedRef.current) return;
    closedRef.current = true;
    void leaveAgoraCall(sessionRef.current);
    sessionRef.current = null;
    if (callId && actorIdentityId) {
      void getWebAuth()
        .then((auth) => leaveCall(auth, callId, { actor_identity_id: actorIdentityId }))
        .catch(() => undefined);
    }
    onHangUp();
  };

  const handleSwitchCamera = () => {
    void switchAgoraCamera(sessionRef.current);
  };

  return (
    <div className="fixed inset-0 z-[70] flex select-none flex-col justify-between bg-[#11101E]/95 p-4 text-white backdrop-blur-md animate-in fade-in duration-200 sm:p-8">
      <div className="space-y-1 pt-4 text-center sm:pt-6">
        <p className="text-xs font-semibold text-brand-primary tracking-wide uppercase">
          {connectError
            ? 'Error de conexión'
            : !connected
              ? 'Conectando...'
              : !remoteConnected
                ? (isCaller ? `Llamando a ${displayName}...` : 'Conectando...')
                : `En llamada • ${formatTimer(seconds)}`}
        </p>
        <p className="text-xs font-normal text-neutral-400">Buddy Voice & Video</p>
        {connectError ? (
          <p className="text-[11px] text-red-300 max-w-sm mx-auto">{connectError}</p>
        ) : mediaWarning ? (
          <p className="text-[11px] text-amber-300 max-w-sm mx-auto">{mediaWarning}</p>
        ) : null}
      </div>

      <div className="my-4 flex min-h-0 flex-1 flex-col items-center justify-center space-y-4 sm:my-6">
        {isVideo ? (
          <div className="w-full max-w-lg h-72 rounded-3xl bg-[#1E1D2D] border border-white/10 flex flex-col items-center justify-center relative overflow-hidden shadow-2xl">
            <div ref={remoteVideoRef} className="absolute inset-0" />
            {!remoteConnected ? (
              <div className="relative z-10 flex flex-col items-center space-y-3">
                <div className="w-24 h-24 rounded-full overflow-hidden bg-brand-primary text-white font-extrabold text-3xl flex items-center justify-center border-4 border-white/20">
                  {resolvedAvatarUrl && !avatarFailed ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={resolvedAvatarUrl}
                      alt={displayName}
                      onError={() => setAvatarFailed(true)}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    displayName[0]?.toUpperCase() || '?'
                  )}
                </div>
                <p className="text-sm font-semibold text-white">{displayName}</p>
                <p className="text-xs text-neutral-400 font-normal">
                  {`Esperando a ${displayName}...`}
                </p>
              </div>
            ) : null}
            <div
              ref={localVideoRef}
              className="absolute top-4 right-4 w-20 h-28 rounded-xl bg-neutral-900 border-2 border-white/20 overflow-hidden shadow-lg z-10"
            />
          </div>
        ) : (
          <div className="flex max-w-full flex-col items-center space-y-4 px-2">
            <div className="w-[100px] h-[100px] rounded-full overflow-hidden bg-white text-brand-primary border-4 border-[#DDD6FE] font-extrabold text-4xl flex items-center justify-center shadow-2xl">
              {resolvedAvatarUrl && !avatarFailed ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={resolvedAvatarUrl}
                  alt={displayName}
                  onError={() => setAvatarFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                displayName[0]?.toUpperCase() || '?'
              )}
            </div>
            <div className="flex max-w-full items-center gap-2">
              <h2 className="truncate font-semibold text-xl text-white">{displayName}</h2>
              {isVerified && <CheckCircle2 className="w-5 h-5 shrink-0 text-brand-primary" />}
            </div>
            <p className="text-xs text-neutral-400">
              {remoteConnected ? 'Llamada de voz conectada' : `Llamando a ${displayName}...`}
            </p>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3 pb-6 sm:gap-5 sm:pb-8">
        <button
          type="button"
          onClick={() => setIsMuted(!isMuted)}
          className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors border ${
            isMuted
              ? 'bg-white text-neutral-900 border-white'
              : 'bg-white/15 border-white/20 text-white hover:bg-white/25'
          }`}
          title={isMuted ? 'Desactivar silencio' : 'Silenciar'}
        >
          {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
        </button>

        {isVideo ? (
          <>
            <button
              type="button"
              onClick={() => setIsVideoOff(!isVideoOff)}
              className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors border ${
                isVideoOff
                  ? 'bg-white text-neutral-900 border-white'
                  : 'bg-white/15 border-white/20 text-white hover:bg-white/25'
              }`}
              title={isVideoOff ? 'Activar cámara' : 'Apagar cámara'}
            >
              {isVideoOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
            </button>
            <button
              type="button"
              onClick={handleSwitchCamera}
              className="w-12 h-12 rounded-full flex items-center justify-center transition-colors border bg-white/15 border-white/20 text-white hover:bg-white/25"
              title="Cambiar cámara"
            >
              <RefreshCw className="w-5 h-5" />
            </button>
          </>
        ) : null}

        <button
          type="button"
          onClick={() => setIsSpeakerOn(!isSpeakerOn)}
          className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors border ${
            isSpeakerOn
              ? 'bg-white text-neutral-900 border-white'
              : 'bg-white/15 border-white/20 text-white hover:bg-white/25'
          }`}
          title="Altavoz"
        >
          {isSpeakerOn ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={handleHangUp}
          className="w-14 h-14 rounded-full bg-red-600 text-white flex items-center justify-center hover:bg-red-700 transition-colors shadow-xl"
          title="Colgar"
        >
          <PhoneOff className="w-6 h-6" />
        </button>
      </div>
    </div>
  );
}
