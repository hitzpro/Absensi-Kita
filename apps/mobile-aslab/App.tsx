import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { HomeScreen } from './src/screens/HomeScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { ScannerScreen } from './src/screens/ScannerScreen';
import {
  ApiError,
  checkDeviceResetStatus,
  confirmAtLateAttendance,
  executeAutoDeviceReset,
  fetchAtLateStatus,
  fetchPortalSnapshot,
  loginAssistant,
  refreshBiometricSession,
  registerPushToken,
  submitManualDeviceResetRequest,
  submitPasswordResetRequest,
  submitQrAttendance,
} from './src/services/api';
import {
  registerForExpoPushToken,
  subscribeToNotificationTap,
} from './src/services/notifications';
import {
  checkBiometricCapability,
  promptBiometricAuth,
  type BiometricCapability,
} from './src/services/biometrics';
import {
  disableBiometricStorage,
  enableBiometricStorage,
  getBiometricProfile,
  getDeviceLabel,
  getLastUsername,
  getOrCreateDeviceId,
  isBiometricPromptDismissed,
  saveLastUsername,
  setBiometricPromptDismissed,
  updateBiometricToken,
  type StoredBiometricProfile,
} from './src/services/storage';
import { COLORS } from './src/theme';
import type { AssistantUser, AtLateUserStatus, PortalSnapshot, QrAttendResult } from './src/types';

type ScreenName = 'home' | 'scanner';

export default function App() {
  const [bootstrapping, setBootstrapping] = useState(true);
  const [deviceId, setDeviceId] = useState('');
  const [lastUsername, setLastUsername] = useState('');

  const [biometricCapability, setBiometricCapability] = useState<BiometricCapability>({
    supported: false,
    enrolled: false,
    hasFace: false,
    hasFingerprint: false,
    label: 'Biometrik',
  });
  const [biometricProfile, setBiometricProfile] = useState<StoredBiometricProfile>({
    enabled: false,
    token: null,
    username: '',
    displayName: '',
  });

  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [sessionBioToken, setSessionBioToken] = useState<string | null>(null);
  const [user, setUser] = useState<AssistantUser | null>(null);
  const [snapshot, setSnapshot] = useState<PortalSnapshot | null>(null);
  const [screen, setScreen] = useState<ScreenName>('home');

  const [loginLoading, setLoginLoading] = useState(false);
  const [bioLoading, setBioLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [portalLoading, setPortalLoading] = useState(false);
  const [portalRefreshing, setPortalRefreshing] = useState(false);
  const [biometricBusy, setBiometricBusy] = useState(false);
  const [showBiometricOfferModal, setShowBiometricOfferModal] = useState(false);
  const [atLateStatus, setAtLateStatus] = useState<AtLateUserStatus | null>(null);
  const [showAtLateModal, setShowAtLateModal] = useState(false);
  const [atLateConfirmBusy, setAtLateConfirmBusy] = useState(false);

  const loadPortal = useCallback(async (token: string, isRefresh = false) => {
    if (isRefresh) setPortalRefreshing(true);
    else setPortalLoading(true);

    try {
      const [data, lateData] = await Promise.all([
        fetchPortalSnapshot(token),
        fetchAtLateStatus(token).catch(() => null),
      ]);
      setSnapshot(data);
      if (lateData) {
        setAtLateStatus(lateData);
        if (lateData.applicable && lateData.status === 'pending') {
          setShowAtLateModal(true);
        }
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setSessionToken(null);
        setUser(null);
        setSnapshot(null);
        setAtLateStatus(null);
        setShowAtLateModal(false);
        setScreen('home');
        setLoginError('Sesi berakhir. Silakan masuk kembali.');
      }
    } finally {
      if (isRefresh) setPortalRefreshing(false);
      else setPortalLoading(false);
    }
  }, []);

  const syncPushSubscription = useCallback(
    async (authToken: string, devId: string) => {
      const expoToken = await registerForExpoPushToken();
      if (!expoToken) return;
      try {
        await registerPushToken({ authToken, expoPushToken: expoToken, deviceId: devId });
      } catch {
        // non-blocking
      }
    },
    []
  );

  useEffect(() => {
    return subscribeToNotificationTap((data) => {
      if (data?.type === 'at_late_confirm' && sessionToken) {
        void loadPortal(sessionToken, true);
        setShowAtLateModal(true);
      }
    });
  }, [loadPortal, sessionToken]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [devId, savedUser, bioCap, bioProf] = await Promise.all([
          getOrCreateDeviceId(),
          getLastUsername(),
          checkBiometricCapability(),
          getBiometricProfile(),
        ]);
        if (!active) return;
        setDeviceId(devId);
        setLastUsername(savedUser);
        setBiometricCapability(bioCap);
        setBiometricProfile(bioProf);
      } finally {
        if (active) setBootstrapping(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleManualLogin = useCallback(
    async (usernameInput: string, passwordInput: string) => {
      setLoginError(null);
      if (!usernameInput || !passwordInput) {
        setLoginError('Username dan password wajib diisi.');
        return;
      }

      setLoginLoading(true);
      try {
        const currentDeviceId = deviceId || (await getOrCreateDeviceId());
        const res = await loginAssistant({
          identifier: usernameInput,
          secret: passwordInput,
          deviceId: currentDeviceId,
          deviceLabel: getDeviceLabel(),
        });

        await saveLastUsername(res.user.username);
        setLastUsername(res.user.username);
        setSessionToken(res.token);
        setSessionBioToken(res.biometricToken || null);
        setUser(res.user);
        setScreen('home');

        void loadPortal(res.token, false);
        void syncPushSubscription(res.token, currentDeviceId);

        // If user already had biometric enabled for this account, rotate the stored token silently
        if (biometricProfile.enabled && res.biometricToken) {
          await enableBiometricStorage({
            biometricToken: res.biometricToken,
            username: res.user.username,
            displayName: res.user.name,
          });
          setBiometricProfile({
            enabled: true,
            token: res.biometricToken,
            username: res.user.username,
            displayName: res.user.name,
          });
        } else if (
          biometricCapability.supported &&
          biometricCapability.enrolled &&
          !biometricProfile.enabled &&
          res.biometricToken
        ) {
          const dismissed = await isBiometricPromptDismissed();
          if (!dismissed) {
            setShowBiometricOfferModal(true);
          }
        }
      } catch (err) {
        setLoginError(
          err instanceof Error ? err.message : 'Username atau password salah.'
        );
      } finally {
        setLoginLoading(false);
      }
    },
    [biometricCapability, biometricProfile.enabled, deviceId, loadPortal, syncPushSubscription]
  );

  const handleBiometricLogin = useCallback(async () => {
    setLoginError(null);
    if (!biometricProfile.enabled || !biometricProfile.token) {
      setLoginError('Login biometrik belum aktif. Silakan masuk manual terlebih dahulu.');
      return;
    }

    setBioLoading(true);
    try {
      const auth = await promptBiometricAuth(
        `Verifikasi ${biometricCapability.label} untuk masuk`
      );
      if (!auth.success) {
        if (!auth.cancelled && auth.errorMessage) {
          setLoginError(auth.errorMessage);
        }
        return;
      }

      const currentDeviceId = deviceId || (await getOrCreateDeviceId());
      const refreshed = await refreshBiometricSession({
        biometricToken: biometricProfile.token,
        deviceId: currentDeviceId,
      });

      await updateBiometricToken(refreshed.biometricToken);
      setBiometricProfile((prev) => ({
        ...prev,
        token: refreshed.biometricToken,
        username: refreshed.user.username,
        displayName: refreshed.user.name,
      }));
      setSessionToken(refreshed.token);
      setSessionBioToken(refreshed.biometricToken);
      setUser(refreshed.user);
      setScreen('home');

      void loadPortal(refreshed.token, false);
      void syncPushSubscription(refreshed.token, currentDeviceId);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await disableBiometricStorage();
        setBiometricProfile({
          enabled: false,
          token: null,
          username: '',
          displayName: '',
        });
      }
      setLoginError(
        err instanceof Error
          ? err.message
          : 'Gagal memverifikasi sesi biometrik. Silakan login manual.'
      );
    } finally {
      setBioLoading(false);
    }
  }, [biometricCapability.label, biometricProfile, deviceId, loadPortal, syncPushSubscription]);

  const activateBiometric = useCallback(async () => {
    if (!user || !sessionBioToken) {
      Alert.alert(
        'Login ulang diperlukan',
        'Silakan keluar lalu masuk kembali dengan username & password untuk mengaktifkan biometrik.'
      );
      return;
    }

    setBiometricBusy(true);
    try {
      const check = await checkBiometricCapability();
      setBiometricCapability(check);
      if (!check.supported || !check.enrolled) {
        Alert.alert(
          'Biometrik belum tersedia',
          'Pastikan sidik jari atau pengenalan wajah sudah diaktifkan di Pengaturan HP.'
        );
        return;
      }

      const auth = await promptBiometricAuth(
        `Konfirmasi ${check.label} untuk mengaktifkan login cepat`
      );
      if (!auth.success) {
        if (!auth.cancelled && auth.errorMessage) {
          Alert.alert('Gagal', auth.errorMessage);
        }
        return;
      }

      await enableBiometricStorage({
        biometricToken: sessionBioToken,
        username: user.username,
        displayName: user.name,
      });
      setBiometricProfile({
        enabled: true,
        token: sessionBioToken,
        username: user.username,
        displayName: user.name,
      });
      setShowBiometricOfferModal(false);
      Alert.alert('Berhasil', `Login dengan ${check.label} sudah aktif di perangkat ini.`);
    } finally {
      setBiometricBusy(false);
    }
  }, [sessionBioToken, user]);

  const handleToggleBiometric = useCallback(
    async (nextEnabled: boolean) => {
      if (nextEnabled) {
        await activateBiometric();
        return;
      }
      setBiometricBusy(true);
      try {
        await disableBiometricStorage();
        setBiometricProfile({
          enabled: false,
          token: null,
          username: '',
          displayName: '',
        });
      } finally {
        setBiometricBusy(false);
      }
    },
    [activateBiometric]
  );

  const handleDismissBiometricOffer = useCallback(async () => {
    setShowBiometricOfferModal(false);
    await setBiometricPromptDismissed(true);
  }, []);

  const handleScanSubmit = useCallback(
    async (qrToken: string): Promise<QrAttendResult> => {
      if (!sessionToken) {
        throw new Error('Sesi tidak aktif. Silakan masuk kembali.');
      }
      const currentDeviceId = deviceId || (await getOrCreateDeviceId());
      const res = await submitQrAttendance({
        token: sessionToken,
        qrToken,
        deviceId: currentDeviceId,
      });
      void loadPortal(sessionToken, true);
      return res;
    },
    [deviceId, loadPortal, sessionToken]
  );

  const handleConfirmAtLate = useCallback(async () => {
    if (!sessionToken || atLateConfirmBusy) return;
    setAtLateConfirmBusy(true);
    try {
      const updated = await confirmAtLateAttendance(sessionToken);
      setAtLateStatus(updated);
      setShowAtLateModal(false);
      Alert.alert(
        'Berhasil dikonfirmasi',
        'Kehadiranmu mendapat label Toleransi AT Terlambat (nilai aman).'
      );
      void loadPortal(sessionToken, true);
    } catch (err) {
      Alert.alert(
        'Gagal konfirmasi',
        err instanceof Error ? err.message : 'Batas waktu konfirmasi mungkin sudah habis.'
      );
      void loadPortal(sessionToken, true);
    } finally {
      setAtLateConfirmBusy(false);
    }
  }, [atLateConfirmBusy, loadPortal, sessionToken]);

  const handleLogout = useCallback(() => {
    setSessionToken(null);
    setSessionBioToken(null);
    setUser(null);
    setSnapshot(null);
    setAtLateStatus(null);
    setShowAtLateModal(false);
    setScreen('home');
    setLoginError(null);
  }, []);

  if (bootstrapping) {
    return (
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <View style={styles.splash}>
          <ActivityIndicator size="large" color={COLORS.accent} />
        </View>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      {!user || !sessionToken ? (
        <LoginScreen
          initialUsername={lastUsername}
          biometricCapability={biometricCapability}
          biometricProfile={biometricProfile}
          submitting={loginLoading}
          biometricLoading={bioLoading}
          errorMessage={loginError}
          onManualLogin={handleManualLogin}
          onBiometricLogin={handleBiometricLogin}
          onSubmitResetRequest={async (name, phone) => {
            await submitPasswordResetRequest({ name, phone, type: 'password' });
          }}
          onCheckDeviceReset={async (name, password) =>
            checkDeviceResetStatus({ name, password })
          }
          onAutoDeviceReset={async (name, password) =>
            executeAutoDeviceReset({ name, password })
          }
          onSubmitDeviceResetRequest={async (name, phone, previousDeviceLabel) => {
            await submitManualDeviceResetRequest({ name, phone, previousDeviceLabel });
          }}
        />
      ) : screen === 'scanner' ? (
        <ScannerScreen
          onScanSubmit={handleScanSubmit}
          onClose={() => setScreen('home')}
        />
      ) : (
        <HomeScreen
          user={user}
          snapshot={snapshot}
          loading={portalLoading}
          refreshing={portalRefreshing}
          biometricCapability={biometricCapability}
          biometricEnabled={biometricProfile.enabled}
          biometricBusy={biometricBusy}
          showBiometricOfferModal={showBiometricOfferModal}
          atLateStatus={atLateStatus}
          showAtLateModal={showAtLateModal}
          atLateConfirmBusy={atLateConfirmBusy}
          onConfirmAtLate={() => void handleConfirmAtLate()}
          onCloseAtLateModal={() => setShowAtLateModal(false)}
          onRefresh={() => void loadPortal(sessionToken, true)}
          onOpenScanner={() => setScreen('scanner')}
          onToggleBiometric={(next) => void handleToggleBiometric(next)}
          onAcceptBiometricOffer={() => void activateBiometric()}
          onDismissBiometricOffer={() => void handleDismissBiometricOffer()}
          onLogout={handleLogout}
        />
      )}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
