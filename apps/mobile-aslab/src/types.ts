export interface AssistantUser {
  memberId: number;
  username: string;
  name: string;
  code: string;
  boundDeviceId?: string;
  boundDeviceLabel?: string;
}

export interface PortalSnapshot {
  profile: {
    memberId: number;
    name: string;
    code: string;
    username: string;
    classOrDept: string;
    boundDeviceLabel: string;
  };
  today: {
    isoDate: string;
    dayDateLabel: string;
    state: 'not_checked_in' | 'checked_in' | 'completed';
    checkInTime: string;
    checkOutTime: string;
    attendanceStatus: 'on_time' | 'late' | null;
  };
  monthlySummary: {
    presentDays: number;
    onTimeDays: number;
    lateDays: number;
  };
  history: Array<{
    id: number;
    date: string;
    dayDateLabel: string;
    checkInTime: string;
    checkOutTime: string;
    status: 'on_time' | 'late';
    source: string;
  }>;
}

export interface QrAttendResult {
  action: 'check_in' | 'check_out';
  attendanceId: number;
  member: {
    id: number;
    name: string;
    code: string;
  };
  timeLabel: string;
  dateLabel: string;
  status: 'on_time' | 'late';
  source: string;
}

export interface AtLateUserStatus {
  applicable: boolean;
  date: string;
  status: 'none' | 'pending' | 'confirmed' | 'expired' | 'revoked';
  triggeredAt: string | null;
  triggeredTimeLabel: string | null;
  expiresAt: string | null;
  expiresTimeLabel: string | null;
  remainingSeconds: number;
  graceMinutes: number;
  shiftNumbers: number[];
  confirmedTimeLabel: string | null;
  atHolderName: string;
  label: string | null;
}
