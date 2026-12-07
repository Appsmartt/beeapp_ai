import type { AuthError, User } from '@supabase/supabase-js';
import { createPhoneVerificationClient, getSupabase } from './supabase';

export function registrationPhone(dialCode: string, nationalNumber: string): string | null {
    const number = nationalNumber.trim().replace(/[\s().-]/g, '');
    const dial = dialCode.trim().replace(/^\+/, '');
    if (!number.startsWith('+') && !/^[1-9]\d{0,2}$/.test(dial)) return null;
    const phone = number.startsWith('+') ? number : '+' + dial + number;
    return number && /^\+[1-9]\d{7,14}$/.test(phone) ? phone : null;
}

export function pendingRegistrationPhone(user?: User | null): string | null {
    if (!user?.email_confirmed_at || (user.phone_confirmed_at && user.phone)) return null;
    const meta = user.user_metadata;
    if (!meta?.phone_number || !meta.phone_dial_code) return null;
    return registrationPhone(String(meta.phone_dial_code), String(meta.phone_number));
}

export type PhoneEnrollment = { phone: string; userId: string; type: 'phone_change' | 'sms' };

function verifiedPhoneMatches(user: User, phone: string): boolean {
    return Boolean(user.phone_confirmed_at && user.phone?.replace(/^\+/, '') === phone.slice(1));
}

async function emailAccount(expectedUserId: string) {
    const { data, error } = await getSupabase().auth.getUser();
    if (error || data.user?.id !== expectedUserId || !data.user.email_confirmed_at) {
        throw new Error('Vuelve a iniciar sesión con el correo confirmado de esta cuenta.');
    }
    return data.user;
}

function enrollmentError(error: AuthError, fallback: string): Error {
    if (error.code === 'phone_exists') {
        return new Error('Este celular está vinculado a otra cuenta. Puedes continuar con correo y solicitar a soporte que revise ambas cuentas.');
    }
    if (error.status === 429) return new Error('Espera un minuto antes de solicitar otro código.');
    return new Error(fallback);
}

export async function requestPhoneEnrollment(userId: string, value: string): Promise<PhoneEnrollment | null> {
    const phone = value.trim().replace(/[\s().-]/g, '');
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
        throw new Error('Ingresa el celular con su indicativo internacional, por ejemplo +57.');
    }
    const user = await emailAccount(userId);
    if (verifiedPhoneMatches(user, phone)) return null;

    const auth = getSupabase().auth;
    if (user.phone && user.phone.replace(/^\+/, '') === phone.slice(1)) {
        const { error } = await auth.signInWithOtp({ phone, options: { shouldCreateUser: false } });
        if (error) throw enrollmentError(error, 'No se pudo enviar el SMS. Inténtalo de nuevo.');
        return { phone, userId, type: 'sms' };
    }

    const { data, error } = await auth.updateUser({ phone });
    if (error) throw enrollmentError(error, 'No se pudo enviar el SMS. Revisa el número e inténtalo de nuevo.');
    if (data.user?.id !== userId) throw new Error('La sesión cambió. Vuelve a iniciar sesión.');
    return verifiedPhoneMatches(data.user, phone) ? null : { phone, userId, type: 'phone_change' };
}

export async function confirmPhoneEnrollment(pending: PhoneEnrollment, code: string): Promise<void> {
    const current = await emailAccount(pending.userId);
    if (verifiedPhoneMatches(current, pending.phone)) return;
    if (!/^\d{6}$/.test(code)) throw new Error('Ingresa los seis dígitos del SMS.');

    // La verificación puede emitir una sesión. Comprueba el titular antes de adoptarla en la app.
    const verifier = createPhoneVerificationClient();
    const { data, error } = await verifier.auth.verifyOtp({
        phone: pending.phone, token: code, type: pending.type,
    });
    if (error || data.user?.id !== pending.userId || !verifiedPhoneMatches(data.user, pending.phone)) {
        if (data.session) await verifier.auth.signOut({ scope: 'local' });
        throw new Error('No se pudo confirmar el celular. Revisa el código o pide uno nuevo.');
    }
    const auth = getSupabase().auth;
    const active = await auth.getSession();
    if (active.data.session?.user.id !== pending.userId) {
        if (data.session) await verifier.auth.signOut({ scope: 'local' });
        throw new Error('La sesión cambió. Vuelve a iniciar sesión.');
    }
    const updated = data.session ? await auth.setSession(data.session) : await auth.refreshSession();
    if (updated.error || updated.data.user?.id !== pending.userId || !verifiedPhoneMatches(updated.data.user, pending.phone)) {
        throw new Error('El celular se confirmó. Vuelve a iniciar sesión para actualizar tu cuenta.');
    }
}
