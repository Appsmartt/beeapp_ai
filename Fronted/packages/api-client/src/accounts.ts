import type {
    AuthCredentials,
    GetCurrentProfileResponse,
    GetDeviceSessionsResponse,
    LoginUserPayload,
    LoginUserResponse,
    PasswordResetConfirmPayload,
    PasswordResetConfirmResponse,
    PasswordResetRequestPayload,
    PasswordResetRequestResponse,
    PasswordResetVerifyPayload,
    PasswordResetVerifyResponse,
    ActivateWebSessionPayload,
    ActivateWebSessionResult,
    CreateQrLoginChallengePayload,
    QrLoginChallengeResponse,
    QrLoginChallengeStatusResponse,
    RegisterUserPayload,
    RegisterUserResponse,
    RequestPhoneOtpPayload,
    RequestPhoneOtpResponse,
    ScanQrLoginPayload,
    ScanQrLoginResponse,
    UpdateAssistantSettingsPayload,
    UpdateAssistantSettingsResponse,
    UpdateOnboardingProfilePayload,
    UpdateOnboardingProfileResponse,
    UpdateProfileAvatarPayload,
    UpdateProfileAvatarResponse,
    UpdateProfilePayload,
    UpdateProfileResponse,
    RemoveProfileAvatarResponse,
    SubmitProfileVerificationPayload,
  SubmitProfileVerificationResponse,
    VerifyPhoneOtpMobileResponse,
    VerifyPhoneOtpPayload,
    WebSessionProfileResponse,
    RefreshSessionPayload,
    RefreshSessionResponse,
    } from '@beeapp/shared-types';

import { api } from './client';

export function registerUser(
    payload: RegisterUserPayload,
    ): Promise<RegisterUserResponse> {
    return api.post<RegisterUserResponse>(
        '/accounts/register/',
        payload,
    );
}

export function loginUser(
    payload: LoginUserPayload,
    ): Promise<LoginUserResponse> {
    return api.post<LoginUserResponse>(
        '/accounts/login/',
        payload,
    );
}

export function refreshSession(
    payload: RefreshSessionPayload,
    ): Promise<RefreshSessionResponse> {
    return api.post<RefreshSessionResponse>(
        '/accounts/session/refresh/',
        payload,
    );
}

export function requestPhoneOtp(
    payload: RequestPhoneOtpPayload,
    ): Promise<RequestPhoneOtpResponse> {
    return api.post<RequestPhoneOtpResponse>(
        '/accounts/login/phone/request-otp/',
        payload,
    );
}

export function verifyPhoneOtpMobile(
    payload: VerifyPhoneOtpPayload,
    ): Promise<VerifyPhoneOtpMobileResponse> {
    return api.post<VerifyPhoneOtpMobileResponse>(
        '/accounts/login/phone/verify-otp/mobile/',
        payload,
    );
}

export function requestPasswordReset(
    payload: PasswordResetRequestPayload,
    ): Promise<PasswordResetRequestResponse> {
    return api.post<PasswordResetRequestResponse>(
        '/accounts/password-reset/request/',
        payload,
    );
}

export function verifyPasswordReset(
    payload: PasswordResetVerifyPayload,
    ): Promise<PasswordResetVerifyResponse> {
    return api.post<PasswordResetVerifyResponse>(
        '/accounts/password-reset/verify/',
        payload,
    );
}

export function confirmPasswordReset(
    payload: PasswordResetConfirmPayload,
    ): Promise<PasswordResetConfirmResponse> {
    return api.post<PasswordResetConfirmResponse>(
        '/accounts/password-reset/confirm/',
        payload,
    );
}

export function getCurrentProfile(
    auth: AuthCredentials,
    ): Promise<GetCurrentProfileResponse> {
    return api.get<GetCurrentProfileResponse>(
        '/accounts/me/',
        {
        auth,
        },
    );
}

export function getCurrentWebProfile(): Promise<GetCurrentProfileResponse> {
    return api.get<GetCurrentProfileResponse>(
        '/accounts/me/',
        {
        credentials: 'include',
        },
    );
}

export function updateNetworkVisibility(
    auth: AuthCredentials,
    visible: boolean,
    ): Promise<UpdateProfileResponse> {
    return api.patch<UpdateProfileResponse>(
        '/accounts/me/profile/',
        {
            is_visible_in_network: visible,
        },
        {
            auth,
        },
    );
}

export function updateProfile(
    auth: AuthCredentials,
    payload: UpdateProfilePayload,
    ): Promise<UpdateProfileResponse> {
    return api.patch<UpdateProfileResponse>(
        '/accounts/me/profile/',
        payload,
        {
        auth,
        },
    );
}

export function updateCurrentWebProfile(
    payload: UpdateProfilePayload,
    ): Promise<UpdateProfileResponse> {
    return api.patch<UpdateProfileResponse>(
        '/accounts/me/profile/',
        payload,
        {
        credentials: 'include',
        },
    );
}

export function updateProfileAvatar(
    auth: AuthCredentials,
    payload: UpdateProfileAvatarPayload,
    ): Promise<UpdateProfileAvatarResponse> {
    return api.patch<UpdateProfileAvatarResponse>(
        '/accounts/me/avatar/',
        payload,
        {
        auth,
        },
    );
}

export async function removeProfileAvatar(
    auth: AuthCredentials,
    ): Promise<RemoveProfileAvatarResponse> {
    return api.delete<RemoveProfileAvatarResponse>(
        '/accounts/me/avatar/',
        {
        auth,
        },
    );
}

export function submitProfileVerification(
    auth: AuthCredentials,
    payload?: SubmitProfileVerificationPayload,
    ): Promise<SubmitProfileVerificationResponse> {
    return api.post<SubmitProfileVerificationResponse>(
        '/accounts/me/verification/submit/',
        payload ?? {},
        {
        auth,
        },
    );
}

export function cancelProfileVerification(
    auth: AuthCredentials,
    ): Promise<SubmitProfileVerificationResponse> {
    return api.post<SubmitProfileVerificationResponse>(
        '/accounts/me/verification/cancel/',
        {},
        {
        auth,
        },
    );
}

export function updateOnboardingProfile(
    auth: AuthCredentials,
    payload: UpdateOnboardingProfilePayload,
    ): Promise<UpdateOnboardingProfileResponse> {
    return api.patch<UpdateOnboardingProfileResponse>(
        '/accounts/me/profile/',
        payload,
        {
        auth,
        },
    );
}

export function updateAssistantSettings(
    auth: AuthCredentials,
    payload: UpdateAssistantSettingsPayload,
    ): Promise<UpdateAssistantSettingsResponse> {
    return api.patch<UpdateAssistantSettingsResponse>(
        '/accounts/me/assistant/',
        payload,
        {
        auth,
        },
    );
}

export function createQrLoginChallenge(
    payload: CreateQrLoginChallengePayload,
    ): Promise<QrLoginChallengeResponse> {
    return api.post<QrLoginChallengeResponse>(
        '/accounts/qr-login/challenges/',
        payload,
    );
}

export function getQrLoginChallengeStatus(
    challengeToken: string,
    ): Promise<QrLoginChallengeStatusResponse> {
    return api.get<QrLoginChallengeStatusResponse>(
        `/accounts/qr-login/challenges/${encodeURIComponent(
        challengeToken,
        )}/`,
    );
}

export function scanQrLogin(
    auth: AuthCredentials,
    payload: ScanQrLoginPayload,
    ): Promise<ScanQrLoginResponse> {
    return api.post<ScanQrLoginResponse>(
        '/accounts/qr-login/scan/',
        payload,
        {
        auth,
        },
    );
}

export function getDeviceSessions(
    auth: AuthCredentials,
    ): Promise<GetDeviceSessionsResponse> {
    return api.get<GetDeviceSessionsResponse>(
        '/accounts/me/devices/',
        {
        auth,
        },
    );
}

export async function revokeDeviceSession(
    auth: AuthCredentials,
    deviceId: string,
    ): Promise<void> {
    await api.delete<void>(
        `/accounts/me/devices/${deviceId}/`,
        {
        auth,
        },
    );
}

export async function revokeAllDeviceSessions(
    auth: AuthCredentials,
    ): Promise<void> {
    await api.delete<void>(
        '/accounts/me/devices/others/',
        {
        auth,
        },
    );
}

export async function revokeEveryDeviceSession(
    auth: AuthCredentials,
    ): Promise<void> {
    await api.delete<void>(
        '/accounts/me/devices/all/',
        {
        auth,
        },
    );
}

export async function activateWebSession(
    payload: ActivateWebSessionPayload,
    ): Promise<ActivateWebSessionResult> {
    return api.post<ActivateWebSessionResult>(
        '/accounts/web-session/activate/',
        payload,
        {
        credentials: 'include',
        },
    );
}

export function getWebSessionProfile(): Promise<WebSessionProfileResponse> {
    return api.get<WebSessionProfileResponse>(
        '/accounts/web-session/me/',
        {
        credentials: 'include',
        },
    );
}

export async function logoutWebSession(): Promise<void> {
    await api.post<void>(
        '/accounts/web-session/logout/',
        undefined,
        {
        credentials: 'include',
        },
    );
}
