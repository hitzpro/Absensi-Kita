import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { BiometricCapability } from '../services/biometrics';
import type { StoredBiometricProfile } from '../services/storage';
import { COLORS, RADIUS } from '../theme';

interface LoginScreenProps {
  initialUsername: string;
  biometricCapability: BiometricCapability;
  biometricProfile: StoredBiometricProfile;
  submitting: boolean;
  biometricLoading: boolean;
  errorMessage: string | null;
  onManualLogin: (username: string, password: string) => Promise<void>;
  onBiometricLogin: () => Promise<void>;
  onSubmitResetRequest: (name: string, phone: string) => Promise<void>;
}

export function LoginScreen({
  initialUsername,
  biometricCapability,
  biometricProfile,
  submitting,
  biometricLoading,
  errorMessage,
  onManualLogin,
  onBiometricLogin,
  onSubmitResetRequest,
}: LoginScreenProps) {
  const [username, setUsername] = useState(initialUsername || biometricProfile.username || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [showResetForm, setShowResetForm] = useState(false);
  const [resetName, setResetName] = useState('');
  const [resetPhone, setResetPhone] = useState('');
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSubmitted, setResetSubmitted] = useState(false);

  const canUseBiometricLogin =
    biometricCapability.supported && biometricCapability.enrolled && biometricProfile.enabled;

  const handleLoginPress = () => {
    void onManualLogin(username.trim(), password);
  };

  const handleResetPress = async () => {
    setResetError(null);
    const cleanName = resetName.trim();
    const cleanPhone = resetPhone.trim();
    const digits = cleanPhone.replace(/\D+/g, '');

    if (cleanName.length < 2) {
      setResetError('Nama minimal 2 karakter.');
      return;
    }
    if (digits.length < 8 || digits.length > 15) {
      setResetError('Masukkan nomor telepon yang valid (8–15 digit angka).');
      return;
    }

    setResetSubmitting(true);
    try {
      await onSubmitResetRequest(cleanName, cleanPhone);
      setResetSubmitted(true);
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Gagal mengirim permintaan reset password.');
    } finally {
      setResetSubmitting(false);
    }
  };

  const closeResetForm = () => {
    setShowResetForm(false);
    setResetSubmitted(false);
    setResetError(null);
    setResetName('');
    setResetPhone('');
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.card}>
            <Text style={styles.title}>
              {showResetForm ? 'Reset Password' : 'Login Asisten'}
            </Text>
            <Text style={styles.subtitle}>
              {showResetForm
                ? 'Masukkan nama lengkap dan nomor telepon aktif untuk mengajukan reset password ke Admin.'
                : 'Masuk menggunakan username dan password yang terdaftar.'}
            </Text>

            {showResetForm ? (
              resetSubmitted ? (
                <View style={styles.form}>
                  <View style={styles.successBox}>
                    <Text style={styles.successTitle}>Permintaan berhasil dikirim</Text>
                    <Text style={styles.successBody}>
                      Permintaan atas nama {resetName.trim()} sudah masuk ke notifikasi Admin. Tunggu Admin mengirimkan password baru ke nomor {resetPhone.trim()}.
                    </Text>
                  </View>
                  <Pressable style={styles.primaryBtn} onPress={closeResetForm}>
                    <Text style={styles.primaryBtnText}>Kembali ke Login</Text>
                  </Pressable>
                </View>
              ) : (
                <View style={styles.form}>
                  <View style={styles.fieldGroup}>
                    <Text style={styles.label}>Nama</Text>
                    <TextInput
                      style={styles.input}
                      value={resetName}
                      onChangeText={setResetName}
                      placeholder="Masukkan nama lengkap"
                      placeholderTextColor={COLORS.subtleText}
                      autoCapitalize="words"
                      editable={!resetSubmitting}
                    />
                  </View>

                  <View style={styles.fieldGroup}>
                    <Text style={styles.label}>Nomor Telepon</Text>
                    <TextInput
                      style={styles.input}
                      value={resetPhone}
                      onChangeText={setResetPhone}
                      placeholder="Contoh: 081234567890"
                      placeholderTextColor={COLORS.subtleText}
                      keyboardType="phone-pad"
                      editable={!resetSubmitting}
                    />
                  </View>

                  {resetError ? <Text style={styles.errorText}>{resetError}</Text> : null}

                  <Pressable
                    style={[styles.primaryBtn, resetSubmitting && styles.btnDisabled]}
                    disabled={resetSubmitting}
                    onPress={() => void handleResetPress()}
                  >
                    {resetSubmitting ? (
                      <ActivityIndicator color={COLORS.accentText} size="small" />
                    ) : (
                      <Text style={styles.primaryBtnText}>Kirim Permintaan</Text>
                    )}
                  </Pressable>

                  <Pressable
                    style={styles.outlineBtn}
                    disabled={resetSubmitting}
                    onPress={closeResetForm}
                  >
                    <Text style={styles.outlineBtnText}>Kembali ke Login</Text>
                  </Pressable>
                </View>
              )
            ) : (
              <View style={styles.form}>
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Username</Text>
                  <TextInput
                    style={styles.input}
                    value={username}
                    onChangeText={setUsername}
                    placeholder="Masukkan username"
                    placeholderTextColor={COLORS.subtleText}
                    autoCapitalize="none"
                    autoCorrect={false}
                    editable={!submitting && !biometricLoading}
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Password</Text>
                  <View style={styles.passwordWrap}>
                    <TextInput
                      style={[styles.input, styles.passwordInput]}
                      value={password}
                      onChangeText={setPassword}
                      placeholder="Masukkan password"
                      placeholderTextColor={COLORS.subtleText}
                      secureTextEntry={!showPassword}
                      autoCapitalize="none"
                      autoCorrect={false}
                      editable={!submitting && !biometricLoading}
                    />
                    <Pressable
                      style={styles.eyeBtn}
                      onPress={() => setShowPassword((v) => !v)}
                      accessibilityLabel={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                    >
                      <Ionicons
                        name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                        size={20}
                        color={COLORS.subtleText}
                      />
                    </Pressable>
                  </View>
                </View>

                <View style={styles.rowRight}>
                  <Pressable onPress={() => setShowResetForm(true)}>
                    <Text style={styles.linkText}>Reset Password</Text>
                  </Pressable>
                </View>

                {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

                <Pressable
                  style={[styles.primaryBtn, (submitting || biometricLoading) && styles.btnDisabled]}
                  disabled={submitting || biometricLoading}
                  onPress={handleLoginPress}
                >
                  {submitting ? (
                    <ActivityIndicator color={COLORS.accentText} size="small" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Masuk</Text>
                  )}
                </Pressable>

                {canUseBiometricLogin ? (
                  <View style={styles.bioSection}>
                    <View style={styles.dividerRow}>
                      <View style={styles.dividerLine} />
                      <Text style={styles.dividerLabel}>atau</Text>
                      <View style={styles.dividerLine} />
                    </View>
                    <Pressable
                      style={[styles.bioBtn, (biometricLoading || submitting) && styles.btnDisabled]}
                      disabled={biometricLoading || submitting}
                      onPress={() => void onBiometricLogin()}
                    >
                      {biometricLoading ? (
                        <ActivityIndicator color={COLORS.accent} size="small" />
                      ) : (
                        <>
                          <Ionicons
                            name={
                              biometricCapability.hasFingerprint
                                ? 'finger-print-outline'
                                : 'scan-outline'
                            }
                            size={20}
                            color={COLORS.accent}
                          />
                          <Text style={styles.bioBtnText}>
                            Masuk dengan {biometricCapability.label}
                          </Text>
                        </>
                      )}
                    </Pressable>
                    {biometricProfile.displayName ? (
                      <Text style={styles.bioHint}>
                        Akun tersimpan: {biometricProfile.displayName}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </View>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.surface,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 32,
  },
  card: {
    backgroundColor: COLORS.bg,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 24,
    shadowColor: COLORS.accent,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.06,
    shadowRadius: 24,
    elevation: 2,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.accent,
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  subtitle: {
    marginTop: 6,
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.secondary,
    textAlign: 'center',
  },
  form: {
    marginTop: 24,
    gap: 14,
  },
  fieldGroup: {
    gap: 6,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.secondary,
  },
  input: {
    height: 46,
    backgroundColor: COLORS.bg,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: 14,
    fontSize: 14,
    color: COLORS.accent,
  },
  passwordWrap: {
    position: 'relative',
    justifyContent: 'center',
  },
  passwordInput: {
    paddingRight: 46,
  },
  eyeBtn: {
    position: 'absolute',
    right: 4,
    height: 42,
    width: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowRight: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: -4,
  },
  linkText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.accent,
  },
  errorText: {
    fontSize: 12,
    color: COLORS.danger,
    backgroundColor: COLORS.dangerBg,
    borderColor: COLORS.dangerBorder,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 12,
    paddingVertical: 9,
    lineHeight: 17,
  },
  primaryBtn: {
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
  btnDisabled: {
    opacity: 0.65,
  },
  bioSection: {
    marginTop: 4,
    gap: 12,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: COLORS.border,
  },
  dividerLabel: {
    fontSize: 12,
    color: COLORS.subtleText,
  },
  bioBtn: {
    height: 48,
    borderRadius: RADIUS.md,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  bioBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.accent,
  },
  bioHint: {
    fontSize: 11,
    color: COLORS.subtleText,
    textAlign: 'center',
  },
  successBox: {
    backgroundColor: COLORS.successBg,
    borderWidth: 1,
    borderColor: COLORS.successBorder,
    borderRadius: RADIUS.md,
    padding: 14,
    gap: 4,
  },
  successTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.success,
  },
  successBody: {
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.success,
  },
});
