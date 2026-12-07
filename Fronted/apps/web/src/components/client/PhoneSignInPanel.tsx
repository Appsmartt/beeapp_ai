'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  confirmPhoneEnrollment, getSupabase, pendingRegistrationPhone, requestPhoneEnrollment, type PhoneEnrollment,
} from '@beeapp/api-client';
import { useAuth } from '@/lib/auth/AuthProvider';

export function PhoneSignInPanel({ initialPhone = '', onVerified }: { initialPhone?: string; onVerified?: () => void }) {
  const { profile } = useAuth();
  const [phone, setPhone] = useState(initialPhone);
  const [pending, setPending] = useState<PhoneEnrollment | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [verified, setVerified] = useState(false);
  const inFlight = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !profile) return;
    inFlight.current = true;
    setError('');
    setBusy(true);
    try {
      if (pending) {
        await confirmPhoneEnrollment(pending, code);
      } else {
        const next = await requestPhoneEnrollment(profile.id, phone);
        if (next) {
          setPending(next);
          return;
        }
      }
      setPending(null);
      setCode('');
      setVerified(true);
      onVerified?.();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No pudimos vincular el celular.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="mb-5 rounded-2xl border border-[#E8D1F1] bg-white p-4">
      <h2 className="text-sm font-extrabold text-[#261743]">Inicio de sesión por SMS</h2>
      {verified ? (
        <p role="status" className="mt-2 text-sm text-green-800">Tu celular está vinculado a esta cuenta.</p>
      ) : (
        <form onSubmit={submit} className="mt-2 max-w-sm space-y-2">
          {pending ? (
            <label className="block text-sm">
              Código enviado a {pending.phone}
              <input className="mt-1 block w-full rounded-lg border p-2" value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
                inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" required />
            </label>
          ) : (
            <label className="block text-sm">
              Número de celular con indicativo
              <input className="mt-1 block w-full rounded-lg border p-2" value={phone}
                onChange={(event) => setPhone(event.target.value)}
                type="tel" autoComplete="tel" placeholder="+57 300 000 0000" required />
            </label>
          )}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex flex-wrap gap-3">
            <button className="rounded-lg bg-[#7427D5] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
              disabled={busy} type="submit">
              {pending ? 'Confirmar código' : 'Enviar código por SMS'}
            </button>
            {pending && (
              <button className="text-sm font-semibold text-[#54209E]" disabled={busy} type="button"
                onClick={() => { setPending(null); setCode(''); setError(''); }}>
                Volver a solicitar código
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}

export function RegistrationPhoneStep({ userId, children }: { userId: string; children: ReactNode }) {
  const [phone, setPhone] = useState<string | null | undefined>(undefined);
  const skipKey = 'buddy.phoneEnrollmentDeferred.' + userId;

  useEffect(() => {
    let active = true;
    void getSupabase().auth.getSession().then(({ data }) => {
      if (!active) return;
      const user = data.session?.user;
      setPhone(user?.id === userId && !window.sessionStorage.getItem(skipKey) ? pendingRegistrationPhone(user) : null);
    }).catch(() => { if (active) setPhone(null); });
    return () => { active = false; };
  }, [skipKey, userId]);

  if (phone === undefined) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-screen w-full flex-col items-center justify-center bg-gradient-to-b from-[#FAF7FD] via-white to-[#F5EEFC] px-4"
      >
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-[#E8D1F1] bg-white px-8 py-7 text-center shadow-[0_12px_32px_rgba(96,37,210,0.08)]">
          <div className="relative flex h-12 w-12 items-center justify-center">
            <div className="h-12 w-12 animate-spin rounded-full border-[3px] border-[#EDE3FA] border-t-[#6025D2]" />
            <div className="absolute h-3 w-3 rounded-full bg-[#6025D2]" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[#261743]">Comprobando tu sesión…</p>
            <p className="text-xs text-[#786593]">Un momento, estamos preparando tu panel</p>
          </div>
        </div>
      </div>
    );
  }
  if (!phone) return <>{children}</>;
  return (
    <main className="mx-auto my-auto w-full max-w-md space-y-3 px-4 py-8">
      <h1 className="text-2xl font-bold text-[#261743]">Verifica tu celular</h1>
      <p className="text-sm text-neutral-600">Confirma el número de tu registro para entrar a esta misma cuenta con un código por SMS.</p>
      <PhoneSignInPanel initialPhone={phone} onVerified={() => setPhone(null)} />
      <button type="button" className="text-sm font-semibold text-[#54209E]" onClick={() => {
        window.sessionStorage.setItem(skipKey, '1');
        setPhone(null);
      }}>Continuar por ahora con correo</button>
    </main>
  );
}
