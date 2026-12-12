export type UserProfileType = 'employee' | 'student' | 'university';

export interface PortalFeatureMeta {
  key: string;
  label: string;
  group: 'common' | 'student' | 'university' | 'employee';
  core?: boolean;
}

export const PORTAL_PROFILE_LABELS: Record<UserProfileType, string> = {
  employee: 'Karyawan',
  student: 'Siswa',
  university: 'Mahasiswa',
};

export const PORTAL_FEATURES: PortalFeatureMeta[] = [
  // Umum (semua profil)
  { key: 'home', label: 'Beranda & Status Hari Ini', group: 'common', core: true },
  { key: 'history', label: 'Riwayat Absensi', group: 'common', core: true },
  { key: 'recap', label: 'Rekap Pribadi', group: 'common', core: true },
  { key: 'leave', label: 'Pengajuan Izin', group: 'common', core: true },
  { key: 'profile', label: 'Profil & Keamanan', group: 'common', core: true },
  { key: 'notifications', label: 'Notifikasi', group: 'common' },
  { key: 'announcements', label: 'Pengumuman Admin', group: 'common' },

  // Profil Siswa
  { key: 'student_sick_letter', label: 'Surat Izin / Sakit (Foto)', group: 'student', core: true },
  { key: 'student_class', label: 'Kelas Saya & Wali Kelas', group: 'student', core: true },
  { key: 'student_semester_recap', label: 'Rekap per Semester', group: 'student', core: true },
  { key: 'student_lateness_points', label: 'Catatan Keterlambatan & Poin', group: 'student' },
  { key: 'student_homeroom_notes', label: 'Catatan Wali Kelas', group: 'student' },
  { key: 'student_digital_card', label: 'Kartu Pelajar Digital (QR / ID)', group: 'student' },
  { key: 'student_parent_access', label: 'Akses Orang Tua / Wali', group: 'student' },

  // Profil Mahasiswa
  { key: 'uni_schedule', label: 'Jadwal Kuliah', group: 'university', core: true },
  { key: 'uni_course_attendance', label: 'Kehadiran per Mata Kuliah', group: 'university', core: true },
  { key: 'uni_attendance_pct', label: 'Persentase & Peringatan 75%', group: 'university', core: true },
  { key: 'uni_session_leave', label: 'Izin per Pertemuan', group: 'university', core: true },
  { key: 'uni_exam_eligibility', label: 'Status Syarat Ujian (UTS/UAS)', group: 'university' },
  { key: 'uni_session_correction', label: 'Pengajuan Koreksi per Sesi', group: 'university' },
  { key: 'uni_makeup_attendance', label: 'Kehadiran Susulan', group: 'university' },
  { key: 'uni_enrolled_classes', label: 'Daftar Kelas & Dosen Semester Ini', group: 'university' },

  // Profil Karyawan
  { key: 'emp_daily_hours', label: 'Jam Kerja Harian', group: 'employee', core: true },
  { key: 'emp_monthly_recap', label: 'Rekap Bulanan & Jam Kerja', group: 'employee', core: true },
  { key: 'emp_leave_quota', label: 'Cuti, Izin & Sisa Jatah Cuti', group: 'employee', core: true },
  { key: 'emp_correction', label: 'Koreksi Absensi', group: 'employee', core: true },
  { key: 'emp_overtime', label: 'Lembur', group: 'employee' },
  { key: 'emp_export_personal', label: 'Ekspor Rekap Pribadi (CSV / Cetak)', group: 'employee' },
];

export interface UserPortalConfig {
  profileType: UserProfileType;
  features: Record<string, boolean>;
}

export function buildDefaultFeaturesMap(onlyCore = false): Record<string, boolean> {
  const map: Record<string, boolean> = {};
  for (const feat of PORTAL_FEATURES) {
    map[feat.key] = onlyCore ? Boolean(feat.core) : true;
  }
  return map;
}

export const DEFAULT_USER_PORTAL_CONFIG: UserPortalConfig = {
  profileType: 'employee',
  features: buildDefaultFeaturesMap(false),
};

export function mergeUserPortalConfig(partial?: Partial<UserPortalConfig> | null): UserPortalConfig {
  if (!partial) return DEFAULT_USER_PORTAL_CONFIG;
  const profileType: UserProfileType =
    partial.profileType === 'student' ||
    partial.profileType === 'university' ||
    partial.profileType === 'employee'
      ? partial.profileType
      : 'employee';

  return {
    profileType,
    features: {
      ...buildDefaultFeaturesMap(false),
      ...(partial.features || {}),
    },
  };
}
