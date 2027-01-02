import crypto from 'node:crypto';
import QRCode from 'qrcode';
import {
  generateInvoicePdfBuffer,
  type EmailOrderPayload,
  type EmailParticipant,
} from './serverMailer.ts';

export type WhatsAppProvider = 'waha' | 'fonnte' | 'none';

export interface WhatsAppDispatchResult {
  ok: boolean;
  configured: boolean;
  provider: WhatsAppProvider;
  invoiceSent: boolean;
  epassSentCount: number;
  epassTotalCount: number;
  errors: string[];
  sentAt: string;
}

export interface WhatsAppEventDiagnostic {
  at: string;
  orderId: string;
  provider?: WhatsAppProvider;
  ok: boolean;
  invoiceSent: boolean;
  epassSentCount: number;
  epassTotalCount: number;
  error?: string;
}

const EVENT_META = {
  name: 'Cinepreneur 2026',
  subtitle: 'Talkshow & Film Showcase',
  dateLabel: 'Kamis, 10 Desember 2026',
  timeLabel: '08.00 WIB – Selesai',
  venue: 'Aula Global Institute',
};

const DEFAULT_PUBLIC_BASE_URL = 'https://cinepreneur.ai.studio';
const FALLBACK_LINK_KEY = crypto.randomBytes(32).toString('hex');

function getLinkSigningSecret(): string {
  return (
    process.env.SESSION_SECRET?.trim() ||
    process.env.PAYMENT_WEBHOOK_SECRET?.trim() ||
    process.env.FONNTE_TOKEN?.trim() ||
    FALLBACK_LINK_KEY
  );
}

export function signMediaToken(kind: 'invoice' | 'epass', id: string): string {
  return crypto
    .createHmac('sha256', getLinkSigningSecret())
    .update(`${kind}:${id.toUpperCase()}`)
    .digest('hex')
    .slice(0, 32);
}

export function verifyMediaToken(kind: 'invoice' | 'epass', id: string, token: string): boolean {
  if (!token || typeof token !== 'string' || token.length < 16) return false;
  const expected = signMediaToken(kind, id);
  const bufA = Buffer.from(token);
  const bufB = Buffer.from(expected);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getSafePublicBaseUrl(overrideUrl?: string): string {
  const candidates = [overrideUrl, process.env.PUBLIC_BASE_URL, process.env.APP_URL, DEFAULT_PUBLIC_BASE_URL];
  for (const raw of candidates) {
    const trimmed = (raw || '').trim().replace(/\/+$/, '');
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // try next candidate
    }
  }
  return DEFAULT_PUBLIC_BASE_URL;
}

export function createSignedInvoiceUrl(orderId: string, baseUrl?: string): string {
  const origin = getSafePublicBaseUrl(baseUrl);
  const token = signMediaToken('invoice', orderId);
  return `${origin}/api/payments/invoice/${encodeURIComponent(orderId)}?t=${token}`;
}

export function createSignedEpassUrl(ticketCode: string, baseUrl?: string): string {
  const origin = getSafePublicBaseUrl(baseUrl);
  const token = signMediaToken('epass', ticketCode);
  return `${origin}/api/payments/epass/${encodeURIComponent(ticketCode)}?t=${token}`;
}

function formatRupiah(amount: number): string {
  return 'Rp ' + Math.round(amount).toLocaleString('id-ID');
}

/**
 * Normalizes Indonesian / international phone numbers to WAHA chatId format (`62812...@c.us`).
 * Returns null if the number is invalid or too short.
 */
export function normalizeWhatsAppChatId(rawPhone: string): string | null {
  let digits = String(rawPhone || '').replace(/\D+/g, '');
  if (!digits || digits.length < 8) return null;

  if (digits.startsWith('0')) {
    digits = '62' + digits.slice(1);
  } else if (digits.startsWith('8')) {
    digits = '62' + digits;
  }

  if (digits.length < 10 || digits.length > 16) return null;
  return `${digits}@c.us`;
}

export function normalizePhoneDigits(rawPhone: string): string | null {
  const chatId = normalizeWhatsAppChatId(rawPhone);
  return chatId ? chatId.replace(/@c\.us$/, '') : null;
}

function getValidatedBaseUrl(rawUrl?: string): string | null {
  const trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function getWhatsAppStatus(): {
  configured: boolean;
  provider: WhatsAppProvider;
  session: string;
  maskedHost: string | null;
} {
  const wahaUrl = getValidatedBaseUrl(process.env.WHATSAPP_API_URL);
  const session = process.env.WHATSAPP_SESSION?.trim() || 'default';
  if (wahaUrl) {
    let maskedHost: string | null = null;
    try {
      const host = new URL(wahaUrl).hostname;
      maskedHost = host.length > 8 ? `${host.slice(0, 4)}***${host.slice(-4)}` : host;
    } catch {
      maskedHost = null;
    }
    return {
      configured: true,
      provider: 'waha',
      session,
      maskedHost,
    };
  }

  const fonnteToken = process.env.FONNTE_TOKEN?.trim() || '';
  if (fonnteToken) {
    return {
      configured: true,
      provider: 'fonnte',
      session: 'fonnte-free',
      maskedHost: `api.fonnte.com (${fonnteToken.slice(0, 3)}***)`,
    };
  }

  return {
    configured: false,
    provider: 'none',
    session,
    maskedHost: null,
  };
}

function buildWahaHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  const apiKey = process.env.WHATSAPP_API_KEY?.trim();
  if (apiKey) {
    headers['X-Api-Key'] = apiKey;
  }
  return headers;
}

async function postWaha(endpointPath: string, body: Record<string, unknown>): Promise<void> {
  const baseUrl = getValidatedBaseUrl(process.env.WHATSAPP_API_URL);
  if (!baseUrl) {
    throw new Error('WHATSAPP_API_URL belum dikonfigurasi.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const resp = await fetch(`${baseUrl}${endpointPath}`, {
      method: 'POST',
      headers: buildWahaHeaders(),
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const detail = await resp.text().catch(() => '');
      const snippet = detail.replace(/\s+/g, ' ').trim().slice(0, 180);
      throw new Error(`WAHA HTTP ${resp.status}${snippet ? ` — ${snippet}` : ''}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

async function postFonnte(targetDigits: string, message: string): Promise<void> {
  const token = process.env.FONNTE_TOKEN?.trim();
  if (!token) {
    throw new Error('FONNTE_TOKEN belum dikonfigurasi.');
  }

  const params = new URLSearchParams();
  params.set('target', targetDigits);
  params.set('message', message);
  params.set('countryCode', '62');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const resp = await fetch('https://api.fonnte.com/send', {
      method: 'POST',
      headers: {
        Authorization: token,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
      signal: controller.signal,
    });

    const rawText = await resp.text().catch(() => '');
    let parsed: { status?: boolean; reason?: string } | null = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }

    if (!resp.ok || (parsed && parsed.status === false)) {
      const reason = parsed?.reason || rawText.replace(/\s+/g, ' ').trim().slice(0, 180) || `HTTP ${resp.status}`;
      throw new Error(`Fonnte: ${reason}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

function buildInvoiceCaption(order: EmailOrderPayload, invoiceUrl?: string): string {
  const buyerName = order.buyerName || order.participants[0]?.name || 'Peserta Cinepreneur';
  const methodLabel = order.paymentMethod === 'BANK_TRANSFER' ? 'Transfer Bank' : 'QRIS Dinamis';
  const lines = [
    `*INVOICE PEMBAYARAN LUNAS — ${EVENT_META.name.toUpperCase()}*`,
    '',
    `Halo, *${buyerName}*! Pembayaran Anda telah diterima.`,
    '',
    `• No. Invoice: \`${order.orderId}\``,
    `• Jumlah Tiket: ${order.quantity} Peserta`,
    `• Total Dibayar: *${formatRupiah(order.totalAmount)}*`,
    `• Metode: ${methodLabel}`,
    `• Status: *LUNAS*`,
    '',
  ];
  if (invoiceUrl) {
    lines.push('📄 *Unduh PDF Invoice Resmi:*');
    lines.push(invoiceUrl);
    lines.push('');
    lines.push('QR Code *E-Pass* dikirimkan pada pesan berikutnya.');
  } else {
    lines.push('File *PDF Invoice resmi* terlampir pada pesan ini.');
    lines.push('QR Code *E-Pass* dikirimkan pada pesan berikutnya.');
  }
  return lines.join('\n');
}

function buildEpassCaption(
  participant: EmailParticipant,
  orderId: string,
  index: number,
  total: number,
  epassUrl?: string
): string {
  const header = total > 1 ? `E-PASS #${index + 1}/${total}` : 'OFFICIAL E-PASS';
  const lines = [
    `*${header} — ${EVENT_META.name.toUpperCase()}*`,
    '',
    `Kode Tiket: *\`${participant.ticket_code}\`*`,
    `Nama: ${participant.name}`,
    `Institusi: ${participant.institution || '-'}`,
    `Order ID: \`${orderId}\``,
    '',
    `Jadwal: ${EVENT_META.dateLabel}`,
    `Waktu: ${EVENT_META.timeLabel}`,
    `Lokasi: *${EVENT_META.venue}*`,
    '',
  ];
  if (epassUrl) {
    lines.push('🎫 *Buka / Unduh Gambar QR E-Pass PNG:*');
    lines.push(epassUrl);
    lines.push('');
    lines.push('Simpan gambar QR tersebut dan tunjukkan ke panitia saat check-in di lokasi.');
  } else {
    lines.push('Simpan gambar QR ini dan tunjukkan ke panitia saat check-in di lokasi.');
  }
  return lines.join('\n');
}

/**
 * Sends 2 separate WhatsApp messages automatically when an order is PAID:
 *  - Mode 1 (WAHA Self-Host, `WHATSAPP_API_URL`): real binary PDF Invoice + PNG QR E-Pass attachments
 *  - Mode 2 (Fonnte Free, `FONNTE_TOKEN` — 1,000 msgs/month free, NO VPS): 2 messages with HMAC-signed PDF & QR PNG links
 */
export async function sendOrderConfirmationWhatsApp(
  order: EmailOrderPayload,
  publicBaseUrl?: string
): Promise<WhatsAppDispatchResult> {
  const sentAt = new Date().toISOString();
  const status = getWhatsAppStatus();
  if (!status.configured) {
    return {
      ok: false,
      configured: false,
      provider: 'none',
      invoiceSent: false,
      epassSentCount: 0,
      epassTotalCount: order.participants.length,
      errors: ['Isi FONNTE_TOKEN (gratis tanpa VPS) atau WHATSAPP_API_URL di Settings → Secrets.'],
      sentAt,
    };
  }

  const errors: string[] = [];
  let invoiceSent = false;
  let epassSentCount = 0;

  const buyerPhone = order.participants[0]?.phone || '';
  const buyerChatId = normalizeWhatsAppChatId(buyerPhone);
  const buyerDigits = normalizePhoneDigits(buyerPhone);

  // --- WA 1: Invoice Pembayaran ---
  if (!buyerChatId || !buyerDigits) {
    errors.push(`Nomor WhatsApp pembeli tidak valid (${buyerPhone || 'kosong'}).`);
  } else {
    try {
      if (status.provider === 'waha') {
        const invoicePdf = await generateInvoicePdfBuffer(order);
        await postWaha('/api/sendFile', {
          session: status.session,
          chatId: buyerChatId,
          file: {
            mimetype: 'application/pdf',
            filename: `Invoice_Cinepreneur2026_${order.orderId}.pdf`,
            data: invoicePdf.toString('base64'),
          },
          caption: buildInvoiceCaption(order),
        });
      } else {
        const invoiceUrl = createSignedInvoiceUrl(order.orderId, publicBaseUrl);
        await postFonnte(buyerDigits, buildInvoiceCaption(order, invoiceUrl));
      }
      invoiceSent = true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`Gagal kirim WA 1 (Invoice): ${msg}`);
      console.error('[whatsapp] Invoice message failed:', order.orderId, msg);
    }
  }

  // --- WA 2: QR Code E-Pass (per participant) ---
  for (let idx = 0; idx < order.participants.length; idx++) {
    const p = order.participants[idx];
    const targetChatId = normalizeWhatsAppChatId(p.phone || buyerPhone);
    const targetDigits = normalizePhoneDigits(p.phone || buyerPhone);
    if (!targetChatId || !targetDigits) {
      errors.push(`Nomor WA peserta #${idx + 1} (${p.ticket_code}) tidak valid.`);
      continue;
    }

    try {
      if (status.provider === 'waha') {
        const qrBuffer = await QRCode.toBuffer(p.ticket_code, {
          type: 'png',
          width: 520,
          margin: 2,
          errorCorrectionLevel: 'H',
          color: {
            dark: '#0f172a',
            light: '#ffffff',
          },
        });

        await postWaha('/api/sendImage', {
          session: status.session,
          chatId: targetChatId,
          file: {
            mimetype: 'image/png',
            filename: `EPass_Cinepreneur2026_${p.ticket_code}.png`,
            data: qrBuffer.toString('base64'),
          },
          caption: buildEpassCaption(p, order.orderId, idx, order.participants.length),
        });
      } else {
        const epassUrl = createSignedEpassUrl(p.ticket_code, publicBaseUrl);
        await postFonnte(
          targetDigits,
          buildEpassCaption(p, order.orderId, idx, order.participants.length, epassUrl)
        );
      }
      epassSentCount += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`Gagal kirim WA 2 (E-Pass ${p.ticket_code}): ${msg}`);
      console.error('[whatsapp] E-Pass message failed:', p.ticket_code, msg);
    }
  }

  return {
    ok: invoiceSent && epassSentCount === order.participants.length,
    configured: true,
    provider: status.provider,
    invoiceSent,
    epassSentCount,
    epassTotalCount: order.participants.length,
    errors,
    sentAt,
  };
}
