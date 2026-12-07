import type {
  CallCredentialsResponse,
} from '@beeapp/api-client';

type DeviceCallCredentials = CallCredentialsResponse & {
  session_ticket?: string;
};

let activeCallCredentials: DeviceCallCredentials | null = null;
const listeners = new Set<() => void>();

function emitChange(): void {
  listeners.forEach((listener) => {
    listener();
  });
}

export function setActiveCallCredentials(
  value: DeviceCallCredentials,
): void {
  activeCallCredentials = value;
  emitChange();
}

export function getActiveCallCredentials(): DeviceCallCredentials | null {
  return activeCallCredentials;
}

export function clearActiveCallCredentials(
  callId?: string,
): void {
  if (
    !callId
    || activeCallCredentials?.call.id === callId
  ) {
    activeCallCredentials = null;
    emitChange();
  }
}

export function subscribeActiveCall(
  listener: () => void,
): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}
