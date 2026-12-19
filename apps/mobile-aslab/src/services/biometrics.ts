import * as LocalAuthentication from 'expo-local-authentication';

export interface BiometricCapability {
  supported: boolean;
  enrolled: boolean;
  hasFace: boolean;
  hasFingerprint: boolean;
  label: string;
}

export async function checkBiometricCapability(): Promise<BiometricCapability> {
  try {
    const [hasHardware, isEnrolled, types] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.supportedAuthenticationTypesAsync(),
    ]);

    const hasFace = types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION);
    const hasFingerprint = types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT);

    let label = 'Biometrik';
    if (hasFingerprint && hasFace) {
      label = 'Sidik Jari / Wajah';
    } else if (hasFingerprint) {
      label = 'Sidik Jari';
    } else if (hasFace) {
      label = 'Pengenalan Wajah';
    }

    return {
      supported: hasHardware,
      enrolled: isEnrolled,
      hasFace,
      hasFingerprint,
      label,
    };
  } catch {
    return {
      supported: false,
      enrolled: false,
      hasFace: false,
      hasFingerprint: false,
      label: 'Biometrik',
    };
  }
}

export async function promptBiometricAuth(promptMessage: string): Promise<{
  success: boolean;
  cancelled: boolean;
  errorMessage?: string;
}> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage,
      cancelLabel: 'Batal',
      fallbackLabel: 'Gunakan Password',
      disableDeviceFallback: true,
    });

    if (result.success) {
      return { success: true, cancelled: false };
    }

    const cancelled =
      result.error === 'user_cancel' ||
      result.error === 'system_cancel' ||
      result.error === 'app_cancel';

    return {
      success: false,
      cancelled,
      errorMessage: cancelled
        ? undefined
        : 'Verifikasi biometrik gagal. Coba lagi atau masuk dengan password.',
    };
  } catch {
    return {
      success: false,
      cancelled: false,
      errorMessage: 'Sensor biometrik tidak dapat diakses saat ini.',
    };
  }
}
