import React from 'react';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import type { DailyReport, StopItem } from '../types/fleet';
import { calcDowntimeLimit, calcReport, downloadBlob, fmtD, shortD } from '../lib/fleetUtils';

const COL_WIDTHS = [3.2, 6.2, 26.5, 6.0, 3.8, 5.5, 5.5, 3.8, 6.5, 9.5, 23.5];

export const ReportSheet: React.FC<{ report: DailyReport; id?: string; shiftBanner?: string }> = ({
  report,
  id,
  shiftBanner,
}) => {
  const calc = calcReport(report);
  const bengkel = (report.items || []).filter((i) => i.status === 'Bengkel');
  const asuransi = (report.items || []).filter((i) => i.status === 'Asuransi');
  const selesai = (report.items || []).filter((i) => i.status === 'Selesai');

  const renderRow = (item: StopItem, idx: number, isSelesai = false) => (
    <tr key={item.id || `${item.plat}-${idx}`}>
      <td className="tabular-nums">{idx + 1}</td>
      <td style={{ fontWeight: 700 }}>{item.plat}</td>
      <td className="text-left-cell">{item.kerusakan || '-'}</td>
      <td className="tabular-nums">{fmtD(item.stopTgl)}</td>
      <td className="tabular-nums">{item.stopJam || ''}</td>
      <td className="tabular-nums">{item.status === 'Bengkel' ? calcDowntimeLimit(item.stopJam) : ''}</td>
      <td className="tabular-nums">{fmtD(item.selTgl)}</td>
      <td className="tabular-nums">{item.selJam || ''}</td>
      <td
        style={{
          fontWeight: 700,
          background: isSelesai ? '#DCFCE7' : item.status === 'Asuransi' ? '#DBEAFE' : '#FEF3C7',
          color: isSelesai ? '#166534' : item.status === 'Asuransi' ? '#1E40AF' : '#92400E',
        }}
      >
        {item.sub || item.status.toUpperCase()}
      </td>
      <td>{(item.lokasi || '').toUpperCase()}</td>
      <td className="text-left-cell">{item.ket || ''}</td>
    </tr>
  );

  const emptyCount = Math.max(0, 5 - bengkel.length);

  return (
    <div
      id={id}
      className="report-sheet"
      style={{ padding: '12px', backgroundColor: '#ffffff', color: '#0f172a' }}
    >
      <table>
        <colgroup>
          {COL_WIDTHS.map((w, i) => (
            <col key={i} style={{ width: `${w}%` }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th
              colSpan={11}
              style={{
                fontSize: '14px',
                fontWeight: 800,
                letterSpacing: '0.4px',
                padding: '8px 6px',
                background: '#F1F5F9',
                borderBottom: '2px solid #0F172A',
              }}
            >
              LIST KENDARAAN STOP OPERASIONAL
            </th>
          </tr>
          <tr>
            <th rowSpan={2}>NO</th>
            <th rowSpan={2}>NOPOL</th>
            <th rowSpan={2}>KERUSAKAN</th>
            <th colSpan={5} style={{ background: '#F8FAFC', padding: '5px' }}>
              Tanggal, {shortD(report.tanggal)} · Lokasi: {(report.lokasi || '-').toUpperCase()}
            </th>
            <th rowSpan={2}>STATUS</th>
            <th rowSpan={2}>LOKASI UNIT</th>
            <th rowSpan={2}>KETERANGAN</th>
          </tr>
          <tr>
            <th style={{ padding: '6px 4px' }}>STOP OPS</th>
            <th style={{ padding: '6px 4px' }}>JAM</th>
            <th style={{ padding: '6px 4px' }}>DOWNTIME LIMIT</th>
            <th style={{ padding: '6px 4px' }}>SELESAI</th>
            <th style={{ padding: '6px 4px' }}>JAM</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td
              colSpan={11}
              style={{
                background: '#9DC3E6',
                fontWeight: 800,
                fontSize: '11px',
                padding: '4px 6px',
              }}
            >
              {shiftBanner || `SHIFT ${(report.shift || 'Malam').toUpperCase()} (${report.waktu || '00:00'})`}
            </td>
          </tr>

          <tr>
            <td
              colSpan={11}
              style={{
                background: '#FFC000',
                fontWeight: 800,
                fontSize: '11px',
                padding: '4px 6px',
              }}
            >
              PERBAIKAN BENGKEL ({bengkel.length} UNIT)
            </td>
          </tr>
          {bengkel.map((item, idx) => renderRow(item, idx, false))}
          {Array.from({ length: emptyCount }).map((_, idx) => (
            <tr key={`empty-b-${idx}`} className="sheet-fill-row">
              {Array.from({ length: 11 }).map((__, cIdx) => (
                <td key={cIdx} style={{ height: '24px' }}>
                  &nbsp;
                </td>
              ))}
            </tr>
          ))}

          <tr>
            <td
              colSpan={11}
              style={{
                background: '#FDE047',
                fontWeight: 800,
                fontSize: '11px',
                padding: '4px 6px',
              }}
            >
              PERBAIKAN ASURANSI ({asuransi.length} UNIT)
            </td>
          </tr>
          {asuransi.length > 0 ? (
            asuransi.map((item, idx) => renderRow(item, idx, false))
          ) : (
            <tr className="sheet-fill-row">
              {Array.from({ length: 11 }).map((__, cIdx) => (
                <td key={cIdx} style={{ height: '24px' }}>
                  &nbsp;
                </td>
              ))}
            </tr>
          )}

          {selesai.length > 0 && (
            <>
              <tr>
                <td
                  colSpan={11}
                  style={{
                    background: '#A7F3D0',
                    fontWeight: 800,
                    fontSize: '11px',
                    padding: '4px 6px',
                    color: '#064E3B',
                  }}
                >
                  SELESAI PERBAIKAN / KEMBALI OPERASIONAL ({selesai.length} UNIT)
                </td>
              </tr>
              {selesai.map((item, idx) => renderRow(item, idx, true))}
            </>
          )}

          <tr>
            <td
              colSpan={3}
              className="text-left-cell"
              style={{
                background: '#F4B183',
                fontWeight: 700,
                fontSize: '11.5px',
                borderTop: '2px solid #0F172A',
                padding: '6px 8px',
              }}
            >
              KENDARAAN BJU
            </td>
            <td
              className="tabular-nums"
              style={{
                background: '#F4B183',
                fontWeight: 800,
                fontSize: '12px',
                borderTop: '2px solid #0F172A',
              }}
            >
              {calc.bju}
            </td>
            <td colSpan={4} style={{ border: 0, background: '#FFFFFF' }} />
            <td
              colSpan={3}
              style={{
                fontWeight: 800,
                fontSize: '11px',
                borderTop: '2px solid #0F172A',
                background: '#F8FAFC',
              }}
            >
              PARAF
            </td>
          </tr>
          <tr>
            <td
              colSpan={3}
              className="text-left-cell"
              style={{ background: '#B4C6E7', fontWeight: 700, fontSize: '11.5px', padding: '6px 8px' }}
            >
              KENDARAAN GS BJU
            </td>
            <td className="tabular-nums" style={{ background: '#B4C6E7', fontWeight: 800, fontSize: '12px' }}>
              {calc.gs}
            </td>
            <td colSpan={4} style={{ border: 0, background: '#FFFFFF' }} />
            <td colSpan={2} rowSpan={4} style={{ height: '78px' }} />
            <td rowSpan={4} style={{ height: '78px' }} />
          </tr>
          <tr>
            <td
              colSpan={3}
              className="text-left-cell"
              style={{ background: '#FFC000', fontWeight: 700, fontSize: '11.5px', padding: '6px 8px' }}
            >
              KENDARAAN PERBAIKAN BENGKEL
            </td>
            <td className="tabular-nums" style={{ background: '#FFC000', fontWeight: 800, fontSize: '12px' }}>
              {calc.bengkel}
            </td>
            <td colSpan={4} style={{ border: 0, background: '#FFFFFF' }} />
          </tr>
          <tr>
            <td
              colSpan={3}
              className="text-left-cell"
              style={{ background: '#FFC000', fontWeight: 700, fontSize: '11.5px', padding: '6px 8px' }}
            >
              KENDARAAN PERBAIKAN ASURANSI
            </td>
            <td className="tabular-nums" style={{ background: '#FFC000', fontWeight: 800, fontSize: '12px' }}>
              {calc.asuransi}
            </td>
            <td colSpan={4} style={{ border: 0, background: '#FFFFFF' }} />
          </tr>
          <tr>
            <td
              colSpan={3}
              className="text-left-cell"
              style={{
                background: '#CBD5E1',
                fontWeight: 800,
                fontSize: '12px',
                textDecoration: 'underline',
                padding: '6px 8px',
              }}
            >
              KENDARAAN OPERASIONAL (SIAP GUNA)
            </td>
            <td
              className="tabular-nums"
              style={{
                background: '#CBD5E1',
                fontWeight: 800,
                fontSize: '13px',
                textDecoration: 'underline',
              }}
            >
              {calc.operasional}
            </td>
            <td colSpan={4} style={{ border: 0, background: '#FFFFFF' }} />
          </tr>
        </tbody>
      </table>
    </div>
  );
};

const OUT_W = 1600;
const OUT_H = 1334;

export async function exportReportFile(
  report: DailyReport,
  format: 'jpg' | 'png' | 'pdf',
  elementId = 'export-report-sheet-stage'
): Promise<void> {
  const container = document.getElementById(elementId);
  if (!container) {
    throw new Error('Elemen pratinjau ekspor tidak ditemukan.');
  }

  await new Promise((resolve) => requestAnimationFrame(resolve));

  const sheetEl = container.querySelector('.report-sheet') as HTMLElement | null;
  if (!sheetEl) {
    throw new Error('Konten lembar laporan belum siap.');
  }

  const W = sheetEl.offsetWidth || OUT_W;
  const H = sheetEl.offsetHeight || OUT_H;
  const scale = 1.5;

  const canvas = await html2canvas(sheetEl, {
    scale,
    backgroundColor: '#ffffff',
    logging: false,
    width: W,
    height: H,
    windowWidth: W,
    onclone: (clonedDoc) => {
      // Remove Tailwind v4 stylesheets using oklch()/oklab() that html2canvas v1.4 cannot parse
      clonedDoc.querySelectorAll('style, link[rel="stylesheet"]').forEach((el) => el.remove());
      const safeStyle = clonedDoc.createElement('style');
      safeStyle.textContent = `
        * { box-sizing: border-box; }
        html, body { margin: 0; padding: 0; background: #ffffff; color: #0f172a; }
        .report-sheet {
          background: #ffffff;
          color: #0f172a;
          width: 1600px;
          max-width: none;
          font-family: Arial, Helvetica, sans-serif;
          line-height: 1.25;
        }
        .report-sheet table {
          border-collapse: collapse;
          width: 100%;
          table-layout: fixed;
        }
        .report-sheet th, .report-sheet td {
          border: 1px solid #1e293b;
          color: #0f172a;
          padding: 5px 7px;
          text-align: center;
          vertical-align: middle;
          word-break: break-word;
          font-size: 11px;
          background: #ffffff;
        }
        .report-sheet th {
          font-weight: 700;
          background: #f8fafc;
        }
        .report-sheet td.text-left-cell {
          text-align: left;
        }
        .tabular-nums {
          font-variant-numeric: tabular-nums;
        }
      `;
      clonedDoc.head.appendChild(safeStyle);
    },
  });

  const safeTime = String(report.waktu || '0000').replace(':', '');
  const baseName = `laporan-siap-guna_${report.tanggal}_${safeTime}`;

  if (format === 'pdf') {
    const isLandscape = canvas.width >= canvas.height;
    const pdf = new jsPDF({
      unit: 'mm',
      format: 'a4',
      orientation: isLandscape ? 'landscape' : 'portrait',
    });
    const pw = isLandscape ? 297 : 210;
    const ph = isLandscape ? 210 : 297;
    const margin = 8;
    let drawW = pw - 2 * margin;
    let drawH = (drawW * canvas.height) / canvas.width;
    if (drawH > ph - 2 * margin) {
      drawH = ph - 2 * margin;
      drawW = (drawH * canvas.width) / canvas.height;
    }
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', (pw - drawW) / 2, margin, drawW, drawH);
    downloadBlob(`${baseName}.pdf`, pdf.output('blob'));
    return;
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = OUT_W;
  outCanvas.height = OUT_H;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) throw new Error('Gagal membuat canvas ekspor.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, OUT_W, OUT_H);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const ratio = Math.min(OUT_W / canvas.width, OUT_H / canvas.height);
  const drawW = Math.round(canvas.width * ratio);
  const drawH = Math.round(canvas.height * ratio);
  const offsetX = Math.round((OUT_W - drawW) / 2);
  ctx.drawImage(canvas, offsetX, 24, drawW, Math.min(OUT_H - 48, drawH));

  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  const blob = await new Promise<Blob | null>((resolve) => outCanvas.toBlob(resolve, mime, 0.95));
  if (!blob) throw new Error('Gagal menghasilkan file gambar.');

  downloadBlob(`${baseName}_${OUT_W}x${OUT_H}.${format}`, blob);
}
