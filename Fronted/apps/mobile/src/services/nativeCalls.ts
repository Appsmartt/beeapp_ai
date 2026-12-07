import { NativeEventEmitter, NativeModules, Platform } from 'react-native';
import type { CallCredentialsResponse, CallDetailResponse } from '@beeapp/api-client';
import type { IncomingCall } from '../stores/incomingCallStore';

const bridge = Platform.OS === 'ios' || Platform.OS === 'android'
  ? NativeModules.BuddyCalls
  : undefined;

export interface NativeCallEvent {
  action: 'incoming' | 'open' | 'answer' | 'decline' | 'end' | 'expired' | 'tokenChanged';
  call_id?: string;
  call_ticket?: string;
  caller_identity_id?: string;
  caller_name?: string;
  conversation_id?: string;
  call_type?: string;
  ring_expires_at?: string;
  ring_expires_at_ms?: string;
}

export type NativeCallCredentials = CallCredentialsResponse & { session_ticket?: string };

export function subscribeNativeCallEvents(
  callback: (event: NativeCallEvent) => void,
): () => void {
  if (!bridge) return () => undefined;
  let disposed = false;
  const subscription = new NativeEventEmitter(bridge).addListener('BuddyCallEvent', callback);
  void bridge.takePendingEvents().then((events: NativeCallEvent[]) => {
    if (!disposed) events.forEach(callback);
  }).catch(() => undefined);
  return () => {
    disposed = true;
    subscription.remove();
  };
}

export function presentIosCall(call: IncomingCall): boolean {
  if (Platform.OS !== 'ios' || !bridge) return false;
  bridge.presentIncoming({
    call_id: call.callId,
    conversation_id: call.conversationId,
    caller_identity_id: call.callerIdentityId,
    caller_name: call.callerName,
    call_type: call.callType,
    ring_expires_at: new Date(call.expiresAt).toISOString(),
  });
  return true;
}

export async function completeNativeAnswer(callId: string, accepted: boolean): Promise<boolean> {
  return Platform.OS !== 'ios' || Boolean(await bridge?.completeAnswer(callId, accepted));
}

export function dismissNativeCallUI(callId: string): void {
  bridge?.dismissIncomingCall(callId);
}

export function startOngoingCall(callId: string): void {
  if (Platform.OS === 'android') bridge?.startOngoingCall(callId);
}

export function stopOngoingCall(callId: string): void {
  if (Platform.OS === 'android') bridge?.stopOngoingCall(callId);
}

export function setCallShowWhenLocked(enabled: boolean): void {
  if (Platform.OS === 'android') bridge?.setShowWhenLocked(enabled);
}

export async function nativeCallAction<T extends CallDetailResponse = CallDetailResponse>(
  ticket: string,
  action: 'status' | 'accept' | 'decline' | 'confirm' | 'heartbeat' | 'token' | 'end' | 'leave' | 'cancel',
): Promise<T> {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/$/, '');
  if (!url) throw new Error('El servicio de llamadas no está disponible.');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const result = await fetch(url + '/functions/v1/call-device-action', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + ticket, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
      signal: controller.signal,
    });
    const body = await result.json();
    if (!result.ok) throw new Error(body.error || 'No fue posible usar la invitación.');
    return body;
  } finally {
    clearTimeout(timeout);
  }
}
