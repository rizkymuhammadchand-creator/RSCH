import * as XLSX from 'xlsx';
import type { DailyReport, ReportCalc, ShiftType, StopItem, UnitStatus, Vehicle } from '../types/fleet';

export const BOOTSTRAP_ADMIN_EMAIL = 'rizkymuhammadchand@gmail.com';

const BULAN_FULL = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];
const BULAN_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

const MON_MAP: Record<string, number> = {
  jan: 1, januari: 1, january: 1,
  feb: 2, peb: 2, februari: 2, february: 2,
  mar: 3, maret: 3, march: 3,
  apr: 4, april: 4,
  mei: 5, may: 5,
  jun: 6, juni: 6, june: 6,
  jul: 7, juli: 7, july: 7,
  agu: 8, agt: 8, aug: 8, agustus: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  okt: 10, oct: 10, oktober: 10, october: 10,
  nov: 11, nop: 11, november: 11,
  des: 12, dec: 12, desember: 12, december: 12,
};

export function pad2(n: number | string): string {
  return String(n).padStart(2, '0');
}

export function getNow(): { tanggal: string; waktu: string } {
  const d = new Date();
  return {
    tanggal: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,
    waktu: `${pad2(d.getHours())}:${pad2(d.getMinutes())}`,
  };
}

export function safeInt(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? Math.max(0, Math.round(val)) : 0;
  const cleaned = String(val ?? '0').replace(/[^\d-]/g, '');
  const n = parseInt(cleaned, 10);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

export function normalizeTime(val: unknown, fallback = ''): string {
  if (val === null || val === undefined || val === '') return fallback;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return `${pad2(val.getHours())}:${pad2(val.getMinutes())}`;
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    const frac = val >= 1 ? val % 1 : val;
    if (frac >= 0 && frac < 1) {
      const totalMins = Math.round(frac * 24 * 60);
      const hh = Math.floor(totalMins / 60) % 24;
      const mm = totalMins % 60;
      return `${pad2(hh)}:${pad2(mm)}`;
    }
  }
  const s = String(val).trim();
  if (!s) return fallback;
  if (/^\d+(\.\d+)?$/.test(s)) {
    const frac = parseFloat(s);
    if (frac >= 0 && frac < 1) {
      const totalMins = Math.round(frac * 24 * 60);
      const hh = Math.floor(totalMins / 60) % 24;
      const mm = totalMins % 60;
      return `${pad2(hh)}:${pad2(mm)}`;
    }
  }
  const m = s.match(/(\d{1,2})[:.](\d{2})/);
  if (!m) return fallback;
  const hh = Math.min(23, Math.max(0, parseInt(m[1], 10)));
  const mm = Math.min(59, Math.max(0, parseInt(m[2], 10)));
  return `${pad2(hh)}:${pad2(mm)}`;
}

export function normalizeDate(val: unknown): string {
  if (val === null || val === undefined || val === '') return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return `${val.getFullYear()}-${pad2(val.getMonth() + 1)}-${pad2(val.getDate())}`;
  }
  if (typeof val === 'number' && Number.isFinite(val) && val > 20000 && val < 90000) {
    const utcDays = Math.floor(val - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(d.getTime())) {
      return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
    }
  }
  const s = String(val).replace(/^\uFEFF/, '').trim();
  if (!s) return '';

  const isoMatch = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (isoMatch) {
    const m = parseInt(isoMatch[2], 10);
    const d = parseInt(isoMatch[3], 10);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${isoMatch[1]}-${pad2(m)}-${pad2(d)}`;
    }
  }

  const dmyMatch = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[2], 10);
    const year = dmyMatch[3].length === 2 ? `20${dmyMatch[3]}` : dmyMatch[3];
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
    if (day >= 1 && day <= 12 && month >= 1 && month <= 31) {
      return `${year}-${pad2(day)}-${pad2(month)}`;
    }
  }

  const textMatch = s.match(/(\d{1,2})\s+([A-Za-z]+)\.?,?\s+(\d{4})/);
  if (textMatch) {
    const mon = MON_MAP[textMatch[2].toLowerCase()];
    if (mon) {
      return `${textMatch[3]}-${pad2(mon)}-${pad2(textMatch[1])}`;
    }
  }

  return '';
}

export function fmtD(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export function shortD(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '';
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return `${pad2(d.getDate())} ${BULAN_SHORT[d.getMonth()]} ${d.getFullYear()}`;
}

export function longD(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '';
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return `${HARI[d.getDay()]}, ${d.getDate()} ${BULAN_FULL[d.getMonth()]} ${d.getFullYear()}`;
}

export function calcDowntimeLimit(jam: string): string {
  if (!/^\d{2}:\d{2}$/.test(jam || '')) return '';
  const [h, m] = jam.split(':').map(Number);
  return `${pad2((h + 4) % 24)}:${pad2(m)}`;
}

export function mapUnitStatus(raw: string): UnitStatus {
  const s = String(raw || '').trim().toUpperCase();
  if (s.includes('SELESAI') || s === 'DONE' || s === 'OK' || s.includes('SIAP') || s === 'READY') {
    return 'Selesai';
  }
  if (s.includes('ASUR')) return 'Asuransi';
  return 'Bengkel';
}

export function calcReport(report: Pick<DailyReport, 'bju' | 'gs' | 'items'>): ReportCalc {
  const bju = safeInt(report.bju);
  const gs = safeInt(report.gs);
  const items = report.items || [];
  const bengkel = items.filter((i) => i.status === 'Bengkel').length;
  const asuransi = items.filter((i) => i.status === 'Asuransi').length;
  const selesai = items.filter((i) => i.status === 'Selesai').length;
  const operasional = Math.max(0, bju + gs - bengkel - asuransi);
  return { bengkel, asuransi, selesai, operasional, bju, gs };
}

/**
 * Sorts items chronologically so month 01 comes before month 12.
 */
export function sortItemsChronologically(items: StopItem[]): StopItem[] {
  return [...items].sort((a, b) => {
    const da = a.stopTgl && /^\d{4}-\d{2}-\d{2}$/.test(a.stopTgl) ? a.stopTgl : '9999-99-99';
    const db = b.stopTgl && /^\d{4}-\d{2}-\d{2}$/.test(b.stopTgl) ? b.stopTgl : '9999-99-99';
    if (da !== db) return da.localeCompare(db);
    const ja = a.stopJam || '99:99';
    const jb = b.stopJam || '99:99';
    if (ja !== jb) return ja.localeCompare(jb);
    return (a.plat || '').localeCompare(b.plat || '');
  });
}

export function makeItemId(): string {
  return `it_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function makeDocId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function makeVehicleId(plat: string): string {
  const clean = plat.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return clean ? `veh_${clean}`.slice(0, 120) : makeDocId('veh');
}

export function makeReportDocId(tanggal: string, shift: ShiftType): string {
  const safeTgl = /^\d{4}-\d{2}-\d{2}$/.test(tanggal) ? tanggal : getNow().tanggal;
  const safeShift: ShiftType = (['Pagi', 'Siang', 'Malam'] as const).includes(shift) ? shift : 'Malam';
  return `rep_${safeTgl}_${safeShift}`;
}

/**
 * Compresses & normalizes report payload so Firestore documents stay compact & fast.
 */
export function sanitizeReportForFirestore(
  report: DailyReport,
  uid: string,
  userName: string
): Omit<DailyReport, 'id'> {
  const now = getNow();
  const safeTanggal = /^\d{4}-\d{2}-\d{2}$/.test(report.tanggal) ? report.tanggal : now.tanggal;
  const safeWaktu = normalizeTime(report.waktu, now.waktu).slice(0, 5);
  const safeLokasi = (report.lokasi || 'Pool Pusat').trim().slice(0, 100) || 'Pool Pusat';
  const safeShift: ShiftType = (['Pagi', 'Siang', 'Malam'] as const).includes(report.shift)
    ? report.shift
    : 'Malam';

  const cleanItems: StopItem[] = (report.items || [])
    .slice(0, 200)
    .map((it) => ({
      id: String(it.id || makeItemId()).slice(0, 40),
      plat: String(it.plat || '').trim().toUpperCase().slice(0, 24),
      jenis: String(it.jenis || '').trim().slice(0, 60),
      kerusakan: String(it.kerusakan || '').trim().slice(0, 220),
      stopTgl: normalizeDate(it.stopTgl),
      stopJam: normalizeTime(it.stopJam, ''),
      selTgl: normalizeDate(it.selTgl),
      selJam: normalizeTime(it.selJam, ''),
      status: (['Bengkel', 'Asuransi', 'Selesai'] as const).includes(it.status) ? it.status : 'Bengkel',
      sub: String(it.sub || '').trim().slice(0, 24),
      lokasi: String(it.lokasi || '').trim().slice(0, 60),
      ket: String(it.ket || '').trim().slice(0, 220),
    }))
    .filter((it) => it.plat.length > 0);

  return {
    tanggal: safeTanggal,
    waktu: /^\d{2}:\d{2}$/.test(safeWaktu) ? safeWaktu : '00:00',
    lokasi: safeLokasi,
    shift: safeShift,
    bju: Math.min(100000, safeInt(report.bju)),
    gs: Math.min(100000, safeInt(report.gs)),
    items: sortItemsChronologically(cleanItems),
    createdBy: report.createdBy || uid,
    createdByName: (report.createdByName || userName || '').slice(0, 80),
    updatedBy: uid,
    createdAt: report.createdAt,
    updatedAt: report.updatedAt,
  };
}

export interface ParsedOperationalReport {
  tanggal?: string;
  shift?: ShiftType;
  lokasi?: string;
  waktu?: string;
  bju?: number;
  gs?: number;
  items: StopItem[];
  skipped: number;
  allReports?: Array<{
    tanggal: string;
    shift: ShiftType;
    lokasi?: string;
    waktu?: string;
    bju?: number;
    gs?: number;
    items: StopItem[];
  }>;
}

export function readWorkbookSafe(buf: ArrayBuffer, filename = ''): XLSX.WorkBook {
  if (!buf || buf.byteLength === 0) {
    throw new Error('File kosong atau belum selesai dipilih.');
  }

  const opts: XLSX.ParsingOptions = {
    type: 'array',
    dense: true,
    cellDates: true,
    cellStyles: false,
    cellFormula: false,
    cellHTML: false,
    cellNF: false,
    cellText: false,
  };

  const lowerName = filename.toLowerCase();
  if (lowerName.endsWith('.csv') || lowerName.endsWith('.txt')) {
    try {
      const rawText = new TextDecoder('utf-8').decode(buf).replace(/^\uFEFF/, '');
      const firstLine = rawText.split(/\r?\n/, 1)[0] || '';
      const semiCount = (firstLine.match(/;/g) || []).length;
      const commaCount = (firstLine.match(/,/g) || []).length;
      const fs = semiCount > commaCount ? ';' : ',';
      return XLSX.read(rawText, {
        ...opts,
        type: 'string',
        cellDates: false,
        raw: true,
        FS: fs,
      });
    } catch {
      // Fall through to binary parse
    }
  }

  try {
    return XLSX.read(buf, opts);
  } catch {
    // Fallback for HTML-based .xls or UTF-8 text disguised as Excel
    try {
      const text = new TextDecoder('utf-8').decode(buf).replace(/^\uFEFF/, '');
      if (text.trim()) {
        return XLSX.read(text, { ...opts, type: 'string' });
      }
    } catch {
      // Ignore fallback error
    }
    throw new Error('File Excel/CSV tidak valid atau rusak. Gunakan format .xlsx, .xls, atau .csv yang benar.');
  }
}

export async function parseOperationalExcel(
  file: File,
  vehicles: Vehicle[]
): Promise<ParsedOperationalReport> {
  const buf = await file.arrayBuffer();
  const wb = readWorkbookSafe(buf, file.name);

  const vMap = new Map(vehicles.map((v) => [v.plat.replace(/\s+/g, '').toUpperCase(), v]));
  const combinedGroups = new Map<
    string,
    {
      tanggal: string;
      shift: ShiftType;
      lokasi?: string;
      waktu?: string;
      bju?: number;
      gs?: number;
      items: StopItem[];
    }
  >();
  let firstParsed: ParsedOperationalReport | null = null;
  let totalSkipped = 0;

  for (const sheetName of wb.SheetNames) {
    const sheet = wb.Sheets[sheetName];
    if (!sheet) continue;
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: true,
      defval: '',
    });
    if (!aoa.length) continue;

    const out: ParsedOperationalReport = { items: [], skipped: 0 };
    const sheetGroups = new Map<
      string,
      {
        tanggal: string;
        shift: ShiftType;
        lokasi?: string;
        waktu?: string;
        bju?: number;
        gs?: number;
        items: StopItem[];
      }
    >();
    const up = (v: unknown) => String(v ?? '').trim().toUpperCase();
    const defaults = {
      nopol: 1,
      rus: 2,
      stop: 3,
      stopJam: 4,
      sel: 6,
      selJam: 7,
      status: 8,
      lok: 9,
      ket: 10,
      jenis: -1,
      sub: -1,
      tanggalCol: -1,
      waktuCol: -1,
      shiftCol: -1,
      reportLokCol: -1,
      bjuCol: -1,
      gsCol: -1,
    };
    let col = { ...defaults };
    let headerRowIdx = -1;

    for (let i = 0; i < Math.min(aoa.length, 30); i++) {
      const rowUpper = (aoa[i] || []).map(up);
      const nIdx = rowUpper.findIndex(
        (c) =>
          c === 'NOPOL' ||
          c === 'NO POLISI' ||
          c === 'NO. POLISI' ||
          c === 'PLAT' ||
          c === 'PLAT NOMOR' ||
          c === 'NO PLAT'
      );
      if (nIdx > -1) {
        headerRowIdx = i;
        const findCol = (exactPreds: string[], includePreds: string[] = exactPreds, excludeSubstr: string[] = []) => {
          for (let k = 0; k < 3; k++) {
            const arr = ((aoa[i + k] || []) as unknown[]).map(up);
            const exact = arr.findIndex((cell) => exactPreds.includes(cell));
            if (exact > -1) return exact;
          }
          for (let k = 0; k < 3; k++) {
            const arr = ((aoa[i + k] || []) as unknown[]).map(up);
            const partial = arr.findIndex(
              (cell) =>
                cell.length <= 28 &&
                !cell.includes('·') &&
                !excludeSubstr.some((ex) => cell.includes(ex)) &&
                includePreds.some((p) => cell === p || cell.includes(p))
            );
            if (partial > -1) return partial;
          }
          return -1;
        };

        const checkJamHeader = (colIdx: number) => {
          for (let k = 0; k < 3; k++) {
            const h = up((aoa[i + k] || [])[colIdx]);
            if (h === 'JAM' || h.includes('JAM')) return true;
          }
          return false;
        };

        const stopCol = findCol(['STOP OPS', 'STOP TGL', 'TGL STOP'], ['STOP OPS', 'STOP TGL', 'TGL STOP']);
        const stopJamCol = findCol(['STOP JAM'], ['STOP JAM']);
        const selCol = findCol(['SELESAI TGL', 'TGL SELESAI', 'SELESAI'], ['SELESAI'], ['TOTAL']);
        const selJamCol = findCol(['SELESAI JAM'], ['SELESAI JAM']);
        const lokUnitCol = findCol(['LOKASI UNIT'], ['LOKASI UNIT']);
        const lokGenericCol = findCol(['LOKASI', 'LOKASI LAPORAN'], ['LOKASI'], ['UNIT']);

        col = {
          nopol: nIdx,
          rus: findCol(['KERUSAKAN'], ['KERUSAKAN']) > -1 ? findCol(['KERUSAKAN'], ['KERUSAKAN']) : defaults.rus,
          stop: stopCol > -1 ? stopCol : defaults.stop,
          stopJam:
            stopJamCol > -1
              ? stopJamCol
              : stopCol > -1 && checkJamHeader(stopCol + 1)
              ? stopCol + 1
              : defaults.stopJam,
          sel: selCol > -1 ? selCol : defaults.sel,
          selJam:
            selJamCol > -1
              ? selJamCol
              : selCol > -1 && checkJamHeader(selCol + 1)
              ? selCol + 1
              : defaults.selJam,
          status: findCol(['STATUS'], ['STATUS']) > -1 ? findCol(['STATUS'], ['STATUS']) : defaults.status,
          lok: lokUnitCol > -1 ? lokUnitCol : lokGenericCol > -1 ? lokGenericCol : defaults.lok,
          ket: findCol(['KETERANGAN', 'KET'], ['KETERANGAN', 'KET']) > -1 ? findCol(['KETERANGAN', 'KET'], ['KETERANGAN', 'KET']) : defaults.ket,
          jenis: findCol(['JENIS', 'JENIS KENDARAAN', 'TIPE']),
          sub: findCol(['LABEL', 'SUB']),
          tanggalCol: findCol(['TANGGAL', 'TGL LAPORAN'], ['TANGGAL'], ['STOP', 'SELESAI']),
          waktuCol: findCol(['WAKTU'], ['WAKTU']),
          shiftCol: findCol(['SHIFT'], ['SHIFT']),
          reportLokCol: lokUnitCol > -1 && lokGenericCol > -1 && lokGenericCol !== lokUnitCol ? lokGenericCol : -1,
          bjuCol: findCol(['KENDARAAN BJU', 'BJU'], ['KENDARAAN BJU'], ['GS']),
          gsCol: findCol(['KENDARAAN GS BJU', 'GS BJU', 'GS'], ['GS BJU']),
        };
        break;
      }
    }

    for (let rIdx = 0; rIdx < aoa.length; rIdx++) {
      const row = (aoa[rIdx] || []) as unknown[];
      const cells = row.map((x) => (x instanceof Date ? normalizeDate(x) : String(x ?? '').trim()));
      const upperCells = cells.map((x) => x.toUpperCase());

      // Always extract template header metadata even on headerRowIdx
      for (let cIdx = 0; cIdx < row.length; cIdx++) {
        const rawCell = row[cIdx];
        if (rawCell instanceof Date) continue;
        const cell = String(rawCell ?? '').trim();
        if (!cell) continue;
        const tm = cell.match(/Tanggal,?\s*(.+)/i);
        if (tm) {
          const parts = tm[1].split('·');
          const d = normalizeDate(parts[0].trim());
          if (d) out.tanggal = d;
          const locMatch = tm[1].match(/Lokasi\s*:\s*(.+)$/i);
          if (locMatch && locMatch[1].trim() && locMatch[1].trim() !== '-') {
            out.lokasi = locMatch[1].trim();
          }
        } else if (cell.toUpperCase() === 'TANGGAL' && row[cIdx + 1]) {
          const d = normalizeDate(row[cIdx + 1]);
          if (d) out.tanggal = d;
        }
        const sm = cell.match(/^SHIFT\s+(PAGI|SIANG|MALAM)(?:\s*\((\d{1,2}[:.]\d{2})\))?/i);
        if (sm) {
          out.shift = (sm[1][0].toUpperCase() + sm[1].slice(1).toLowerCase()) as ShiftType;
          if (sm[2]) out.waktu = normalizeTime(sm[2], out.waktu || '');
        }
      }

      if (headerRowIdx > -1 && rIdx === headerRowIdx) continue;

      let rowTanggal = '';
      let rowShift: ShiftType | '' = '';
      let rowWaktu = '';
      let rowReportLokasi = '';
      let rowBju: number | undefined;
      let rowGs: number | undefined;

      // Column-based metadata (when re-importing exported flat Excel)
      if (col.tanggalCol > -1 && row[col.tanggalCol] !== undefined && row[col.tanggalCol] !== '') {
        const d = normalizeDate(row[col.tanggalCol]);
        if (d) {
          rowTanggal = d;
          if (!out.tanggal) out.tanggal = d;
        }
      }
      if (col.shiftCol > -1) {
        const sVal = up(row[col.shiftCol]);
        if (sVal === 'PAGI' || sVal === 'SIANG' || sVal === 'MALAM') {
          rowShift = (sVal[0] + sVal.slice(1).toLowerCase()) as ShiftType;
          if (!out.shift) out.shift = rowShift;
        }
      }
      if (col.waktuCol > -1 && row[col.waktuCol] !== undefined && row[col.waktuCol] !== '') {
        const w = normalizeTime(row[col.waktuCol], '');
        if (w) {
          rowWaktu = w;
          if (!out.waktu) out.waktu = w;
        }
      }
      if (col.reportLokCol > -1 && row[col.reportLokCol]) {
        const l = String(row[col.reportLokCol]).trim();
        if (l) {
          rowReportLokasi = l;
          if (!out.lokasi) out.lokasi = l;
        }
      }
      if (col.bjuCol > -1 && row[col.bjuCol] !== '' && row[col.bjuCol] !== undefined) {
        rowBju = safeInt(row[col.bjuCol]);
        if (out.bju === undefined) out.bju = rowBju;
      }
      if (col.gsCol > -1 && row[col.gsCol] !== '' && row[col.gsCol] !== undefined) {
        rowGs = safeInt(row[col.gsCol]);
        if (out.gs === undefined) out.gs = rowGs;
      }

      const labelIdx = upperCells.findIndex((x) => /^KENDARAAN (BJU|GS BJU)$/.test(x));
      if (labelIdx > -1) {
        const valCell = cells.slice(labelIdx + 1).find((x) => /^\d+$/.test(x));
        if (valCell !== undefined) {
          if (upperCells[labelIdx].includes('GS')) out.gs = safeInt(valCell);
          else out.bju = safeInt(valCell);
        }
        continue;
      }

      const platRaw = String(row[col.nopol] ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
      if (
        !platRaw ||
        platRaw === 'NOPOL' ||
        platRaw.includes('POLISI') ||
        platRaw.includes('PERBAIKAN') ||
        platRaw.includes('SHIFT') ||
        platRaw.includes('KENDARAAN') ||
        platRaw.includes('PARAF') ||
        platRaw.includes('LIST')
      ) {
        continue;
      }

      if (!/[A-Z]/i.test(platRaw) || !/\d/.test(platRaw)) {
        continue;
      }

      const stRaw = upperCells[col.status] || '';
      const validStatusKeywords = [
        'BENGKEL',
        'NON SGO',
        'NON-SGO',
        'ASURANSI',
        'KLAIM',
        'SELESAI',
        'DONE',
        'READY',
        'OK',
        'SIAP',
        'PERBAIKAN',
        'STOP',
        'RUSAK',
        'PROSES',
      ];
      if (stRaw && !validStatusKeywords.some((kw) => stRaw.includes(kw))) {
        out.skipped++;
        continue;
      }

      const vehMatch = vMap.get(platRaw.replace(/\s+/g, ''));
      const subFromCol = col.sub > -1 ? String(row[col.sub] ?? '').trim().toUpperCase() : '';
      const isNonSgo = stRaw.includes('NON SGO') || stRaw.includes('NON-SGO') || subFromCol === 'NON SGO';

      const item: StopItem = {
        id: makeItemId(),
        plat: platRaw,
        jenis: (col.jenis > -1 ? String(row[col.jenis] ?? '').trim() : '') || vehMatch?.jenis || '',
        kerusakan: String(row[col.rus] ?? '').trim(),
        stopTgl: normalizeDate(row[col.stop]),
        stopJam: normalizeTime(row[col.stopJam], ''),
        selTgl: normalizeDate(row[col.sel]),
        selJam: normalizeTime(row[col.selJam], ''),
        status: mapUnitStatus(stRaw || 'BENGKEL'),
        sub: isNonSgo ? 'NON SGO' : '',
        lokasi: String(row[col.lok] ?? '').trim() || vehMatch?.lokasi || '',
        ket: String(row[col.ket] ?? '').trim(),
      };

      out.items.push(item);

      if (rowTanggal) {
        const grpShift: ShiftType = (rowShift || out.shift || 'Malam') as ShiftType;
        const gKey = `${rowTanggal}__${grpShift}`;
        const existingGrp = sheetGroups.get(gKey);
        if (existingGrp) {
          existingGrp.items.push(item);
          if (rowBju !== undefined) existingGrp.bju = rowBju;
          if (rowGs !== undefined) existingGrp.gs = rowGs;
        } else {
          sheetGroups.set(gKey, {
            tanggal: rowTanggal,
            shift: grpShift,
            lokasi: rowReportLokasi || out.lokasi,
            waktu: rowWaktu || out.waktu,
            bju: rowBju ?? out.bju,
            gs: rowGs ?? out.gs,
            items: [item],
          });
        }
      }
    }

    if (out.items.length > 0 || out.bju !== undefined || out.gs !== undefined) {
      out.items = sortItemsChronologically(out.items);
      totalSkipped += out.skipped;

      if (sheetGroups.size > 0) {
        for (const [k, grp] of sheetGroups) {
          if (grp.bju === undefined && out.bju !== undefined) grp.bju = out.bju;
          if (grp.gs === undefined && out.gs !== undefined) grp.gs = out.gs;
          if (!grp.lokasi && out.lokasi) grp.lokasi = out.lokasi;
          if (!grp.waktu && out.waktu) grp.waktu = out.waktu;
          const prev = combinedGroups.get(k);
          if (prev) {
            prev.items = sortItemsChronologically([...prev.items, ...grp.items]);
            if (grp.bju !== undefined) prev.bju = grp.bju;
            if (grp.gs !== undefined) prev.gs = grp.gs;
          } else {
            combinedGroups.set(k, {
              ...grp,
              items: sortItemsChronologically(grp.items),
            });
          }
        }
      } else if (out.tanggal) {
        const sh: ShiftType = out.shift || 'Malam';
        const k = `${out.tanggal}__${sh}`;
        const prev = combinedGroups.get(k);
        if (prev) {
          prev.items = sortItemsChronologically([...prev.items, ...out.items]);
          if (out.bju !== undefined) prev.bju = out.bju;
          if (out.gs !== undefined) prev.gs = out.gs;
        } else {
          combinedGroups.set(k, {
            tanggal: out.tanggal,
            shift: sh,
            lokasi: out.lokasi,
            waktu: out.waktu,
            bju: out.bju,
            gs: out.gs,
            items: out.items,
          });
        }
      }

      if (!firstParsed) {
        firstParsed = out;
      }
    }
  }

  if (combinedGroups.size > 0) {
    const groups = Array.from(combinedGroups.values()).sort((a, b) =>
      `${a.tanggal}_${a.shift}`.localeCompare(`${b.tanggal}_${b.shift}`)
    );
    const primary = groups[groups.length - 1];
    return {
      tanggal: primary.tanggal,
      shift: primary.shift,
      lokasi: primary.lokasi,
      waktu: primary.waktu,
      bju: primary.bju,
      gs: primary.gs,
      items: primary.items,
      skipped: totalSkipped,
      allReports: groups,
    };
  }

  if (firstParsed) {
    return firstParsed;
  }

  throw new Error('Format Excel/CSV tidak dikenali (pastikan memiliki kolom NOPOL / No. Polisi dan data unit).');
}

export async function parseVehicleExcel(
  file: File
): Promise<Array<{ plat: string; jenis: string; lokasi: string }>> {
  const buf = await file.arrayBuffer();
  const wb = readWorkbookSafe(buf, file.name);

  for (const sheetName of wb.SheetNames) {
    const sheet = wb.Sheets[sheetName];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: true,
      defval: '',
    });
    if (!rows.length) continue;

    let hi = rows.findIndex((r) => (r || []).some((c) => /pol|plat/i.test(String(c))));
    if (hi < 0) hi = 0;

    const headers = (rows[hi] || []).map((c) => String(c).toLowerCase().replace(/[^a-z]/g, ''));
    const findIdx = (keys: string[]) => headers.findIndex((h) => keys.includes(h));
    const ci = {
      plat: findIdx([
        'nopolisi',
        'nopol',
        'plat',
        'platnomor',
        'nomorpolisi',
        'nomorplat',
        'nopl',
        'nomorkendaraan',
        'nopolisiunit',
      ]),
      jenis: findIdx(['jenis', 'jeniskendaraan', 'tipe', 'type', 'merk', 'model', 'unit', 'kendaraan', 'merktipe']),
      lokasi: findIdx(['lokasi', 'area', 'site', 'pool', 'posisi']),
    };

    if (ci.plat < 0) continue;

    const map = new Map<string, { plat: string; jenis: string; lokasi: string }>();
    for (let i = hi + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      const plat = String(r[ci.plat] || '').trim().toUpperCase();
      if (!plat || plat.length < 2 || plat === 'NOPOL' || plat.includes('POLISI')) continue;
      const jenis = ci.jenis > -1 ? String(r[ci.jenis] || '').trim() : '';
      const lokasi = ci.lokasi > -1 ? String(r[ci.lokasi] || '').trim() : '';
      const prev = map.get(plat);
      if (prev) {
        map.set(plat, {
          plat,
          jenis: jenis || prev.jenis,
          lokasi: lokasi || prev.lokasi,
        });
      } else {
        map.set(plat, { plat, jenis, lokasi });
      }
    }

    if (map.size > 0) {
      return Array.from(map.values());
    }
  }

  throw new Error('Kolom No Polisi / Plat tidak ditemukan pada file Excel.');
}

export async function compressImageToDataUrl(
  file: File,
  maxWidth = 1280,
  quality = 0.74
): Promise<{ dataUrl: string; mimeType: 'image/jpeg' }> {
  let width = 0;
  let height = 0;
  let drawSource: CanvasImageSource;
  let cleanup: (() => void) | null = null;

  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    width = bitmap.width;
    height = bitmap.height;
    drawSource = bitmap;
    cleanup = () => bitmap.close();
  } else {
    const url = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca gambar.'));
      el.src = url;
    });
    width = img.naturalWidth;
    height = img.naturalHeight;
    drawSource = img;
    cleanup = () => URL.revokeObjectURL(url);
  }

  try {
    const scale = Math.min(1, maxWidth / Math.max(1, width));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas tidak tersedia.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(drawSource, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    return { dataUrl, mimeType: 'image/jpeg' };
  } finally {
    cleanup?.();
  }
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function newSalt(): string {
  const arr = new Uint8Array(8);
  crypto.getRandomValues(arr);
  return Array.from(arr).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashPassword(password: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function exportReportsToExcel(reports: DailyReport[], filename = 'history-laporan-armada.xlsx'): void {
  const rows: Record<string, unknown>[] = [];
  for (const h of reports) {
    const c = calcReport(h);
    const base = {
      Tanggal: h.tanggal,
      Waktu: h.waktu,
      Shift: h.shift,
      Lokasi: h.lokasi,
      'Kendaraan BJU': c.bju,
      'Kendaraan GS BJU': c.gs,
      'Total Bengkel': c.bengkel,
      'Total Asuransi': c.asuransi,
      'Total Selesai': c.selesai,
      'Total Operasional': c.operasional,
    };
    if (!h.items.length) {
      rows.push({
        ...base,
        'No. Polisi': '',
        Jenis: '',
        Kerusakan: '',
        'Stop Tgl': '',
        'Stop Jam': '',
        'Selesai Tgl': '',
        'Selesai Jam': '',
        Status: '',
        Label: '',
        'Lokasi Unit': '',
        Keterangan: '',
      });
    } else {
      for (const i of h.items) {
        rows.push({
          ...base,
          'No. Polisi': i.plat,
          Jenis: i.jenis,
          Kerusakan: i.kerusakan,
          'Stop Tgl': fmtD(i.stopTgl),
          'Stop Jam': i.stopJam,
          'Selesai Tgl': fmtD(i.selTgl),
          'Selesai Jam': i.selJam,
          Status: i.status,
          Label: i.sub || '',
          'Lokasi Unit': i.lokasi,
          Keterangan: i.ket,
        });
      }
    }
  }
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Riwayat Laporan');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true });
  downloadBlob(filename, new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}
