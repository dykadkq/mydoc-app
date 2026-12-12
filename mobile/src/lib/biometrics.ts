/** Face ID or a fingerprint in place of the four-digit code. The code stays: biometrics only saves typing it. */
import * as LocalAuthentication from 'expo-local-authentication';

import { tr } from '@/i18n';

export type BiometricKind = 'face' | 'finger';

/** What the phone can do and has set up; null when there is no sensor or no face or finger enrolled. */
export async function biometricKind(): Promise<BiometricKind | null> {
  try {
    if (!(await LocalAuthentication.hasHardwareAsync()) || !(await LocalAuthentication.isEnrolledAsync())) return null;
    const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
    return types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION) ? 'face' : 'finger';
  } catch {
    return null;
  }
}

export const biometricLabel = (k: BiometricKind) => (k === 'face' ? tr('Face ID') : tr('отпечаток пальца'));

/** Asks the phone to check the face or finger. False on cancel, failure or a missing sensor. */
export async function checkBiometrics(): Promise<boolean> {
  try {
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: tr('Вход в MyDoc'), cancelLabel: tr('Ввести код'), disableDeviceFallback: true });
    return r.success;
  } catch {
    return false;
  }
}
