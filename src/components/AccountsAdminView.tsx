import React, { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Check,
  Loader2,
  MapPin,
  Palette,
  Plus,
  Save,
  Shield,
  Trash2,
  Upload,
  UserCheck,
  UserX,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { compressImageToDataUrl, hashPassword, newSalt } from '../lib/fleetUtils';
import type { AccentColor, AppSettings, LoginLog, ThemeMode, UserAccount, UserInvite, UserRole } from '../types/fleet';

interface AccountsAdminViewProps {
  currentUser: UserAccount;
  users: UserAccount[];
  invites: UserInvite[];
  loginLogs: LoginLog[];
  reportsCount: number;
  vehiclesCount: number;
  settings: AppSettings;
  onDeleteAllData: (includeNonAdminAccounts: boolean) => Promise<void>;
  onToast: (msg: string) => void;
}

export const AccountsAdminView: React.FC<AccountsAdminViewProps> = ({
  currentUser,
  users,
  invites,
  loginLogs,
  reportsCount,
  vehiclesCount,
  settings,
  onDeleteAllData,
  onToast,
}) => {
  // Invite / Add account state
  const [invEmail, setInvEmail] = useState('');
  const [invUsername, setInvUsername] = useState('');
  const [invNama, setInvNama] = useState('');
  const [invRole, setInvRole] = useState<UserRole>('qc');
  const [invPassword, setInvPassword] = useState('');
  const [addingInvite, setAddingInvite] = useState(false);

  // Branding & Theme state
  const [appName, setAppName] = useState(settings.appName);
  const [subtitle, setSubtitle] = useState(settings.subtitle);
  const [logoUrl, setLogoUrl] = useState(settings.logoUrl || '');
  const [themeMode, setThemeMode] = useState<ThemeMode>(settings.themeMode);
  const [accentColor, setAccentColor] = useState<AccentColor>(settings.accentColor);
  const [savingSettings, setSavingSettings] = useState(false);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmWipe, setConfirmWipe] = useState<'none' | 'data' | 'all'>('none');
  const [wiping, setWiping] = useState(false);

  useEffect(() => {
    setAppName(settings.appName);
    setSubtitle(settings.subtitle);
    setLogoUrl(settings.logoUrl || '');
    setThemeMode(settings.themeMode);
    setAccentColor(settings.accentColor);
  }, [settings]);

  const pendingUsers = users.filter((u) => u.status === 'pending');
  const activeUsers = users.filter((u) => u.status !== 'pending' && u.status !== 'deleted');
  const deletedUsers = users.filter((u) => u.status === 'deleted');

  const handleUpdateUser = async (
    uid: string,
    patch: Partial<Pick<UserAccount, 'role' | 'status'>>,
    msg: string
  ) => {
    setBusyId(uid);
    try {
      await updateDoc(doc(db, 'users', uid), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
      onToast(msg);
    } catch (err) {
      onToast(handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteUserAccount = async (u: UserAccount) => {
    if (u.uid === currentUser.uid) {
      onToast('Tidak dapat menghapus akun yang sedang aktif Anda gunakan.');
      return;
    }
    setBusyId(u.uid);
    try {
      // Mark as deleted so Firestore rules & login gate permanently block login
      await updateDoc(doc(db, 'users', u.uid), {
        status: 'deleted',
        updatedAt: serverTimestamp(),
      });
      onToast(`Akun ${u.email} telah dihapus dan tidak dapat login lagi.`);
    } catch (err) {
      onToast(handleFirestoreError(err, OperationType.UPDATE, `users/${u.uid}`));
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = invEmail.trim().toLowerCase();
    if (!cleanEmail.includes('@')) {
      onToast('Masukkan alamat email Google yang valid.');
      return;
    }
    setAddingInvite(true);
    try {
      const payload: Record<string, unknown> = {
        email: cleanEmail,
        username: (invUsername.trim() || cleanEmail.split('@')[0]).slice(0, 60),
        nama: (invNama.trim() || cleanEmail.split('@')[0]).slice(0, 100),
        role: invRole,
        createdBy: currentUser.uid,
        createdAt: serverTimestamp(),
      };
      if (invPassword.length >= 6) {
        const salt = newSalt();
        payload.passwordSalt = salt;
        payload.passwordHash = await hashPassword(invPassword, salt);
      }

      await setDoc(doc(db, 'invites', cleanEmail), payload);
      setInvEmail('');
      setInvUsername('');
      setInvNama('');
      setInvPassword('');
      onToast(`Undangan akses untuk ${cleanEmail} (${invRole.toUpperCase()}) ditambahkan.`);
    } catch (err) {
      onToast(handleFirestoreError(err, OperationType.WRITE, `invites/${cleanEmail}`));
    } finally {
      setAddingInvite(false);
    }
  };

  const handleDeleteInvite = async (inviteId: string) => {
    try {
      await deleteDoc(doc(db, 'invites', inviteId));
      onToast('Undangan akun dihapus.');
    } catch (err) {
      onToast(handleFirestoreError(err, OperationType.DELETE, `invites/${inviteId}`));
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const { dataUrl } = await compressImageToDataUrl(file, 200, 0.72);
      if (dataUrl.length > 90000) {
        onToast('Ukuran logo terlalu besar, pilih gambar lebih kecil.');
        return;
      }
      setLogoUrl(dataUrl);
      onToast('Logo siap diterapkan. Klik Simpan Tampilan.');
    } catch {
      onToast('Gagal memproses file logo.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appName.trim()) {
      onToast('Nama aplikasi wajib diisi.');
      return;
    }
    setSavingSettings(true);
    try {
      await setDoc(doc(db, 'settings', 'appearance'), {
        appName: appName.trim().slice(0, 100),
        subtitle: subtitle.trim().slice(0, 150),
        logoUrl: logoUrl || '',
        themeMode,
        accentColor,
        updatedBy: currentUser.uid,
        updatedAt: serverTimestamp(),
      });
      onToast('Logo dan tampilan website berhasil diperbarui ke semua perangkat.');
    } catch (err) {
      onToast(handleFirestoreError(err, OperationType.WRITE, 'settings/appearance'));
    } finally {
      setSavingSettings(false);
    }
  };

  const handleClearLoginLogs = async () => {
    if (loginLogs.length === 0) return;
    setBusyId('clear_logs');
    try {
      const batch = writeBatch(db);
      loginLogs.slice(0, 300).forEach((l) => batch.delete(doc(collection(db, 'loginLogs'), l.id)));
      await batch.commit();
      onToast('Riwayat lokasi login dibersihkan.');
    } catch (err) {
      onToast(handleFirestoreError(err, OperationType.DELETE, 'loginLogs'));
    } finally {
      setBusyId(null);
    }
  };

  const formatTimestamp = (ts: unknown): string => {
    if (!ts) return '-';
    if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
      const d = (ts as { toDate: () => Date }).toDate();
      return d.toLocaleString('id-ID', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
    return '-';
  };

  return (
    <div className="space-y-6">
      {/* Kustomisasi Logo & Tampilan Website */}
      <form
        onSubmit={handleSaveSettings}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Kustomisasi Logo & Tampilan Website
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Nama Aplikasi / Header
            </label>
            <input
              type="text"
              value={appName}
              onChange={(e) => setAppName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Subjudul
            </label>
            <input
              type="text"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Mode Tema
            </label>
            <select
              value={themeMode}
              onChange={(e) => setThemeMode(e.target.value as ThemeMode)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            >
              <option value="light">Terang (Clean Light)</option>
              <option value="dark">Gelap (Dark Slate)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Warna Aksen Utama
            </label>
            <select
              value={accentColor}
              onChange={(e) => setAccentColor(e.target.value as AccentColor)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            >
              <option value="blue">Soft Blue (Default)</option>
              <option value="indigo">Indigo</option>
              <option value="emerald">Emerald</option>
              <option value="slate">Slate Minimal</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
          <div className="flex items-center gap-3">
            {logoUrl && (
              <img
                src={logoUrl}
                alt="Logo Preview"
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
              />
            )}
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Upload Logo Baru
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleLogoUpload}
                className="hidden"
              />
            </label>
            {logoUrl && (
              <button
                type="button"
                onClick={() => setLogoUrl('')}
                className="text-xs text-red-600 hover:underline cursor-pointer"
              >
                Reset Logo Default
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={savingSettings}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
          >
            {savingSettings ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Simpan Logo & Tampilan
          </button>
        </div>
      </form>

      {/* Persetujuan Akun Baru */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <h2 className="text-base font-bold text-slate-900 dark:text-white mb-3">
          Menunggu Persetujuan ({pendingUsers.length})
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 px-3">Email</th>
                <th className="py-2 px-3">Nama</th>
                <th className="py-2 px-3">Waktu Daftar</th>
                <th className="py-2 px-3 text-right">Tindakan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {pendingUsers.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-slate-400">
                    Tidak ada pendaftaran baru yang menunggu persetujuan.
                  </td>
                </tr>
              ) : (
                pendingUsers.map((u) => (
                  <tr key={u.uid}>
                    <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-white">{u.email}</td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{u.nama}</td>
                    <td className="py-2.5 px-3 tabular-nums text-slate-500">{formatTimestamp(u.createdAt)}</td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busyId === u.uid}
                          onClick={() => handleUpdateUser(u.uid, { status: 'approved', role: 'viewer' }, 'Disetujui sebagai Viewer')}
                          className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-medium hover:bg-slate-200 cursor-pointer"
                        >
                          Setujui Viewer
                        </button>
                        <button
                          type="button"
                          disabled={busyId === u.uid}
                          onClick={() => handleUpdateUser(u.uid, { status: 'approved', role: 'qc' }, 'Disetujui sebagai QC')}
                          className="px-2.5 py-1 rounded-md bg-blue-600 text-white font-medium hover:bg-blue-700 cursor-pointer"
                        >
                          Setujui QC
                        </button>
                        <button
                          type="button"
                          disabled={busyId === u.uid}
                          onClick={() => handleUpdateUser(u.uid, { status: 'rejected' }, 'Akun ditolak')}
                          className="px-2.5 py-1 rounded-md border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          Tolak
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Daftar Akun Terdaftar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Daftar Akun ({activeUsers.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Admin: akses penuh · QC: Dashboard, Input, Kendaraan, History · Viewer: hanya Dashboard.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 px-3">Nama & Username</th>
                <th className="py-2 px-3">Email</th>
                <th className="py-2 px-3">Role</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {activeUsers.map((u) => {
                const isSelf = u.uid === currentUser.uid;
                return (
                  <tr key={u.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2.5">
                        {u.photoUrl ? (
                          <img
                            src={u.photoUrl}
                            alt={u.nama}
                            referrerPolicy="no-referrer"
                            className="w-7 h-7 rounded-full object-cover border border-slate-200"
                          />
                        ) : (
                          <div className="w-7 h-7 rounded-full bg-blue-50 dark:bg-slate-800 text-blue-600 flex items-center justify-center font-bold text-[11px]">
                            {(u.nama || u.email)[0]?.toUpperCase()}
                          </div>
                        )}
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {u.nama} {isSelf ? '(Anda)' : ''}
                          </p>
                          <p className="text-[11px] text-slate-400">@{u.username}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{u.email}</td>
                    <td className="py-2.5 px-3">
                      {isSelf ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-blue-600">
                          <Shield className="w-3.5 h-3.5" /> {u.role.toUpperCase()}
                        </span>
                      ) : (
                        <select
                          value={u.role}
                          disabled={busyId === u.uid}
                          onChange={(e) =>
                            handleUpdateUser(u.uid, { role: e.target.value as UserRole }, `Role ${u.nama} diubah`)
                          }
                          className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
                        >
                          <option value="viewer">Viewer (Hanya Dashboard)</option>
                          <option value="qc">QC (Operasional)</option>
                          <option value="admin">Admin (Penuh)</option>
                        </select>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`font-semibold ${
                          u.status === 'approved' ? 'text-emerald-600' : 'text-red-600'
                        }`}
                      >
                        {u.status === 'approved' ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      {!isSelf && (
                        <div className="inline-flex items-center gap-1.5">
                          {u.status === 'approved' ? (
                            <button
                              type="button"
                              disabled={busyId === u.uid}
                              onClick={() => handleUpdateUser(u.uid, { status: 'rejected' }, 'Akun dinonaktifkan')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 cursor-pointer"
                            >
                              <UserX className="w-3 h-3" /> Nonaktifkan
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyId === u.uid}
                              onClick={() => handleUpdateUser(u.uid, { status: 'approved' }, 'Akun diaktifkan kembali')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-emerald-200 text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                            >
                              <UserCheck className="w-3 h-3" /> Aktifkan
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === u.uid}
                            onClick={() => handleDeleteUserAccount(u)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" /> Hapus Akun
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {deletedUsers.length > 0 && (
          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500">
            <span className="font-semibold">Akun Dihapus & Diblokir Login ({deletedUsers.length}):</span>{' '}
            {deletedUsers.map((d) => d.email).join(', ')}
          </div>
        )}
      </div>

      {/* Tambah / Undang Akun Baru */}
      <form
        onSubmit={handleCreateInvite}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
      >
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Tambah / Pra-Setujui Akun Baru
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Saat pengguna masuk dengan Google menggunakan email di bawah, akun otomatis aktif sesuai role yang ditetapkan.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Email Google
            </label>
            <input
              type="email"
              required
              value={invEmail}
              onChange={(e) => setInvEmail(e.target.value)}
              placeholder="operator@gmail.com"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Nama Lengkap
            </label>
            <input
              type="text"
              value={invNama}
              onChange={(e) => setInvNama(e.target.value)}
              placeholder="Nama Operator"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Username
            </label>
            <input
              type="text"
              value={invUsername}
              onChange={(e) => setInvUsername(e.target.value)}
              placeholder="qc_pool1"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Role</label>
            <select
              value={invRole}
              onChange={(e) => setInvRole(e.target.value as UserRole)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            >
              <option value="qc">QC</option>
              <option value="viewer">Viewer</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={addingInvite}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
          >
            {addingInvite ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
            Tambah Akun
          </button>
        </div>

        {invites.length > 0 && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Undangan Menunggu Login Pertama ({invites.length}):
            </p>
            <div className="flex flex-wrap gap-2">
              {invites.map((inv) => (
                <div
                  key={inv.id}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                >
                  <Check className="w-3 h-3 text-emerald-600" />
                  <span className="font-medium">{inv.email}</span>
                  <span className="text-slate-400">· {inv.role.toUpperCase()}</span>
                  <button
                    type="button"
                    onClick={() => handleDeleteInvite(inv.id)}
                    className="text-red-500 hover:text-red-700 ml-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </form>

      {/* Riwayat Lokasi Login (Khusus Admin) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Log Lokasi & Perangkat Login ({loginLogs.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pemantauan lokasi geografis, IP, dan perangkat saat akun masuk ke sistem.
              </p>
            </div>
          </div>

          {loginLogs.length > 0 && (
            <button
              type="button"
              disabled={busyId === 'clear_logs'}
              onClick={handleClearLoginLogs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 cursor-pointer"
            >
              {busyId === 'clear_logs' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              Bersihkan Log
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 px-3">Waktu</th>
                <th className="py-2 px-3">Pengguna</th>
                <th className="py-2 px-3">Role</th>
                <th className="py-2 px-3">Lokasi Login</th>
                <th className="py-2 px-3">Koordinat</th>
                <th className="py-2 px-3">IP & Perangkat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loginLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-400">
                    Belum ada catatan lokasi login.
                  </td>
                </tr>
              ) : (
                loginLogs.slice(0, 50).map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2 px-3 tabular-nums whitespace-nowrap text-slate-500">
                      {formatTimestamp(log.createdAt)}
                    </td>
                    <td className="py-2 px-3">
                      <span className="font-semibold text-slate-900 dark:text-white">{log.nama}</span>
                      <span className="block text-[11px] text-slate-400">{log.email}</span>
                    </td>
                    <td className="py-2 px-3 font-medium text-slate-600 dark:text-slate-300 uppercase">
                      {log.role}
                    </td>
                    <td className="py-2 px-3 font-medium text-slate-800 dark:text-slate-200">
                      {log.location}
                    </td>
                    <td className="py-2 px-3 tabular-nums text-slate-500">
                      {log.latitude != null && log.longitude != null
                        ? `${log.latitude.toFixed(4)}, ${log.longitude.toFixed(4)}`
                        : '-'}
                    </td>
                    <td className="py-2 px-3 text-slate-500 max-w-xs truncate">
                      {log.ip || '-'} · {log.device}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Hapus Semua Data (Khusus Admin) */}
      <div className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/70 rounded-xl p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Hapus Semua Data (Kontrol Admin)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Total data saat ini: {reportsCount} Laporan Harian · {vehiclesCount} Kendaraan · {loginLogs.length} Log Login · {invites.length} Undangan · {activeUsers.length} Akun Aktif.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          {confirmWipe === 'data' ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={wiping}
                onClick={async () => {
                  setWiping(true);
                  try {
                    await onDeleteAllData(false);
                    setConfirmWipe('none');
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Gagal menghapus semua data.');
                  } finally {
                    setWiping(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
              >
                {wiping ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                Ya, Hapus Semua Laporan, Kendaraan & Log
              </button>
              <button
                type="button"
                onClick={() => setConfirmWipe('none')}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Batal
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={wiping}
              onClick={() => setConfirmWipe('data')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Hapus Semua Data Operasional
            </button>
          )}

          {confirmWipe === 'all' ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={wiping}
                onClick={async () => {
                  setWiping(true);
                  try {
                    await onDeleteAllData(true);
                    setConfirmWipe('none');
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Gagal menghapus data dan akun.');
                  } finally {
                    setWiping(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold cursor-pointer"
              >
                {wiping ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                Konfirmasi: Hapus Data + Akun Non-Admin
              </button>
              <button
                type="button"
                onClick={() => setConfirmWipe('none')}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Batal
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={wiping}
              onClick={() => setConfirmWipe('all')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Hapus Semua Data & Reset Akun Non-Admin
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
