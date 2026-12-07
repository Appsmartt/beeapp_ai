import { Alert, AppState, Linking, NativeModules, Platform } from 'react-native';
import { Audio } from 'expo-av';
import { Camera } from 'expo-camera';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { withExternalActivity } from './locationPermissionAppLockGuard';
import { requestPushNotificationPermission } from './pushNotifications';

const setupKey = 'beeapp.call-permissions.v1';
let setupInFlight = false;

const mobile = Platform.OS === 'android' || Platform.OS === 'ios';

export async function checkCallPermissions(
  video: boolean,
  request: boolean,
): Promise<void> {
  if (!mobile) return;

  const microphone = await Audio.getPermissionsAsync();
  const mic = !microphone.granted && microphone.canAskAgain && request
    ? await withExternalActivity(() => Audio.requestPermissionsAsync())
    : microphone;

  if (!mic.granted) {
    throw new Error('Activa el micrófono para contestar o iniciar llamadas.');
  }
  if (!video) return;

  const camera = await Camera.getCameraPermissionsAsync();
  const cam = !camera.granted && camera.canAskAgain && request
    ? await withExternalActivity(() => Camera.requestCameraPermissionsAsync())
    : camera;

  if (!cam.granted) {
    throw new Error('Activa la cámara para usar la videollamada.');
  }
}

export function showCallPermissionSettings(message: string): void {
  Alert.alert('Permisos de llamada', message, [
    { text: 'Cerrar', style: 'cancel' },
    { text: 'Abrir ajustes', onPress: () => { void Linking.openSettings(); } },
  ]);
}

export async function offerInitialCallPermissions(): Promise<void> {
  if (!mobile || setupInFlight || AppState.currentState !== 'active') return;
  setupInFlight = true;
  try {
    if (await AsyncStorage.getItem(setupKey)) return;

    const proceed = await new Promise<boolean>((resolve) => {
      Alert.alert(
        'Configura tus llamadas',
        'Permite las notificaciones para recibir avisos, el micrófono para hablar y la cámara para hacer videollamadas. Puedes configurarlos más adelante en los ajustes.',
        [
          { text: 'Más adelante', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Continuar', onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      );
    });
    await AsyncStorage.setItem(setupKey, 'shown');
    if (!proceed) return;

    await withExternalActivity(() => requestPushNotificationPermission()).catch(() => false);
    await withExternalActivity(() => Audio.requestPermissionsAsync()).catch(() => null);
    await withExternalActivity(() => Camera.requestCameraPermissionsAsync()).catch(() => null);

    if (Platform.OS === 'android' &&
        await NativeModules.BuddyCalls?.needsFullScreenPermission()) {
      Alert.alert(
        'Llamadas con el celular bloqueado',
        'Puedes permitir avisos a pantalla completa para contestar desde la pantalla bloqueada.',
        [
          { text: 'Más adelante', style: 'cancel' },
          {
            text: 'Abrir ajustes',
            onPress: () => {
              void withExternalActivity(async () => {
                await NativeModules.BuddyCalls.openFullScreenSettings();
              });
            },
          },
        ],
      );
    }
  } finally {
    setupInFlight = false;
  }
}
