import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Car,
  ClipboardPlus,
  History,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './lib/firebase';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  fmtD,
  getNow,
  makeDocId,
  makeReportDocId,
  sanitizeReportForFirestore,
} from './lib/fleetUtils';
import type {
  AppSettings,
  DailyReport,
  LoginLog,
  ShiftType,
  UserAccount,
  UserInvite,
  UserRole,
  Vehicle,
} from './types/fleet';
import { LoginView } from './components/LoginView';
import { DashboardView } from './components/DashboardView';
import { InputReportView } from './components/InputReportView';
import { VehiclesView } from './components/VehiclesView';
import { HistoryView } from './components/HistoryView';
import { AccountsAdminView } from './components/AccountsAdminView';
import { ProfileModal } from './components/ProfileModal';

type TabKey = 'dash' | 'input' | 'veh' | 'hist' | 'acc';

const DEFAULT_SETTINGS: AppSettings = {
  appName: 'FleetReady Ops',
  subtitle: 'Laporan Kendaraan Siap Guna Operasional',
  logoUrl: '',
  themeMode: 'light',
  accentColor: 'blue',
};

function createBlankDraft(): DailyReport {
  const now = getNow();
  return {
    id: `draft_${Date.now()}`,
    tanggal: now.tanggal,
    waktu: now.waktu,
    lokasi: 'Pool Pusat',
    shift: 'Malam',
    bju: 0,
    gs: 0,
    items: [],
    createdBy: '',
    updatedBy: '',
  };
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [reports, setReports] = useState<DailyReport[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [invites, setInvites] = useState<UserInvite[]>([]);
  const [loginLogs, setLoginLogs] = useState<LoginLog[]>([]);

  const [activeTab, setActiveTab] = useState<TabKey>('dash');
  const [dashboardDate, setDashboardDate] = useState<string>(() => getNow().tanggal);
  const [draft, setDraft] = useState<DailyReport>(() => {
    try {
      const saved = localStorage.getItem('fleetready_draft_v2');
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<DailyReport>;
        if (parsed && typeof parsed.tanggal === 'string' && Array.isArray(parsed.items)) {
          return { ...createBlankDraft(), ...parsed };
        }
      }
    } catch {
      // Ignore invalid localStorage
    }
    return createBlankDraft();
  });

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const loggedSessionUid = useRef<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const syncDebounceTimer = useRef<number | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(null), 3400);
  };

  // Persist draft locally for uninterrupted editing
  useEffect(() => {
    try {
      localStorage.setItem('fleetready_draft_v2', JSON.stringify(draft));
    } catch {
      // Ignore storage quota errors
    }
  }, [draft]);

  // Global safeguard against unhandled promise rejections
  useEffect(() => {
    const onUnhandled = (event: PromiseRejectionEvent) => {
      event.preventDefault();
      const reason = event.reason;
      const msg = reason instanceof Error ? reason.message : String(reason || 'Terjadi kendala proses.');
      const stack = reason instanceof Error ? reason.stack || '' : '';
      if (
        msg.includes('WebSocket closed without opened') ||
        stack.includes('@vite/client') ||
        msg.toLowerCase().includes('websocket')
      ) {
        return;
      }
      console.error('Handled async rejection:', reason);
      showToast(msg.slice(0, 140));
    };
    window.addEventListener('unhandledrejection', onUnhandled);
    return () => window.removeEventListener('unhandledrejection', onUnhandled);
  }, []);

  // Apply light/dark theme mode to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.themeMode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.themeMode]);

  // Real-time subscription to global appearance settings
  useEffect(() => {
    const ref = doc(db, 'settings', 'appearance');
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<AppSettings>;
          setSettings({
            appName: data.appName || DEFAULT_SETTINGS.appName,
            subtitle: data.subtitle ?? DEFAULT_SETTINGS.subtitle,
            logoUrl: data.logoUrl || '',
            themeMode: data.themeMode === 'dark' ? 'dark' : 'light',
            accentColor: data.accentColor || 'blue',
          });
        }
      },
      () => {
        // Fallback silently to default settings if not yet created
      }
    );
    return () => unsub();
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFbUser(u);
      setAuthReady(true);
      if (!u) {
        setCurrentUser(null);
        loggedSessionUid.current = null;
      }
    });
    return () => unsub();
  }, []);

  // Real-time user profile provisioning & monitoring (blocks deleted/rejected accounts immediately)
  useEffect(() => {
    if (!authReady || !fbUser) return;
    let unsubUser: (() => void) | null = null;
    let cancelled = false;

    const setupUserProfile = async () => {
      setProfileLoading(true);
      setAuthError(null);
      const userRef = doc(db, 'users', fbUser.uid);

      try {
        const snap = await getDoc(userRef);
        if (!snap.exists() && !cancelled) {
          const emailLower = (fbUser.email || '').toLowerCase();
          const isBootAdmin = emailLower === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

          let role: UserRole = 'viewer';
          let status: UserAccount['status'] = 'pending';
          let username = emailLower.split('@')[0] || 'user';
          if (username.length < 2) username = `${username}_usr`.slice(0, 60);
          let nama = fbUser.displayName || username;
          let passwordHash = '';
          let passwordSalt = '';

          if (isBootAdmin) {
            role = 'admin';
            status = 'approved';
            nama = fbUser.displayName || 'Administrator';
          } else if (emailLower) {
            try {
              const inviteRef = doc(db, 'invites', emailLower);
              const inviteSnap = await getDoc(inviteRef);
              if (inviteSnap.exists()) {
                const inv = inviteSnap.data() as Partial<UserInvite>;
                role = inv.role || 'viewer';
                status = 'approved';
                username = inv.username && inv.username.length >= 2 ? inv.username : username;
                nama = inv.nama || nama;
                passwordHash = inv.passwordHash || '';
                passwordSalt = inv.passwordSalt || '';
              }
            } catch {
              // No invite found or unreadable
            }
          }

          await setDoc(userRef, {
            uid: fbUser.uid,
            email: fbUser.email || emailLower || 'user@armada.local',
            username: username.slice(0, 60),
            nama: (nama || username).slice(0, 100),
            role,
            status,
            photoUrl: fbUser.photoURL || '',
            ...(passwordHash ? { passwordHash, passwordSalt } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          if (!isBootAdmin && status === 'approved' && emailLower) {
            try {
              await deleteDoc(doc(db, 'invites', emailLower));
            } catch {
              // Ignore invite cleanup failure
            }
          }
        }

        if (cancelled) return;

        unsubUser = onSnapshot(
          userRef,
          (docSnap) => {
            if (docSnap.exists()) {
              setCurrentUser(docSnap.data() as UserAccount);
            } else {
              setCurrentUser(null);
            }
            setProfileLoading(false);
          },
          (err) => {
            setProfileLoading(false);
            setAuthError(handleFirestoreError(err, OperationType.GET, `users/${fbUser.uid}`));
          }
        );
      } catch (err) {
        if (!cancelled) {
          setProfileLoading(false);
          const raw = err instanceof Error ? err.message : String(err || '');
          const lower = raw.toLowerCase();
          if (
            lower.includes('invalid-user-token') ||
            lower.includes('user-token-expired') ||
            lower.includes('invalid token') ||
            lower.includes('invalid-credential')
          ) {
            try {
              await signOut(auth);
            } catch {
              // Ignore signOut failure
            }
            setAuthError('Sesi login telah berakhir atau token tidak valid. Silakan masuk kembali dengan Google.');
          } else {
            setAuthError(raw || 'Gagal memuat profil pengguna.');
          }
        }
      }
    };

    void setupUserProfile();

    return () => {
      cancelled = true;
      if (unsubUser) unsubUser();
    };
  }, [authReady, fbUser]);

  // Log user login location once per approved session
  useEffect(() => {
    if (!currentUser || currentUser.status !== 'approved') return;
    if (loggedSessionUid.current === currentUser.uid) return;
    loggedSessionUid.current = currentUser.uid;

    const recordLoginLocation = async () => {
      let ip = '';
      let location = 'Lokasi Jaringan';
      let latitude: number | null = null;
      let longitude: number | null = null;

      try {
        const res = await fetch('/api/client-location');
        if (res.ok) {
          const text = await res.text();
          if (text && !text.trim().startsWith('<')) {
            const data = JSON.parse(text) as { ip?: string; location?: string };
            ip = data.ip || '';
            location = data.location || location;
          }
        }
      } catch {
        // Ignore network/JSON error
      }

      if ('geolocation' in navigator) {
        try {
          const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, {
              timeout: 3500,
              maximumAge: 300000,
            });
          });
          latitude = pos.coords.latitude;
          longitude = pos.coords.longitude;
          if (location === 'Lokasi Jaringan' || location === 'Jaringan Lokal / Preview') {
            location = `GPS (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`;
          } else {
            location = `${location} (GPS Aktif)`;
          }
        } catch {
          // User denied or timed out geolocation
        }
      }

      const ua = navigator.userAgent || 'Browser';
      const device = ua.slice(0, 190);
      const logId = makeDocId('log');

      try {
        await setDoc(doc(db, 'loginLogs', logId), {
          uid: currentUser.uid,
          email: currentUser.email,
          nama: currentUser.nama,
          role: currentUser.role,
          location: location.slice(0, 200),
          latitude,
          longitude,
          ip: ip.slice(0, 64),
          device,
          createdAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking audit log
      }
    };

    void recordLoginLocation();
  }, [currentUser]);

  // Real-time Firestore sync for Reports and Vehicles (all approved roles)
  useEffect(() => {
    if (!authReady || !fbUser || currentUser?.status !== 'approved') {
      setReports([]);
      setVehicles([]);
      return;
    }

    const qReports = query(collection(db, 'reports'), orderBy('tanggal', 'desc'), limit(1000));
    const unsubReports = onSnapshot(
      qReports,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DailyReport, 'id'>) }));
        setReports(list);
      },
      (err) => showToast(handleFirestoreError(err, OperationType.LIST, 'reports'))
    );

    const qVehicles = query(collection(db, 'vehicles'), orderBy('plat', 'asc'), limit(500));
    const unsubVehicles = onSnapshot(
      qVehicles,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Vehicle, 'id'>) }));
        setVehicles(list);
      },
      (err) => showToast(handleFirestoreError(err, OperationType.LIST, 'vehicles'))
    );

    return () => {
      unsubReports();
      unsubVehicles();
    };
  }, [authReady, fbUser, currentUser?.status]);

  // Real-time Firestore sync for Admin-only collections
  useEffect(() => {
    if (!authReady || !fbUser || currentUser?.status !== 'approved' || currentUser.role !== 'admin') {
      setUsers([]);
      setInvites([]);
      setLoginLogs([]);
      return;
    }

    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), limit(200)),
      (snap) => {
        setUsers(snap.docs.map((d) => d.data() as UserAccount));
      },
      (err) => showToast(handleFirestoreError(err, OperationType.LIST, 'users'))
    );

    const unsubInvites = onSnapshot(
      query(collection(db, 'invites'), limit(100)),
      (snap) => {
        setInvites(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UserInvite, 'id'>) })));
      },
      (err) => showToast(handleFirestoreError(err, OperationType.LIST, 'invites'))
    );

    const unsubLogs = onSnapshot(
      query(collection(db, 'loginLogs'), orderBy('createdAt', 'desc'), limit(100)),
      (snap) => {
        setLoginLogs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LoginLog, 'id'>) })));
      },
      (err) => showToast(handleFirestoreError(err, OperationType.LIST, 'loginLogs'))
    );

    return () => {
      unsubUsers();
      unsubInvites();
      unsubLogs();
    };
  }, [authReady, fbUser, currentUser?.status, currentUser?.role]);

  // Role-based navigation enforcement
  const allowedTabs = useMemo(() => {
    const role = currentUser?.role || 'viewer';
    const items: Array<{ key: TabKey; label: string; icon: React.ReactNode }> = [
      { key: 'dash', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    ];
    if (role === 'admin' || role === 'qc') {
      items.push(
        { key: 'input', label: 'Input Laporan', icon: <ClipboardPlus className="w-4 h-4" /> },
        { key: 'veh', label: 'Database Kendaraan', icon: <Car className="w-4 h-4" /> },
        { key: 'hist', label: 'History Laporan', icon: <History className="w-4 h-4" /> }
      );
    }
    if (role === 'admin') {
      items.push({ key: 'acc', label: 'Manajemen Akun', icon: <Users className="w-4 h-4" /> });
    }
    return items;
  }, [currentUser?.role]);

  useEffect(() => {
    if (!allowedTabs.some((t) => t.key === activeTab)) {
      setActiveTab('dash');
    }
  }, [allowedTabs, activeTab]);

  const handleGoogleLogin = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      const lower = raw.toLowerCase();
      if (lower.includes('popup-closed-by-user') || lower.includes('cancelled-popup-request')) {
        setAuthError('Login Google dibatalkan sebelum selesai.');
      } else if (lower.includes('invalid token') || lower.includes('invalid-credential') || lower.includes('token')) {
        setAuthError('Token autentikasi Google tidak valid atau kedaluwarsa. Silakan coba masuk kembali.');
      } else {
        setAuthError(raw || 'Login dengan Google dibatalkan atau gagal.');
      }
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      setCurrentUser(null);
      setActiveTab('dash');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal keluar dari sesi.');
    }
  };

  const upsertReportToFirestore = async (reportToSave: DailyReport): Promise<string | null> => {
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'qc')) return null;
    const clean = sanitizeReportForFirestore(reportToSave, currentUser.uid, currentUser.nama);

    // Match by (tanggal, shift) so importing/editing a date or shift NEVER overwrites another date or shift
    const existingSameSlot = reports.find((r) => r.tanggal === clean.tanggal && r.shift === clean.shift);
    const passedInList = reports.find((r) => r.id === reportToSave.id);
    const pointsToDifferentSlot = Boolean(
      passedInList && (passedInList.tanggal !== clean.tanggal || passedInList.shift !== clean.shift)
    );

    const docId = existingSameSlot
      ? existingSameSlot.id
      : reportToSave.id && !reportToSave.id.startsWith('draft_') && !pointsToDifferentSlot
      ? reportToSave.id
      : makeReportDocId(clean.tanggal, clean.shift);

    const shouldUpdate = Boolean(existingSameSlot || (!pointsToDifferentSlot && reports.some((r) => r.id === docId)));

    // Optimistic local state update so Dashboard & Pratinjau reflect all dates/shifts immediately (0ms)
    const optimisticDoc: DailyReport = {
      id: docId,
      tanggal: clean.tanggal,
      waktu: clean.waktu,
      lokasi: clean.lokasi,
      shift: clean.shift,
      bju: clean.bju,
      gs: clean.gs,
      items: clean.items,
      createdBy: existingSameSlot?.createdBy || currentUser.uid,
      createdByName: existingSameSlot?.createdByName || currentUser.nama.slice(0, 100),
      updatedBy: currentUser.uid,
      createdAt: existingSameSlot?.createdAt ?? reportToSave.createdAt,
      updatedAt: reportToSave.updatedAt,
    };
    setReports((prev) => {
      const filtered = prev.filter((r) => r.id !== docId);
      return [optimisticDoc, ...filtered].sort((a, b) =>
        `${b.tanggal} ${b.waktu}`.localeCompare(`${a.tanggal} ${a.waktu}`)
      );
    });

    const createPayload = {
      tanggal: clean.tanggal,
      waktu: clean.waktu,
      lokasi: clean.lokasi,
      shift: clean.shift,
      bju: clean.bju,
      gs: clean.gs,
      items: clean.items,
      createdBy: currentUser.uid,
      createdByName: currentUser.nama.slice(0, 100),
      updatedBy: currentUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      if (shouldUpdate) {
        try {
          await updateDoc(doc(db, 'reports', docId), {
            tanggal: clean.tanggal,
            waktu: clean.waktu,
            lokasi: clean.lokasi,
            shift: clean.shift,
            bju: clean.bju,
            gs: clean.gs,
            items: clean.items,
            updatedBy: currentUser.uid,
            updatedAt: serverTimestamp(),
          });
        } catch (updateErr) {
          const msg = updateErr instanceof Error ? updateErr.message.toLowerCase() : '';
          if (msg.includes('not-found') || msg.includes('no document to update')) {
            await setDoc(doc(db, 'reports', docId), createPayload);
          } else {
            throw updateErr;
          }
        }
      } else {
        await setDoc(doc(db, 'reports', docId), createPayload);
      }
      return docId;
    } catch (err) {
      showToast(handleFirestoreError(err, shouldUpdate ? OperationType.UPDATE : OperationType.CREATE, `reports/${docId}`));
      return null;
    }
  };

  const handleSaveBatchReports = async (reportsToSave: DailyReport[]) => {
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'qc')) return;
    await Promise.all(reportsToSave.map((rep) => upsertReportToFirestore(rep)));
  };

  const handleDraftChange = (nextDraft: DailyReport, syncImmediately = false) => {
    setDraft(nextDraft);
    if (nextDraft.tanggal && (syncImmediately || nextDraft.tanggal !== draft.tanggal)) {
      setDashboardDate(nextDraft.tanggal);
    }
    if (!currentUser) return;

    if (syncDebounceTimer.current) {
      window.clearTimeout(syncDebounceTimer.current);
      syncDebounceTimer.current = null;
    }

    const triggerSync = (target: DailyReport) => {
      void upsertReportToFirestore(target)
        .then((savedId) => {
          if (savedId) {
            setDraft((prev) =>
              prev.tanggal === target.tanggal && prev.shift === target.shift && prev.id !== savedId
                ? { ...prev, id: savedId }
                : prev
            );
          }
        })
        .catch(() => {
          // Handled inside upsertReportToFirestore
        });
    };

    if (syncImmediately) {
      triggerSync(nextDraft);
    } else if (!nextDraft.id.startsWith('draft_') || nextDraft.items.length > 0 || nextDraft.bju > 0 || nextDraft.gs > 0) {
      syncDebounceTimer.current = window.setTimeout(() => {
        triggerSync(nextDraft);
      }, 650);
    }
  };

  const handleSaveToHistory = async (reportToSave: DailyReport) => {
    if (syncDebounceTimer.current) {
      window.clearTimeout(syncDebounceTimer.current);
      syncDebounceTimer.current = null;
    }
    const savedId = await upsertReportToFirestore(reportToSave);
    if (!savedId) return;
    setDashboardDate(reportToSave.tanggal);
    const nextBlank = createBlankDraft();
    nextBlank.lokasi = reportToSave.lokasi;
    nextBlank.shift = reportToSave.shift;
    setDraft(nextBlank);
  };

  const handleDeleteAllData = async (includeNonAdminAccounts: boolean) => {
    if (!currentUser || currentUser.role !== 'admin') return;
    if (syncDebounceTimer.current) {
      window.clearTimeout(syncDebounceTimer.current);
      syncDebounceTimer.current = null;
    }

    let currentStep = 'reports';
    try {
      const deleteCollection = async (colName: string) => {
        currentStep = colName;
        const snap = await getDocs(collection(db, colName));
        const ids = snap.docs.map((d) => d.id);
        for (let i = 0; i < ids.length; i += 350) {
          const batch = writeBatch(db);
          ids.slice(i, i + 350).forEach((id) => batch.delete(doc(db, colName, id)));
          await batch.commit();
        }
      };

      await deleteCollection('reports');
      await deleteCollection('vehicles');
      await deleteCollection('loginLogs');
      await deleteCollection('invites');

      if (includeNonAdminAccounts) {
        currentStep = 'users';
        const targets = users.filter((u) => u.uid !== currentUser.uid && u.role !== 'admin' && u.status !== 'deleted');
        for (let i = 0; i < targets.length; i += 350) {
          const batch = writeBatch(db);
          targets.slice(i, i + 350).forEach((u) =>
            batch.update(doc(db, 'users', u.uid), {
              status: 'deleted',
              updatedAt: serverTimestamp(),
            })
          );
          await batch.commit();
        }
      }

      try {
        localStorage.removeItem('fleetready_draft_v2');
      } catch {
        // Ignore storage error
      }
      setDraft(createBlankDraft());
      showToast(
        includeNonAdminAccounts
          ? 'Semua data operasional & akun non-admin berhasil dihapus.'
          : 'Semua laporan, kendaraan, log login & undangan berhasil dihapus.'
      );
    } catch (err) {
      showToast(handleFirestoreError(err, OperationType.DELETE, currentStep));
    }
  };

  const handleDeleteReportsByDateAndShift = async (targetDate: string, targetShift: 'ALL' | ShiftType) => {
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'qc')) return;
    if (!targetDate) {
      showToast('Pilih tanggal terlebih dahulu.');
      return;
    }
    if (syncDebounceTimer.current) {
      window.clearTimeout(syncDebounceTimer.current);
      syncDebounceTimer.current = null;
    }

    try {
      const snap = await getDocs(collection(db, 'reports'));
      const matchingIds = snap.docs
        .filter((d) => {
          const data = d.data() as Partial<DailyReport>;
          if (data.tanggal !== targetDate) return false;
          if (targetShift !== 'ALL' && data.shift !== targetShift) return false;
          return true;
        })
        .map((d) => d.id);

      for (let i = 0; i < matchingIds.length; i += 350) {
        const batch = writeBatch(db);
        matchingIds.slice(i, i + 350).forEach((id) => batch.delete(doc(db, 'reports', id)));
        await batch.commit();
      }

      const draftMatches =
        draft.tanggal === targetDate && (targetShift === 'ALL' || draft.shift === targetShift);
      if (draftMatches) {
        try {
          localStorage.removeItem('fleetready_draft_v2');
        } catch {
          // Ignore storage error
        }
        setDraft(createBlankDraft());
      }

      const shiftLabel = targetShift === 'ALL' ? 'Semua Shift' : `Shift ${targetShift}`;
      if (matchingIds.length > 0) {
        showToast(`${matchingIds.length} laporan pada ${fmtD(targetDate)} (${shiftLabel}) berhasil dihapus.`);
      } else if (draftMatches) {
        showToast(`Draft aktif pada ${fmtD(targetDate)} (${shiftLabel}) berhasil dibersihkan.`);
      } else {
        showToast(`Tidak ada data laporan pada ${fmtD(targetDate)} (${shiftLabel}).`);
      }
    } catch (err) {
      showToast(handleFirestoreError(err, OperationType.DELETE, 'reports'));
    }
  };

  const handleDeleteAllReports = async () => {
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'qc')) return;
    if (syncDebounceTimer.current) {
      window.clearTimeout(syncDebounceTimer.current);
      syncDebounceTimer.current = null;
    }

    try {
      const snap = await getDocs(collection(db, 'reports'));
      const ids = snap.docs.map((d) => d.id);
      for (let i = 0; i < ids.length; i += 350) {
        const batch = writeBatch(db);
        ids.slice(i, i + 350).forEach((id) => batch.delete(doc(db, 'reports', id)));
        await batch.commit();
      }

      try {
        localStorage.removeItem('fleetready_draft_v2');
      } catch {
        // Ignore storage error
      }
      setDraft(createBlankDraft());
      showToast(`Semua data laporan (${ids.length} laporan) dan draft aktif berhasil dihapus.`);
    } catch (err) {
      showToast(handleFirestoreError(err, OperationType.DELETE, 'reports'));
    }
  };

  const handleEditReportFromHistory = (report: DailyReport) => {
    setDraft({
      ...report,
      items: (report.items || []).map((it) => ({ ...it })),
    });
    setDashboardDate(report.tanggal);
    setActiveTab('input');
    showToast('Laporan dimuat ke Input Laporan. Perubahan otomatis tersinkron ke Dashboard.');
  };

  if (!authReady || (fbUser && profileLoading && !currentUser)) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center gap-3 text-slate-600 dark:text-slate-300">
        <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
        <p className="text-sm font-medium">Menghubungkan sinkronisasi armada...</p>
      </div>
    );
  }

  if (!fbUser || !currentUser || currentUser.status !== 'approved') {
    return (
      <LoginView
        settings={settings}
        authLoading={profileLoading}
        blockedAccount={fbUser && currentUser && currentUser.status !== 'approved' ? currentUser : null}
        errorMsg={authError}
        onGoogleLogin={handleGoogleLogin}
        onSignOut={handleSignOut}
      />
    );
  }

  const accentBg =
    settings.accentColor === 'indigo'
      ? 'bg-indigo-600'
      : settings.accentColor === 'emerald'
      ? 'bg-emerald-600'
      : settings.accentColor === 'slate'
      ? 'bg-slate-800'
      : 'bg-blue-600';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar (Hidden on print) */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 no-print">
        <div className="flex items-center gap-3 px-5 h-16 border-b border-slate-100 dark:border-slate-800">
          {settings.logoUrl ? (
            <img
              src={settings.logoUrl}
              alt={settings.appName}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
          ) : (
            <div className={`w-9 h-9 rounded-lg ${accentBg} text-white flex items-center justify-center shrink-0`}>
              <Truck className="w-4 h-4" />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{settings.appName}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{settings.subtitle}</p>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {allowedTabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <button
            type="button"
            onClick={() => setProfileModalOpen(true)}
            className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors text-left cursor-pointer"
          >
            {currentUser.photoUrl ? (
              <img
                src={currentUser.photoUrl}
                alt={currentUser.nama}
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-blue-100 dark:bg-slate-800 text-blue-700 dark:text-blue-300 flex items-center justify-center text-xs font-bold shrink-0">
                {(currentUser.nama || currentUser.email)[0]?.toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                {currentUser.nama}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate uppercase">
                {currentUser.role} · Edit Profil
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={handleSignOut}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Keluar
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 md:pl-64 flex flex-col min-w-0">
        {/* Top Bar (Hidden on print) */}
        <header className="h-14 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-20 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Buka menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-sm font-bold text-slate-900 dark:text-white truncate">
              {allowedTabs.find((t) => t.key === activeTab)?.label || 'Dashboard'}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400">
              {currentUser.nama} · <span className="uppercase font-semibold">{currentUser.role}</span>
            </span>
            <button
              type="button"
              onClick={() => setProfileModalOpen(true)}
              className="md:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              Profil
            </button>
          </div>
        </header>

        {/* Page Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {activeTab === 'dash' && (
            <DashboardView
              reports={reports}
              draftReport={draft}
              vehicles={vehicles}
              selectedDate={dashboardDate}
              onDateChange={setDashboardDate}
              onToast={showToast}
            />
          )}

          {activeTab === 'input' && (currentUser.role === 'admin' || currentUser.role === 'qc') && (
            <InputReportView
              draft={draft}
              reports={reports}
              vehicles={vehicles}
              canDelete={currentUser.role === 'admin' || currentUser.role === 'qc'}
              onDraftChange={handleDraftChange}
              onLoadSlotDraft={(loaded) => {
                setDraft(loaded);
                if (loaded.tanggal) setDashboardDate(loaded.tanggal);
              }}
              onSaveBatchReports={handleSaveBatchReports}
              onSaveToHistory={handleSaveToHistory}
              onDeleteByDateShift={handleDeleteReportsByDateAndShift}
              onDeleteAllReports={handleDeleteAllReports}
              onResetDraft={() => {
                setDraft(createBlankDraft());
                showToast('Form laporan direset.');
              }}
              onToast={showToast}
            />
          )}

          {activeTab === 'veh' && (currentUser.role === 'admin' || currentUser.role === 'qc') && (
            <VehiclesView vehicles={vehicles} currentUser={currentUser} onToast={showToast} />
          )}

          {activeTab === 'hist' && (currentUser.role === 'admin' || currentUser.role === 'qc') && (
            <HistoryView
              reports={reports}
              currentUser={currentUser}
              onEditReport={handleEditReportFromHistory}
              onToast={showToast}
            />
          )}

          {activeTab === 'acc' && currentUser.role === 'admin' && (
            <AccountsAdminView
              currentUser={currentUser}
              users={users}
              invites={invites}
              loginLogs={loginLogs}
              reportsCount={reports.length}
              vehiclesCount={vehicles.length}
              settings={settings}
              onDeleteAllData={handleDeleteAllData}
              onToast={showToast}
            />
          )}
        </main>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex no-print">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-64 max-w-[80vw] bg-white dark:bg-slate-900 h-full flex flex-col border-r border-slate-200 dark:border-slate-800 z-10">
            <div className="flex items-center justify-between px-4 h-14 border-b border-slate-100 dark:border-slate-800">
              <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {settings.appName}
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {allowedTabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.key);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-semibold ${
                    activeTab === tab.key
                      ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              ))}
            </nav>
            <div className="p-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setProfileModalOpen(true);
                }}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-left"
              >
                Profil & Ganti Password
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium text-red-600"
              >
                Keluar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Profile & Password Modal */}
      {profileModalOpen && (
        <ProfileModal
          user={currentUser}
          onClose={() => setProfileModalOpen(false)}
          onToast={showToast}
        />
      )}

      {/* Toast Notification (Hidden on print) */}
      {toastMsg && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-medium shadow-lg no-print">
          {toastMsg}
        </div>
      )}
    </div>
  );
}
