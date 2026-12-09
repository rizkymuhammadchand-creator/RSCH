import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { deleteDoc, doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  ChevronDown,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  FileText,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  calcReport,
  exportReportsToExcel,
  fmtD,
  makeItemId,
  makeReportDocId,
  mapUnitStatus,
  normalizeDate,
  normalizeTime,
  readWorkbookSafe,
  safeInt,
  sanitizeReportForFirestore,
  sortItemsChronologically,
} from '../lib/fleetUtils';
import type { DailyReport, ShiftType, StopItem, UnitStatus, UserAccount } from '../types/fleet';
import { exportReportFile, ReportSheet } from './ReportSheet';

interface HistoryViewProps {
  reports: DailyReport[];
  currentUser: UserAccount;
  onEditReport: (report: DailyReport) => void;
  onToast: (msg: string) => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  reports,
  currentUser,
  onEditReport,
  onToast,
}) => {
  const [d1, setD1] = useState('');
  const [d2, setD2] = useState('');
  const [t1, setT1] = useState('');
  const [t2, setT2] = useState('');
  const [shiftFilter, setShiftFilter] = useState<'ALL' | ShiftType>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | UnitStatus>('ALL');
  const [lokasiFilter, setLokasiFilter] = useState('');

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [previewReport, setPreviewReport] = useState<DailyReport | null>(null);
  const [exportTarget, setExportTarget] = useState<DailyReport | null>(null);
  const [loadingAction, setLoadingAction] = useState<string | null>(null);

  const isAdmin = currentUser.role === 'admin';

  const filtered = useMemo(() => {
    const lk = lokasiFilter.trim().toLowerCase();
    return reports
      .filter((h) => {
        if (d1 && h.tanggal < d1) return false;
        if (d2 && h.tanggal > d2) return false;
        if (t1 && h.waktu < t1) return false;
        if (t2 && h.waktu > t2) return false;
        if (shiftFilter !== 'ALL' && h.shift !== shiftFilter) return false;
        if (statusFilter !== 'ALL' && !(h.items || []).some((i) => i.status === statusFilter)) {
          return false;
        }
        if (
          lk &&
          !h.lokasi.toLowerCase().includes(lk) &&
          !(h.items || []).some((i) => (i.lokasi || '').toLowerCase().includes(lk))
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => `${b.tanggal} ${b.waktu}`.localeCompare(`${a.tanggal} ${a.waktu}`));
  }, [reports, d1, d2, t1, t2, shiftFilter, statusFilter, lokasiFilter]);

  const handleExportOne = async (report: DailyReport, fmt: 'pdf' | 'jpg' | 'png') => {
    setLoadingAction(`${report.id}_${fmt}`);
    setExportTarget(report);
    try {
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      await exportReportFile(report, fmt, 'history-export-stage');
      onToast(`File ${fmt.toUpperCase()} berhasil diunduh.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal mengekspor laporan.');
    } finally {
      setLoadingAction(null);
      setExportTarget(null);
    }
  };

  const handleExportAllExcel = () => {
    if (filtered.length === 0) {
      onToast('Tidak ada data untuk diekspor.');
      return;
    }
    setLoadingAction('excel_all');
    try {
      exportReportsToExcel(filtered, 'riwayat-laporan-harian.xlsx');
      onToast(`${filtered.length} laporan berhasil diekspor ke Excel.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal mengekspor Excel.');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleImportHistoryExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const buf = await file.arrayBuffer();
      const wb = readWorkbookSafe(buf, file.name);
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      if (!firstSheet) {
        onToast('Sheet Excel kosong.');
        return;
      }
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, {
        defval: '',
        raw: true,
      });

      const grouped = new Map<string, DailyReport>();
      for (const r of rows) {
        const tgl = normalizeDate(r.Tanggal ?? r.TANGGAL ?? r.tanggal);
        if (!tgl) continue;
        const waktu = normalizeTime(r.Waktu ?? r.WAKTU ?? r.waktu, '08:00');
        const lokasi = String(r.Lokasi ?? r.LOKASI ?? '').trim() || 'Pool Pusat';
        const shiftRaw = String(r.Shift ?? r.SHIFT ?? 'Malam').trim().toUpperCase();
        const shift: ShiftType =
          shiftRaw === 'PAGI' ? 'Pagi' : shiftRaw === 'SIANG' ? 'Siang' : 'Malam';

        const key = `${tgl}__${shift}`;
        let rep = grouped.get(key);
        if (!rep) {
          const existing = reports.find((x) => x.tanggal === tgl && x.shift === shift);
          rep = {
            id: existing?.id || makeReportDocId(tgl, shift),
            tanggal: tgl,
            waktu,
            lokasi,
            shift,
            bju: safeInt(r['Kendaraan BJU']),
            gs: safeInt(r['Kendaraan GS BJU']),
            items: [],
            createdBy: existing?.createdBy || currentUser.uid,
            createdByName: existing?.createdByName || currentUser.nama,
            updatedBy: currentUser.uid,
            createdAt: existing?.createdAt,
          };
          grouped.set(key, rep);
        }

        const plat = String(r['No. Polisi'] ?? r['No Polisi'] ?? r.NOPOL ?? r.Nopol ?? '').trim().toUpperCase();
        if (plat) {
          rep.items.push({
            id: makeItemId(),
            plat,
            jenis: String(r.Jenis || '').trim(),
            kerusakan: String(r.Kerusakan || '').trim(),
            stopTgl: normalizeDate(r['Stop Tgl']),
            stopJam: normalizeTime(r['Stop Jam'], ''),
            selTgl: normalizeDate(r['Selesai Tgl']),
            selJam: normalizeTime(r['Selesai Jam'], ''),
            status: mapUnitStatus(String(r.Status || 'Bengkel')),
            sub: String(r.Label || '').trim(),
            lokasi: String(r['Lokasi Unit'] || '').trim(),
            ket: String(r.Keterangan || '').trim(),
          });
        }
      }

      const importedList = Array.from(grouped.values()).map((rep) => ({
        ...rep,
        items: sortItemsChronologically(rep.items),
      }));
      if (importedList.length === 0) {
        onToast('Tidak ada baris laporan yang valid ditemukan pada file.');
        return;
      }

      const chunkSize = 350;
      const commits: Promise<void>[] = [];
      for (let i = 0; i < importedList.length; i += chunkSize) {
        const batch = writeBatch(db);
        const slice = importedList.slice(i, i + chunkSize);
        for (const rep of slice) {
          const clean = sanitizeReportForFirestore(rep, currentUser.uid, currentUser.nama);
          batch.set(doc(db, 'reports', rep.id), {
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
          });
        }
        commits.push(batch.commit());
      }
      await Promise.all(commits);

      onToast(`${importedList.length} laporan harian cepat diimpor & tersinkron.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal mengimpor file riwayat.');
    }
  };

  const handleDeleteOne = async (id: string) => {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'reports', id));
      if (previewReport?.id === id) setPreviewReport(null);
      if (expandedId === id) setExpandedId(null);
      onToast('Laporan berhasil dihapus.');
    } catch (err) {
      onToast(handleFirestoreError(err, OperationType.DELETE, `reports/${id}`));
    }
  };

  const handleDeleteFilteredAll = async () => {
    if (!isAdmin || filtered.length === 0) return;
    setLoadingAction('delete_all');
    try {
      const chunkSize = 350;
      for (let i = 0; i < filtered.length; i += chunkSize) {
        const batch = writeBatch(db);
        filtered.slice(i, i + chunkSize).forEach((r) => batch.delete(doc(db, 'reports', r.id)));
        await batch.commit();
      }
      setPreviewReport(null);
      onToast(`${filtered.length} laporan telah dihapus.`);
    } catch (err) {
      onToast(handleFirestoreError(err, OperationType.DELETE, 'reports'));
    } finally {
      setLoadingAction(null);
    }
  };

  const renderUnitSection = (title: string, badgeClass: string, items: StopItem[]) => (
    <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
      <div className={`px-3 py-2 text-xs font-bold flex items-center justify-between ${badgeClass}`}>
        <span>{title}</span>
        <span className="tabular-nums">{items.length} unit</span>
      </div>
      {items.length === 0 ? (
        <p className="px-3 py-2.5 text-xs text-slate-400">Tidak ada unit pada kategori ini.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-1.5 px-3">No. Polisi</th>
                <th className="py-1.5 px-3">Kerusakan</th>
                <th className="py-1.5 px-3">Stop Ops</th>
                <th className="py-1.5 px-3">Selesai</th>
                <th className="py-1.5 px-3">Lokasi</th>
                <th className="py-1.5 px-3">Keterangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {items.map((it) => (
                <tr key={it.id || it.plat}>
                  <td className="py-1.5 px-3 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                    {it.plat}
                  </td>
                  <td className="py-1.5 px-3 text-slate-700 dark:text-slate-300">{it.kerusakan || '-'}</td>
                  <td className="py-1.5 px-3 tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-400">
                    {fmtD(it.stopTgl)} {it.stopJam}
                  </td>
                  <td className="py-1.5 px-3 tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-400">
                    {fmtD(it.selTgl)} {it.selJam}
                  </td>
                  <td className="py-1.5 px-3 text-slate-600 dark:text-slate-400">{it.lokasi || '-'}</td>
                  <td className="py-1.5 px-3 text-slate-500">{it.ket || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Filter & Actions */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Riwayat Laporan Harian ({filtered.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Terintegrasi langsung dengan Input Laporan (manual & impor) serta memisahkan Bengkel, Asuransi, dan Selesai per tanggal dan shift.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loadingAction === 'excel_all' || filtered.length === 0}
              onClick={handleExportAllExcel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
            >
              {loadingAction === 'excel_all' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              Ekspor Excel ({filtered.length})
            </button>

            <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Impor Riwayat
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleImportHistoryExcel}
                className="hidden"
              />
            </label>

            {isAdmin && filtered.length > 0 && (
              <button
                type="button"
                disabled={loadingAction === 'delete_all'}
                onClick={handleDeleteFilteredAll}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-200 dark:border-red-900 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
              >
                {loadingAction === 'delete_all' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                Hapus Semua
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3 items-end">
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Tanggal Dari</label>
            <input
              type="date"
              value={d1}
              onChange={(e) => setD1(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Tanggal Sampai</label>
            <input
              type="date"
              value={d2}
              onChange={(e) => setD2(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Jam Dari</label>
            <input
              type="time"
              value={t1}
              onChange={(e) => setT1(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Jam Sampai</label>
            <input
              type="time"
              value={t2}
              onChange={(e) => setT2(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Shift</label>
            <select
              value={shiftFilter}
              onChange={(e) => setShiftFilter(e.target.value as 'ALL' | ShiftType)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            >
              <option value="ALL">Semua Shift</option>
              <option value="Pagi">Pagi</option>
              <option value="Siang">Siang</option>
              <option value="Malam">Malam</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Kategori Status</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | UnitStatus)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            >
              <option value="ALL">Semua Status</option>
              <option value="Bengkel">Bengkel</option>
              <option value="Asuransi">Asuransi</option>
              <option value="Selesai">Selesai</option>
            </select>
          </div>
          <div className="flex gap-2">
            <div className="flex-1">
              <label className="block text-[11px] text-slate-500 mb-1">Lokasi</label>
              <input
                type="text"
                value={lokasiFilter}
                onChange={(e) => setLokasiFilter(e.target.value)}
                placeholder="Cari lokasi"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setD1('');
                setD2('');
                setT1('');
                setT2('');
                setShiftFilter('ALL');
                setStatusFilter('ALL');
                setLokasiFilter('');
              }}
              title="Reset Filter"
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* History Table with Expandable Bengkel/Asuransi/Selesai Breakdown */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-2 w-8" />
                <th className="py-2.5 px-3 font-semibold">Tanggal</th>
                <th className="py-2.5 px-3 font-semibold">Shift & Jam</th>
                <th className="py-2.5 px-3 font-semibold">Lokasi</th>
                <th className="py-2.5 px-3 font-semibold text-right">BJU</th>
                <th className="py-2.5 px-3 font-semibold text-right">GS BJU</th>
                <th className="py-2.5 px-3 font-semibold text-right text-amber-600">Bengkel</th>
                <th className="py-2.5 px-3 font-semibold text-right text-blue-600">Asuransi</th>
                <th className="py-2.5 px-3 font-semibold text-right text-emerald-600">Selesai</th>
                <th className="py-2.5 px-3 font-semibold text-right">Operasional</th>
                <th className="py-2.5 px-3 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-8 text-center text-slate-400">
                    Belum ada laporan yang cocok dengan filter.
                  </td>
                </tr>
              ) : (
                filtered.map((h) => {
                  const c = calcReport(h);
                  const isExpanded = expandedId === h.id;
                  const bengkel = (h.items || []).filter((i) => i.status === 'Bengkel');
                  const asuransi = (h.items || []).filter((i) => i.status === 'Asuransi');
                  const selesai = (h.items || []).filter((i) => i.status === 'Selesai');

                  return (
                    <React.Fragment key={h.id}>
                      <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-2">
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : h.id)}
                            className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 cursor-pointer"
                            aria-label="Rincian Bengkel, Asuransi, dan Selesai"
                          >
                            {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                          </button>
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                          {fmtD(h.tanggal)}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {h.shift} · <span className="tabular-nums">{h.waktu}</span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">{h.lokasi}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums">{c.bju}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums">{c.gs}</td>
                        <td className="py-2.5 px-3 text-right font-semibold text-amber-600 tabular-nums">
                          {c.bengkel}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold text-blue-600 tabular-nums">
                          {c.asuransi}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold text-emerald-600 tabular-nums">
                          {c.selesai}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-slate-900 dark:text-white tabular-nums">
                          {c.operasional}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setPreviewReport(previewReport?.id === h.id ? null : h)}
                              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              title="Lihat Pratinjau"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleExportOne(h, 'pdf')}
                              disabled={loadingAction !== null}
                              className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              {loadingAction === `${h.id}_pdf` ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <span className="inline-flex items-center gap-1">
                                  <FileText className="w-3 h-3" /> PDF
                                </span>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleExportOne(h, 'jpg')}
                              disabled={loadingAction !== null}
                              className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              {loadingAction === `${h.id}_jpg` ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <span className="inline-flex items-center gap-1">
                                  <ImageIcon className="w-3 h-3" /> JPG HD
                                </span>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => onEditReport(h)}
                              className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <span className="inline-flex items-center gap-1">
                                <Edit3 className="w-3 h-3" /> Edit
                              </span>
                            </button>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => handleDeleteOne(h.id)}
                                className="p-1.5 rounded-md border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                                title="Hapus Laporan"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr>
                          <td colSpan={11} className="p-4 bg-slate-50/70 dark:bg-slate-950/60">
                            <div className="space-y-3">
                              {renderUnitSection(
                                `Perbaikan Bengkel — ${fmtD(h.tanggal)} (Shift ${h.shift})`,
                                'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-b border-amber-200 dark:border-amber-900',
                                bengkel
                              )}
                              {renderUnitSection(
                                `Perbaikan Asuransi — ${fmtD(h.tanggal)} (Shift ${h.shift})`,
                                'bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 border-b border-blue-200 dark:border-blue-900',
                                asuransi
                              )}
                              {renderUnitSection(
                                `Selesai Perbaikan / Siap Operasional — ${fmtD(h.tanggal)} (Shift ${h.shift})`,
                                'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-b border-emerald-200 dark:border-emerald-900',
                                selesai
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Preview Sheet Card */}
      {previewReport && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Pratinjau Laporan — {fmtD(previewReport.tanggal)} (Shift {previewReport.shift})
            </h3>
            <button
              type="button"
              onClick={() => setPreviewReport(null)}
              className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            >
              Tutup Pratinjau
            </button>
          </div>
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <ReportSheet report={previewReport} />
          </div>
        </div>
      )}

      {/* Hidden Export Stage */}
      <div
        id="history-export-stage"
        aria-hidden="true"
        style={{ position: 'fixed', left: '-10000px', top: 0, pointerEvents: 'none' }}
      >
        {exportTarget && <ReportSheet report={exportTarget} />}
      </div>
    </div>
  );
};
