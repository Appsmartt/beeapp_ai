'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import QRCode from 'react-qr-code';
import { activateWebSession, createQrLoginChallenge, getQrLoginChallengeStatus } from '@beeapp/api-client';
import type { ActivateWebSessionPayload } from '@beeapp/shared-types';

type Challenge = ActivateWebSessionPayload & { expiresAt: number };
type Phase = 'loading' | 'waiting' | 'opening' | 'sms' | 'failed';

export default function QrLoginPanel({ onSignedIn }: { onSignedIn: () => Promise<void> }) {
  const [generation, setGeneration] = useState(0);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [hint, setHint] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  useEffect(() => {
    let active = true;
    let timer: number;
    setPhase('loading');
    setChallenge(null);
    setCode('');
    setError('');

    function fail(cause: unknown) {
      if (!active) return;
      setError(cause instanceof Error ? cause.message : 'No pudimos abrir la sesión web.');
      setPhase('failed');
    }

    async function poll(qr: Challenge) {
      const result = await getQrLoginChallengeStatus(qr.challenge_token);
      if (!active) return;
      if (result.status === 'EXPIRED' || Date.now() >= qr.expiresAt) {
        setGeneration((current) => current + 1);
      } else if (result.status === 'PENDING') {
        timer = window.setTimeout(() => void poll(qr).catch(fail), 1000);
      } else if (result.status === 'APPROVED') {
        setPhase('opening');
        const activation = await activateWebSession(qr);
        if (!active) return;
        if (activation.status === 'PHONE_OTP_REQUIRED') {
          setHint(activation.phone_hint);
          setPhase('sms');
        } else {
          await onSignedIn();
        }
      } else {
        fail(new Error('Este QR ya se usó. Genera otro para continuar.'));
      }
    }

    async function start() {
      const bytes = crypto.getRandomValues(new Uint8Array(24));
      const nonce = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
      const created = await createQrLoginChallenge({ browser_nonce: nonce });
      if (!active) return;
      const qr = {
        challenge_token: created.challenge_token,
        browser_nonce: created.browser_nonce || nonce,
        expiresAt: Date.parse(created.expires_at),
      };
      setChallenge(qr);
      setPhase('waiting');
      await poll(qr);
    }

    void start().catch(fail);
    return () => { active = false; window.clearTimeout(timer); };
  }, [generation, onSignedIn]);

  async function completeWithSms(resend: boolean) {
    if (!challenge || submitting.current) return;
    if (Date.now() >= challenge.expiresAt) {
      setError('El QR venció. Genera uno nuevo y vuelve a escanearlo.');
      setPhase('failed');
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await activateWebSession({ ...challenge, phone_code: resend ? undefined : code });
      if (result.status === 'SIGNED_IN') await onSignedIn();
      else { setHint(result.phone_hint); setCode(''); }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos confirmar el código.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  function submitCode(event: FormEvent) {
    event.preventDefault();
    void completeWithSms(false);
  }

  return (
    <div className="space-y-3 text-center">
      {phase === 'loading' && <p role="status" className="text-sm">Generando código…</p>}
      {phase === 'waiting' && challenge && (
        <>
          <p className="text-xs text-neutral-600">En el teléfono abre Dispositivos y escanea este código. El acceso dura dos minutos.</p>
          <div className="mx-auto flex h-[220px] w-[220px] items-center justify-center rounded-2xl border bg-white p-3">
            <QRCode value={'beeapp://web-login?token=' + encodeURIComponent(challenge.challenge_token)} size={188} />
          </div>
        </>
      )}
      {phase === 'opening' && <p role="status" className="text-sm">Código leído. Abriendo tu sesión…</p>}
      {phase === 'sms' && (
        <form onSubmit={submitCode} className="mx-auto max-w-sm space-y-3 text-left">
          <label className="block text-sm">
            Ingresa el código enviado al celular terminado en {hint}.
            <input className="mt-2 h-10 w-full rounded-lg border px-3" value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
              inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" required />
          </label>
          <div className="flex items-center gap-4">
            <button disabled={busy} className="rounded-full bg-brand-primary px-4 py-2 text-sm font-semibold text-white" type="submit">Abrir mi sesión</button>
            <button disabled={busy} className="text-sm text-brand-primary" type="button" onClick={() => void completeWithSms(true)}>Reenviar SMS</button>
          </div>
        </form>
      )}
      {error && <p role="alert" className="text-xs text-semantic-error">{error}</p>}
      {(phase === 'failed' || phase === 'sms') && (
        <button type="button" disabled={busy} className="text-sm font-semibold text-brand-primary"
          onClick={() => setGeneration((current) => current + 1)}>Generar otro QR</button>
      )}
    </div>
  );
}
