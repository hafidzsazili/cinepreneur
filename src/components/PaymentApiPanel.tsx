import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Check, Code2, ExternalLink, RefreshCw, ShieldCheck, Webhook, Mail, Send, MessageCircle } from 'lucide-react';
import { apiUrl, getApiBaseUrl } from '../lib/apiBase';

interface ApiEndpointItem {
  method: string;
  path: string;
  desc: string;
}

interface WebhookDiagnosticSummary {
  totalReceived: number;
  queuedCreditsCount: number;
  lastEvent: {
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
  } | null;
}

interface EmailDiagnosticSummary {
  totalSent: number;
  lastEvent: {
    at: string;
    orderId: string;
    ok: boolean;
    invoiceSent: boolean;
    epassSentCount: number;
    epassTotalCount: number;
    error?: string;
  } | null;
}

interface ApiInfoResponse {
  merchantName: string;
  merchantNmid: string;
  merchantCity: string;
  acquirer: string;
  webhookConfigured: boolean;
  mutationApiConfigured: boolean;
  emailConfigured?: boolean;
  smtpMaskedUser?: string | null;
  emailStats?: EmailDiagnosticSummary;
  whatsappConfigured?: boolean;
  whatsappProvider?: 'waha' | 'fonnte' | 'none';
  whatsappMaskedHost?: string | null;
  whatsappStats?: EmailDiagnosticSummary;
  supportedGateways: string[];
  webhookStats?: WebhookDiagnosticSummary;
  endpoints: ApiEndpointItem[];
}

interface PaymentApiPanelProps {
  isAdminLoggedIn?: boolean;
  adminBearerToken?: string | null;
  defaultTestEmail?: string;
}

type GatewayTab = 'dana' | 'moota' | 'midtrans' | 'xendit' | 'tripay';

export const PaymentApiPanel: React.FC<PaymentApiPanelProps> = ({
  isAdminLoggedIn = false,
  adminBearerToken = null,
  defaultTestEmail = '',
}) => {
  const [apiInfo, setApiInfo] = useState<ApiInfoResponse | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeGateway, setActiveGateway] = useState<GatewayTab>('dana');
  const [refreshing, setRefreshing] = useState(false);
  const [testEmailInput, setTestEmailInput] = useState(defaultTestEmail);
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const [testEmailFeedback, setTestEmailFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [testWaPhone, setTestWaPhone] = useState('');
  const [sendingTestWa, setSendingTestWa] = useState(false);
  const [testWaFeedback, setTestWaFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const origin =
    getApiBaseUrl() ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://cinepreneur.ai.studio');

  useEffect(() => {
    if (defaultTestEmail && !testEmailInput) {
      setTestEmailInput(defaultTestEmail);
    }
  }, [defaultTestEmail, testEmailInput]);

  const loadApiInfo = useCallback(() => {
    setRefreshing(true);
    fetch(apiUrl('/api/payments/api-info'))
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.endpoints)) {
          setApiInfo(data);
        }
      })
      .catch(() => {})
      .finally(() => setRefreshing(false));
  }, []);

  useEffect(() => {
    loadApiInfo();
  }, [loadApiInfo]);

  const copyText = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleTestWaSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = testWaPhone.trim();
    if (!target || target.replace(/\D+/g, '').length < 8) {
      setTestWaFeedback({ type: 'error', message: 'Masukkan nomor WhatsApp yang valid (contoh: 081234567890).' });
      return;
    }
    if (!adminBearerToken) {
      setTestWaFeedback({ type: 'error', message: 'Sesi admin berakhir. Silakan login ulang.' });
      return;
    }
    setSendingTestWa(true);
    setTestWaFeedback(null);
    try {
      const resp = await fetch(apiUrl('/api/payments/test-whatsapp'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminBearerToken}`,
        },
        body: JSON.stringify({ toPhone: target }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.ok) {
        const msg =
          (Array.isArray(data.errors) && data.errors[0]) ||
          data.error ||
          'Gagal mengirim pesan WA. Pastikan WAHA aktif & WHATSAPP_API_URL sudah diisi.';
        setTestWaFeedback({ type: 'error', message: msg });
      } else {
        setTestWaFeedback({
          type: 'success',
          message: `2 pesan WA uji coba terkirim ke ${target} (Invoice PDF + QR E-Pass PNG).`,
        });
      }
      loadApiInfo();
    } catch {
      setTestWaFeedback({ type: 'error', message: 'Gagal terhubung ke server gateway WhatsApp.' });
    } finally {
      setSendingTestWa(false);
    }
  };

  const handleTestEmailSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = testEmailInput.trim().toLowerCase();
    if (!target || !target.includes('@')) {
      setTestEmailFeedback({ type: 'error', message: 'Masukkan alamat email tujuan yang valid.' });
      return;
    }
    if (!adminBearerToken) {
      setTestEmailFeedback({ type: 'error', message: 'Sesi admin berakhir. Silakan login ulang.' });
      return;
    }
    setSendingTestEmail(true);
    setTestEmailFeedback(null);
    try {
      const resp = await fetch(apiUrl('/api/payments/test-email'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminBearerToken}`,
        },
        body: JSON.stringify({ toEmail: target }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.ok) {
        const msg =
          (Array.isArray(data.errors) && data.errors[0]) ||
          data.error ||
          'Gagal mengirim email uji coba. Cek SMTP_USER & SMTP_PASS.';
        setTestEmailFeedback({ type: 'error', message: msg });
      } else {
        setTestEmailFeedback({
          type: 'success',
          message: `2 email uji coba terkirim ke ${target} (Invoice PDF + QR E-Pass). Cek Inbox/Spam.`,
        });
      }
      loadApiInfo();
    } catch {
      setTestEmailFeedback({ type: 'error', message: 'Gagal terhubung ke server email.' });
    } finally {
      setSendingTestEmail(false);
    }
  };

  const endpoints: ApiEndpointItem[] = apiInfo?.endpoints || [
    { method: 'GET', path: '/api/qris/generate?amount=10', desc: 'Generate JSON string QRIS dinamis + data URL' },
    { method: 'GET', path: '/api/qris/image?amount=10', desc: 'Generate gambar PNG QRIS dinamis langsung' },
    { method: 'POST', path: '/api/qris/generate', desc: 'Konversi QRIS statis ke dinamis (amount & optional fee)' },
    { method: 'POST', path: '/api/payments/create', desc: 'Buat order multi-peserta sesuai harga asli paket (tanpa kode unik)' },
    { method: 'GET', path: '/api/payments/check/:orderId', desc: 'Cek status pembayaran order (auto-polling 5 detik)' },
    { method: 'POST', path: '/api/payments/webhook', desc: 'Webhook konfirmasi otomatis dana masuk (header x-webhook-secret)' },
  ];

  const webhookExamples: Record<GatewayTab, { label: string; headerNote: string; snippet: string }> = {
    dana: {
      label: 'DANA / MacroDroid',
      headerNote: 'Gunakan form-urlencoded agar baris baru di notifikasi HP tidak merusak JSON',
      snippet: `curl -X POST "${origin}/api/payments/webhook" \\
  -H "Content-Type: application/x-www-form-urlencoded" \\
  -H "x-webhook-secret: <PAYMENT_WEBHOOK_SECRET>" \\
  --data-urlencode "title=[not_title]" \\
  --data-urlencode "message=[not_text]"`,
    },
    moota: {
      label: 'Moota',
      headerNote: 'Mendukung format array mutasi kredit (type: "CR") Moota',
      snippet: `curl -X POST "${origin}/api/payments/webhook" \\
  -H "Content-Type: application/json" \\
  -H "x-webhook-secret: <PAYMENT_WEBHOOK_SECRET>" \\
  -d '[{"type":"CR","amount":10,"mutation_id":"MT-9901","description":"QRIS DANA"}]'`,
    },
    midtrans: {
      label: 'Midtrans',
      headerNote: 'Cocok dengan notifikasi settlement / capture Midtrans',
      snippet: `curl -X POST "${origin}/api/payments/webhook" \\
  -H "Content-Type: application/json" \\
  -H "x-webhook-secret: <PAYMENT_WEBHOOK_SECRET>" \\
  -d '{"order_id":"ORD-2026-XXXXXX","gross_amount":"10.00","transaction_status":"settlement","transaction_id":"MID-01"}'`,
    },
    xendit: {
      label: 'Xendit',
      headerNote: 'Mendukung header x-callback-token dari Xendit',
      snippet: `curl -X POST "${origin}/api/payments/webhook" \\
  -H "Content-Type: application/json" \\
  -H "x-callback-token: <PAYMENT_WEBHOOK_SECRET>" \\
  -d '{"external_id":"ORD-2026-XXXXXX","amount":10,"id":"XND-01"}'`,
    },
    tripay: {
      label: 'Tripay',
      headerNote: 'Mendukung field merchant_ref & total_amount Tripay',
      snippet: `curl -X POST "${origin}/api/payments/webhook" \\
  -H "Content-Type: application/json" \\
  -H "x-webhook-secret: <PAYMENT_WEBHOOK_SECRET>" \\
  -d '{"merchant_ref":"ORD-2026-XXXXXX","total_amount":10,"reference":"TPY-01"}'`,
    },
  };

  const currentExample = webhookExamples[activeGateway];
  const lastEvent = apiInfo?.webhookStats?.lastEvent;
  const outcomeLabel: Record<string, string> = {
    MATCHED: 'Cocok & Order LUNAS',
    QUEUED: 'Diterima & Diantrekan (menunggu order)',
    NO_MATCH: 'Diterima tapi nominal tidak terbaca',
    INVALID_SECRET: 'Ditolak (x-webhook-secret tidak cocok)',
    BAD_BODY: 'Gagal (format JSON rusak)',
    UNCONFIGURED: 'PAYMENT_WEBHOOK_SECRET belum diatur',
  };

  return (
    <div className="bg-[#e6eef8] rounded-3xl p-6 shadow-[8px_8px_16px_#c3d1e5,-8px_-8px_16px_#ffffff] space-y-5 text-xs">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-white/70">
        <div className="space-y-1">
          <h4 className="font-extrabold text-slate-800 text-sm sm:text-base flex items-center gap-2">
            <Code2 className="w-4 h-4 text-sky-600" />
            <span>REST API QRIS Dinamis &amp; Webhook Payment Gateway</span>
          </h4>
          <p className="text-slate-600">
            Endpoint API aktif langsung dari server aplikasi ini untuk merchant{' '}
            <strong className="text-slate-800">{apiInfo?.merchantName || 'Hafidz digital'}</strong>{' '}
            (<span className="font-mono text-sky-700">{apiInfo?.merchantNmid || 'ID1025405517729'}</span>).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`px-3 py-1 rounded-2xl text-[11px] font-bold border ${
              apiInfo?.webhookConfigured
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-700 border-amber-200'
            }`}
          >
            Webhook Secret: {apiInfo?.webhookConfigured ? 'Terpasang' : 'Belum Diatur'}
          </span>
          <span
            className={`px-3 py-1 rounded-2xl text-[11px] font-bold border ${
              apiInfo?.mutationApiConfigured
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-slate-100 text-slate-600 border-slate-200'
            }`}
          >
            API Mutasi: {apiInfo?.mutationApiConfigured ? 'Aktif' : 'Opsional'}
          </span>
          <span
            className={`px-3 py-1 rounded-2xl text-[11px] font-bold border ${
              apiInfo?.emailConfigured
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-700 border-amber-200'
            }`}
          >
            Gmail SMTP: {apiInfo?.emailConfigured ? 'Terpasang' : 'Belum Diisi'}
          </span>
          <span
            className={`px-3 py-1 rounded-2xl text-[11px] font-bold border ${
              apiInfo?.whatsappConfigured
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-slate-100 text-slate-600 border-slate-200'
            }`}
          >
            {apiInfo?.whatsappConfigured
              ? apiInfo.whatsappProvider === 'fonnte'
                ? 'WA Gratis: Fonnte Aktif'
                : 'WA Self-Host: WAHA Aktif'
              : 'WA Otomatis: Opsional'}
          </span>
        </div>
      </div>

      {/* Live Webhook Diagnostic Status */}
      <div className="p-4 rounded-2xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
            Status Sinyal Webhook Terakhir
          </div>
          {lastEvent ? (
            <div className="text-xs text-slate-700 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${
                    lastEvent.outcome === 'MATCHED'
                      ? 'bg-emerald-100 text-emerald-700'
                      : lastEvent.outcome === 'QUEUED'
                      ? 'bg-sky-100 text-sky-700'
                      : 'bg-rose-100 text-rose-700'
                  }`}
                >
                  HTTP {lastEvent.httpStatus} • {lastEvent.outcome}
                </span>
                <span className="font-semibold text-slate-800">
                  {outcomeLabel[lastEvent.outcome] || lastEvent.outcome}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 font-mono">
                {new Date(lastEvent.at).toLocaleTimeString('id-ID', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}{' '}
                WIB • Nominal terbaca:{' '}
                {lastEvent.detectedAmount !== null ? `Rp ${lastEvent.detectedAmount.toLocaleString('id-ID')}` : '-'}
                {lastEvent.orderId ? ` • Order: ${lastEvent.orderId}` : ''}
                {` • ${lastEvent.contentType}`}
                {typeof lastEvent.bodyLen === 'number' ? ` (${lastEvent.bodyLen}B)` : ''}
                {lastEvent.bodyKeys && lastEvent.bodyKeys.length > 0 ? ` [${lastEvent.bodyKeys.join(', ')}]` : ''}
              </div>
              {lastEvent.placeholderDetected && (
                <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5 mt-1">
                  Teks notifikasi di MacroDroid masih tertulis literal <code>[not_text]</code>. Pilih variabel notifikasi langsung dari tombol <strong>...</strong> di MacroDroid (mis. <em>Notification Text</em>).
                </div>
              )}
            </div>
          ) : (
            <p className="text-[11px] text-slate-600">
              Belum ada sinyal webhook yang diterima server ini. Jika Anda sudah transfer lewat DANA, cek URL, header{' '}
              <code className="font-mono">x-webhook-secret</code>, atau log HTTP Request di MacroDroid.
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={loadApiInfo}
          disabled={refreshing}
          className="px-3 py-1.5 rounded-xl bg-[#e6eef8] text-sky-700 text-[11px] font-bold shadow-[3px_3px_6px_#c3d1e5,-3px_-3px_6px_#ffffff] inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>Cek Ulang</span>
        </button>
      </div>

      {/* Live 2-Email Auto-Sender Status & Test Control */}
      <div className="p-4 rounded-2xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff] space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="space-y-1 min-w-0">
            <div className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-sky-600" />
              <span>Status Email Otomatis (Invoice PDF + QR E-Pass)</span>
            </div>
            {apiInfo?.emailStats?.lastEvent ? (
              <div className="text-xs text-slate-700 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${
                      apiInfo.emailStats.lastEvent.ok
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-rose-100 text-rose-700'
                    }`}
                  >
                    {apiInfo.emailStats.lastEvent.ok ? 'TERKIRIM' : 'GAGAL'}
                  </span>
                  <span className="font-semibold text-slate-800">
                    Invoice: {apiInfo.emailStats.lastEvent.invoiceSent ? 'OK' : 'Gagal'} • E-Pass:{' '}
                    {apiInfo.emailStats.lastEvent.epassSentCount}/{apiInfo.emailStats.lastEvent.epassTotalCount}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 font-mono">
                  {new Date(apiInfo.emailStats.lastEvent.at).toLocaleTimeString('id-ID', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}{' '}
                  WIB • Order: {apiInfo.emailStats.lastEvent.orderId}
                  {apiInfo.smtpMaskedUser ? ` • Pengirim: ${apiInfo.smtpMaskedUser}` : ''}
                </div>
                {apiInfo.emailStats.lastEvent.error && (
                  <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-2.5 py-1 mt-1">
                    {apiInfo.emailStats.lastEvent.error}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-slate-600">
                {apiInfo?.emailConfigured ? (
                  <>
                    Gmail SMTP aktif (<span className="font-mono text-sky-700">{apiInfo.smtpMaskedUser}</span>).
                    Otomatis mengirim <strong>Email 1 (Invoice PDF)</strong> dan{' '}
                    <strong>Email 2 (QR Code E-Pass)</strong> saat pembayaran LUNAS.
                  </>
                ) : (
                  <>
                    Isi <code className="font-mono font-bold">SMTP_USER</code> (alamat Gmail) dan{' '}
                    <code className="font-mono font-bold">SMTP_PASS</code> (16 digit Gmail App Password) di{' '}
                    <strong>Settings → Secrets</strong> lalu publish ulang agar pengiriman 2 email aktif.
                  </>
                )}
              </p>
            )}
          </div>
          <span className="text-[11px] font-mono font-bold text-slate-600 shrink-0">
            Total terkirim: {apiInfo?.emailStats?.totalSent ?? 0}
          </span>
        </div>

        {isAdminLoggedIn && adminBearerToken && (
          <form onSubmit={handleTestEmailSend} className="flex flex-col sm:flex-row gap-2 pt-1">
            <input
              type="email"
              value={testEmailInput}
              onChange={(e) => setTestEmailInput(e.target.value)}
              placeholder="Email tujuan uji coba (contoh: nama@gmail.com)"
              className="flex-1 px-3 py-2 rounded-xl bg-white/80 border border-sky-100 text-xs text-slate-800 outline-none focus:ring-2 focus:ring-sky-400"
            />
            <button
              type="submit"
              disabled={sendingTestEmail}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 text-white text-[11px] font-bold shadow-sm inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sendingTestEmail ? 'Mengirim...' : 'Tes Kirim 2 Email'}</span>
            </button>
          </form>
        )}

        {testEmailFeedback && (
          <div
            className={`text-[11px] px-3 py-2 rounded-xl border ${
              testEmailFeedback.type === 'success'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-rose-50 text-rose-700 border-rose-200'
            }`}
          >
            {testEmailFeedback.message}
          </div>
        )}
      </div>

      {/* Live Self-Hosted WhatsApp (WAHA) Status & Test Control */}
      <div className="p-4 rounded-2xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff] space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="space-y-1 min-w-0">
            <div className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
              <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
              <span>
                {apiInfo?.whatsappProvider === 'waha'
                  ? 'WhatsApp Self-Host (WAHA — PDF Invoice + PNG QR)'
                  : 'WhatsApp Gratis Otomatis (Fonnte Free / WAHA — Tanpa VPS)'}
              </span>
            </div>
            {apiInfo?.whatsappStats?.lastEvent ? (
              <div className="text-xs text-slate-700 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${
                      apiInfo.whatsappStats.lastEvent.ok
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-rose-100 text-rose-700'
                    }`}
                  >
                    {apiInfo.whatsappStats.lastEvent.ok ? 'TERKIRIM' : 'GAGAL'}
                  </span>
                  <span className="font-semibold text-slate-800">
                    Invoice: {apiInfo.whatsappStats.lastEvent.invoiceSent ? 'OK' : 'Gagal'} • E-Pass:{' '}
                    {apiInfo.whatsappStats.lastEvent.epassSentCount}/{apiInfo.whatsappStats.lastEvent.epassTotalCount}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 font-mono">
                  {new Date(apiInfo.whatsappStats.lastEvent.at).toLocaleTimeString('id-ID', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}{' '}
                  WIB • Order: {apiInfo.whatsappStats.lastEvent.orderId}
                  {apiInfo.whatsappMaskedHost ? ` • Gateway: ${apiInfo.whatsappMaskedHost}` : ''}
                </div>
                {apiInfo.whatsappStats.lastEvent.error && (
                  <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-2.5 py-1 mt-1">
                    {apiInfo.whatsappStats.lastEvent.error}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-slate-600">
                {apiInfo?.whatsappConfigured ? (
                  <>
                    WhatsApp otomatis aktif (
                    <span className="font-mono text-emerald-700">{apiInfo.whatsappMaskedHost}</span>).{' '}
                    {apiInfo.whatsappProvider === 'fonnte' ? (
                      <>
                        Otomatis mengirim <strong>2 pesan WA gratis</strong> berisi{' '}
                        <strong>link aman unduh PDF Invoice</strong> &amp; <strong>gambar PNG QR E-Pass</strong> saat
                        order LUNAS.
                      </>
                    ) : (
                      <>
                        Otomatis mengirim lampiran <strong>PDF Invoice</strong> &amp; <strong>PNG QR E-Pass</strong>{' '}
                        asli saat order LUNAS.
                      </>
                    )}
                  </>
                ) : (
                  <>
                    Paling praktis <strong>100% gratis tanpa VPS</strong>: daftar akun gratis{' '}
                    <strong>fonnte.com</strong> (kuota 1.000 pesan/bulan), scan QR WA khusus panitia, lalu isi{' '}
                    <code className="font-mono font-bold">FONNTE_TOKEN</code> di <strong>Settings → Secrets</strong>.
                    (Atau pakai WAHA self-host lewat <code className="font-mono font-bold">WHATSAPP_API_URL</code>.)
                  </>
                )}
              </p>
            )}
          </div>
          <span className="text-[11px] font-mono font-bold text-slate-600 shrink-0">
            Total terkirim: {apiInfo?.whatsappStats?.totalSent ?? 0}
          </span>
        </div>

        {isAdminLoggedIn && adminBearerToken && (
          <form onSubmit={handleTestWaSend} className="flex flex-col sm:flex-row gap-2 pt-1">
            <input
              type="tel"
              value={testWaPhone}
              onChange={(e) => setTestWaPhone(e.target.value)}
              placeholder="Nomor WA tujuan uji coba (contoh: 081234567890)"
              className="flex-1 px-3 py-2 rounded-xl bg-white/80 border border-emerald-100 text-xs text-slate-800 outline-none focus:ring-2 focus:ring-emerald-400"
            />
            <button
              type="submit"
              disabled={sendingTestWa}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 text-white text-[11px] font-bold shadow-sm inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sendingTestWa ? 'Mengirim...' : 'Tes Kirim 2 WA'}</span>
            </button>
          </form>
        )}

        {testWaFeedback && (
          <div
            className={`text-[11px] px-3 py-2 rounded-xl border ${
              testWaFeedback.type === 'success'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-rose-50 text-rose-700 border-rose-200'
            }`}
          >
            {testWaFeedback.message}
          </div>
        )}
      </div>

      {/* Live Endpoint Catalog */}
      <div className="space-y-2">
        <div className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
          Daftar Endpoint Aktif (Base URL: <span className="font-mono lowercase text-sky-700">{origin}</span>)
        </div>
        <div className="grid grid-cols-1 gap-2">
          {endpoints.map((ep) => {
            const fullUrl = `${origin}${ep.path}`;
            const isGet = ep.method === 'GET';
            const copyKey = `${ep.method}-${ep.path}`;
            return (
              <div
                key={copyKey}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-2xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff]"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold font-mono ${
                        isGet
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-sky-100 text-sky-700'
                      }`}
                    >
                      {ep.method}
                    </span>
                    <code className="font-mono text-[11px] font-bold text-slate-800 break-all">
                      {fullUrl}
                    </code>
                  </div>
                  <p className="text-[11px] text-slate-600">{ep.desc}</p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {isGet && !ep.path.includes(':') && (
                    <a
                      href={apiUrl(ep.path)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1.5 rounded-xl bg-[#e6eef8] text-sky-700 hover:text-sky-800 text-[10px] font-bold shadow-[3px_3px_6px_#c3d1e5,-3px_-3px_6px_#ffffff] inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Buka</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => copyText(fullUrl, copyKey)}
                    className="px-2.5 py-1.5 rounded-xl bg-[#e6eef8] text-slate-700 text-[10px] font-bold shadow-[3px_3px_6px_#c3d1e5,-3px_-3px_6px_#ffffff] inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedKey === copyKey ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span className="text-emerald-700">Tersalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Salin URL</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Multi-Gateway Webhook Payload Examples */}
      <div className="space-y-3 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
            <Webhook className="w-3.5 h-3.5 text-sky-600" />
            <span>Contoh Payload Webhook Otomatis</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(Object.keys(webhookExamples) as GatewayTab[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveGateway(key)}
                className={`px-3 py-1 rounded-xl text-[10px] font-bold transition cursor-pointer ${
                  activeGateway === key
                    ? 'bg-sky-600 text-white shadow-sm'
                    : 'bg-[#e6eef8] text-slate-600 shadow-[2px_2px_4px_#c3d1e5,-2px_-2px_4px_#ffffff]'
                }`}
              >
                {webhookExamples[key].label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-slate-900 text-slate-100 space-y-2 relative">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-700/80">
            <span className="text-[11px] text-slate-300">{currentExample.headerNote}</span>
            <button
              type="button"
              onClick={() => copyText(currentExample.snippet, `curl-${activeGateway}`)}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 text-[10px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              {copiedKey === `curl-${activeGateway}` ? (
                <>
                  <Check className="w-3 h-3 text-emerald-400" />
                  <span>Tersalin</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>Salin cURL</span>
                </>
              )}
            </button>
          </div>
          <pre className="font-mono text-[11px] leading-relaxed overflow-x-auto whitespace-pre-wrap break-all text-sky-200">
            {currentExample.snippet}
          </pre>
        </div>
      </div>

      {/* Secure Server Env Guidance */}
      <div className="p-3.5 rounded-2xl bg-sky-50/90 border border-sky-200 text-sky-900 flex items-start gap-2.5 text-[11px] leading-relaxed">
        <ShieldCheck className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
        <div>
          <strong>Keamanan API Key, Gmail SMTP &amp; WhatsApp:</strong> Demi keamanan, kunci rahasia tidak pernah diminta di browser. Simpan{' '}
          <code className="font-mono font-bold">PAYMENT_WEBHOOK_SECRET</code>,{' '}
          <code className="font-mono font-bold">SMTP_USER</code>,{' '}
          <code className="font-mono font-bold">SMTP_PASS</code>,{' '}
          <code className="font-mono font-bold">FONNTE_TOKEN</code> (gratis tanpa VPS),{' '}
          <code className="font-mono font-bold">WHATSAPP_API_URL</code> /{' '}
          <code className="font-mono font-bold">WHATSAPP_API_KEY</code> (opsional WAHA), dan{' '}
          <code className="font-mono font-bold">ADMIN_PASSCODE</code> di menu{' '}
          <strong>Settings → Secrets</strong> (environment server).
        </div>
      </div>
    </div>
  );
};
