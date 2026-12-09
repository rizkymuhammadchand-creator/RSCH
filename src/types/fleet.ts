export type UserRole = 'admin' | 'qc' | 'viewer';
export type UserStatus = 'pending' | 'approved' | 'rejected' | 'deleted';
export type ShiftType = 'Pagi' | 'Siang' | 'Malam';
export type UnitStatus = 'Bengkel' | 'Asuransi' | 'Selesai';
export type AccentColor = 'blue' | 'indigo' | 'emerald' | 'slate';
export type ThemeMode = 'light' | 'dark';

export interface UserAccount {
  uid: string;
  email: string;
  username: string;
  nama: string;
  role: UserRole;
  status: UserStatus;
  photoUrl?: string;
  passwordHash?: string;
  passwordSalt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserInvite {
  id: string;
  email: string;
  username: string;
  nama: string;
  role: UserRole;
  passwordHash?: string;
  passwordSalt?: string;
  createdBy: string;
  createdAt?: unknown;
}

export interface Vehicle {
  id: string;
  plat: string;
  jenis: string;
  lokasi: string;
  createdBy: string;
  updatedAt?: unknown;
}

export interface StopItem {
  id: string;
  plat: string;
  jenis: string;
  kerusakan: string;
  stopTgl: string;
  stopJam: string;
  selTgl: string;
  selJam: string;
  status: UnitStatus;
  sub: string;
  lokasi: string;
  ket: string;
}

export interface DailyReport {
  id: string;
  tanggal: string;
  waktu: string;
  lokasi: string;
  shift: ShiftType;
  bju: number;
  gs: number;
  items: StopItem[];
  createdBy: string;
  createdByName?: string;
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LoginLog {
  id: string;
  uid: string;
  email: string;
  nama: string;
  role: string;
  location: string;
  latitude?: number | null;
  longitude?: number | null;
  ip?: string;
  device: string;
  createdAt?: unknown;
}

export interface AppSettings {
  appName: string;
  subtitle: string;
  logoUrl?: string;
  themeMode: ThemeMode;
  accentColor: AccentColor;
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface ReportCalc {
  bengkel: number;
  asuransi: number;
  selesai: number;
  operasional: number;
  bju: number;
  gs: number;
}
