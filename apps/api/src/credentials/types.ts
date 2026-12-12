export interface IdentifiedMember {
  id: number;
  name: string;
  code: string;
  isActive: boolean;
}

export interface CredentialAdapter {
  readonly type: 'pin' | 'rfid';
  identify(rawInput: string): Promise<IdentifiedMember | null>;
  enroll(memberId: number, secret: string): Promise<void>;
  revoke(memberId: number): Promise<void>;
}
