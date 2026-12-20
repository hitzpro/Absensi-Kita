import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { BiometricCapability } from '../services/biometrics';
import { COLORS, RADIUS } from '../theme';
import type { AssistantUser, AtLateUserStatus, PortalSnapshot } from '../types';

interface HomeScreenProps {
  user: AssistantUser;
  snapshot: PortalSnapshot | null;
  loading: boolean;
  refreshing: boolean;
  biometricCapability: BiometricCapability;
  biometricEnabled: boolean;
  biometricBusy: boolean;
  showBiometricOfferModal: boolean;
  atLateStatus: AtLateUserStatus | null;
  showAtLateModal: boolean;
  atLateConfirmBusy: boolean;
  onConfirmAtLate: () => void;
  onCloseAtLateModal: () => void;
  onRefresh: () => void;
  onOpenScanner: () => void;
  onToggleBiometric: (nextEnabled: boolean) => void;
  onAcceptBiometricOffer: () => void;
  onDismissBiometricOffer: () => void;
  onLogout: () => void;
}

export function HomeScreen({
  user,
  snapshot,
  loading,
  refreshing,
  biometricCapability,
  biometricEnabled,
  biometricBusy,
  showBiometricOfferModal,
  atLateStatus,
  showAtLateModal,
  atLateConfirmBusy,
  onConfirmAtLate,
  onCloseAtLateModal,
  onRefresh,
  onOpenScanner,
  onToggleBiometric,
  onAcceptBiometricOffer,
  onDismissBiometricOffer,
  onLogout,
}: HomeScreenProps) {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!atLateStatus?.applicable || atLateStatus.status !== 'pending') return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [atLateStatus?.applicable, atLateStatus?.status]);

  const remainingSec = atLateStatus?.expiresAt
    ? Math.max(0, Math.floor((new Date(atLateStatus.expiresAt).getTime() - Date.now()) / 1000))
    : 0;
  void tick;

  const countdownLabel = `${String(Math.floor(remainingSec / 60)).padStart(2, '0')}:${String(
    remainingSec % 60
  ).padStart(2, '0')}`;

  const isSunday = new Date().getDay() === 0;
  const today = snapshot?.today;
  const alreadyAttendedToday = Boolean(
    today && (today.state === 'checked_in' || today.state === 'completed')
  );
  const statusIsLate = today?.attendanceStatus === 'late';
  const canToggleBiometric = biometricCapability.supported && biometricCapability.enrolled;

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={COLORS.accent}
            colors={[COLORS.accent]}
          />
        }
      >
        {/* Top Bar */}
        <View style={styles.header}>
          <View style={styles.headerInfo}>
            <Text style={styles.greeting}>Halo, {user.name}</Text>
            <Text style={styles.subGreeting}>
              @{user.username} · {today?.dayDateLabel || 'Hari ini'}
            </Text>
          </View>
          <Pressable
            style={styles.logoutBtn}
            onPress={onLogout}
            accessibilityLabel="Keluar akun"
          >
            <Ionicons name="log-out-outline" size={20} color={COLORS.secondary} />
          </Pressable>
        </View>

        {/* Compensation label badge if confirmed under AT-late grace window */}
        {atLateStatus?.applicable && atLateStatus.status === 'confirmed' ? (
          <View style={styles.compensationBanner}>
            <Ionicons name="checkmark-circle-outline" size={18} color={COLORS.success} />
            <Text style={styles.compensationText}>
              Toleransi AT Terlambat ({atLateStatus.confirmedTimeLabel || 'Aman'})
            </Text>
          </View>
        ) : null}

        {/* Main Card: Status & Primary Scan QR Action */}
        {isSunday ? (
          <View style={styles.holidayCard}>
            <Ionicons name="cafe-outline" size={32} color={COLORS.warning} />
            <Text style={styles.holidayTitle}>Hari Minggu Libur</Text>
            <Text style={styles.holidayBody}>
              Ups, sepertinya kamu terlalu rajin sampai harus membuka absen di hari Minggu.
            </Text>
          </View>
        ) : (
          <View style={styles.primaryCard}>
            <View style={styles.statusHeader}>
              <Text style={styles.sectionLabel}>Status Absensi Hari Ini</Text>
              {loading && !snapshot ? (
                <ActivityIndicator size="small" color={COLORS.secondary} />
              ) : alreadyAttendedToday ? (
                <View
                  style={[
                    styles.statusBadge,
                    statusIsLate ? styles.statusBadgeWarn : styles.statusBadgeOk,
                  ]}
                >
                  <Text
                    style={[
                      styles.statusBadgeText,
                      statusIsLate ? styles.statusTextWarn : styles.statusTextOk,
                    ]}
                  >
                    {statusIsLate ? 'Terlambat' : 'Tepat Waktu'}
                  </Text>
                </View>
              ) : (
                <View style={styles.statusBadgeMuted}>
                  <Text style={styles.statusTextMuted}>Belum Absen</Text>
                </View>
              )}
            </View>

            <Text style={styles.checkInTime}>
              {alreadyAttendedToday ? today?.checkInTime || '—' : '—:—'}
            </Text>
            <Text style={styles.checkInHint}>
              {alreadyAttendedToday
                ? 'Absensi hari ini sudah tercatat. Kamu bisa absen lagi besok.'
                : 'Arahkan kamera ke QR Code dinamis di layar Kiosk.'}
            </Text>

            <Pressable
              style={[styles.scanBtn, alreadyAttendedToday && styles.btnDisabled]}
              disabled={alreadyAttendedToday}
              onPress={onOpenScanner}
            >
              <Ionicons name="qr-code-outline" size={20} color={COLORS.accentText} />
              <Text style={styles.scanBtnText}>
                {alreadyAttendedToday ? 'Sudah Absen Hari Ini' : 'Scan QR Absensi'}
              </Text>
            </Pressable>
          </View>
        )}

        {/* Single Clean Settings Card: Biometric Login Activation */}
        <View style={styles.card}>
          <View style={styles.settingRow}>
            <View style={styles.settingLeft}>
              <View style={styles.iconBox}>
                <Ionicons
                  name={
                    biometricCapability.hasFingerprint
                      ? 'finger-print-outline'
                      : 'scan-outline'
                  }
                  size={20}
                  color={COLORS.accent}
                />
              </View>
              <View style={styles.settingTexts}>
                <Text style={styles.settingTitle}>
                  Login dengan {biometricCapability.label}
                </Text>
                <Text style={styles.settingSubtitle}>
                  {canToggleBiometric
                    ? 'Masuk lebih cepat tanpa mengetik ulang password.'
                    : !biometricCapability.supported
                      ? 'Perangkat ini tidak mendukung sensor biometrik.'
                      : 'Daftarkan sidik jari atau wajah di Pengaturan HP terlebih dahulu.'}
                </Text>
              </View>
            </View>
            <Switch
              value={biometricEnabled}
              disabled={!canToggleBiometric || biometricBusy}
              onValueChange={onToggleBiometric}
              trackColor={{ false: COLORS.border, true: COLORS.accent }}
              thumbColor={biometricEnabled ? COLORS.accentText : '#FFFFFF'}
            />
          </View>
        </View>

        {/* Recent Attendance History */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Riwayat Terbaru</Text>
          {loading && !snapshot ? (
            <ActivityIndicator style={styles.historyLoading} color={COLORS.accent} />
          ) : (snapshot?.history || []).length === 0 ? (
            <Text style={styles.emptyText}>Belum ada riwayat absensi bulan ini.</Text>
          ) : (
            <View style={styles.historyList}>
              {(snapshot?.history || []).slice(0, 5).map((item, idx) => (
                <View
                  key={item.id}
                  style={[styles.historyRow, idx > 0 && styles.historyBorder]}
                >
                  <View style={styles.historyLeft}>
                    <Text style={styles.historyDate}>{item.dayDateLabel}</Text>
                    <Text style={styles.historyMeta}>Masuk {item.checkInTime}</Text>
                  </View>
                  <View
                    style={[
                      styles.statusBadge,
                      item.status === 'late' ? styles.statusBadgeWarn : styles.statusBadgeOk,
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusBadgeText,
                        item.status === 'late' ? styles.statusTextWarn : styles.statusTextOk,
                      ]}
                    >
                      {item.status === 'late' ? 'Terlambat' : 'Tepat Waktu'}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>

      {/* First-login Biometric Activation Prompt Modal */}
      <Modal
        visible={showBiometricOfferModal}
        transparent
        animationType="fade"
        onRequestClose={onDismissBiometricOffer}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalIcon}>
              <Ionicons
                name={
                  biometricCapability.hasFingerprint
                    ? 'finger-print-outline'
                    : 'scan-outline'
                }
                size={28}
                color={COLORS.accent}
              />
            </View>
            <Text style={styles.modalTitle}>
              Aktifkan {biometricCapability.label}?
            </Text>
            <Text style={styles.modalBody}>
              Gunakan {biometricCapability.label.toLowerCase()} agar login berikutnya langsung masuk tanpa mengetik password lagi.
            </Text>
            <View style={styles.modalActions}>
              <Pressable
                style={[styles.primaryBtn, biometricBusy && styles.btnDisabled]}
                disabled={biometricBusy}
                onPress={onAcceptBiometricOffer}
              >
                {biometricBusy ? (
                  <ActivityIndicator color={COLORS.accentText} size="small" />
                ) : (
                  <Text style={styles.primaryBtnText}>Aktifkan Sekarang</Text>
                )}
              </Pressable>
              <Pressable
                style={styles.outlineBtn}
                disabled={biometricBusy}
                onPress={onDismissBiometricOffer}
              >
                <Text style={styles.outlineBtnText}>Nanti Saja</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      {/* AT-Late Grace Window Confirmation Modal */}
      <Modal
        visible={Boolean(showAtLateModal && atLateStatus?.applicable)}
        transparent
        animationType="fade"
        onRequestClose={onCloseAtLateModal}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalIcon}>
              <Ionicons name="time-outline" size={28} color={COLORS.warning} />
            </View>
            <Text style={styles.modalTitle}>Konfirmasi Kehadiran</Text>
            <Text style={styles.modalBody}>
              Asisten Tetap (AT) tercatat terlambat hari ini. Konfirmasi sebelum pukul{' '}
              {atLateStatus?.expiresTimeLabel || '—'} (sisa {countdownLabel}) agar tidak terkena label terlambat.
            </Text>
            <View style={styles.modalActions}>
              {atLateStatus?.status === 'pending' && remainingSec > 0 ? (
                <Pressable
                  style={[styles.primaryBtn, atLateConfirmBusy && styles.btnDisabled]}
                  disabled={atLateConfirmBusy}
                  onPress={onConfirmAtLate}
                >
                  {atLateConfirmBusy ? (
                    <ActivityIndicator color={COLORS.accentText} size="small" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Konfirmasi Hadir</Text>
                  )}
                </Pressable>
              ) : null}
              <Pressable
                style={styles.outlineBtn}
                disabled={atLateConfirmBusy}
                onPress={onCloseAtLateModal}
              >
                <Text style={styles.outlineBtnText}>Tutup</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.surface,
  },
  content: {
    padding: 20,
    gap: 16,
    paddingBottom: 36,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerInfo: {
    flex: 1,
  },
  greeting: {
    fontSize: 20,
    fontWeight: '700',
    color: COLORS.accent,
  },
  subGreeting: {
    marginTop: 2,
    fontSize: 12,
    color: COLORS.subtleText,
  },
  logoutBtn: {
    height: 40,
    width: 40,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryCard: {
    backgroundColor: COLORS.bg,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 20,
    gap: 12,
  },
  statusHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.secondary,
  },
  checkInTime: {
    fontSize: 38,
    fontWeight: '700',
    color: COLORS.accent,
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.5,
  },
  checkInHint: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.subtleText,
    marginTop: -4,
  },
  scanBtn: {
    height: 50,
    marginTop: 4,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.accent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  scanBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.accentText,
  },
  btnDisabled: {
    opacity: 0.5,
  },
  holidayCard: {
    backgroundColor: COLORS.warningBg,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    padding: 24,
    alignItems: 'center',
    gap: 8,
  },
  holidayTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.warning,
  },
  holidayBody: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.warning,
    textAlign: 'center',
  },
  card: {
    backgroundColor: COLORS.bg,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
    gap: 12,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.accent,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  settingLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconBox: {
    height: 40,
    width: 40,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingTexts: {
    flex: 1,
    gap: 2,
  },
  settingTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.accent,
  },
  settingSubtitle: {
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.subtleText,
  },
  historyLoading: {
    paddingVertical: 16,
  },
  emptyText: {
    fontSize: 13,
    color: COLORS.subtleText,
    paddingVertical: 8,
  },
  historyList: {
    gap: 2,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    gap: 12,
  },
  historyBorder: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  historyLeft: {
    flex: 1,
  },
  historyDate: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.accent,
  },
  historyMeta: {
    fontSize: 12,
    color: COLORS.subtleText,
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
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
  statusBadgeMuted: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  statusTextOk: {
    color: COLORS.success,
  },
  statusTextWarn: {
    color: COLORS.warning,
  },
  statusTextMuted: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.subtleText,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(26, 29, 70, 0.45)',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    backgroundColor: COLORS.bg,
    borderRadius: RADIUS.lg,
    padding: 24,
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  modalIcon: {
    height: 56,
    width: 56,
    borderRadius: 28,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.accent,
    textAlign: 'center',
  },
  modalBody: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.secondary,
    textAlign: 'center',
  },
  modalActions: {
    width: '100%',
    gap: 10,
    marginTop: 8,
  },
  primaryBtn: {
    height: 46,
    backgroundColor: COLORS.accent,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.accentText,
  },
  outlineBtn: {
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
  compensationBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.successBg,
    borderWidth: 1,
    borderColor: COLORS.successBorder,
    borderRadius: RADIUS.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  compensationText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.success,
  },
});
