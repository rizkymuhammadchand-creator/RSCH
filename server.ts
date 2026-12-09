import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function extractJsonObject(raw: string): Record<string, unknown> {
  const cleaned = raw
    .replace(/^\uFEFF/, '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const tryParse = (txt: string): Record<string, unknown> | null => {
    try {
      return JSON.parse(txt) as Record<string, unknown>;
    } catch {
      try {
        const noTrailingCommas = txt.replace(/,\s*([}\]])/g, '$1');
        return JSON.parse(noTrailingCommas) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
  };

  const direct = tryParse(cleaned);
  if (direct) return direct;

  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start !== -1 && end > start) {
    const sliced = tryParse(cleaned.slice(start, end + 1));
    if (sliced) return sliced;
  }

  throw new Error('Format hasil ekstraksi tidak valid. Coba unggah gambar yang lebih jelas.');
}

function isTransientAiError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('429') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('resource_exhausted') ||
    msg.includes('overloaded') ||
    msg.includes('temporarily') ||
    msg.includes('deadline') ||
    msg.includes('timeout')
  );
}

function formatFriendlyAiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err || '');
  const lower = raw.toLowerCase();
  if (isTransientAiError(err)) {
    return {
      status: 503,
      message: 'Server AI sedang sibuk sementara. Silakan klik impor gambar lagi dalam beberapa detik atau gunakan Impor Excel.',
    };
  }
  if (lower.includes('api_key') || lower.includes('api key') || lower.includes('unauthenticated') || lower.includes('401') || lower.includes('403')) {
    return {
      status: 401,
      message: 'Konfigurasi kunci API AI tidak valid atau belum aktif.',
    };
  }
  if (lower.includes('invalid token') || lower.includes('unexpected token')) {
    return {
      status: 400,
      message: 'Format data gambar/teks tidak terbaca. Pastikan file JPG/PNG tidak rusak.',
    };
  }
  return {
    status: 500,
    message: raw.startsWith('{') ? 'Gagal mengekstrak gambar laporan. Silakan coba lagi.' : raw || 'Gagal mengekstrak gambar laporan.',
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/client-location', async (req, res) => {
    const rawFwd = req.headers['x-forwarded-for'];
    const ip = (Array.isArray(rawFwd) ? rawFwd[0] : rawFwd || req.ip || '').split(',')[0].trim();

    let locationLabel = 'Terdeteksi via Jaringan';
    if (!ip || ip === '127.0.0.1' || ip === '::1' || ip.startsWith('10.') || ip.startsWith('192.168.')) {
      locationLabel = 'Jaringan Lokal / Preview';
    } else {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 1800);
        const geoRes = await fetch(`https://ipapi.co/${encodeURIComponent(ip)}/json/`, {
          signal: ctrl.signal,
          headers: { 'User-Agent': 'FleetReadyOps/1.0' },
        });
        clearTimeout(timer);
        if (geoRes.ok) {
          const geo = (await geoRes.json()) as {
            city?: string;
            region?: string;
            country_name?: string;
            error?: boolean;
          };
          if (!geo.error && (geo.city || geo.region || geo.country_name)) {
            locationLabel = [geo.city, geo.region, geo.country_name].filter(Boolean).join(', ');
          }
        }
      } catch {
        // Return fallback cleanly
      }
    }

    res.json({ ip: ip || 'unknown', location: locationLabel });
  });

  app.post('/api/extract-report', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({ error: 'GEMINI_API_KEY belum dikonfigurasi pada server.' });
        return;
      }

      const { imageBase64, mimeType } = (req.body || {}) as {
        imageBase64?: string;
        mimeType?: string;
      };

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'Data gambar tidak ditemukan.' });
        return;
      }
      if (!mimeType || !ALLOWED_MIMES.has(mimeType)) {
        res.status(400).json({ error: 'Format gambar harus JPG, PNG, atau WEBP.' });
        return;
      }
      if (imageBase64.length > 9_000_000) {
        res.status(413).json({ error: 'Ukuran gambar terlalu besar.' });
        return;
      }

      const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');

      const prompt = `Ekstrak tabel "LIST KENDARAAN STOP OPERASIONAL" dari gambar ini persis sesuai isi aslinya tanpa mengubah teks/angka.
Aturan format:
- Tanggal laporan header (mis. "01 Des 2026" atau "01/12/2026") -> YYYY-MM-DD.
- Kolom STOP OPS dan SELESAI menggunakan format Indonesia DD/MM/YYYY (tanggal dulu, lalu bulan). Konversi tepat ke YYYY-MM-DD (contoh: 05/01/2026 -> 2026-01-05, 18/12/2026 -> 2026-12-18). Jika kosong, isi "".
- Jam STOP OPS dan SELESAI -> HH:MM (24 jam). Abaikan kolom DOWNTIME LIMIT.
- Shift -> "Pagi", "Siang", atau "Malam".
- bju dari baris "KENDARAAN BJU", gs dari "KENDARAAN GS BJU" (null jika tidak tercantum).
- Untuk setiap baris NOPOL, ambil plat, kerusakan, stopTgl, stopJam, selTgl, selJam, status ("BENGKEL", "NON SGO", "ASURANSI", atau "SELESAI"), lokasi, ket.`;

      const schema = {
        type: Type.OBJECT,
        properties: {
          tanggal: { type: Type.STRING },
          shift: { type: Type.STRING },
          bju: { type: Type.INTEGER, nullable: true },
          gs: { type: Type.INTEGER, nullable: true },
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                plat: { type: Type.STRING },
                kerusakan: { type: Type.STRING },
                stopTgl: { type: Type.STRING },
                stopJam: { type: Type.STRING },
                selTgl: { type: Type.STRING },
                selJam: { type: Type.STRING },
                status: { type: Type.STRING },
                lokasi: { type: Type.STRING },
                ket: { type: Type.STRING },
              },
              required: ['plat', 'status'],
            },
          },
        },
        required: ['items'],
      };

      const attempts: Array<{ model: string; useThinking: boolean; delayMs: number }> = [
        { model: 'gemini-4-hydrogen', useThinking: false, delayMs: 0 },
        { model: 'gemini-3.1-flash-lite', useThinking: false, delayMs: 250 },
        { model: 'gemini-4-hydrogen', useThinking: true, delayMs: 600 },
      ];

      let lastErr: unknown = null;
      for (const attempt of attempts) {
        if (attempt.delayMs > 0) {
          await new Promise((r) => setTimeout(r, attempt.delayMs));
        }
        try {
          const response = await ai.models.generateContent({
            model: attempt.model,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: cleanBase64,
                  },
                },
                { text: prompt },
              ],
            },
            config: {
              ...(attempt.useThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
              responseMimeType: 'application/json',
              responseSchema: schema,
            },
          });

          const rawText = (response.text ?? '').trim();
          if (!rawText) {
            throw new Error('Model tidak mengembalikan hasil ekstraksi.');
          }
          const parsed = extractJsonObject(rawText);
          res.json(parsed);
          return;
        } catch (err) {
          lastErr = err;
          if (!isTransientAiError(err) && attempt.model === 'gemini-3.1-flash-lite') {
            break;
          }
        }
      }

      throw lastErr || new Error('Gagal mengekstrak gambar laporan.');
    } catch (err) {
      console.error('Extract report error:', err);
      const { status, message } = formatFriendlyAiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Unknown /api/* routes always return JSON 404 (never SPA HTML)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  // Always return clean JSON for any /api error (prevents HTML Unexpected token '<')
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status =
      typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    const rawMsg = err instanceof Error ? err.message : 'Terjadi kesalahan pada server API.';
    const safeMsg =
      err instanceof SyntaxError || rawMsg.toLowerCase().includes('token')
        ? 'Format permintaan JSON tidak valid.'
        : rawMsg;
    res.status(status).json({ error: safeMsg });
  });

  if (process.env.NODE_ENV !== 'production') {
    // Serve a clean, zero-WebSocket Vite client shim so reverse proxies blocking WS
    // never trigger "[vite] failed to connect to websocket" or Unhandled Rejections.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if (typeof document !== 'undefined') {
  document.querySelectorAll('style[data-vite-dev-id]').forEach((el) => {
    sheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) { return url; }
export class ErrorOverlay extends (typeof HTMLElement !== 'undefined' ? HTMLElement : Object) {}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
