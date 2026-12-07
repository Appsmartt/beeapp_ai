# Llamadas móviles de Buddy AI

La interfaz de Android e iOS usa Agora para voz y video. Supabase decide si una invitación está vigente y qué sesión puede contestarla. El timbre expira a los 60 segundos. El control en **Configuración → Planes → Permitir iniciar llamadas** queda habilitado inicialmente para Free y los demás planes.

## Configuración del entorno

| Lugar | Configuración |
| --- | --- |
| OneSignal | App de Buddy AI con FCM habilitado para `com.beeapp.mobile`. |
| Secretos de Edge Functions | `ONESIGNAL_APP_ID`, `ONESIGNAL_REST_API_KEY`, `CALL_PUSH_DISPATCH_SECRET`, `CALL_TICKET_SECRET`, `APNS_VOIP_KEY_ID`, `APNS_TEAM_ID`, `APNS_VOIP_PRIVATE_KEY`. Conservar los secretos existentes de Agora. |
| Vault de Supabase | `onesignal_app_id` guarda el App ID público que lee el APK. La variable `EXPO_PUBLIC_ONESIGNAL_APP_ID` tiene prioridad. `call_push_dispatch_url` apunta a la Edge Function `call-push-dispatch`. `call_push_dispatch_secret` usa el mismo valor que `CALL_PUSH_DISPATCH_SECRET`. |
| Firma de iOS | Provisionar `com.beeapp.mobile` con Push Notifications. Usar una clave APNs válida para el topic `com.beeapp.mobile.voip`. Las compilaciones Release usan APNs de producción. |

`CALL_TICKET_SECRET` y `CALL_PUSH_DISPATCH_SECRET` son secretos independientes. Usar valores aleatorios de al menos 32 bytes. La credencial APNs y la clave REST permanecen en Edge Functions.

## Despliegue y verificación

1. En el entorno de prueba, aplicar la migración `20261206170756_reliable_incoming_calls`. Ejecutar `database/tests/call_lifecycle.sql`, que revierte sus datos de prueba.
2. Desplegar `call-device-action` y `call-push-dispatch` con la validación JWT del gateway desactivada. Estas funciones verifican, respectivamente, el ticket de llamada y la clave del despachador. Desplegar `agora-token` con la validación JWT habitual. Empaquetar el módulo compartido `_shared/call-push.ts` con las tres funciones.
3. Compilar Android con `npm run build:apk`. Generar un build interno de iOS con el perfil `preview` de EAS o Xcode con firma válida.
4. Confirmar el registro de cada teléfono y que OneSignal o APNs acepte el envío. Verificar luego el timbre y el audio real en ambos sentidos entre dos cuentas, al menos una con Free. Cubrir aplicación abierta, segundo plano, bloqueo, vibración, rechazo, vencimiento y dos dispositivos para una misma cuenta.

En Android 14 o posterior, revisar el acceso a avisos a pantalla completa. Android muestra el aviso nativo con acciones cuando este acceso no está disponible. En iOS, probar PushKit y CallKit en un iPhone físico.
