import { Audio } from 'expo-av';
import { AppState, NativeModules, Platform } from 'react-native';

const outgoingSound = require('../assets/sounds/outgoing_call.wav');
const incomingSound = require('../assets/sounds/incoming_call.mp3');
type Tone = 'incoming' | 'outgoing';

let current: { owner: string; kind: Tone } | null = null;
let player: Audio.Sound | null = null;

export async function stopCallTone(owner?: string): Promise<void> {
  if (!current || (owner && owner !== current.owner)) return;
  const playing = player;
  const stopped = current;
  player = null;
  current = null;
  if (stopped.kind === 'incoming' && Platform.OS === 'android') {
    NativeModules.BuddyCalls?.stopRinging(stopped.owner);
  }
  await playing?.unloadAsync().catch(() => undefined);
}

export async function startCallTone(owner: string, kind: Tone): Promise<void> {
  if (current?.owner === owner && current.kind === kind) return;
  const stopping = stopCallTone();
  const attempt = { owner, kind };
  current = attempt;
  await stopping;
  if (current !== attempt || AppState.currentState !== 'active') {
    if (current === attempt) current = null;
    return;
  }
  if (kind === 'incoming' && Platform.OS === 'android' && NativeModules.BuddyCalls) {
    NativeModules.BuddyCalls.startRinging(owner);
    return;
  }
  try {
    const { sound } = await Audio.Sound.createAsync(
      kind === 'incoming' ? incomingSound : outgoingSound,
      { isLooping: true, volume: 0.65 },
    );
    if (current !== attempt) {
      await sound.unloadAsync();
      return;
    }
    player = sound;
    await sound.playAsync();
  } catch {
    if (current === attempt) await stopCallTone(owner);
  }
}
