import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Edit3,
  FileSpreadsheet,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { DailyReport, ShiftType, StopItem, UnitStatus, Vehicle } from '../types/fleet';
import {
  calcReport,
  compressImageToDataUrl,
  fmtD,
  getNow,
  makeItemId,
  makeReportDocId,
  mapUnitStatus,
  normalizeDate,
  normalizeTime,
  parseOperationalExcel,
  safeInt,
  sortItemsChronologically,
} from '../lib/fleetUtils';
import { exportReportFile, ReportSheet } from './ReportSheet';

interface InputReportViewProps {
  draft: DailyReport;
  reports: DailyReport[];
  vehicles: Vehicle[];
  canDelete: boolean;
  onDraftChange: (next: DailyReport, syncImmediately?: boolean) => void;
  onLoadSlotDraft: (next: DailyReport) => void;
  onSaveBatchReports: (reportsToSave: DailyReport[]) => Promise<void>;
  onSaveToHistory: (report: DailyReport) => Promise<void>;
  onDeleteByDateShift: (tanggal: string, shift: 'ALL' | ShiftType) => Promise<void>;
  onDeleteAllReports: () => Promise<void>;
  onResetDraft: () => void;
  onToast: (msg: string) => void;
}

export const InputReportView: React.FC<InputReportViewProps> = ({
  draft,
  reports,
  vehicles,
  canDelete,
  onDraftChange,
  onLoadSlotDraft,
  onSaveBatchReports,
  onSaveToHistory,
  onDeleteByDateShift,
  onDeleteAllReports,
  onResetDraft,
  onToast,
}) => {
  // Import loading states
  const [importingImage, setImportingImage] = useState(false);
  const [savingReport, setSavingReport] = useState(false);
  const [savingExport, setSavingExport] = useState(false);

  // Add unit form state
  const [platQuery, setPlatQuery] = useState('');
  const [showPlatDropdown, setShowPlatDropdown] = useState(false);
  const [newJenis, setNewJenis] = useState('');
  const [newKerusakan, setNewKerusakan] = useState('');
  const [newStopTgl, setNewStopTgl] = useState(draft.tanggal);
  const [newStopJam, setNewStopJam] = useState('');
  const [newSelTgl, setNewSelTgl] = useState('');
  const [newSelJam, setNewSelJam] = useState('');
  const [newStatus, setNewStatus] = useState<'Bengkel' | 'Non SGO' | 'Asuransi' | 'Selesai'>('Bengkel');
  const [newLokasi, setNewLokasi] = useState('');
  const [newKet, setNewKet] = useState('');

  // Edit unit modal state
  const [editingItem, setEditingItem] = useState<StopItem | null>(null);

  // Delete by date & shift / delete all state
  const [delDate, setDelDate] = useState(draft.tanggal);
  const [delShift, setDelShift] = useState<'ALL' | ShiftType>(draft.shift);
  const [confirmDeleteMode, setConfirmDeleteMode] = useState<'none' | 'dateShift' | 'all'>('none');
  const [deletingData, setDeletingData] = useState(false);

  useEffect(() => {
    setNewStopTgl(draft.tanggal);
    setDelDate(draft.tanggal);
    setDelShift(draft.shift);
  }, [draft.id, draft.tanggal, draft.shift]);

  const calc = useMemo(() => calcReport(draft), [draft]);

  const matchingDeleteCount = useMemo(() => {
    return reports.filter((r) => {
      if (r.tanggal !== delDate) return false;
      if (delShift !== 'ALL' && r.shift !== delShift) return false;
      return true;
    }).length;
  }, [reports, delDate, delShift]);

  const matchingDraftForDelete = useMemo(() => {
    return (
      draft.tanggal === delDate &&
      (delShift === 'ALL' || draft.shift === delShift) &&
      (draft.items.length > 0 || draft.bju > 0 || draft.gs > 0 || !draft.id.startsWith('draft_'))
    );
  }, [draft, delDate, delShift]);

  const matchingVehicles = useMemo(() => {
    const q = platQuery.trim().toLowerCase();
    if (!q) return vehicles.slice(0, 30);
    return vehicles
      .filter((v) => `${v.plat} ${v.jenis} ${v.lokasi}`.toLowerCase().includes(q))
      .slice(0, 30);
  }, [vehicles, platQuery]);

  const handleSelectVehicle = (v: Vehicle) => {
    setPlatQuery(v.plat);
    setNewJenis(v.jenis || '');
    if (!newLokasi) setNewLokasi(v.lokasi || '');
    setShowPlatDropdown(false);
  };

  const savedShiftsForDraftDate = useMemo(() => {
    const order: Record<ShiftType, number> = { Pagi: 1, Siang: 2, Malam: 3 };
    return reports
      .filter((r) => r.tanggal === draft.tanggal)
      .sort((a, b) => (order[a.shift] || 2) - (order[b.shift] || 2));
  }, [reports, draft.tanggal]);

  const handleSwitchDateOrShift = (nextTanggal: string, nextShift: ShiftType) => {
    if (!nextTanggal) return;
    if (nextTanggal === draft.tanggal && nextShift === draft.shift) return;

    const existingSlot = reports.find((r) => r.tanggal === nextTanggal && r.shift === nextShift);
    if (existingSlot) {
      onLoadSlotDraft({
        ...existingSlot,
        items: (existingSlot.items || []).map((it) => ({ ...it })),
      });
      setNewStopTgl(nextTanggal);
      onToast(`Memuat laporan tersimpan ${fmtD(nextTanggal)} (Shift ${nextShift}).`);
      return;
    }

    const isDraftAlreadySavedSlot =
      !draft.id.startsWith('draft_') || reports.some((r) => r.id === draft.id);
    if (isDraftAlreadySavedSlot) {
      onLoadSlotDraft({
        id: `draft_${Date.now()}`,
        tanggal: nextTanggal,
        waktu: draft.waktu || getNow().waktu,
        lokasi: draft.lokasi,
        shift: nextShift,
        bju: draft.bju,
        gs: draft.gs,
        items: [],
        createdBy: '',
        updatedBy: '',
      });
      setNewStopTgl(nextTanggal);
      return;
    }

    onDraftChange({ ...draft, tanggal: nextTanggal, shift: nextShift });
    setNewStopTgl(nextTanggal);
  };

  const handleExcelImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const parsed = await parseOperationalExcel(file, vehicles);

      if (parsed.allReports && parsed.allReports.length > 1) {
        const batchReports: DailyReport[] = parsed.allReports.map((g) => {
          const existing = reports.find((r) => r.tanggal === g.tanggal && r.shift === g.shift);
          return {
            id: existing?.id || makeReportDocId(g.tanggal, g.shift),
            tanggal: g.tanggal,
            waktu: g.waktu || existing?.waktu || draft.waktu || getNow().waktu,
            lokasi: g.lokasi || existing?.lokasi || draft.lokasi || 'Pool Pusat',
            shift: g.shift,
            bju: g.bju !== undefined ? g.bju : (existing?.bju ?? draft.bju),
            gs: g.gs !== undefined ? g.gs : (existing?.gs ?? draft.gs),
            items: sortItemsChronologically(g.items),
            createdBy: existing?.createdBy || '',
            createdByName: existing?.createdByName || '',
            updatedBy: '',
            createdAt: existing?.createdAt,
            updatedAt: existing?.updatedAt,
          };
        });

        const totalUnits = batchReports.reduce((acc, r) => acc + r.items.length, 0);
        const latestReport = batchReports[batchReports.length - 1];
        onLoadSlotDraft(latestReport);
        setNewStopTgl(latestReport.tanggal);
        void onSaveBatchReports(batchReports);
        onToast(
          `Impor Excel selesai: ${batchReports.length} tanggal/shift (${totalUnits} unit) tersimpan & sinkron ke Dashboard tanpa menimpa data lain.`
        );
        return;
      }

      const targetTanggal = parsed.tanggal || draft.tanggal;
      const targetShift = parsed.shift || draft.shift;
      const existingSlot = reports.find(
        (r) => r.tanggal === targetTanggal && r.shift === targetShift
      );
      const nextId = existingSlot?.id || makeReportDocId(targetTanggal, targetShift);

      const nextDraft: DailyReport = {
        ...draft,
        id: nextId,
        tanggal: targetTanggal,
        waktu: parsed.waktu || existingSlot?.waktu || draft.waktu,
        lokasi: parsed.lokasi || existingSlot?.lokasi || draft.lokasi,
        shift: targetShift,
        bju: parsed.bju !== undefined ? parsed.bju : (existingSlot?.bju ?? draft.bju),
        gs: parsed.gs !== undefined ? parsed.gs : (existingSlot?.gs ?? draft.gs),
        items: sortItemsChronologically(parsed.items),
        createdBy: existingSlot?.createdBy || '',
        createdByName: existingSlot?.createdByName || '',
        createdAt: existingSlot?.createdAt,
      };
      onDraftChange(nextDraft, true);
      setNewStopTgl(nextDraft.tanggal);
      onToast(
        `Impor Excel selesai: ${parsed.items.length} unit tersimpan untuk ${fmtD(
          nextDraft.tanggal
        )} Shift ${nextDraft.shift}${parsed.skipped ? `, ${parsed.skipped} dilewati` : ''}.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal membaca file Excel.');
    }
  };

  const handleImageImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportingImage(true);
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 55000);
    try {
      const { dataUrl, mimeType } = await compressImageToDataUrl(file, 1280, 0.74);
      const resp = await fetch('/api/extract-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: dataUrl, mimeType }),
        signal: ctrl.signal,
      });

      const rawText = await resp.text();
      let data: {
        error?: string;
        tanggal?: string;
        shift?: string;
        bju?: number | null;
        gs?: number | null;
        items?: Array<{
          plat?: string;
          kerusakan?: string;
          stopTgl?: string;
          stopJam?: string;
          selTgl?: string;
          selJam?: string;
          status?: string;
          lokasi?: string;
          ket?: string;
        }>;
      };
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new Error('Respon server tidak terbaca. Silakan coba ulang atau gunakan Impor Excel.');
      }

      if (!resp.ok || data.error) {
        throw new Error(data.error || 'Gagal mengekstrak tabel dari gambar.');
      }

      const vMap = new Map(vehicles.map((v) => [v.plat.replace(/\s+/g, '').toUpperCase(), v]));
      const extractedItems: StopItem[] = [];
      let skipped = 0;

      for (const raw of data.items || []) {
        const plat = String(raw.plat || '').trim().toUpperCase();
        if (!plat) {
          skipped++;
          continue;
        }
        const stRaw = String(raw.status || '').trim().toUpperCase();
        const veh = vMap.get(plat.replace(/\s+/g, ''));
        extractedItems.push({
          id: makeItemId(),
          plat,
          jenis: veh?.jenis || '',
          kerusakan: String(raw.kerusakan || '').trim(),
          stopTgl: normalizeDate(raw.stopTgl),
          stopJam: normalizeTime(raw.stopJam, ''),
          selTgl: normalizeDate(raw.selTgl),
          selJam: normalizeTime(raw.selJam, ''),
          status: mapUnitStatus(stRaw),
          sub: stRaw === 'NON SGO' ? 'NON SGO' : '',
          lokasi: String(raw.lokasi || veh?.lokasi || '').trim(),
          ket: String(raw.ket || '').trim(),
        });
      }

      const sortedItems = sortItemsChronologically(extractedItems);
      const parsedTanggal = normalizeDate(data.tanggal);
      const parsedShift = (['Pagi', 'Siang', 'Malam'] as const).includes(data.shift as ShiftType)
        ? (data.shift as ShiftType)
        : draft.shift;

      const targetTanggal = parsedTanggal || draft.tanggal;
      const existingSlot = reports.find(
        (r) => r.tanggal === targetTanggal && r.shift === parsedShift
      );
      const nextId = existingSlot?.id || makeReportDocId(targetTanggal, parsedShift);

      const nextDraft: DailyReport = {
        ...draft,
        id: nextId,
        tanggal: targetTanggal,
        shift: parsedShift,
        lokasi: existingSlot?.lokasi || draft.lokasi,
        bju: data.bju !== null && data.bju !== undefined ? safeInt(data.bju) : (existingSlot?.bju ?? draft.bju),
        gs: data.gs !== null && data.gs !== undefined ? safeInt(data.gs) : (existingSlot?.gs ?? draft.gs),
        items: sortedItems,
        createdBy: existingSlot?.createdBy || '',
        createdByName: existingSlot?.createdByName || '',
        createdAt: existingSlot?.createdAt,
      };
      onDraftChange(nextDraft, true);
      setNewStopTgl(nextDraft.tanggal);
      onToast(
        `Ekstrak gambar selesai: ${sortedItems.length} unit tersimpan untuk ${fmtD(
          nextDraft.tanggal
        )} Shift ${nextDraft.shift}${skipped ? `, ${skipped} dilewati` : ''}.`
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        onToast('Waktu ekstraksi gambar habis. Coba gambar yang lebih jelas atau gunakan Excel.');
      } else {
        onToast(err instanceof Error ? err.message : 'Gagal mengekstrak file JPG/PNG.');
      }
    } finally {
      window.clearTimeout(timer);
      setImportingImage(false);
    }
  };

  const handleAddUnit = (e: React.FormEvent) => {
    e.preventDefault();
    const plat = platQuery.trim().toUpperCase();
    if (!plat) {
      onToast('Pilih atau ketik No. Polisi terlebih dahulu.');
      return;
    }
    if (draft.items.some((i) => i.plat.toUpperCase() === plat)) {
      onToast(`Unit ${plat} sudah ada dalam daftar.`);
      return;
    }

    const mappedStatus: UnitStatus = newStatus === 'Non SGO' ? 'Bengkel' : newStatus;
    const item: StopItem = {
      id: makeItemId(),
      plat,
      jenis: newJenis.trim(),
      kerusakan: newKerusakan.trim().toUpperCase(),
      stopTgl: newStopTgl,
      stopJam: newStopJam,
      selTgl: mappedStatus === 'Selesai' && !newSelTgl ? getNow().tanggal : newSelTgl,
      selJam: mappedStatus === 'Selesai' && !newSelJam ? getNow().waktu : newSelJam,
      status: mappedStatus,
      sub: newStatus === 'Non SGO' ? 'NON SGO' : '',
      lokasi: newLokasi.trim(),
      ket: newKet.trim(),
    };

    onDraftChange(
      {
        ...draft,
        items: sortItemsChronologically([...draft.items, item]),
      },
      true
    );

    setPlatQuery('');
    setNewJenis('');
    setNewKerusakan('');
    setNewStopJam('');
    setNewSelTgl('');
    setNewSelJam('');
    setNewLokasi('');
    setNewKet('');
    onToast(`Unit ${plat} ditambahkan & disinkronkan ke Dashboard (${fmtD(draft.tanggal)}).`);
  };

  const handleQuickStatusChange = (itemId: string, nextStatus: UnitStatus) => {
    const now = getNow();
    const nextItems = draft.items.map((it) => {
      if (it.id !== itemId) return it;
      return {
        ...it,
        status: nextStatus,
        sub: nextStatus === 'Selesai' ? '' : it.sub,
        selTgl: nextStatus === 'Selesai' && !it.selTgl ? now.tanggal : it.selTgl,
        selJam: nextStatus === 'Selesai' && !it.selJam ? now.waktu : it.selJam,
      };
    });
    onDraftChange({ ...draft, items: nextItems }, true);
    onToast(
      nextStatus === 'Selesai'
        ? 'Status diubah ke Selesai: unit tetap di laporan & Kendaraan Operasional bertambah.'
        : `Status unit diperbarui ke ${nextStatus}.`
    );
  };

  const handleDeleteItem = (itemId: string) => {
    onDraftChange(
      {
        ...draft,
        items: draft.items.filter((it) => it.id !== itemId),
      },
      true
    );
    onToast('Unit dihapus dari daftar.');
  };

  const handleSaveEditItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    const updated: StopItem = {
      ...editingItem,
      plat: editingItem.plat.trim().toUpperCase(),
      kerusakan: editingItem.kerusakan.trim().toUpperCase(),
    };
    const nextItems = sortItemsChronologically(
      draft.items.map((it) => (it.id === updated.id ? updated : it))
    );
    onDraftChange({ ...draft, items: nextItems }, true);
    setEditingItem(null);
    onToast(`Data unit ${updated.plat} berhasil diperbarui.`);
  };

  const handleSaveReport = async (andExportJpg = false) => {
    if (!draft.lokasi.trim()) {
      onToast('Isi lokasi laporan terlebih dahulu.');
      return;
    }
    if (andExportJpg) setSavingExport(true);
    else setSavingReport(true);

    try {
      await onSaveToHistory(draft);
      if (andExportJpg) {
        await exportReportFile(draft, 'jpg', 'input-export-stage');
        onToast('Laporan tersimpan ke Riwayat Harian & JPG HD diunduh.');
      } else {
        onToast('Laporan tersimpan dan disinkronkan ke Riwayat Laporan Harian.');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal menyimpan laporan.');
    } finally {
      setSavingReport(false);
      setSavingExport(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Impor Laporan Cepat */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Impor Laporan Cepat
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Mendukung file Excel (List Kendaraan Stop Operasional) dan gambar JPG/PNG (ekstrak otomatis dengan urutan bulan 01–12).
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="flex items-center justify-between gap-3 p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 hover:border-blue-500 transition-colors cursor-pointer">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                  Impor File Excel (.xlsx / .xls / .csv)
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  Otomatis membaca kolom NOPOL, STOP OPS, STATUS, BJU & GS
                </p>
              </div>
            </div>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              disabled={importingImage}
              onChange={handleExcelImport}
              className="hidden"
            />
          </label>

          <label className="flex items-center justify-between gap-3 p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 hover:border-blue-500 transition-colors cursor-pointer">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                {importingImage ? <Loader2 className="w-5 h-5 animate-spin" /> : <ImageIcon className="w-5 h-5" />}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                  {importingImage ? 'Mengekstrak tabel dari gambar...' : 'Impor File JPG / PNG (Ekstrak Otomatis)'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  Auto-kompres & urut kronologis bulan 01 ke bulan 12
                </p>
              </div>
            </div>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={importingImage}
              onChange={handleImageImport}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {/* Form Informasi Laporan Harian */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Input Laporan Harian {draft.id && !draft.id.startsWith('draft_') ? '(Tersinkron)' : ''}
            </h2>
            {savedShiftsForDraftDate.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Data tersimpan {fmtD(draft.tanggal)}:
                </span>
                {savedShiftsForDraftDate.map((rep) => {
                  const isActive = rep.shift === draft.shift && rep.tanggal === draft.tanggal;
                  return (
                    <button
                      key={rep.id}
                      type="button"
                      onClick={() => handleSwitchDateOrShift(rep.tanggal, rep.shift)}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-400'
                      }`}
                    >
                      Shift {rep.shift} ({(rep.items || []).length} unit)
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onResetDraft}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Laporan Baru
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Tanggal</label>
            <input
              type="date"
              value={draft.tanggal}
              onChange={(e) => handleSwitchDateOrShift(e.target.value, draft.shift)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Waktu</label>
            <input
              type="time"
              value={draft.waktu}
              onChange={(e) => onDraftChange({ ...draft, waktu: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Shift</label>
            <select
              value={draft.shift}
              onChange={(e) => handleSwitchDateOrShift(draft.tanggal, e.target.value as ShiftType)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            >
              <option value="Pagi">Pagi</option>
              <option value="Siang">Siang</option>
              <option value="Malam">Malam</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Lokasi</label>
            <input
              type="text"
              value={draft.lokasi}
              onChange={(e) => onDraftChange({ ...draft, lokasi: e.target.value })}
              placeholder="mis. Pool Pusat"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Kendaraan BJU
            </label>
            <input
              type="number"
              min={0}
              value={draft.bju}
              onChange={(e) => onDraftChange({ ...draft, bju: safeInt(e.target.value) })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Kendaraan GS BJU
            </label>
            <input
              type="number"
              min={0}
              value={draft.gs}
              onChange={(e) => onDraftChange({ ...draft, gs: safeInt(e.target.value) })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white tabular-nums"
            />
          </div>
        </div>
      </div>

      {/* Tambah Tugas Perbaikan Unit */}
      <form
        onSubmit={handleAddUnit}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5"
      >
        <h2 className="text-base font-bold text-slate-900 dark:text-white mb-4">
          Tambah Tugas Perbaikan Unit
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* No. Polisi Combobox backed by Database Kendaraan */}
          <div className="relative">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              No. Polisi (dari Database Kendaraan)
            </label>
            <div className="relative">
              <input
                type="text"
                value={platQuery}
                onFocus={() => setShowPlatDropdown(true)}
                onBlur={() => setTimeout(() => setShowPlatDropdown(false), 180)}
                onChange={(e) => {
                  const val = e.target.value;
                  setPlatQuery(val);
                  setShowPlatDropdown(true);
                  const exact = vehicles.find((v) => v.plat.toLowerCase() === val.trim().toLowerCase());
                  if (exact) {
                    setNewJenis(exact.jenis || '');
                    if (!newLokasi) setNewLokasi(exact.lokasi || '');
                  }
                }}
                placeholder="Cari / ketik No. Polisi..."
                className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white uppercase"
              />
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            </div>

            {showPlatDropdown && matchingVehicles.length > 0 && (
              <div className="absolute z-20 mt-1 w-full max-h-52 overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg py-1">
                {matchingVehicles.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onMouseDown={() => handleSelectVehicle(v)}
                    className="w-full px-3 py-2 text-left text-xs hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2"
                  >
                    <span className="font-bold text-slate-900 dark:text-white">{v.plat}</span>
                    <span className="text-slate-500 dark:text-slate-400 truncate">
                      {v.jenis || '-'} {v.lokasi ? `· ${v.lokasi}` : ''}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Jenis Kendaraan
            </label>
            <input
              type="text"
              value={newJenis}
              onChange={(e) => setNewJenis(e.target.value)}
              placeholder="Otomatis terisi dari DB"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Kerusakan
            </label>
            <input
              type="text"
              value={newKerusakan}
              onChange={(e) => setNewKerusakan(e.target.value)}
              placeholder="mis. MALFUNGSI AC / REM / BAN"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Tanggal Stop Ops
            </label>
            <input
              type="date"
              value={newStopTgl}
              onChange={(e) => setNewStopTgl(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Jam Stop Ops
            </label>
            <input
              type="time"
              value={newStopJam}
              onChange={(e) => setNewStopJam(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Tanggal Selesai
            </label>
            <input
              type="date"
              value={newSelTgl}
              onChange={(e) => setNewSelTgl(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Jam Selesai
            </label>
            <input
              type="time"
              value={newSelJam}
              onChange={(e) => setNewSelJam(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Status
            </label>
            <select
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value as 'Bengkel' | 'Non SGO' | 'Asuransi' | 'Selesai')}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            >
              <option value="Bengkel">Bengkel</option>
              <option value="Non SGO">Non SGO</option>
              <option value="Asuransi">Asuransi</option>
              <option value="Selesai">Selesai</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Lokasi Unit
            </label>
            <input
              type="text"
              value={newLokasi}
              onChange={(e) => setNewLokasi(e.target.value)}
              placeholder="mis. Pool Pusat / Bengkel"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Keterangan
            </label>
            <input
              type="text"
              value={newKet}
              onChange={(e) => setNewKet(e.target.value)}
              placeholder="Catatan tambahan perbaikan"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Tambah Unit ke Daftar
          </button>
        </div>
      </form>

      {/* Daftar Unit Stop Operasional with Edit & Status */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Daftar Unit Stop Operasional
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Bengkel: {calc.bengkel} · Asuransi: {calc.asuransi} · Selesai: {calc.selesai} · Siap Operasional: {calc.operasional}
            </p>
          </div>

          {canDelete && draft.items.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onDraftChange({ ...draft, items: [] }, !draft.id.startsWith('draft_'));
                onToast('Seluruh daftar unit pada form saat ini dikosongkan.');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Kosongkan Daftar Unit
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-3 font-semibold">No</th>
                <th className="py-2.5 px-3 font-semibold">No. Polisi</th>
                <th className="py-2.5 px-3 font-semibold">Kerusakan</th>
                <th className="py-2.5 px-3 font-semibold">Stop Ops</th>
                <th className="py-2.5 px-3 font-semibold">Selesai</th>
                <th className="py-2.5 px-3 font-semibold">Status</th>
                <th className="py-2.5 px-3 font-semibold">Lokasi</th>
                <th className="py-2.5 px-3 font-semibold">Keterangan</th>
                <th className="py-2.5 px-3 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {draft.items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    Belum ada unit dalam daftar. Tambahkan unit di atas atau impor dari Excel / Gambar.
                  </td>
                </tr>
              ) : (
                draft.items.map((item, idx) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-3 tabular-nums text-slate-500">{idx + 1}</td>
                    <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      {item.plat}
                      {item.jenis && (
                        <span className="block text-[11px] font-normal text-slate-400">{item.jenis}</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">{item.kerusakan || '-'}</td>
                    <td className="py-2.5 px-3 tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {fmtD(item.stopTgl)} {item.stopJam}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {fmtD(item.selTgl)} {item.selJam}
                    </td>
                    <td className="py-2.5 px-3">
                      <select
                        value={item.status}
                        onChange={(e) => handleQuickStatusChange(item.id, e.target.value as UnitStatus)}
                        className={`px-2 py-1 rounded-md border text-xs font-semibold focus:outline-none ${
                          item.status === 'Selesai'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : item.status === 'Asuransi'
                            ? 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300'
                            : 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300'
                        }`}
                      >
                        <option value="Bengkel">Bengkel</option>
                        <option value="Asuransi">Asuransi</option>
                        <option value="Selesai">Selesai</option>
                      </select>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{item.lokasi || '-'}</td>
                    <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400">{item.ket || '-'}</td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingItem({ ...item })}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" />
                          Edit
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => handleDeleteItem(item.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-red-200 dark:border-red-900 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            Hapus
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Ringkasan & Aksi Simpan */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-5">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-[11px] text-slate-500">BJU</p>
            <p className="text-xl font-bold text-slate-900 dark:text-white tabular-nums">{calc.bju}</p>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-[11px] text-slate-500">GS BJU</p>
            <p className="text-xl font-bold text-slate-900 dark:text-white tabular-nums">{calc.gs}</p>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-[11px] text-slate-500">Bengkel</p>
            <p className="text-xl font-bold text-amber-600 tabular-nums">{calc.bengkel}</p>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-[11px] text-slate-500">Asuransi</p>
            <p className="text-xl font-bold text-blue-600 tabular-nums">{calc.asuransi}</p>
          </div>
          <div className="col-span-2 sm:col-span-1 p-3 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900">
            <p className="text-[11px] font-semibold text-blue-700 dark:text-blue-300">Operasional</p>
            <p className="text-xl font-extrabold text-blue-700 dark:text-blue-200 tabular-nums">
              {calc.operasional}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={savingReport || savingExport}
            onClick={() => handleSaveReport(false)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            {savingReport ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Simpan & Sinkronkan ke Riwayat
          </button>

          <button
            type="button"
            disabled={savingReport || savingExport}
            onClick={() => handleSaveReport(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            {savingExport ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
            Simpan & Unduh JPG HD
          </button>
        </div>
      </div>

      {/* Hapus Data per Shift & Tanggal / Hapus Semua Data */}
      {canDelete && (
        <div className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/70 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Hapus Data Laporan (Per Tanggal & Shift / Semua Data)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Hapus data tersimpan & draft aktif berdasarkan tanggal dan shift tertentu, atau hapus seluruh data laporan ({reports.length} laporan tersimpan).
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Pilih Tanggal
              </label>
              <input
                type="date"
                value={delDate}
                onChange={(e) => {
                  setDelDate(e.target.value);
                  setConfirmDeleteMode('none');
                }}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Pilih Shift
              </label>
              <select
                value={delShift}
                onChange={(e) => {
                  setDelShift(e.target.value as 'ALL' | ShiftType);
                  setConfirmDeleteMode('none');
                }}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
              >
                <option value="ALL">Semua Shift (Pagi, Siang, Malam)</option>
                <option value="Pagi">Shift Pagi</option>
                <option value="Siang">Shift Siang</option>
                <option value="Malam">Shift Malam</option>
              </select>
            </div>

            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
              Cocok: <span className="font-bold text-slate-900 dark:text-white">{matchingDeleteCount}</span> laporan
              {matchingDraftForDelete ? ' + draft aktif' : ''}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {confirmDeleteMode === 'dateShift' ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={deletingData}
                  onClick={async () => {
                    setDeletingData(true);
                    try {
                      await onDeleteByDateShift(delDate, delShift);
                      setConfirmDeleteMode('none');
                    } catch (err) {
                      onToast(err instanceof Error ? err.message : 'Gagal menghapus data tanggal & shift.');
                    } finally {
                      setDeletingData(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                >
                  {deletingData ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  Ya, Hapus Data {fmtD(delDate)} ({delShift === 'ALL' ? 'Semua Shift' : delShift})
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteMode('none')}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Batal
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={deletingData || (matchingDeleteCount === 0 && !matchingDraftForDelete)}
                onClick={() => setConfirmDeleteMode('dateShift')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 text-xs font-semibold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Hapus Data per Tanggal & Shift
              </button>
            )}

            {confirmDeleteMode === 'all' ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={deletingData}
                  onClick={async () => {
                    setDeletingData(true);
                    try {
                      await onDeleteAllReports();
                      setConfirmDeleteMode('none');
                    } catch (err) {
                      onToast(err instanceof Error ? err.message : 'Gagal menghapus semua data laporan.');
                    } finally {
                      setDeletingData(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-700 hover:bg-red-800 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                >
                  {deletingData ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  Konfirmasi: Hapus Semua Data ({reports.length} Laporan & Draft)
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteMode('none')}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Batal
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={deletingData}
                onClick={() => setConfirmDeleteMode('all')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Hapus Semua Data
              </button>
            )}
          </div>
        </div>
      )}

      {/* Edit Item Modal */}
      {editingItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-lg overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Edit Data Unit: {editingItem.plat}
              </h3>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditItem} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    No. Polisi
                  </label>
                  <input
                    type="text"
                    value={editingItem.plat}
                    onChange={(e) => setEditingItem({ ...editingItem, plat: e.target.value.toUpperCase() })}
                    required
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Jenis Kendaraan
                  </label>
                  <input
                    type="text"
                    value={editingItem.jenis}
                    onChange={(e) => setEditingItem({ ...editingItem, jenis: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Kerusakan
                  </label>
                  <input
                    type="text"
                    value={editingItem.kerusakan}
                    onChange={(e) => setEditingItem({ ...editingItem, kerusakan: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Tanggal Stop Ops
                  </label>
                  <input
                    type="date"
                    value={editingItem.stopTgl}
                    onChange={(e) => setEditingItem({ ...editingItem, stopTgl: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Jam Stop Ops
                  </label>
                  <input
                    type="time"
                    value={editingItem.stopJam}
                    onChange={(e) => setEditingItem({ ...editingItem, stopJam: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Tanggal Selesai
                  </label>
                  <input
                    type="date"
                    value={editingItem.selTgl}
                    onChange={(e) => setEditingItem({ ...editingItem, selTgl: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Jam Selesai
                  </label>
                  <input
                    type="time"
                    value={editingItem.selJam}
                    onChange={(e) => setEditingItem({ ...editingItem, selJam: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Status
                  </label>
                  <select
                    value={editingItem.status}
                    onChange={(e) => setEditingItem({ ...editingItem, status: e.target.value as UnitStatus })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="Bengkel">Bengkel</option>
                    <option value="Asuransi">Asuransi</option>
                    <option value="Selesai">Selesai</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Label Tambahan (mis. NON SGO)
                  </label>
                  <input
                    type="text"
                    value={editingItem.sub}
                    onChange={(e) => setEditingItem({ ...editingItem, sub: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Lokasi Unit
                  </label>
                  <input
                    type="text"
                    value={editingItem.lokasi}
                    onChange={(e) => setEditingItem({ ...editingItem, lokasi: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Keterangan
                  </label>
                  <input
                    type="text"
                    value={editingItem.ket}
                    onChange={(e) => setEditingItem({ ...editingItem, ket: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  <Check className="w-3.5 h-3.5" />
                  Simpan Edit
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Hidden export stage */}
      <div
        id="input-export-stage"
        aria-hidden="true"
        style={{ position: 'fixed', left: '-10000px', top: 0, pointerEvents: 'none' }}
      >
        <ReportSheet report={draft} />
      </div>
    </div>
  );
};
