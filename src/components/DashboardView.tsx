import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Printer,
  Wrench,
  ShieldAlert,
} from 'lucide-react';
import type { DailyReport, ShiftType, StopItem, Vehicle } from '../types/fleet';
import {
  calcReport,
  exportReportsToExcel,
  fmtD,
  getNow,
  longD,
  sortItemsChronologically,
} from '../lib/fleetUtils';
import { exportReportFile, ReportSheet } from './ReportSheet';

interface DashboardViewProps {
  reports: DailyReport[];
  draftReport: DailyReport;
  vehicles: Vehicle[];
  selectedDate: string;
  onDateChange: (date: string) => void;
  onToast: (msg: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  reports,
  draftReport,
  vehicles,
  selectedDate,
  onDateChange,
  onToast,
}) => {
  const [selectedShift, setSelectedShift] = useState<'ALL' | ShiftType>('ALL');
  const [exportOpen, setExportOpen] = useState(false);
  const [exportingFmt, setExportingFmt] = useState<string | null>(null);

  const shiftRank = (s: ShiftType): number => (s === 'Pagi' ? 1 : s === 'Siang' ? 2 : 3);

  const allDayReports = useMemo(() => {
    const matching = reports.filter((r) => r.tanggal === selectedDate);
    const draftValid =
      draftReport.tanggal === selectedDate &&
      (draftReport.items.length > 0 ||
        draftReport.bju > 0 ||
        draftReport.gs > 0 ||
        !draftReport.id.startsWith('draft_'));

    const combined = [...matching];
    if (draftValid) {
      const idx = combined.findIndex(
        (r) => r.id === draftReport.id || (r.tanggal === draftReport.tanggal && r.shift === draftReport.shift)
      );
      if (idx >= 0) combined[idx] = draftReport;
      else combined.push(draftReport);
    }
    return combined.sort((a, b) => {
      const sr = shiftRank(a.shift) - shiftRank(b.shift);
      if (sr !== 0) return sr;
      return (a.waktu || '').localeCompare(b.waktu || '');
    });
  }, [reports, draftReport, selectedDate]);

  const savedDates = useMemo(() => {
    const set = new Set<string>();
    for (const r of reports) {
      if (r.tanggal) set.add(r.tanggal);
    }
    if (
      draftReport.tanggal &&
      (draftReport.items.length > 0 || draftReport.bju > 0 || draftReport.gs > 0 || !draftReport.id.startsWith('draft_'))
    ) {
      set.add(draftReport.tanggal);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [reports, draftReport]);

  const dayReports = useMemo(() => {
    if (selectedShift !== 'ALL') {
      return allDayReports.filter((r) => r.shift === selectedShift);
    }
    return allDayReports;
  }, [allDayReports, selectedShift]);

  // Integrate active draft live with saved reports for selectedDate
  const activeReport: DailyReport = useMemo(() => {
    if (dayReports.length > 0) {
      if (dayReports.length === 1) {
        const single = dayReports[0];
        return {
          ...single,
          items: sortItemsChronologically(single.items || []),
        };
      }
      // Ascending order so newer shifts overwrite older statuses for the same vehicle
      const sorted = [...dayReports].sort((a, b) => {
        const sr = shiftRank(a.shift) - shiftRank(b.shift);
        if (sr !== 0) return sr;
        return (a.waktu || '').localeCompare(b.waktu || '');
      });
      const latest = sorted[sorted.length - 1];
      const latestBju = [...sorted].reverse().find((r) => r.bju > 0)?.bju ?? latest.bju;
      const latestGs = [...sorted].reverse().find((r) => r.gs > 0)?.gs ?? latest.gs;

      const itemMap = new Map<string, StopItem>();
      for (const r of sorted) {
        for (const it of r.items || []) {
          itemMap.set(`${it.plat}__${it.stopTgl}`, it);
        }
      }

      return {
        ...latest,
        bju: latestBju,
        gs: latestGs,
        shift: selectedShift === 'ALL' ? latest.shift : selectedShift,
        items: sortItemsChronologically(Array.from(itemMap.values())),
      };
    }

    return {
      id: 'empty',
      tanggal: selectedDate,
      waktu: getNow().waktu,
      lokasi: draftReport.lokasi || 'Semua Lokasi',
      shift: selectedShift === 'ALL' ? 'Malam' : selectedShift,
      bju: 0,
      gs: 0,
      items: [],
      createdBy: '',
      updatedBy: '',
    };
  }, [dayReports, draftReport.lokasi, selectedDate, selectedShift]);

  const sheetShiftBanner = useMemo(() => {
    if (selectedShift === 'ALL' && allDayReports.length > 1) {
      const uniqueShifts = Array.from(new Set(allDayReports.map((r) => r.shift.toUpperCase())));
      return `SHIFT ${uniqueShifts.join(' / ')} (${activeReport.waktu || '00:00'})`;
    }
    return undefined;
  }, [selectedShift, allDayReports, activeReport.waktu]);

  const calc = useMemo(() => calcReport(activeReport), [activeReport]);

  // 7-day readiness trend ending on selectedDate
  const trendData = useMemo(() => {
    const baseDate = new Date(`${selectedDate}T00:00:00`);
    const days: Array<{ date: string; label: string; operasional: number; perbaikan: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(baseDate);
      d.setDate(d.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      const label = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
      const match = reports.filter((r) => r.tanggal === iso);
      if (match.length > 0) {
        const sorted = [...match].sort((a, b) => {
          const sr = shiftRank(a.shift) - shiftRank(b.shift);
          if (sr !== 0) return sr;
          return (a.waktu || '').localeCompare(b.waktu || '');
        });
        const latest = sorted[sorted.length - 1];
        const latestBju = [...sorted].reverse().find((r) => r.bju > 0)?.bju ?? latest.bju;
        const latestGs = [...sorted].reverse().find((r) => r.gs > 0)?.gs ?? latest.gs;
        const itemMap = new Map<string, StopItem>();
        for (const r of sorted) {
          for (const it of r.items || []) {
            itemMap.set(`${it.plat}__${it.stopTgl}`, it);
          }
        }
        const c = calcReport({ bju: latestBju, gs: latestGs, items: Array.from(itemMap.values()) });
        days.push({
          date: iso,
          label,
          operasional: c.operasional,
          perbaikan: c.bengkel + c.asuransi,
        });
      } else if (draftReport.tanggal === iso) {
        const c = calcReport(draftReport);
        days.push({
          date: iso,
          label,
          operasional: c.operasional,
          perbaikan: c.bengkel + c.asuransi,
        });
      } else {
        days.push({ date: iso, label, operasional: 0, perbaikan: 0 });
      }
    }
    return days;
  }, [reports, draftReport, selectedDate]);

  const maxTrend = Math.max(10, ...trendData.map((d) => d.operasional + d.perbaikan));
  const totalFleet = Math.max(1, calc.bju + calc.gs);
  const readyPct = Math.round((calc.operasional / totalFleet) * 100);

  const handleExport = async (fmt: 'jpg' | 'png' | 'pdf' | 'xlsx') => {
    setExportOpen(false);
    setExportingFmt(fmt.toUpperCase());
    try {
      if (fmt === 'xlsx') {
        exportReportsToExcel([activeReport], `laporan-harian_${activeReport.tanggal}.xlsx`);
        onToast('File Excel berhasil diunduh.');
      } else {
        await exportReportFile(activeReport, fmt, 'dashboard-export-stage');
        onToast(`File ${fmt.toUpperCase()} ${fmt !== 'pdf' ? 'HD ' : ''}berhasil diunduh.`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal mengekspor laporan.');
    } finally {
      setExportingFmt(null);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const bengkelItems = (activeReport.items || []).filter((i) => i.status === 'Bengkel');
  const asuransiItems = (activeReport.items || []).filter((i) => i.status === 'Asuransi');
  const selesaiItems = (activeReport.items || []).filter((i) => i.status === 'Selesai');

  return (
    <div className="space-y-6 print-container">
      {/* Top Analytics Header with Date Filter, Export & Print Action Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 print-card space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
              Dashboard Kesiapan Operasional Armada
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {longD(selectedDate)} ·{' '}
              {selectedShift === 'ALL'
                ? allDayReports.length > 1
                  ? `Gabungan ${allDayReports.length} Shift (${allDayReports.map((r) => r.shift).join(', ')})`
                  : `Shift ${activeReport.shift}`
                : `Shift ${selectedShift}`}{' '}
              · {dayReports.length > 0 ? `${dayReports.length} laporan tersimpan` : 'Belum ada data'}
            </p>
          </div>

          {/* Top-Right Action Bar */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0 no-print">
            <div className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
              <Calendar className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => onDateChange(e.target.value)}
                aria-label="Filter tanggal dashboard"
                className="bg-transparent text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none tabular-nums"
              />
            </div>

            <select
              value={selectedShift}
              onChange={(e) => setSelectedShift(e.target.value as 'ALL' | ShiftType)}
              aria-label="Filter shift"
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none"
            >
              <option value="ALL">Semua Shift</option>
              <option value="Pagi">Shift Pagi</option>
              <option value="Siang">Shift Siang</option>
              <option value="Malam">Shift Malam</option>
            </select>

            <div className="relative">
              <button
                type="button"
                disabled={exportingFmt !== null}
                onClick={() => setExportOpen((v) => !v)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {exportingFmt ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                    Menyiapkan {exportingFmt}...
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    Export
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                  </>
                )}
              </button>

              {exportOpen && (
                <div
                  onMouseLeave={() => setExportOpen(false)}
                  className="absolute right-0 mt-1.5 w-48 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-lg py-1.5 z-30"
                >
                  <button
                    type="button"
                    onClick={() => handleExport('jpg')}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-800 text-left"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-blue-600" />
                    Unduh JPG HD (1600×1334)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport('png')}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-800 text-left"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-emerald-600" />
                    Unduh PNG HD (1600×1334)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport('pdf')}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-800 text-left"
                  >
                    <FileText className="w-3.5 h-3.5 text-rose-600" />
                    Unduh PDF (A4 Landscape)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport('xlsx')}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-800 text-left"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                    Unduh Excel (.xlsx)
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
          </div>
        </div>

        {(savedDates.length > 0 || allDayReports.length > 0) && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 no-print">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
                Shift {fmtD(selectedDate)}:
              </span>
              <button
                type="button"
                onClick={() => setSelectedShift('ALL')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                  selectedShift === 'ALL'
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-400'
                }`}
              >
                Semua ({allDayReports.length})
              </button>
              {(['Pagi', 'Siang', 'Malam'] as const).map((sh) => {
                const match = allDayReports.find((r) => r.shift === sh);
                const active = selectedShift === sh;
                return (
                  <button
                    key={sh}
                    type="button"
                    onClick={() => setSelectedShift(sh)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : match
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 hover:border-blue-400'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-400'
                    }`}
                  >
                    {sh}
                    {match ? ` (${(match.items || []).length})` : ''}
                  </button>
                );
              })}
            </div>

            {savedDates.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
                  Tanggal Tersimpan:
                </span>
                {savedDates.slice(0, 8).map((dt) => (
                  <button
                    key={dt}
                    type="button"
                    onClick={() => onDateChange(dt)}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium border tabular-nums transition-colors cursor-pointer ${
                      dt === selectedDate
                        ? 'bg-slate-900 dark:bg-white border-slate-900 dark:border-white text-white dark:text-slate-900 font-semibold'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-400'
                    }`}
                  >
                    {fmtD(dt)}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 print-card">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Kendaraan BJU</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1.5 tabular-nums font-mono-tabular">
            {calc.bju}
          </p>
          <p className="text-xs text-slate-400 mt-1">Armada utama</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 print-card">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Kendaraan GS BJU</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1.5 tabular-nums font-mono-tabular">
            {calc.gs}
          </p>
          <p className="text-xs text-slate-400 mt-1">Unit cadangan</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 print-card">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Perbaikan Bengkel</p>
          <p className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1.5 tabular-nums font-mono-tabular">
            {calc.bengkel}
          </p>
          <p className="text-xs text-slate-400 mt-1">Unit aktif di bengkel</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 print-card">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Perbaikan Asuransi</p>
          <p className="text-2xl font-bold text-blue-600 dark:text-blue-400 mt-1.5 tabular-nums font-mono-tabular">
            {calc.asuransi}
          </p>
          <p className="text-xs text-slate-400 mt-1">Unit klaim asuransi</p>
        </div>

        <div className="col-span-2 sm:col-span-1 bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 rounded-xl p-4 print-card">
          <p className="text-xs font-semibold text-blue-700 dark:text-blue-300">Siap Operasional</p>
          <p className="text-2xl font-extrabold text-blue-700 dark:text-blue-200 mt-1.5 tabular-nums font-mono-tabular">
            {calc.operasional}
          </p>
          <p className="text-xs text-blue-600/80 dark:text-blue-400 mt-1 tabular-nums">
            {readyPct}% rasio kesiapan · {calc.selesai} selesai
          </p>
        </div>
      </div>

      {/* Analytics Row: 7-Day Trend + Fleet Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 print-card">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Tren Kesiapan Operasional (7 Hari Terakhir)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Perbandingan unit siap operasional vs unit perbaikan hingga {fmtD(selectedDate)}
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 inline-block" /> Operasional
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" /> Perbaikan
              </span>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-2.5 items-end h-40 pt-4">
            {trendData.map((d) => {
              const opH = Math.round((d.operasional / maxTrend) * 100);
              const repH = Math.round((d.perbaikan / maxTrend) * 100);
              const isSelected = d.date === selectedDate;
              return (
                <button
                  key={d.date}
                  type="button"
                  onClick={() => onDateChange(d.date)}
                  className={`flex flex-col items-center h-full justify-end group cursor-pointer rounded-lg p-1 transition-colors ${
                    isSelected ? 'bg-blue-50/70 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="w-full max-w-10 flex items-end justify-center gap-1 flex-1">
                    <div
                      style={{ height: `${Math.max(4, opH)}%` }}
                      title={`Operasional: ${d.operasional}`}
                      className="w-1/2 bg-blue-600 dark:bg-blue-500 rounded-t-sm transition-all"
                    />
                    <div
                      style={{ height: `${Math.max(2, repH)}%` }}
                      title={`Perbaikan: ${d.perbaikan}`}
                      className="w-1/2 bg-amber-500 rounded-t-sm transition-all"
                    />
                  </div>
                  <span className="mt-2 text-[11px] font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                    {d.label}
                  </span>
                  <span className="text-[10px] text-slate-400 tabular-nums">
                    {d.operasional}/{d.perbaikan}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between print-card">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Ringkasan Sistem</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Status sinkronisasi data armada real-time
            </p>

            <div className="mt-5 space-y-3">
              <div className="flex items-center justify-between text-xs py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Database Kendaraan</span>
                <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                  {vehicles.length} unit
                </span>
              </div>
              <div className="flex items-center justify-between text-xs py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Laporan Tersimpan</span>
                <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                  {reports.length} laporan
                </span>
              </div>
              <div className="flex items-center justify-between text-xs py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Unit Selesai Hari Ini</span>
                <span className="font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {calc.selesai} unit
                </span>
              </div>
              <div className="flex items-center justify-between text-xs py-2">
                <span className="text-slate-500 dark:text-slate-400">Lokasi Laporan</span>
                <span className="font-semibold text-slate-900 dark:text-white truncate max-w-36">
                  {activeReport.lokasi || '-'}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-slate-500 dark:text-slate-400">Kesiapan Armada</span>
              <span className="font-bold text-slate-900 dark:text-white tabular-nums">{readyPct}%</span>
            </div>
            <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-600 rounded-full transition-all"
                style={{ width: `${Math.min(100, Math.max(0, readyPct))}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Separated Status Summary Table (Bengkel / Asuransi / Selesai) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 print-card">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Daftar Unit Stop Operasional ({fmtD(selectedDate)})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Unit berstatus Selesai tetap tercatat di laporan dan otomatis menambah jumlah Kendaraan Operasional.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs font-medium">
            <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400 tabular-nums">
              <Wrench className="w-3.5 h-3.5" /> Bengkel: {bengkelItems.length}
            </span>
            <span className="inline-flex items-center gap-1.5 text-blue-700 dark:text-blue-400 tabular-nums">
              <ShieldAlert className="w-3.5 h-3.5" /> Asuransi: {asuransiItems.length}
            </span>
            <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 tabular-nums">
              <CheckCircle2 className="w-3.5 h-3.5" /> Selesai: {selesaiItems.length}
            </span>
          </div>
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
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {activeReport.items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    Tidak ada unit stop operasional pada tanggal {fmtD(selectedDate)}.
                  </td>
                </tr>
              ) : (
                activeReport.items.map((item, idx) => (
                  <tr key={item.id || idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-3 tabular-nums text-slate-500">{idx + 1}</td>
                    <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      {item.plat}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">{item.kerusakan || '-'}</td>
                    <td className="py-2.5 px-3 tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {fmtD(item.stopTgl)} {item.stopJam}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {fmtD(item.selTgl)} {item.selJam}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          item.status === 'Selesai'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : item.status === 'Asuransi'
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {item.sub || item.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{item.lokasi || '-'}</td>
                    <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400">{item.ket || '-'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Printable & Preview Sheet */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 print-card">
        <div className="flex items-center justify-between mb-3 no-print">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Pratinjau Lembar Serah Terima (Siap Cetak A4 & Export HD)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Format terstruktur 1600×1334 px untuk JPG HD, PNG HD, PDF, dan Print Landscape.
            </p>
          </div>
        </div>
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg print-sheet-wrapper">
          <ReportSheet report={activeReport} shiftBanner={sheetShiftBanner} />
        </div>
      </div>

      {/* Hidden high-precision export stage */}
      <div
        id="dashboard-export-stage"
        aria-hidden="true"
        style={{ position: 'fixed', left: '-10000px', top: 0, pointerEvents: 'none' }}
      >
        <ReportSheet report={activeReport} shiftBanner={sheetShiftBanner} />
      </div>
    </div>
  );
};
