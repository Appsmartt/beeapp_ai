'use client';

import type { AgoraCallCredentials } from '@beeapp/api-client';
import type {
  IAgoraRTCClient,
  ILocalAudioTrack,
  ILocalVideoTrack,
} from 'agora-rtc-sdk-ng';

export type AgoraCallSession = {
  client: IAgoraRTCClient;
  localAudioTrack?: ILocalAudioTrack;
  localVideoTrack?: ILocalVideoTrack;
  currentCameraId?: string;
};

let lifecycleTail: Promise<void> = Promise.resolve();
let activeSession: AgoraCallSession | null = null;

function enqueueLifecycle<T>(task: () => Promise<T>): Promise<T> {
  const result = lifecycleTail.then(task, task);
  lifecycleTail = result.then(() => undefined, () => undefined);
  return result;
}

async function loadAgoraRtc() {
  const mod = await import('agora-rtc-sdk-ng');
  return mod.default;
}

function isUidConflictError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return msg.toUpperCase().includes('UID_CONFLICT');
}

async function teardownSession(session: AgoraCallSession | null): Promise<void> {
  if (!session) return;
  try {
    session.localAudioTrack?.close();
  } catch {
    // Ignore close errors.
  }
  try {
    session.localVideoTrack?.close();
  } catch {
    // Ignore close errors.
  }
  try {
    await session.client.leave();
  } catch {
    // Ignore leave errors if already disconnected.
  }
  if (activeSession === session) {
    activeSession = null;
  }
}

export async function joinAgoraCall(
  agora: AgoraCallCredentials,
  isVideo: boolean,
  elements: {
    localVideo?: HTMLElement | null;
    remoteVideo?: HTMLElement | null;
    onRemoteJoined?: () => void;
    onRemoteLeft?: () => void;
    onMediaWarning?: (message: string) => void;
    isCancelled?: () => boolean;
  },
): Promise<AgoraCallSession | null> {
  return enqueueLifecycle(async () => {
    // Wait one macrotask tick so React StrictMode's immediate unmount/remount
    // cancels the first mount before opening a real Agora connection.
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (elements.isCancelled?.()) {
      return null;
    }

    if (activeSession) {
      await teardownSession(activeSession);
    }

    if (elements.isCancelled?.()) {
      return null;
    }

    const AgoraRTC = await loadAgoraRtc();
    if (elements.isCancelled?.()) {
      return null;
    }

    const client = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
    const uid = Number(agora.uid);
    let localAudioTrack: ILocalAudioTrack | undefined;
    let localVideoTrack: ILocalVideoTrack | undefined;

    client.on('user-joined', () => {
      elements.onRemoteJoined?.();
    });

    client.on('user-published', (user, mediaType) => {
      elements.onRemoteJoined?.();
      void client.subscribe(user, mediaType).then(() => {
        if (mediaType === 'video' && user.videoTrack && elements.remoteVideo) {
          user.videoTrack.play(elements.remoteVideo);
        }
        if (mediaType === 'audio' && user.audioTrack) {
          user.audioTrack.play();
        }
      }).catch(() => {
        // A publication can disappear while the other participant leaves.
      });
    });

    client.on('user-left', () => {
      if (client.remoteUsers.length === 0) {
        elements.onRemoteLeft?.();
      }
    });

    const joinWithRetry = async () => {
      try {
        await client.join(agora.app_id, agora.channel_name, agora.token, uid);
      } catch (err) {
        if (!isUidConflictError(err) || elements.isCancelled?.()) {
          throw err;
        }
        await new Promise((resolve) => setTimeout(resolve, 800));
        if (elements.isCancelled?.()) {
          return;
        }
        await client.join(agora.app_id, agora.channel_name, agora.token, uid);
      }
    };

    try {
      await joinWithRetry();

      if (elements.isCancelled?.()) {
        await client.leave().catch(() => undefined);
        return null;
      }

      if (client.remoteUsers.length > 0) {
        elements.onRemoteJoined?.();
      }

      const tracksToPublish: Array<ILocalAudioTrack | ILocalVideoTrack> = [];

      // Try microphone independently so a device issue does not drop the entire call.
      try {
        localAudioTrack = await AgoraRTC.createMicrophoneAudioTrack();
        if (elements.isCancelled?.()) {
          localAudioTrack.close();
          await client.leave().catch(() => undefined);
          return null;
        }
        tracksToPublish.push(localAudioTrack);
      } catch {
        elements.onMediaWarning?.('No se pudo activar el micrófono. Revisa permisos o si otra app lo está usando.');
      }

      // Publish audio immediately before trying camera so the call connects without waiting on slow camera hardware.
      if (tracksToPublish.length > 0) {
        await client.publish(tracksToPublish);
      }

      if (isVideo && !elements.isCancelled?.()) {
        try {
          localVideoTrack = await AgoraRTC.createCameraVideoTrack({
            encoderConfig: '480p_1',
          });
          if (elements.isCancelled?.()) {
            localAudioTrack?.close();
            localVideoTrack.close();
            await client.leave().catch(() => undefined);
            return null;
          }
          if (elements.localVideo) {
            localVideoTrack.play(elements.localVideo);
          }
          await client.publish([localVideoTrack]);
        } catch {
          localVideoTrack?.close();
          localVideoTrack = undefined;
          elements.onMediaWarning?.(
            'No se pudo encender tu cámara (puede estar ocupada por otra app). La llamada continúa con audio.',
          );
        }
      }

      if (elements.isCancelled?.()) {
        localAudioTrack?.close();
        localVideoTrack?.close();
        await client.leave().catch(() => undefined);
        return null;
      }

      const session: AgoraCallSession = { client, localAudioTrack, localVideoTrack };
      activeSession = session;
      return session;
    } catch (error) {
      localAudioTrack?.close();
      localVideoTrack?.close();
      await client.leave().catch(() => undefined);
      throw error;
    }
  });
}

export async function switchAgoraCamera(session: AgoraCallSession | null): Promise<boolean> {
  if (!session?.localVideoTrack) return false;
  try {
    const AgoraRTC = await loadAgoraRtc();
    const cameras = await AgoraRTC.getCameras();
    if (!cameras || cameras.length < 2) return false;
    const currentId = session.currentCameraId || cameras[0]?.deviceId;
    const currentIndex = cameras.findIndex((cam) => cam.deviceId === currentId);
    const nextCamera = cameras[(currentIndex + 1) % cameras.length];
    if (!nextCamera) return false;
    const trackWithDevice = session.localVideoTrack as unknown as {
      setDevice?: (deviceId: string) => Promise<void>;
    };
    if (trackWithDevice.setDevice) {
      await trackWithDevice.setDevice(nextCamera.deviceId);
    }
    session.currentCameraId = nextCamera.deviceId;
    return true;
  } catch {
    return false;
  }
}

export async function leaveAgoraCall(session: AgoraCallSession | null): Promise<void> {
  if (!session) return;
  await enqueueLifecycle(async () => {
    await teardownSession(session);
  });
}
