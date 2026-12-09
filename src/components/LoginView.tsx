import React, { useState } from 'react';
import { Loader2, LogOut, ShieldAlert, Truck, Clock } from 'lucide-react';
import type { AppSettings, UserAccount } from '../types/fleet';

interface LoginViewProps {
  settings: AppSettings;
  authLoading: boolean;
  blockedAccount: UserAccount | null;
  errorMsg: string | null;
  onGoogleLogin: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const LoginView: React.FC<LoginViewProps> = ({
  settings,
  authLoading,
  blockedAccount,
  errorMsg,
  onGoogleLogin,
  onSignOut,
}) => {
  const [signingIn, setSigningIn] = useState(false);

  const handleLogin = async () => {
    setSigningIn(true);
    try {
      await onGoogleLogin();
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 shadow-sm">
        <div className="flex items-center gap-3.5 mb-6">
          {settings.logoUrl ? (
            <img
              src={settings.logoUrl}
              alt={settings.appName}
              referrerPolicy="no-referrer"
              className="w-11 h-11 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
          ) : (
            <div className="w-11 h-11 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <Truck className="w-5 h-5" />
            </div>
          )}
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-slate-900 dark:text-white truncate">
              {settings.appName}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {settings.subtitle}
            </p>
          </div>
        </div>

        {errorMsg && (
          <div className="mb-5 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        {blockedAccount ? (
          <div className="space-y-4">
            {blockedAccount.status === 'pending' ? (
              <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300">
                <div className="flex items-center gap-2 font-semibold text-sm mb-1.5">
                  <Clock className="w-4 h-4 shrink-0" />
                  Menunggu Persetujuan Admin
                </div>
                <p className="text-xs leading-relaxed">
                  Akun <span className="font-semibold">{blockedAccount.email}</span> telah terdaftar dan sedang menunggu persetujuan serta penetapan role (Viewer / QC / Admin) oleh administrator.
                </p>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-red-800 dark:text-red-300">
                <div className="flex items-center gap-2 font-semibold text-sm mb-1.5">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  {blockedAccount.status === 'deleted' ? 'Akun Telah Dihapus' : 'Akses Akun Ditolak'}
                </div>
                <p className="text-xs leading-relaxed">
                  {blockedAccount.status === 'deleted'
                    ? `Akun ${blockedAccount.email} telah dihapus oleh Admin dan tidak dapat digunakan untuk masuk lagi.`
                    : `Akun ${blockedAccount.email} dinonaktifkan atau ditolak oleh Admin.`}
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={onSignOut}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              Gunakan Akun Google Lain
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Masuk untuk mengakses dashboard operasional kendaraan, input laporan, database armada, dan sinkronisasi data real-time antar perangkat.
            </p>

            <button
              type="button"
              disabled={authLoading || signingIn}
              onClick={handleLogin}
              className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {authLoading || signingIn ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Menghubungkan...
                </>
              ) : (
                <>
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="currentColor"
                      d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                    />
                  </svg>
                  Masuk dengan Google
                </>
              )}
            </button>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1">
              <p>Hak akses dikelola otomatis berdasarkan role:</p>
              <p className="text-slate-600 dark:text-slate-300">
                Admin · QC · Viewer (hanya lihat Dashboard)
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
