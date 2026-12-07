import { useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { confirmPhoneEnrollment, requestPhoneEnrollment, type PhoneEnrollment } from '@beeapp/api-client';
import ScreenSafeArea from '../../src/components/layout/ScreenSafeArea';

import { getAuthSession, saveVerifiedMobileSession } from '../../src/services/authSession';

export default function LinkPhoneScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ userId?: string; phone?: string; from?: string }>();
  const [phone, setPhone] = useState(params.phone ?? '');
  const [code, setCode] = useState('');
  const [pending, setPending] = useState<PhoneEnrollment | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  async function finishVerification() {
    const stored = await getAuthSession();
    if (!stored || stored.user.id !== params.userId) {
      throw new Error('La sesión cambió. Vuelve a iniciar sesión con tu correo.');
    }
    await saveVerifiedMobileSession(stored);
    router.replace('/');
  }

  function skipVerification() {
    if (params.from === 'registration') {
      router.replace({ pathname: '/(auth)/login', params: { method: 'password' } });
    } else {
      router.replace('/');
    }
  }

  async function submit(resend = false) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      if (pending && !resend) {
        await confirmPhoneEnrollment(pending, code);
        await finishVerification();
      } else {
        const next = await requestPhoneEnrollment(params.userId ?? '', phone);
        if (next) {
          setPending(next);
          setCode('');
        } else {
          await finishVerification();
        }
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo verificar tu celular.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <ScreenSafeArea style={styles.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.screen}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.title}>Verifica tu celular</Text>
          <Text style={styles.description}>
            {pending ? 'Ingresa el código que enviamos a ' + pending.phone + '.'
              : 'Confirma tu número para entrar a esta misma cuenta con un código por SMS.'}
          </Text>
          {pending ? (
            <TextInput key="code" style={styles.input} accessibilityLabel="Código de seis dígitos"
              placeholder="Código de seis dígitos" keyboardType="number-pad" textContentType="oneTimeCode"
              autoComplete="one-time-code" maxLength={6} value={code} editable={!busy}
              onChangeText={(text) => setCode(text.replace(/\D/g, ''))} />
          ) : (
            <TextInput key="phone" style={styles.input} accessibilityLabel="Celular con indicativo internacional"
              placeholder="+57 300 000 0000" keyboardType="phone-pad" autoComplete="tel" value={phone}
              editable={!busy} onChangeText={setPhone} />
          )}
          {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
          <TouchableOpacity accessibilityRole="button" disabled={busy} style={styles.primary} onPress={() => void submit()}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>{pending ? 'Confirmar código' : 'Enviar código por SMS'}</Text>}
          </TouchableOpacity>
          {pending && (
            <>
              <TouchableOpacity disabled={busy} onPress={() => void submit(true)}><Text style={styles.link}>Reenviar código</Text></TouchableOpacity>
              <TouchableOpacity disabled={busy} onPress={() => { setPending(null); setCode(''); setError(''); }}><Text style={styles.link}>Cambiar número</Text></TouchableOpacity>
            </>
          )}
          <TouchableOpacity disabled={busy} onPress={skipVerification}><Text style={styles.link}>Continuar por ahora con correo</Text></TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenSafeArea>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  content: { flexGrow: 1, justifyContent: 'center', padding: 24, gap: 16 },
  title: { color: '#261743', fontSize: 24, fontWeight: '700' },
  description: { color: '#62586F', fontSize: 16, lineHeight: 23 },
  input: { borderWidth: 1, borderColor: '#CBBFDB', borderRadius: 12, padding: 14, fontSize: 18 },
  error: { color: '#AC263C', fontSize: 14 },
  primary: { alignItems: 'center', backgroundColor: '#7427D5', borderRadius: 12, padding: 15 },
  primaryText: { color: '#fff', fontWeight: '700' },
  link: { textAlign: 'center', color: '#54209E', paddingVertical: 6, fontWeight: '600' },
});
