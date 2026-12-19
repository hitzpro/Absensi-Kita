import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COLORS, RADIUS } from '../theme';
import type { QrAttendResult } from '../types';

interface ScannerScreenProps {
  onScanSubmit: (qrToken: string) => Promise<QrAttendResult>;
  onClose: () => void;
}

type ScanPhase = 'scanning' | 'verifying' | 'success' | 'error';

export function ScannerScreen({ onScanSubmit, onClose }: ScannerScreenProps) {
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [phase, setPhase] = useState<ScanPhase>('scanning');
  const [result, setResult] = useState<QrAttendResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const scanLockRef = useRef(false);

  const handleBarcodeScanned = async (scan: BarcodeScanningResult) => {
    const raw = (scan.data || '').trim();
    if (!raw || scanLockRef.current || phase !== 'scanning') return;

    scanLockRef.current = true;
    setPhase('verifying');
    setErrorMessage(null);

    try {
      const attendData = await onScanSubmit(raw);
      setResult(attendData);
      setPhase('success');
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'QR Code tidak valid atau sudah kedaluwarsa. Scan ulang QR terbaru di Kiosk.'
      );
      setPhase('error');
    }
  };

  const resetScanner = () => {
    scanLockRef.current = false;
    setErrorMessage(null);
    setResult(null);
    setPhase('scanning');
  };

  if (!permission) {
    return (
      <SafeAreaView style={styles.safeAreaCentered}>
        <ActivityIndicator size="large" color={COLORS.accent} />
      </SafeAreaView>
    );
  }

  if (!permission.granted) {
    return (
      <SafeAreaView style={styles.safeAreaCentered}>
        <View style={styles.infoCard}>
          <Ionicons name="camera-outline" size={36} color={COLORS.accent} />
          <Text style={styles.infoTitle}>Izin Kamera Diperlukan</Text>
          <Text style={styles.infoBody}>
            Izinkan aplikasi mengakses kamera untuk memindai QR Code absensi di layar Kiosk.
          </Text>
          <Pressable style={styles.primaryBtn} onPress={() => void requestPermission()}>
            <Text style={styles.primaryBtnText}>Izinkan Kamera</Text>
          </Pressable>
          <Pressable style={styles.outlineBtn} onPress={onClose}>
            <Text style={styles.outlineBtnText}>Kembali</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.topBar}>
        <Pressable style={styles.iconBtn} onPress={onClose} accessibilityLabel="Kembali">
          <Ionicons name="arrow-back" size={22} color={COLORS.accent} />
        </Pressable>
        <Text style={styles.headerTitle}>Scan QR Absensi</Text>
        <Pressable
          style={styles.iconBtn}
          onPress={() => setTorch((v) => !v)}
          accessibilityLabel={torch ? 'Matikan lampu flash' : 'Nyalakan lampu flash'}
        >
          <Ionicons
            name={torch ? 'flash' : 'flash-outline'}
            size={20}
            color={COLORS.accent}
          />
        </Pressable>
      </View>

      <View style={styles.body}>
        {phase === 'scanning' ? (
          <>
            {/* Square 1:1 camera viewfinder as requested */}
            <View style={styles.cameraSquare}>
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                enableTorch={torch}
                barcodeScannerSettings={{
                  barcodeTypes: ['qr'],
                }}
                onBarcodeScanned={(scan) => void handleBarcodeScanned(scan)}
              />
              <View style={styles.focusFrame} pointerEvents="none" />
            </View>
            <Text style={styles.hint}>
              Posisikan QR Code Kiosk tepat di dalam kotak pemindai.
            </Text>
          </>
        ) : phase === 'verifying' ? (
          <View style={styles.infoCard}>
            <ActivityIndicator size="large" color={COLORS.accent} />
            <Text style={styles.infoTitle}>Memverifikasi QR Code...</Text>
            <Text style={styles.infoBody}>Mohon tunggu sebentar.</Text>
          </View>
        ) : phase === 'success' && result ? (
          <View style={styles.infoCard}>
            <View style={styles.successCircle}>
              <Ionicons name="checkmark" size={32} color={COLORS.success} />
            </View>
            <Text style={styles.infoTitle}>Absensi Berhasil</Text>
            <Text style={styles.infoBody}>
              {result.member.name} · {result.timeLabel}
            </Text>
            <View
              style={[
                styles.statusBadge,
                result.status === 'late' ? styles.statusBadgeWarn : styles.statusBadgeOk,
              ]}
            >
              <Text
                style={[
                  styles.statusBadgeText,
                  result.status === 'late' ? styles.statusTextWarn : styles.statusTextOk,
                ]}
              >
                {result.status === 'late' ? 'Terlambat' : 'Tepat Waktu'}
              </Text>
            </View>
            <Pressable style={styles.primaryBtn} onPress={onClose}>
              <Text style={styles.primaryBtnText}>Kembali ke Beranda</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.infoCard}>
            <View style={styles.errorCircle}>
              <Ionicons name="close" size={32} color={COLORS.danger} />
            </View>
            <Text style={styles.infoTitle}>Scan Gagal</Text>
            <Text style={styles.infoBody}>{errorMessage}</Text>
            <Pressable style={styles.primaryBtn} onPress={resetScanner}>
              <Text style={styles.primaryBtnText}>Scan Ulang</Text>
            </Pressable>
            <Pressable style={styles.outlineBtn} onPress={onClose}>
              <Text style={styles.outlineBtnText}>Kembali ke Beranda</Text>
            </Pressable>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.surface,
  },
  safeAreaCentered: {
    flex: 1,
    backgroundColor: COLORS.surface,
    justifyContent: 'center',
    padding: 24,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.accent,
  },
  iconBtn: {
    height: 40,
    width: 40,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    gap: 18,
  },
  cameraSquare: {
    width: '100%',
    maxWidth: 340,
    aspectRatio: 1,
    borderRadius: RADIUS.lg,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: COLORS.accent,
    backgroundColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  focusFrame: {
    width: '72%',
    height: '72%',
    borderRadius: RADIUS.md,
    borderWidth: 2,
    borderColor: 'rgba(244, 240, 235, 0.9)',
  },
  hint: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.secondary,
    textAlign: 'center',
    maxWidth: 280,
  },
  infoCard: {
    width: '100%',
    backgroundColor: COLORS.bg,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 24,
    alignItems: 'center',
    gap: 12,
  },
  infoTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.accent,
    textAlign: 'center',
  },
  infoBody: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.secondary,
    textAlign: 'center',
  },
  successCircle: {
    height: 60,
    width: 60,
    borderRadius: 30,
    backgroundColor: COLORS.successBg,
    borderWidth: 1,
    borderColor: COLORS.successBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorCircle: {
    height: 60,
    width: 60,
    borderRadius: 30,
    backgroundColor: COLORS.dangerBg,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
  },
  statusBadgeOk: {
    backgroundColor: COLORS.successBg,
    borderColor: COLORS.successBorder,
  },
  statusBadgeWarn: {
    backgroundColor: COLORS.warningBg,
    borderColor: COLORS.warningBorder,
  },
  statusBadgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  statusTextOk: {
    color: COLORS.success,
  },
  statusTextWarn: {
    color: COLORS.warning,
  },
  primaryBtn: {
    width: '100%',
    height: 48,
    backgroundColor: COLORS.accent,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.accentText,
  },
  outlineBtn: {
    width: '100%',
    height: 44,
    backgroundColor: COLORS.bg,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outlineBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.secondary,
  },
});
