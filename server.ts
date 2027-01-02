import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import {
  OFFICIAL_STATIC_QRIS,
  convertStaticToDynamicQris,
  parseQrisInfo,
  verifyQrisCrc,
} from './src/lib/qris.ts';
import {
  generateInvoicePdfBuffer,
  getSmtpStatus,
  sendOrderConfirmationEmails,
  type EmailEventDiagnostic,
  type EmailOrderPayload,
  type EmailParticipant,
} from './serverMailer.ts';
import {
  getWhatsAppStatus,
  normalizeWhatsAppChatId,
  sendOrderConfirmationWhatsApp,
  verifyMediaToken,
  type WhatsAppEventDiagnostic,
} from './serverWhatsApp.ts';

const invoiceSnapshotCache = new Map<string, EmailOrderPayload>();

function cacheInvoiceSnapshot(order: EmailOrderPayload): void {
  if (invoiceSnapshotCache.size >= 50) {
    const oldest = invoiceSnapshotCache.keys().next().value;
    if (oldest) invoiceSnapshotCache.delete(oldest);
  }
  invoiceSnapshotCache.set(order.orderId.toUpperCase(), order);
}

function resolvePublicOrigin(req: Request): string {
  const fromEnv = (process.env.PUBLIC_BASE_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (fromEnv && /^https?:\/\//i.test(fromEnv)) {
    try {
      return new URL(fromEnv).origin;
    } catch {
      // fall through
    }
  }
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (host) {
    const proto = forwardedProto === 'https' || forwardedProto === 'http' ? forwardedProto : host.includes('localhost') || host.startsWith('127.') ? 'http' : 'https';
    return `${proto}://${host}`;
  }
  return 'https://cinepreneur.ai.studio';
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number.parseInt(process.env.PORT || '3000', 10);
const TICKET_PRICE = 10;
const MAX_TICKETS = 10;
const PAYMENT_EXPIRY_MS = 15 * 60 * 1000;

// Ephemeral signing key fallback if SESSION_SECRET is unset
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

interface StoredParticipantSummary {
  name: string;
  email: string;
  phone: string;
  institution: string;
  ticket_code: string;
}

interface PaymentOrderRecord {
  orderId: string;
  quantity: number;
  unitPrice: number;
  baseAmount: number;
  uniqueCode: number;
  totalAmount: number;
  qrisString: string;
  merchantName: string;
  merchantNmid: string;
  merchantCity: string;
  status: 'PENDING' | 'PAID' | 'EXPIRED';
  createdAt: string;
  expiresAt: string;
  paidAt?: string;
  paidSource?: 'WEBHOOK' | 'MUTATION_API' | 'ADMIN_MANUAL' | 'SANDBOX_TEST';
  paymentRef?: string;
  participants: StoredParticipantSummary[];
  buyerEmail: string;
  lookupToken: string;
  emailDispatchStatus?: 'PENDING' | 'SENT' | 'FAILED' | 'NOT_CONFIGURED';
  emailSentAt?: string;
  emailLastError?: string;
  whatsappDispatchStatus?: 'PENDING' | 'SENT' | 'FAILED' | 'NOT_CONFIGURED';
  whatsappSentAt?: string;
  whatsappLastError?: string;
}

const ordersById = new Map<string, PaymentOrderRecord>();

const recentEmailEvents: EmailEventDiagnostic[] = [];
const emailSendingIds = new Set<string>();
let totalEmailsDispatched = 0;

const recentWhatsAppEvents: WhatsAppEventDiagnostic[] = [];
const whatsappSendingIds = new Set<string>();
let totalWhatsAppDispatched = 0;

function recordEmailEvent(event: EmailEventDiagnostic): void {
  recentEmailEvents.unshift(event);
  if (recentEmailEvents.length > 20) {
    recentEmailEvents.length = 20;
  }
}

function recordWhatsAppEvent(event: WhatsAppEventDiagnostic): void {
  recentWhatsAppEvents.unshift(event);
  if (recentWhatsAppEvents.length > 20) {
    recentWhatsAppEvents.length = 20;
  }
}

function toEmailOrderPayload(order: PaymentOrderRecord): EmailOrderPayload {
  const buyerName = order.participants[0]?.name || 'Peserta Cinepreneur';
  return {
    orderId: order.orderId,
    buyerName,
    buyerEmail: order.buyerEmail,
    quantity: order.quantity,
    unitPrice: order.unitPrice,
    baseAmount: order.baseAmount,
    uniqueCode: order.uniqueCode,
    totalAmount: order.totalAmount,
    paymentMethod: 'QRIS_DINAMIS',
    merchantName: order.merchantName,
    merchantNmid: order.merchantNmid,
    paidAt: order.paidAt,
    paidSource: order.paidSource,
    paymentRef: order.paymentRef,
    participants: order.participants.map((p) => ({
      name: p.name,
      email: p.email,
      phone: p.phone,
      institution: p.institution,
      ticket_code: p.ticket_code,
    })),
  };
}

function triggerOrderEmailsAsync(order: PaymentOrderRecord, force = false): void {
  if (!order.buyerEmail) return;
  if (!force && (order.emailDispatchStatus === 'SENT' || emailSendingIds.has(order.orderId))) {
    return;
  }
  const smtp = getSmtpStatus();
  if (!smtp.configured) {
    order.emailDispatchStatus = 'NOT_CONFIGURED';
    return;
  }
  emailSendingIds.add(order.orderId);
  order.emailDispatchStatus = 'PENDING';
  const payload = toEmailOrderPayload(order);

  void sendOrderConfirmationEmails(payload)
    .then((res) => {
      order.emailDispatchStatus = res.ok ? 'SENT' : 'FAILED';
      order.emailSentAt = res.sentAt;
      order.emailLastError = res.errors.length > 0 ? res.errors.join(' | ') : undefined;
      if (res.invoiceSent) totalEmailsDispatched += 1;
      totalEmailsDispatched += res.epassSentCount;
      recordEmailEvent({
        at: res.sentAt,
        orderId: order.orderId,
        ok: res.ok,
        invoiceSent: res.invoiceSent,
        epassSentCount: res.epassSentCount,
        epassTotalCount: res.epassTotalCount,
        error: res.errors[0],
      });
    })
    .catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      order.emailDispatchStatus = 'FAILED';
      order.emailLastError = msg;
      recordEmailEvent({
        at: new Date().toISOString(),
        orderId: order.orderId,
        ok: false,
        invoiceSent: false,
        epassSentCount: 0,
        epassTotalCount: payload.participants.length,
        error: msg,
      });
      console.error('[mailer] Async email trigger failed:', order.orderId, msg);
    })
    .finally(() => {
      emailSendingIds.delete(order.orderId);
    });

  // Also trigger optional self-hosted WAHA WhatsApp dispatch (no-op if WHATSAPP_API_URL is unset)
  triggerOrderWhatsAppAsync(order, force);
}

function triggerOrderWhatsAppAsync(order: PaymentOrderRecord, force = false): void {
  if (!force && (order.whatsappDispatchStatus === 'SENT' || whatsappSendingIds.has(order.orderId))) {
    return;
  }
  const wa = getWhatsAppStatus();
  if (!wa.configured) {
    order.whatsappDispatchStatus = 'NOT_CONFIGURED';
    return;
  }
  whatsappSendingIds.add(order.orderId);
  order.whatsappDispatchStatus = 'PENDING';
  const payload = toEmailOrderPayload(order);
  cacheInvoiceSnapshot(payload);

  void sendOrderConfirmationWhatsApp(payload)
    .then((res) => {
      order.whatsappDispatchStatus = res.ok ? 'SENT' : 'FAILED';
      order.whatsappSentAt = res.sentAt;
      order.whatsappLastError = res.errors.length > 0 ? res.errors.join(' | ') : undefined;
      if (res.invoiceSent) totalWhatsAppDispatched += 1;
      totalWhatsAppDispatched += res.epassSentCount;
      recordWhatsAppEvent({
        at: res.sentAt,
        orderId: order.orderId,
        provider: res.provider,
        ok: res.ok,
        invoiceSent: res.invoiceSent,
        epassSentCount: res.epassSentCount,
        epassTotalCount: res.epassTotalCount,
        error: res.errors[0],
      });
    })
    .catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      order.whatsappDispatchStatus = 'FAILED';
      order.whatsappLastError = msg;
      recordWhatsAppEvent({
        at: new Date().toISOString(),
        orderId: order.orderId,
        provider: wa.provider,
        ok: false,
        invoiceSent: false,
        epassSentCount: 0,
        epassTotalCount: payload.participants.length,
        error: msg,
      });
      console.error('[whatsapp] Async WA trigger failed:', order.orderId, msg);
    })
    .finally(() => {
      whatsappSendingIds.delete(order.orderId);
    });
}

interface IncomingWebhookCredit {
  id: string;
  amount: number;
  orderId?: string;
  reference: string;
  receivedAtMs: number;
  consumed: boolean;
}

const incomingWebhookCredits: IncomingWebhookCredit[] = [];
const WEBHOOK_CREDIT_TTL_MS = 30 * 60 * 1000;

function pruneWebhookCredits(): void {
  const cutoff = Date.now() - WEBHOOK_CREDIT_TTL_MS;
  for (let i = incomingWebhookCredits.length - 1; i >= 0; i--) {
    if (incomingWebhookCredits[i].consumed || incomingWebhookCredits[i].receivedAtMs < cutoff) {
      incomingWebhookCredits.splice(i, 1);
    }
  }
}

interface WebhookDiagnosticEvent {
  id: string;
  at: string;
  httpStatus: number;
  outcome: 'MATCHED' | 'QUEUED' | 'NO_MATCH' | 'INVALID_SECRET' | 'BAD_BODY' | 'UNCONFIGURED';
  detectedAmount: number | null;
  orderId: string | null;
  contentType: string;
  bodyKeys?: string[];
  bodyLen?: number;
  placeholderDetected?: boolean;
}

const recentWebhookEvents: WebhookDiagnosticEvent[] = [];

function recordWebhookEvent(event: Omit<WebhookDiagnosticEvent, 'id' | 'at'>): void {
  recentWebhookEvents.unshift({
    id: crypto.randomBytes(4).toString('hex'),
    at: new Date().toISOString(),
    ...event,
  });
  if (recentWebhookEvents.length > 15) {
    recentWebhookEvents.length = 15;
  }
}

// Optional in-memory admin credential hash (only used when ADMIN_PASSCODE env var is unset)
let claimedAdminHash: { salt: string; hash: string } | null = null;

function getStaticQrisPayload(): string {
  const fromEnv = process.env.QRIS_STATIC_PAYLOAD?.trim();
  if (fromEnv && verifyQrisCrc(fromEnv)) {
    return fromEnv;
  }
  return OFFICIAL_STATIC_QRIS;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function hashPasscode(passcode: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return { salt, hash };
}

function signAdminToken(email: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: email,
      role: 'admin',
      exp: Date.now() + 8 * 60 * 60 * 1000,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminToken(token: string): { sub: string; role: string; exp: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  if (!timingSafeEqualStr(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed || parsed.role !== 'admin' || typeof parsed.exp !== 'number') return null;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Diperlukan otentikasi panitia/admin.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const verified = verifyAdminToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Sesi admin tidak valid atau telah berakhir.' });
    return;
  }
  (req as Request & { adminEmail?: string }).adminEmail = verified.sub;
  next();
}

function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function isValidEmail(email: string): boolean {
  return /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(email) && email.length <= 120;
}

function isValidOrderId(id: string): boolean {
  return /^[A-Z0-9-]{6,40}$/.test(id);
}

function allocateUniqueCode(baseAmount: number): number {
  const activeTotals = new Set<number>();
  const now = Date.now();
  for (const order of ordersById.values()) {
    if (order.status === 'PENDING' && new Date(order.expiresAt).getTime() > now) {
      activeTotals.add(order.totalAmount);
    }
  }
  // Pick random 1..499 unique code not currently colliding with another active pending order
  for (let attempt = 0; attempt < 200; attempt++) {
    const code = crypto.randomInt(1, 500);
    if (!activeTotals.has(baseAmount + code)) {
      return code;
    }
  }
  return crypto.randomInt(1, 999);
}

function isPrivateOrLocalHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (lower === 'localhost' || lower === '0.0.0.0' || lower === '::1') return true;
  if (/^127\./.test(lower)) return true;
  if (/^10\./.test(lower)) return true;
  if (/^169\.254\./.test(lower)) return true;
  if (/^192\.168\./.test(lower)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(lower)) return true;
  return false;
}

function parseAmountFromNotification(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw);
  }
  if (typeof raw === 'string') {
    // Prioritize explicit currency-prefixed amounts (e.g. "Rp 10", "Rp 55.000", "Rp55.000,00", "IDR 55,000")
    // so timestamps, years (2026), or order IDs in DANA notifications are not mistaken for the amount.
    const currencyMatch = raw.match(/(?:Rp\.?|IDR)\s*(\d{1,3}(?:[.,]\d{3})+|\d{1,9})(?:[.,]\d{1,2})?/i);
    if (currencyMatch) {
      const digitsOnly = currencyMatch[1].replace(/[.,]/g, '');
      const num = Number.parseInt(digitsOnly, 10);
      if (Number.isFinite(num) && num > 0) return num;
    }

    // Fallback for numeric strings like "10", "55000", "55.000", "55000.00"
    const match = raw.match(/\b(\d{1,3}(?:[.,]\d{3})+|\d{1,9})(?:[.,]00)?\b/);
    if (!match) return null;
    const digitsOnly = match[1].replace(/[.,]/g, '');
    const num = Number.parseInt(digitsOnly, 10);
    return Number.isFinite(num) && num > 0 ? num : null;
  }
  return null;
}

async function checkExternalMutationApi(order: PaymentOrderRecord): Promise<boolean> {
  const apiUrlStr = process.env.QRIS_MUTATION_API_URL?.trim();
  if (!apiUrlStr) return false;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(apiUrlStr);
  } catch {
    return false;
  }

  if (parsedUrl.protocol !== 'https:' || isPrivateOrLocalHost(parsedUrl.hostname)) {
    return false;
  }

  parsedUrl.searchParams.set('amount', String(order.totalAmount));
  parsedUrl.searchParams.set('order_id', order.orderId);

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  const apiKey = process.env.QRIS_MUTATION_API_KEY?.trim();
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  try {
    const resp = await fetch(parsedUrl.toString(), {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(7000),
    });
    if (!resp.ok) return false;
    const data = (await resp.json()) as Record<string, unknown>;

    // Support common Indonesian mutation/payment gateway response shapes
    if (data.paid === true || data.status === 'PAID' || data.status === 'SETTLED' || data.status === 'SUKSES') {
      return true;
    }

    const list = Array.isArray(data.data)
      ? data.data
      : Array.isArray(data.mutations)
      ? data.mutations
      : Array.isArray(data.transactions)
      ? data.transactions
      : null;

    if (list) {
      const orderCreatedMs = new Date(order.createdAt).getTime() - 60_000;
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const txType = String(rec.type || rec.direction || 'CR').toUpperCase();
        if (txType === 'DB' || txType === 'DEBIT' || txType === 'OUT') continue;
        const txAmount = parseAmountFromNotification(rec.amount ?? rec.nominal ?? rec.kredit);
        if (txAmount !== order.totalAmount) continue;
        if (typeof rec.date === 'string' || typeof rec.timestamp === 'string' || typeof rec.created_at === 'string') {
          const txMs = new Date(String(rec.date || rec.timestamp || rec.created_at)).getTime();
          if (Number.isFinite(txMs) && txMs < orderCreatedMs) continue;
        }
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

function processIncomingPaymentMatch(
  rawBody: unknown,
  options?: { queueIfUnmatched?: boolean }
): {
  matched: boolean;
  queued?: boolean;
  detectedAmount: number | null;
  order?: PaymentOrderRecord;
  message?: string;
} {
  pruneWebhookCredits();
  // Support Moota array webhook format
  const items: Array<Record<string, unknown>> = Array.isArray(rawBody)
    ? rawBody.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    : rawBody && typeof rawBody === 'object'
    ? [rawBody as Record<string, unknown>]
    : [];

  let lastDetectedAmount: number | null = null;
  const now = Date.now();

  for (const body of items) {
    // Skip outgoing debit mutations (e.g., Moota type DB)
    const txType = String(body.type || body.direction || 'CR').toUpperCase();
    if (txType === 'DB' || txType === 'DEBIT' || txType === 'OUT') continue;

    // Ignore non-settled gateway statuses when explicitly supplied
    if (typeof body.transaction_status === 'string') {
      const ts = body.transaction_status.toLowerCase();
      if (!['settlement', 'capture', 'paid', 'success', 'sukses'].includes(ts)) continue;
    }

    const explicitOrderId = sanitizeText(
      body.orderId ?? body.order_id ?? body.external_id ?? body.merchant_ref,
      40
    ).toUpperCase();

    const combinedText = [body.title, body.message, body.text, body.notification, body.description, body.body, body.content]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .join(' ');

    const detectedAmount =
      parseAmountFromNotification(
        body.amount ?? body.nominal ?? body.totalAmount ?? body.gross_amount ?? body.total_amount ?? body.kredit
      ) ?? parseAmountFromNotification(combinedText);

    if (detectedAmount !== null) {
      lastDetectedAmount = detectedAmount;
    }

    let matchedOrder: PaymentOrderRecord | null = null;

    if (explicitOrderId && isValidOrderId(explicitOrderId)) {
      const candidate = ordersById.get(explicitOrderId);
      if (candidate && candidate.status === 'PENDING') {
        refreshExpiry(candidate);
        if (candidate.status === 'PENDING') {
          if (detectedAmount === null || detectedAmount === candidate.totalAmount) {
            matchedOrder = candidate;
          }
        }
      }
    }

    if (!matchedOrder && detectedAmount !== null) {
      for (const candidate of ordersById.values()) {
        if (
          candidate.status === 'PENDING' &&
          new Date(candidate.expiresAt).getTime() > now &&
          candidate.totalAmount === detectedAmount
        ) {
          matchedOrder = candidate;
          break;
        }
      }
    }

    if (matchedOrder) {
      matchedOrder.status = 'PAID';
      matchedOrder.paidAt = new Date().toISOString();
      matchedOrder.paidSource = 'WEBHOOK';
      matchedOrder.paymentRef =
        sanitizeText(
          body.reference ?? body.ref ?? body.trx_id ?? body.transaction_id ?? body.mutation_id ?? body.id,
          64
        ) || `WH-${Date.now()}`;
      return {
        matched: true,
        detectedAmount,
        order: matchedOrder,
      };
    }

    if (options?.queueIfUnmatched && detectedAmount !== null) {
      const reference =
        sanitizeText(
          body.reference ?? body.ref ?? body.trx_id ?? body.transaction_id ?? body.mutation_id ?? body.id,
          64
        ) || `WH-${Date.now()}`;
      incomingWebhookCredits.push({
        id: crypto.randomBytes(8).toString('hex'),
        amount: detectedAmount,
        orderId: explicitOrderId && isValidOrderId(explicitOrderId) ? explicitOrderId : undefined,
        reference,
        receivedAtMs: now,
        consumed: false,
      });
      return {
        matched: false,
        queued: true,
        detectedAmount,
        message: 'Dana masuk diterima dan diantrekan untuk dicocokkan saat order memeriksa status.',
      };
    }
  }

  return {
    matched: false,
    detectedAmount: lastDetectedAmount,
    message: 'Tidak ada tagihan PENDING yang cocok dengan nominal/order tersebut.',
  };
}

function publicOrderView(order: PaymentOrderRecord) {
  return {
    orderId: order.orderId,
    quantity: order.quantity,
    unitPrice: order.unitPrice,
    baseAmount: order.baseAmount,
    uniqueCode: order.uniqueCode,
    totalAmount: order.totalAmount,
    qrisString: order.qrisString,
    merchantName: order.merchantName,
    merchantNmid: order.merchantNmid,
    merchantCity: order.merchantCity,
    status: order.status,
    createdAt: order.createdAt,
    expiresAt: order.expiresAt,
    paidAt: order.paidAt || null,
    paidSource: order.paidSource || null,
    paymentRef: order.paymentRef || null,
    emailDispatchStatus: order.emailDispatchStatus || null,
    emailSentAt: order.emailSentAt || null,
  };
}

function refreshExpiry(order: PaymentOrderRecord): void {
  if (order.status === 'PENDING' && Date.now() > new Date(order.expiresAt).getTime()) {
    order.status = 'EXPIRED';
  }
}

async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));
  app.use(express.urlencoded({ extended: false, limit: '256kb' }));
  app.use(express.text({ type: 'text/*', limit: '256kb' }));

  // Handle malformed JSON payloads cleanly (common if MacroDroid [not_text] contains unescaped newlines/quotes)
  app.use((err: Error & { status?: number; type?: string }, req: Request, res: Response, next: NextFunction) => {
    if (err && err.type === 'entity.parse.failed') {
      if (req.path === '/api/payments/webhook') {
        recordWebhookEvent({
          httpStatus: 400,
          outcome: 'BAD_BODY',
          detectedAmount: null,
          orderId: null,
          contentType: String(req.headers['content-type'] || 'unknown').slice(0, 60),
        });
      }
      res.status(400).json({
        error: 'Format JSON tidak valid. Untuk MacroDroid, gunakan Content-Type: application/x-www-form-urlencoded dengan body message=[not_text] agar baris baru/tanda kutip aman.',
      });
      return;
    }
    next(err);
  });

  // Basic security headers (no X-Frame-Options so AI Studio iframe works seamlessly)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Allow cross-origin API calls from GitHub Pages frontend (and any configured ALLOWED_ORIGINS)
  const allowedOrigins = new Set<string>(
    [
      'https://hafidzsazili.github.io',
      ...(process.env.ALLOWED_ORIGINS || '')
        .split(',')
        .map((o) => o.trim().replace(/\/+$/, ''))
        .filter((o) => /^https?:\/\//i.test(o)),
    ]
  );

  app.use('/api', (req, res, next) => {
    const reqOrigin = String(req.headers.origin || '').trim().replace(/\/+$/, '');
    if (reqOrigin && allowedOrigins.has(reqOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Webhook-Secret, X-Callback-Token'
      );
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Public gateway status info (no secrets leaked)
  app.get('/api/payments/config', (_req, res) => {
    const info = parseQrisInfo(getStaticQrisPayload());
    const webhookConfigured = Boolean(process.env.PAYMENT_WEBHOOK_SECRET?.trim());
    const mutationApiConfigured = Boolean(process.env.QRIS_MUTATION_API_URL?.trim());
    const adminConfigured = Boolean(process.env.ADMIN_PASSCODE?.trim() || claimedAdminHash);
    const smtp = getSmtpStatus();
    const wa = getWhatsAppStatus();

    res.json({
      ticketPrice: TICKET_PRICE,
      maxTickets: MAX_TICKETS,
      expiryMinutes: PAYMENT_EXPIRY_MS / 60000,
      merchantName: info.merchantName,
      merchantNmid: info.nmid,
      merchantCity: info.merchantCity,
      acquirer: info.acquirer,
      webhookConfigured,
      mutationApiConfigured,
      autoGatewayMode: webhookConfigured || mutationApiConfigured ? 'LIVE' : 'WEBHOOK_READY',
      adminConfigured,
      emailConfigured: smtp.configured,
      smtpMaskedUser: smtp.maskedUser,
      whatsappConfigured: wa.configured,
      whatsappProvider: wa.provider,
      whatsappMaskedHost: wa.maskedHost,
    });
  });

  // Public API catalog & live gateway status (no secrets exposed)
  app.get('/api/payments/api-info', (_req, res) => {
    const info = parseQrisInfo(getStaticQrisPayload());
    const webhookConfigured = Boolean(process.env.PAYMENT_WEBHOOK_SECRET?.trim());
    const mutationApiConfigured = Boolean(process.env.QRIS_MUTATION_API_URL?.trim());
    const smtp = getSmtpStatus();
    const wa = getWhatsAppStatus();
    res.json({
      merchantName: info.merchantName,
      merchantNmid: info.nmid,
      merchantCity: info.merchantCity,
      acquirer: info.acquirer,
      webhookConfigured,
      mutationApiConfigured,
      emailConfigured: smtp.configured,
      smtpMaskedUser: smtp.maskedUser,
      emailStats: {
        totalSent: totalEmailsDispatched,
        lastEvent: recentEmailEvents[0] || null,
      },
      whatsappConfigured: wa.configured,
      whatsappProvider: wa.provider,
      whatsappMaskedHost: wa.maskedHost,
      whatsappStats: {
        totalSent: totalWhatsAppDispatched,
        lastEvent: recentWhatsAppEvents[0] || null,
      },
      supportedGateways: ['DANA (Automate / MacroDroid / Tasker)', 'Moota', 'Midtrans', 'Xendit', 'Tripay'],
      webhookStats: {
        totalReceived: recentWebhookEvents.length,
        lastEvent: recentWebhookEvents[0] || null,
        queuedCreditsCount: incomingWebhookCredits.filter((c) => !c.consumed).length,
      },
      endpoints: [
        { method: 'GET', path: '/api/qris/generate?amount=10', desc: 'Generate JSON string QRIS dinamis + data URL' },
        { method: 'GET', path: '/api/qris/image?amount=10', desc: 'Generate gambar PNG QRIS dinamis langsung' },
        { method: 'POST', path: '/api/qris/generate', desc: 'Konversi QRIS statis ke dinamis (amount & optional fee)' },
        { method: 'POST', path: '/api/payments/create', desc: 'Buat order multi-peserta sesuai harga asli paket (tanpa kode unik)' },
        { method: 'GET', path: '/api/payments/check/:orderId', desc: 'Cek status pembayaran order (auto-polling 5 detik)' },
        { method: 'POST', path: '/api/payments/webhook', desc: 'Webhook konfirmasi otomatis dana masuk (header x-webhook-secret)' },
      ],
    });
  });

  // Direct GET dynamic QRIS JSON endpoint (e.g., /api/qris/generate?amount=10)
  app.get('/api/qris/generate', async (req, res) => {
    try {
      const rawAmount = Number(req.query.amount);
      if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > 100_000_000) {
        res.status(400).json({ error: 'Parameter query ?amount= tidak valid (contoh: ?amount=10).' });
        return;
      }
      const qrisString = convertStaticToDynamicQris(getStaticQrisPayload(), { amount: rawAmount });
      const qrDataUrl = await QRCode.toDataURL(qrisString, {
        width: 360,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      res.json({
        qrisString,
        qrDataUrl,
        info: parseQrisInfo(qrisString),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal membuat QRIS dinamis.',
      });
    }
  });

  // Direct GET dynamic QRIS PNG image endpoint (e.g., /api/qris/image?amount=55000)
  app.get('/api/qris/image', async (req, res) => {
    try {
      const rawAmount = Number(req.query.amount);
      if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > 100_000_000) {
        res.status(400).json({ error: 'Parameter query ?amount= tidak valid.' });
        return;
      }
      const qrisString = convertStaticToDynamicQris(getStaticQrisPayload(), { amount: rawAmount });
      const pngBuffer = await QRCode.toBuffer(qrisString, {
        type: 'png',
        width: 400,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'no-store');
      res.send(pngBuffer);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal membuat gambar QRIS dinamis.',
      });
    }
  });

  // Standalone dynamic QRIS generator endpoint (verssache/qris-dinamis logic)
  app.post('/api/qris/generate', async (req, res) => {
    try {
      const rawAmount = Number(req.body?.amount);
      if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > 100_000_000) {
        res.status(400).json({ error: 'Nominal tidak valid.' });
        return;
      }

      const feeType = req.body?.feeType;
      const feeValue = Number(req.body?.feeValue);
      const fee =
        (feeType === 'rupiah' || feeType === 'percent') && Number.isFinite(feeValue) && feeValue > 0
          ? { type: feeType as 'rupiah' | 'percent', value: feeValue }
          : undefined;

      const qrisString = convertStaticToDynamicQris(getStaticQrisPayload(), {
        amount: rawAmount,
        fee,
      });
      const qrDataUrl = await QRCode.toDataURL(qrisString, {
        width: 360,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#0f172a',
          light: '#ffffff',
        },
      });
      const info = parseQrisInfo(qrisString);
      res.json({
        qrisString,
        qrDataUrl,
        info,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal membuat QRIS dinamis.',
      });
    }
  });

  // Create multi-participant payment order with server-computed price & unique code
  app.post('/api/payments/create', async (req, res) => {
    try {
      const rawParticipants = req.body?.participants;
      if (!Array.isArray(rawParticipants) || rawParticipants.length < 1 || rawParticipants.length > MAX_TICKETS) {
        res.status(400).json({
          error: `Jumlah peserta harus antara 1 sampai ${MAX_TICKETS} orang.`,
        });
        return;
      }

      const participants: StoredParticipantSummary[] = [];
      const seenCodes = new Set<string>();
      for (let i = 0; i < rawParticipants.length; i++) {
        const p = rawParticipants[i];
        if (!p || typeof p !== 'object') {
          res.status(400).json({ error: `Data peserta #${i + 1} tidak valid.` });
          return;
        }
        const name = sanitizeText(p.name, 100);
        const email = sanitizeText(p.email, 120).toLowerCase();
        const phone = sanitizeText(p.phone, 25);
        const institution = sanitizeText(p.institution, 150);
        let ticketCode = sanitizeText(p.ticket_code, 40).toUpperCase();

        if (name.length < 2 || !isValidEmail(email) || phone.length < 8 || institution.length < 2) {
          res.status(400).json({
            error: `Lengkapi nama, email valid, WhatsApp, dan instansi untuk Peserta #${i + 1}.`,
          });
          return;
        }

        if (!/^CNR-2026-[A-Z0-9]{4,10}$/.test(ticketCode) || seenCodes.has(ticketCode)) {
          ticketCode = `CNR-2026-${crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 5)}`;
        }
        seenCodes.add(ticketCode);
        participants.push({ name, email, phone, institution, ticket_code: ticketCode });
      }

      // Accept pre-generated valid orderId if passed so client Firestore record stays synced, else generate
      let orderId = sanitizeText(req.body?.orderId, 40).toUpperCase();
      if (!isValidOrderId(orderId) || ordersById.has(orderId)) {
        orderId = `ORD-2026-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      }

      const quantity = participants.length;
      const unitPrice = TICKET_PRICE;
      const baseAmount = quantity * unitPrice;
      const useUniqueCode = req.body?.useUniqueCode === true;
      const uniqueCode = useUniqueCode ? allocateUniqueCode(baseAmount) : 0;
      const totalAmount = baseAmount + uniqueCode;

      const qrisString = convertStaticToDynamicQris(getStaticQrisPayload(), {
        amount: totalAmount,
      });
      const info = parseQrisInfo(qrisString);
      const qrDataUrl = await QRCode.toDataURL(qrisString, {
        width: 380,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#0f172a',
          light: '#ffffff',
        },
      });

      const createdAt = new Date().toISOString();
      const expiresAt = new Date(Date.now() + PAYMENT_EXPIRY_MS).toISOString();
      const lookupToken = crypto.randomBytes(16).toString('hex');

      const record: PaymentOrderRecord = {
        orderId,
        quantity,
        unitPrice,
        baseAmount,
        uniqueCode,
        totalAmount,
        qrisString,
        merchantName: info.merchantName,
        merchantNmid: info.nmid,
        merchantCity: info.merchantCity,
        status: 'PENDING',
        createdAt,
        expiresAt,
        participants,
        buyerEmail: participants[0].email,
        lookupToken,
      };

      ordersById.set(orderId, record);

      res.status(201).json({
        ...publicOrderView(record),
        qrDataUrl,
        lookupToken,
        tickets: participants.map((p) => p.ticket_code),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal membuat pesanan QRIS.',
      });
    }
  });

  // Check payment status (gateway-style polling endpoint)
  app.get('/api/payments/check/:orderId', async (req, res) => {
    const orderId = sanitizeText(req.params.orderId, 40).toUpperCase();
    if (!isValidOrderId(orderId)) {
      res.status(400).json({ error: 'Format Order ID tidak valid.' });
      return;
    }

    const order = ordersById.get(orderId);
    if (!order) {
      // Allow client to know server restarted / order lives in Firestore
      res.json({
        found: false,
        orderId,
        status: 'UNKNOWN',
        checkedAt: new Date().toISOString(),
      });
      return;
    }

    refreshExpiry(order);

    // Check queued authenticated webhook credits (covers orders created before a restart)
    if (order.status === 'PENDING') {
      pruneWebhookCredits();
      const orderCreatedMs = new Date(order.createdAt).getTime() - 60_000;
      const credit = incomingWebhookCredits.find(
        (c) =>
          !c.consumed &&
          c.receivedAtMs >= orderCreatedMs &&
          ((c.orderId && c.orderId === order.orderId) || (!c.orderId && c.amount === order.totalAmount))
      );
      if (credit) {
        credit.consumed = true;
        order.status = 'PAID';
        order.paidAt = new Date().toISOString();
        order.paidSource = 'WEBHOOK';
        order.paymentRef = credit.reference;
        triggerOrderEmailsAsync(order);
      }
    }

    // If still pending and an external mutation API is configured, query it securely
    if (order.status === 'PENDING' && process.env.QRIS_MUTATION_API_URL?.trim()) {
      const matched = await checkExternalMutationApi(order);
      if (matched) {
        order.status = 'PAID';
        order.paidAt = new Date().toISOString();
        order.paidSource = 'MUTATION_API';
        order.paymentRef = `MUT-${order.totalAmount}`;
        triggerOrderEmailsAsync(order);
      }
    }

    res.json({
      found: true,
      ...publicOrderView(order),
      checkedAt: new Date().toISOString(),
    });
  });

  // Authenticated webhook receiver for automatic payment confirmation
  // Compatible with MacroDroid / Tasker DANA notification forwarders, Moota, Midtrans, Xendit, and Tripay
  app.post('/api/payments/webhook', (req, res) => {
    const contentType = String(req.headers['content-type'] || 'unknown').slice(0, 60);
    const configuredSecret = process.env.PAYMENT_WEBHOOK_SECRET?.trim();
    if (!configuredSecret) {
      recordWebhookEvent({
        httpStatus: 503,
        outcome: 'UNCONFIGURED',
        detectedAmount: null,
        orderId: null,
        contentType,
      });
      res.status(503).json({
        error: 'PAYMENT_WEBHOOK_SECRET belum dikonfigurasi di server environment.',
      });
      return;
    }

    const headerSecret =
      (typeof req.headers['x-webhook-secret'] === 'string' && req.headers['x-webhook-secret'].trim()) ||
      (typeof req.headers['x-callback-token'] === 'string' && req.headers['x-callback-token'].trim()) ||
      (typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
        ? req.headers.authorization.slice('Bearer '.length).trim()
        : '');

    if (!headerSecret || !timingSafeEqualStr(headerSecret, configuredSecret)) {
      recordWebhookEvent({
        httpStatus: 401,
        outcome: 'INVALID_SECRET',
        detectedAmount: null,
        orderId: null,
        contentType,
      });
      res.status(401).json({ error: 'Webhook secret tidak valid.' });
      return;
    }

    // Normalize raw text / form / JSON webhook payloads (supports MacroDroid text/plain and multi-line notifications)
    let normalizedBody: unknown = req.body;
    let bodyLen = 0;
    let bodyKeys: string[] = [];
    let placeholderDetected = false;

    if (typeof req.body === 'string') {
      const rawStr = req.body.trim();
      bodyLen = rawStr.length;
      placeholderDetected = /\[not_text\]|\{not_text\}|\[notification\]|\{notification\}/i.test(rawStr);
      if (rawStr.startsWith('{') || rawStr.startsWith('[')) {
        try {
          normalizedBody = JSON.parse(rawStr);
        } catch {
          normalizedBody = { message: rawStr };
        }
      } else if (rawStr.includes('=') && /(^|&)(message|text|title|notification|amount|nominal)=/i.test(rawStr)) {
        const params = new URLSearchParams(rawStr);
        const obj: Record<string, string> = {};
        params.forEach((v, k) => {
          obj[k] = v;
        });
        normalizedBody = obj;
      } else {
        normalizedBody = { message: rawStr };
      }
    }

    if (normalizedBody && typeof normalizedBody === 'object' && !Array.isArray(normalizedBody)) {
      const rec = normalizedBody as Record<string, unknown>;
      bodyKeys = Object.keys(rec).slice(0, 10);
      const joinedVals = bodyKeys
        .map((k) => (typeof rec[k] === 'string' ? (rec[k] as string) : ''))
        .join(' ');
      if (bodyLen === 0) bodyLen = joinedVals.length;
      if (!placeholderDetected) {
        placeholderDetected = /\[not_text\]|\{not_text\}|\[notification\]|\{notification\}/i.test(joinedVals);
      }
    } else if (Array.isArray(normalizedBody)) {
      bodyKeys = [`array(${normalizedBody.length})`];
      if (bodyLen === 0) bodyLen = JSON.stringify(normalizedBody).length;
    }

    const result = processIncomingPaymentMatch(normalizedBody, { queueIfUnmatched: true });
    if (result.matched && result.order) {
      triggerOrderEmailsAsync(result.order);
      recordWebhookEvent({
        httpStatus: 200,
        outcome: 'MATCHED',
        detectedAmount: result.detectedAmount,
        orderId: result.order.orderId,
        contentType,
        bodyKeys,
        bodyLen,
        placeholderDetected: false,
      });
      res.json({
        matched: true,
        order: publicOrderView(result.order),
      });
      return;
    }

    if (result.queued) {
      recordWebhookEvent({
        httpStatus: 202,
        outcome: 'QUEUED',
        detectedAmount: result.detectedAmount,
        orderId: null,
        contentType,
        bodyKeys,
        bodyLen,
        placeholderDetected: false,
      });
      res.status(202).json({
        matched: false,
        queued: true,
        detectedAmount: result.detectedAmount,
        message: result.message,
      });
      return;
    }

    recordWebhookEvent({
      httpStatus: 404,
      outcome: 'NO_MATCH',
      detectedAmount: result.detectedAmount,
      orderId: null,
      contentType,
      bodyKeys,
      bodyLen,
      placeholderDetected,
    });
    res.status(404).json({
      matched: false,
      detectedAmount: result.detectedAmount,
      placeholderDetected,
      message: placeholderDetected
        ? 'Variabel notifikasi MacroDroid belum terisi otomatis (masih tertulis literal [not_text]). Pilih variabel dari tombol "..." di MacroDroid.'
        : result.message,
    });
  });

  // Safe webhook diagnostic logs (Admin-only, never exposes secrets or raw notification text)
  app.get('/api/payments/webhook-logs', requireAdminAuth, (_req, res) => {
    pruneWebhookCredits();
    res.json({
      events: recentWebhookEvents,
      queuedCredits: incomingWebhookCredits
        .filter((c) => !c.consumed)
        .map((c) => ({
          amount: c.amount,
          orderId: c.orderId || null,
          reference: c.reference,
          receivedAt: new Date(c.receivedAtMs).toISOString(),
        })),
    });
  });

  // Admin-only live webhook pipeline test (uses the exact same matching engine as /api/payments/webhook)
  app.post('/api/payments/simulate-webhook', requireAdminAuth, (req, res) => {
    const orderId = sanitizeText(req.body?.orderId, 40).toUpperCase();
    const rawAmount = Number(req.body?.amount);
    if (!isValidOrderId(orderId) && (!Number.isFinite(rawAmount) || rawAmount <= 0)) {
      res.status(400).json({ error: 'Order ID atau nominal harus valid.' });
      return;
    }

    const result = processIncomingPaymentMatch({
      orderId: isValidOrderId(orderId) ? orderId : undefined,
      amount: Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount : undefined,
      reference: `SIM-WH-${Date.now().toString().slice(-6)}`,
    });

    if (result.matched && result.order) {
      result.order.paidSource = 'SANDBOX_TEST';
      res.json({
        matched: true,
        order: publicOrderView(result.order),
      });
      return;
    }

    res.json({
      matched: false,
      orderId,
      message: result.message || 'Order tidak berada di memori server (akan disinkronkan via Firestore).',
    });
  });

  // One-time admin credential claim when ADMIN_PASSCODE is unset
  app.post('/api/payments/admin-claim', (req, res) => {
    if (process.env.ADMIN_PASSCODE?.trim()) {
      res.status(403).json({ error: 'ADMIN_PASSCODE sudah dikonfigurasi di server.' });
      return;
    }
    if (claimedAdminHash) {
      res.status(409).json({ error: 'Kata sandi admin server sudah pernah di-set. Silakan login.' });
      return;
    }
    const passcode = sanitizeText(req.body?.passcode, 100);
    const email = sanitizeText(req.body?.email, 120).toLowerCase() || 'admin@cinepreneur.com';
    if (passcode.length < 6) {
      res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
      return;
    }
    claimedAdminHash = hashPasscode(passcode);
    const token = signAdminToken(email);
    res.json({ token, email, claimed: true });
  });

  // Admin login route to obtain short-lived server Bearer token (held only in React memory)
  app.post('/api/payments/admin-login', (req, res) => {
    const email = sanitizeText(req.body?.email, 120).toLowerCase() || 'admin@cinepreneur.com';
    const passcode = sanitizeText(req.body?.passcode, 100);
    if (!passcode) {
      res.status(400).json({ error: 'Kata sandi wajib diisi.' });
      return;
    }

    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (envPasscode) {
      if (!timingSafeEqualStr(passcode, envPasscode)) {
        res.status(401).json({ error: 'Kata sandi admin tidak sesuai.' });
        return;
      }
      res.json({ token: signAdminToken(email), email });
      return;
    }

    if (!claimedAdminHash) {
      res.status(428).json({
        error: 'Kata sandi admin server belum diatur. Buat kata sandi admin pertama kali.',
        needsClaim: true,
      });
      return;
    }

    const attempt = hashPasscode(passcode, claimedAdminHash.salt);
    if (!timingSafeEqualStr(attempt.hash, claimedAdminHash.hash)) {
      res.status(401).json({ error: 'Kata sandi admin tidak sesuai.' });
      return;
    }

    res.json({ token: signAdminToken(email), email });
  });

  // Protected admin route: verify incoming funds manually (marks server record PAID)
  app.post('/api/payments/admin-verify', requireAdminAuth, (req, res) => {
    const orderId = sanitizeText(req.body?.orderId, 40).toUpperCase();
    if (!isValidOrderId(orderId)) {
      res.status(400).json({ error: 'Order ID tidak valid.' });
      return;
    }
    const order = ordersById.get(orderId);
    if (!order) {
      res.json({ updatedServer: false, orderId, status: 'PAID' });
      return;
    }
    order.status = 'PAID';
    order.paidAt = new Date().toISOString();
    order.paidSource = 'ADMIN_MANUAL';
    order.paymentRef = sanitizeText(req.body?.paymentRef, 64) || `ADM-${Date.now()}`;
    triggerOrderEmailsAsync(order);
    res.json({
      updatedServer: true,
      order: publicOrderView(order),
    });
  });

  // Protected admin route: send or resend the 2 confirmation emails (Invoice PDF + QR E-Pass)
  app.post('/api/payments/send-emails', requireAdminAuth, async (req, res) => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const orderId = sanitizeText(req.body?.orderId, 40).toUpperCase();
    const force = req.body?.force !== false;
    const serverOrder = isValidOrderId(orderId) ? ordersById.get(orderId) : undefined;

    let payload: EmailOrderPayload | null = null;
    if (serverOrder) {
      payload = toEmailOrderPayload(serverOrder);
    } else if (req.body?.orderSnapshot && typeof req.body.orderSnapshot === 'object') {
      const snap = req.body.orderSnapshot as Record<string, unknown>;
      const buyerEmail = sanitizeText(snap.buyerEmail, 160).toLowerCase();
      if (!isValidOrderId(orderId) || !emailRegex.test(buyerEmail)) {
        res.status(400).json({ error: 'Order ID atau email pembeli pada snapshot tidak valid.' });
        return;
      }

      const rawParticipants = Array.isArray(snap.participants) ? snap.participants.slice(0, MAX_TICKETS) : [];
      const participants: EmailParticipant[] = rawParticipants
        .map((item, idx) => {
          const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
          const pEmail = sanitizeText(rec.email, 160).toLowerCase() || buyerEmail;
          return {
            name: sanitizeText(rec.name, 120) || `Peserta ${idx + 1}`,
            email: emailRegex.test(pEmail) ? pEmail : buyerEmail,
            phone: sanitizeText(rec.phone, 40) || '-',
            institution: sanitizeText(rec.institution, 120) || '-',
            ticket_code: sanitizeText(rec.ticket_code, 40).toUpperCase(),
          };
        })
        .filter((p) => p.ticket_code.length > 0);

      if (participants.length === 0) {
        res.status(400).json({ error: 'Data peserta/kode tiket kosong untuk pengiriman email.' });
        return;
      }

      const info = parseQrisInfo(getStaticQrisPayload());
      const unitPrice = Number.isFinite(Number(snap.unitPrice)) && Number(snap.unitPrice) > 0 ? Number(snap.unitPrice) : TICKET_PRICE;
      const quantity = Math.min(Math.max(participants.length, 1), MAX_TICKETS);
      const baseAmount =
        Number.isFinite(Number(snap.baseAmount)) && Number(snap.baseAmount) > 0
          ? Number(snap.baseAmount)
          : unitPrice * quantity;
      const uniqueCode = Number.isFinite(Number(snap.uniqueCode)) && Number(snap.uniqueCode) >= 0 ? Number(snap.uniqueCode) : 0;
      const totalAmount =
        Number.isFinite(Number(snap.totalAmount)) && Number(snap.totalAmount) > 0
          ? Number(snap.totalAmount)
          : baseAmount + uniqueCode;

      payload = {
        orderId,
        buyerName: sanitizeText(snap.buyerName, 120) || participants[0].name,
        buyerEmail,
        quantity,
        unitPrice,
        baseAmount,
        uniqueCode,
        totalAmount,
        paymentMethod: snap.paymentMethod === 'BANK_TRANSFER' ? 'BANK_TRANSFER' : 'QRIS_DINAMIS',
        merchantName: sanitizeText(snap.merchantName, 100) || info.merchantName,
        merchantNmid: sanitizeText(snap.merchantNmid, 60) || info.nmid,
        paidAt: typeof snap.paidAt === 'string' && snap.paidAt ? snap.paidAt : new Date().toISOString(),
        paidSource: sanitizeText(snap.paidSource, 32) || 'ADMIN_MANUAL',
        paymentRef: sanitizeText(snap.paymentRef, 64) || undefined,
        participants,
      };
    }

    if (!payload) {
      res.status(400).json({ error: 'Order tidak ditemukan di memori server dan snapshot tidak disediakan.' });
      return;
    }

    if (!force && serverOrder?.emailDispatchStatus === 'SENT') {
      res.json({ ok: true, alreadySent: true, orderId: payload.orderId });
      return;
    }

    const result = await sendOrderConfirmationEmails(payload);
    if (serverOrder) {
      serverOrder.emailDispatchStatus = result.configured ? (result.ok ? 'SENT' : 'FAILED') : 'NOT_CONFIGURED';
      serverOrder.emailSentAt = result.sentAt;
      serverOrder.emailLastError = result.errors.length > 0 ? result.errors.join(' | ') : undefined;
    }
    if (result.configured) {
      if (result.invoiceSent) totalEmailsDispatched += 1;
      totalEmailsDispatched += result.epassSentCount;
      recordEmailEvent({
        at: result.sentAt,
        orderId: payload.orderId,
        ok: result.ok,
        invoiceSent: result.invoiceSent,
        epassSentCount: result.epassSentCount,
        epassTotalCount: result.epassTotalCount,
        error: result.errors[0],
      });
    }

    if (!result.configured) {
      res.status(400).json(result);
      return;
    }
    res.json({ ...result, orderId: payload.orderId });
  });

  // Protected admin route: send a 2-email test (Invoice PDF + QR E-Pass) to verify Gmail App Password
  app.post('/api/payments/test-email', requireAdminAuth, async (req, res) => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const toEmail = sanitizeText(req.body?.toEmail, 160).toLowerCase();
    if (!emailRegex.test(toEmail)) {
      res.status(400).json({ error: 'Masukkan alamat email tujuan yang valid.' });
      return;
    }

    const smtp = getSmtpStatus();
    if (!smtp.configured) {
      res.status(400).json({
        ok: false,
        configured: false,
        error: 'SMTP_USER dan SMTP_PASS (Gmail App Password) belum diisi di Settings → Secrets.',
      });
      return;
    }

    const info = parseQrisInfo(getStaticQrisPayload());
    const testOrder: EmailOrderPayload = {
      orderId: 'ORD-2026-TEST01',
      buyerName: 'Peserta Uji Coba',
      buyerEmail: toEmail,
      quantity: 1,
      unitPrice: TICKET_PRICE,
      baseAmount: TICKET_PRICE,
      uniqueCode: 0,
      totalAmount: TICKET_PRICE,
      paymentMethod: 'QRIS_DINAMIS',
      merchantName: info.merchantName,
      merchantNmid: info.nmid,
      paidAt: new Date().toISOString(),
      paidSource: 'SANDBOX_TEST',
      paymentRef: 'TEST-GMAIL-SMTP',
      participants: [
        {
          name: 'Peserta Uji Coba Cinepreneur',
          email: toEmail,
          phone: '081234567890',
          institution: 'Global Institute',
          ticket_code: 'CNR-2026-DEMO1',
        },
      ],
    };

    const result = await sendOrderConfirmationEmails(testOrder);
    if (result.invoiceSent) totalEmailsDispatched += 1;
    totalEmailsDispatched += result.epassSentCount;
    recordEmailEvent({
      at: result.sentAt,
      orderId: testOrder.orderId,
      ok: result.ok,
      invoiceSent: result.invoiceSent,
      epassSentCount: result.epassSentCount,
      epassTotalCount: result.epassTotalCount,
      error: result.errors[0],
    });
    res.status(result.ok ? 200 : 500).json({ ...result, toEmail, orderId: testOrder.orderId });
  });

  // Protected admin route: send or resend the 2 WhatsApp messages (Invoice PDF + QR E-Pass PNG) via self-hosted WAHA
  app.post('/api/payments/send-whatsapp', requireAdminAuth, async (req, res) => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const orderId = sanitizeText(req.body?.orderId, 40).toUpperCase();
    const serverOrder = isValidOrderId(orderId) ? ordersById.get(orderId) : undefined;

    let payload: EmailOrderPayload | null = null;
    if (serverOrder) {
      payload = toEmailOrderPayload(serverOrder);
    } else if (req.body?.orderSnapshot && typeof req.body.orderSnapshot === 'object') {
      const snap = req.body.orderSnapshot as Record<string, unknown>;
      if (!isValidOrderId(orderId)) {
        res.status(400).json({ error: 'Order ID tidak valid.' });
        return;
      }

      const rawBuyerEmail = sanitizeText(snap.buyerEmail, 160).toLowerCase();
      const buyerEmail = emailRegex.test(rawBuyerEmail) ? rawBuyerEmail : 'peserta@cinepreneur.local';
      const rawParticipants = Array.isArray(snap.participants) ? snap.participants.slice(0, MAX_TICKETS) : [];
      const participants: EmailParticipant[] = rawParticipants
        .map((item, idx) => {
          const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
          const pEmail = sanitizeText(rec.email, 160).toLowerCase();
          return {
            name: sanitizeText(rec.name, 120) || `Peserta ${idx + 1}`,
            email: emailRegex.test(pEmail) ? pEmail : buyerEmail,
            phone: sanitizeText(rec.phone, 40) || '',
            institution: sanitizeText(rec.institution, 120) || '-',
            ticket_code: sanitizeText(rec.ticket_code, 40).toUpperCase(),
          };
        })
        .filter((p) => p.ticket_code.length > 0);

      if (participants.length === 0) {
        res.status(400).json({ error: 'Data peserta/kode tiket kosong untuk pengiriman WhatsApp.' });
        return;
      }

      const info = parseQrisInfo(getStaticQrisPayload());
      const unitPrice = Number.isFinite(Number(snap.unitPrice)) && Number(snap.unitPrice) > 0 ? Number(snap.unitPrice) : TICKET_PRICE;
      const quantity = Math.min(Math.max(participants.length, 1), MAX_TICKETS);
      const baseAmount =
        Number.isFinite(Number(snap.baseAmount)) && Number(snap.baseAmount) > 0
          ? Number(snap.baseAmount)
          : unitPrice * quantity;
      const uniqueCode = Number.isFinite(Number(snap.uniqueCode)) && Number(snap.uniqueCode) >= 0 ? Number(snap.uniqueCode) : 0;
      const totalAmount =
        Number.isFinite(Number(snap.totalAmount)) && Number(snap.totalAmount) > 0
          ? Number(snap.totalAmount)
          : baseAmount + uniqueCode;

      payload = {
        orderId,
        buyerName: sanitizeText(snap.buyerName, 120) || participants[0].name,
        buyerEmail,
        quantity,
        unitPrice,
        baseAmount,
        uniqueCode,
        totalAmount,
        paymentMethod: snap.paymentMethod === 'BANK_TRANSFER' ? 'BANK_TRANSFER' : 'QRIS_DINAMIS',
        merchantName: sanitizeText(snap.merchantName, 100) || info.merchantName,
        merchantNmid: sanitizeText(snap.merchantNmid, 60) || info.nmid,
        paidAt: typeof snap.paidAt === 'string' && snap.paidAt ? snap.paidAt : new Date().toISOString(),
        paidSource: sanitizeText(snap.paidSource, 32) || 'ADMIN_MANUAL',
        paymentRef: sanitizeText(snap.paymentRef, 64) || undefined,
        participants,
      };
    }

    if (!payload) {
      res.status(400).json({ error: 'Order tidak ditemukan di memori server dan snapshot tidak disediakan.' });
      return;
    }

    cacheInvoiceSnapshot(payload);
    const result = await sendOrderConfirmationWhatsApp(payload, resolvePublicOrigin(req));
    if (serverOrder) {
      serverOrder.whatsappDispatchStatus = result.configured ? (result.ok ? 'SENT' : 'FAILED') : 'NOT_CONFIGURED';
      serverOrder.whatsappSentAt = result.sentAt;
      serverOrder.whatsappLastError = result.errors.length > 0 ? result.errors.join(' | ') : undefined;
    }
    if (result.configured) {
      if (result.invoiceSent) totalWhatsAppDispatched += 1;
      totalWhatsAppDispatched += result.epassSentCount;
      recordWhatsAppEvent({
        at: result.sentAt,
        orderId: payload.orderId,
        provider: result.provider,
        ok: result.ok,
        invoiceSent: result.invoiceSent,
        epassSentCount: result.epassSentCount,
        epassTotalCount: result.epassTotalCount,
        error: result.errors[0],
      });
    }

    if (!result.configured) {
      res.status(400).json(result);
      return;
    }
    res.json({ ...result, orderId: payload.orderId });
  });

  // Protected admin route: send a 2-message WA test (Invoice PDF link/file + QR E-Pass PNG link/file)
  app.post('/api/payments/test-whatsapp', requireAdminAuth, async (req, res) => {
    const toPhone = sanitizeText(req.body?.toPhone, 30);
    if (!normalizeWhatsAppChatId(toPhone)) {
      res.status(400).json({ error: 'Masukkan nomor WhatsApp tujuan yang valid (contoh: 081234567890).' });
      return;
    }

    const wa = getWhatsAppStatus();
    if (!wa.configured) {
      res.status(400).json({
        ok: false,
        configured: false,
        error: 'Isi FONNTE_TOKEN (gratis tanpa VPS) atau WHATSAPP_API_URL di Settings → Secrets.',
      });
      return;
    }

    const info = parseQrisInfo(getStaticQrisPayload());
    const testOrder: EmailOrderPayload = {
      orderId: 'ORD-2026-WATEST',
      buyerName: 'Peserta Uji Coba WA',
      buyerEmail: 'uji-wa@cinepreneur.local',
      quantity: 1,
      unitPrice: TICKET_PRICE,
      baseAmount: TICKET_PRICE,
      uniqueCode: 0,
      totalAmount: TICKET_PRICE,
      paymentMethod: 'QRIS_DINAMIS',
      merchantName: info.merchantName,
      merchantNmid: info.nmid,
      paidAt: new Date().toISOString(),
      paidSource: 'SANDBOX_TEST',
      paymentRef: wa.provider === 'fonnte' ? 'TEST-FONNTE-FREE' : 'TEST-WAHA-SELFHOST',
      participants: [
        {
          name: 'Peserta Uji Coba Cinepreneur',
          email: 'uji-wa@cinepreneur.local',
          phone: toPhone,
          institution: 'Global Institute',
          ticket_code: 'CNR-2026-WADMO',
        },
      ],
    };

    cacheInvoiceSnapshot(testOrder);
    const result = await sendOrderConfirmationWhatsApp(testOrder, resolvePublicOrigin(req));
    if (result.invoiceSent) totalWhatsAppDispatched += 1;
    totalWhatsAppDispatched += result.epassSentCount;
    recordWhatsAppEvent({
      at: result.sentAt,
      orderId: testOrder.orderId,
      provider: result.provider,
      ok: result.ok,
      invoiceSent: result.invoiceSent,
      epassSentCount: result.epassSentCount,
      epassTotalCount: result.epassTotalCount,
      error: result.errors[0],
    });
    res.status(result.ok ? 200 : 500).json({ ...result, toPhone, orderId: testOrder.orderId });
  });

  // HMAC-signed download route for PDF Invoice (used by Fonnte Free WhatsApp links)
  app.get('/api/payments/invoice/:orderId', async (req, res) => {
    const orderId = sanitizeText(req.params.orderId, 40).toUpperCase();
    const token = sanitizeText(req.query.t, 64);
    if (!isValidOrderId(orderId) || !verifyMediaToken('invoice', orderId, token)) {
      res.status(403).send('Tautan invoice tidak valid atau tidak berizin.');
      return;
    }

    const serverOrder = ordersById.get(orderId);
    const payload = serverOrder ? toEmailOrderPayload(serverOrder) : invoiceSnapshotCache.get(orderId);
    if (!payload) {
      res.status(404).send('Invoice tidak ditemukan di memori server. Gunakan tombol Kirim WA di Admin untuk membuat ulang tautan.');
      return;
    }

    try {
      const pdfBuf = await generateInvoicePdfBuffer(payload);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="Invoice_Cinepreneur2026_${orderId}.pdf"`);
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.send(pdfBuf);
    } catch {
      res.status(500).send('Gagal membuat file PDF invoice.');
    }
  });

  // HMAC-signed download route for QR E-Pass PNG (stateless — works even after server restart)
  app.get('/api/payments/epass/:ticketCode', async (req, res) => {
    const ticketCode = sanitizeText(req.params.ticketCode, 40).toUpperCase();
    const token = sanitizeText(req.query.t, 64);
    if (!/^CNR-2026-[A-Z0-9]{4,10}$/.test(ticketCode) || !verifyMediaToken('epass', ticketCode, token)) {
      res.status(403).send('Tautan QR E-Pass tidak valid atau tidak berizin.');
      return;
    }

    try {
      const pngBuf = await QRCode.toBuffer(ticketCode, {
        type: 'png',
        width: 520,
        margin: 2,
        errorCorrectionLevel: 'H',
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Content-Disposition', `inline; filename="EPass_Cinepreneur2026_${ticketCode}.png"`);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(pngBuf);
    } catch {
      res.status(500).send('Gagal membuat gambar QR E-Pass.');
    }
  });

  // Protected admin route: list server-side payment records
  app.get('/api/payments/orders', requireAdminAuth, (_req, res) => {
    const list = Array.from(ordersById.values()).map((o) => {
      refreshExpiry(o);
      return {
        ...publicOrderView(o),
        buyerEmail: o.buyerEmail,
      };
    });
    list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    res.json({ orders: list });
  });

  // Frontend serving (Vite dev middleware or built dist/)
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Cinepreneur 2026 server listening on http://0.0.0.0:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Server startup error:', err);
  process.exit(1);
});
