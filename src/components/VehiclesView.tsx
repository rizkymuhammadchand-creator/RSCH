import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { Check, Download, Edit3, FileSpreadsheet, Loader2, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { downloadBlob, makeVehicleId, parseVehicleExcel } from '../lib/fleetUtils';
import type { UserAccount, Vehicle } from '../types/fleet';

interface VehiclesViewProps {
  vehicles: Vehicle[];
  currentUser: UserAccount;
  onToast: (msg: string) => void;
}

export const VehiclesView: React.FC<VehiclesViewProps> = ({ vehicles, currentUser, onToast }) => {
  const [search, setSearch] = useState('');
  const [exporting, setExporting] = useState(false);
  const [clearing, setClearing] = useState(false);

  // Add manual state
  const [plat, setPlat] = useState('');
  const [jenis, setJenis] = useState('');
  const [lokasi, setLokasi] = useState('');
  const [adding, setAdding] = useState(false);

  // Edit modal state
  const [editing, setEditing] = useState<Vehicle | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const isAdmin = currentUser.role === 'admin';

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return vehicles;
    return vehicles.filter((v) => `${v.plat} ${v.jenis} ${v.lokasi}`.toLowerCase().includes(q));
  }, [vehicles, search]);

  const handleAddManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPlat = plat.trim().toUpperCase();
    if (cleanPlat.length < 2) {
      onToast('No. Polisi minimal 2 karakter.');
      return;
    }
    setAdding(true);
    try {
      const id = makeVehicleId(cleanPlat);
      await setDoc(doc(db, 'vehicles', id), {
        plat: cleanPlat.slice(0, 24),
        jenis: jenis.trim().slice(0, 80),
        lokasi: lokasi.trim().slice(0, 80),
        createdBy: currentUser.uid,
        updatedAt: serverTimestamp(),
      });
      setPlat('');
      setJenis('');
      setLokasi('');
      onToast(`Kendaraan ${cleanPlat} berhasil ditambahkan.`);
    } catch (err) {
      onToast(handleFirestoreError(err, OperationType.WRITE, 'vehicles'));
    } finally {
      setAdding(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const cleanPlat = editing.plat.trim().toUpperCase();
    if (cleanPlat.length < 2) {
      onToast('No. Polisi minimal 2 karakter.');
      return;
    }
    setSavingEdit(true);
    try {
      await updateDoc(doc(db, 'vehicles', editing.id), {
        plat: cleanPlat.slice(0, 24),
        jenis: editing.jenis.trim().slice(0, 80),
        lokasi: editing.lokasi.trim().slice(0, 80),
        updatedAt: serverTimestamp(),
      });
      setEditing(null);
      onToast(`Data kendaraan ${cleanPlat} diperbarui.`);
    } catch (err) {
      onToast(handleFirestoreError(err, OperationType.UPDATE, `vehicles/${editing.id}`));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteOne = async (v: Vehicle) => {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'vehicles', v.id));
      onToast(`Kendaraan ${v.plat} dihapus.`);
    } catch (err) {
      onToast(handleFirestoreError(err, OperationType.DELETE, `vehicles/${v.id}`));
    }
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const parsed = await parseVehicleExcel(file);
      if (parsed.length === 0) {
        onToast('Tidak ada data kendaraan yang valid dalam file.');
        return;
      }

      const existingMap = new Map(vehicles.map((v) => [v.plat.toUpperCase(), v]));
      const toWrite: Array<{ type: 'set' | 'update'; id: string; item: { plat: string; jenis: string; lokasi: string } }> = [];

      for (const item of parsed) {
        const prev = existingMap.get(item.plat);
        const nextJenis = (item.jenis || prev?.jenis || '').slice(0, 80);
        const nextLokasi = (item.lokasi || prev?.lokasi || '').slice(0, 80);
        if (prev) {
          if (prev.jenis === nextJenis && prev.lokasi === nextLokasi) continue;
          toWrite.push({
            type: 'update',
            id: prev.id,
            item: { plat: item.plat.slice(0, 24), jenis: nextJenis, lokasi: nextLokasi },
          });
        } else {
          toWrite.push({
            type: 'set',
            id: makeVehicleId(item.plat),
            item: { plat: item.plat.slice(0, 24), jenis: nextJenis, lokasi: nextLokasi },
          });
        }
      }

      if (toWrite.length === 0) {
        onToast(`Impor selesai: seluruh ${parsed.length} unit sudah sinkron.`);
        return;
      }

      const chunkSize = 400;
      const commits: Promise<void>[] = [];
      for (let i = 0; i < toWrite.length; i += chunkSize) {
        const batch = writeBatch(db);
        const slice = toWrite.slice(i, i + chunkSize);
        for (const op of slice) {
          if (op.type === 'update') {
            batch.update(doc(db, 'vehicles', op.id), {
              plat: op.item.plat,
              jenis: op.item.jenis,
              lokasi: op.item.lokasi,
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.set(doc(db, 'vehicles', op.id), {
              plat: op.item.plat,
              jenis: op.item.jenis,
              lokasi: op.item.lokasi,
              createdBy: currentUser.uid,
              updatedAt: serverTimestamp(),
            });
          }
        }
        commits.push(batch.commit());
      }
      await Promise.all(commits);
      onToast(`Impor cepat selesai: ${toWrite.length} unit disinkronkan (${parsed.length} dibaca).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal mengimpor database kendaraan.');
    }
  };

  const handleDownloadTemplate = () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['No Polisi', 'Jenis Kendaraan', 'Lokasi'],
      ['B 1234 ABC', 'Toyota Hilux', 'Pool Pusat'],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Kendaraan');
    const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true });
    downloadBlob(
      'template-kendaraan.xlsx',
      new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    );
  };

  const handleExportExcel = () => {
    setExporting(true);
    try {
      const rows = filtered.map((v, idx) => ({
        No: idx + 1,
        'No Polisi': v.plat,
        'Jenis Kendaraan': v.jenis,
        Lokasi: v.lokasi,
      }));
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Database Kendaraan');
      const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true });
      downloadBlob(
        'database-kendaraan.xlsx',
        new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      );
      onToast('Database kendaraan berhasil diekspor.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal mengekspor database kendaraan.');
    } finally {
      setExporting(false);
    }
  };

  const handleClearAll = async () => {
    if (!isAdmin || vehicles.length === 0) return;
    setClearing(true);
    try {
      const chunkSize = 350;
      for (let i = 0; i < vehicles.length; i += chunkSize) {
        const batch = writeBatch(db);
        vehicles.slice(i, i + chunkSize).forEach((v) => batch.delete(doc(db, 'vehicles', v.id)));
        await batch.commit();
      }
      onToast('Seluruh database kendaraan telah dikosongkan.');
    } catch (err) {
      onToast(handleFirestoreError(err, OperationType.DELETE, 'vehicles'));
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Import/Export Actions */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Database Kendaraan ({vehicles.length} unit)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sumber data No. Polisi otomatis untuk form Tambah Tugas Perbaikan Unit. Tersinkronisasi real-time.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer transition-colors">
              <Upload className="w-3.5 h-3.5" />
              Impor Excel
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleImportExcel}
                className="hidden"
              />
            </label>

            <button
              type="button"
              disabled={exporting || filtered.length === 0}
              onClick={handleExportExcel}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              Ekspor Excel
            </button>

            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Template
            </button>

            {isAdmin && vehicles.length > 0 && (
              <button
                type="button"
                disabled={clearing}
                onClick={handleClearAll}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-200 dark:border-red-900 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
              >
                {clearing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                Hapus Semua
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Add Manual Form */}
      <form
        onSubmit={handleAddManual}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5"
      >
        <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
          Tambah Unit Kendaraan Manual
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">No. Polisi</label>
            <input
              type="text"
              value={plat}
              onChange={(e) => setPlat(e.target.value.toUpperCase())}
              placeholder="B 1234 XYZ"
              required
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Jenis / Tipe Kendaraan
            </label>
            <input
              type="text"
              value={jenis}
              onChange={(e) => setJenis(e.target.value)}
              placeholder="mis. Toyota Hilux"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Lokasi</label>
            <input
              type="text"
              value={lokasi}
              onChange={(e) => setLokasi(e.target.value)}
              placeholder="mis. Pool Pusat"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <button
            type="submit"
            disabled={adding}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
          >
            {adding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
            Tambah Unit
          </button>
        </div>
      </form>

      {/* Search & Vehicle Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="relative max-w-sm w-full">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari plat, jenis, atau lokasi..."
              className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Menampilkan {Math.min(200, filtered.length)} dari {filtered.length} kendaraan
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-3 font-semibold">No</th>
                <th className="py-2.5 px-3 font-semibold">No. Polisi</th>
                <th className="py-2.5 px-3 font-semibold">Jenis Kendaraan</th>
                <th className="py-2.5 px-3 font-semibold">Lokasi</th>
                <th className="py-2.5 px-3 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    Belum ada data kendaraan. Tambah manual atau impor file Excel.
                  </td>
                </tr>
              ) : (
                filtered.slice(0, 200).map((v, idx) => (
                  <tr key={v.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-3 tabular-nums text-slate-500">{idx + 1}</td>
                    <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white">{v.plat}</td>
                    <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">{v.jenis || '-'}</td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">{v.lokasi || '-'}</td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditing({ ...v })}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" />
                          Edit
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => handleDeleteOne(v)}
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

      {/* Edit Vehicle Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-lg overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Edit Kendaraan: {editing.plat}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  No. Polisi
                </label>
                <input
                  type="text"
                  value={editing.plat}
                  onChange={(e) => setEditing({ ...editing, plat: e.target.value.toUpperCase() })}
                  required
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Jenis Kendaraan
                </label>
                <input
                  type="text"
                  value={editing.jenis}
                  onChange={(e) => setEditing({ ...editing, jenis: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Lokasi
                </label>
                <input
                  type="text"
                  value={editing.lokasi}
                  onChange={(e) => setEditing({ ...editing, lokasi: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  {savingEdit ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
