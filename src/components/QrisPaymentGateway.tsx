import React, { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Clock,
  Copy,
  Check,
  Download,
  RefreshCw,
  ShieldCheck,
  QrCode,
  AlertTriangle,
  Upload,
  XCircle,
  ExternalLink,
} from 'lucide-react';
import {
  markOrderPaidLive,
  subscribeToOrderById,
  updateParticipantStatusLive,
  type OrderDoc,
  type ParticipantDoc,
} from '../firebase';
import { EVENT_CONFIG, formatRupiah } from '../lib/config';
import { OFFICIAL_QRIS_IMAGE_PATH } from '../lib/qris';
import { padTwoDigits } from '../lib/countdown';
import { MultiTicketPassCard } from './MultiTicketPassCard';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { apiUrl } from '../lib/apiBase';

export interface ActiveQrisCheckout {
  order: OrderDoc;
  participants: ParticipantDoc[];
  qrDataUrl?: string;
}

interface QrisPaymentGatewayProps {
  checkout: ActiveQrisCheckout;
  onClose: () => void;
  onPaid: (orderId: string, updatedTickets: ParticipantDoc[]) => void;
  isAdminLoggedIn?: boolean;
  adminBearerToken?: string | null;
}

export const QrisPaymentGateway: React.FC<QrisPaymentGatewayProps> = ({
  checkout,
  onClose,
  onPaid,
  isAdminLoggedIn = false,
  adminBearerToken = null,
}) => {
  const [orderStatus, setOrderStatus] = useState<OrderDoc['status']>(checkout.order.status);
  const [paidInfo, setPaidInfo] = useState<{ paidAt?: string; paidSource?: string; paymentRef?: string }>({});
  const [qrImageUrl, setQrImageUrl] = useState<string>(checkout.qrDataUrl || '');
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [lastCheckMessage, setLastCheckMessage] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(() => {
    const exp = checkout.order.expires_at ? new Date(checkout.order.expires_at).getTime() : Date.now() + 15 * 60 * 1000;
    return Math.max(0, Math.floor((exp - Date.now()) / 1000));
  });
  const [showFallbackUpload, setShowFallbackUpload] = useState(false);
  const [showOriginalPoster, setShowOriginalPoster] = useState(false);
  const [uploadingProof, setUploadingProof] = useState(false);
  const [proofUploaded, setProofUploaded] = useState(false);

  const paidHandledRef = useRef(false);
  const onPaidRef = useRef(onPaid);
  const participantsRef = useRef(checkout.participants);
  const orderStatusRef = useRef(orderStatus);

  useEffect(() => {
    onPaidRef.current = onPaid;
  }, [onPaid]);
  useEffect(() => {
    participantsRef.current = checkout.participants;
  }, [checkout.participants]);
  useEffect(() => {
    orderStatusRef.current = orderStatus;
  }, [orderStatus]);

  // Generate dynamic QRIS data URL locally if not provided by server
  useEffect(() => {
    let active = true;
    if (!checkout.qrDataUrl && checkout.order.qris_string) {
      QRCode.toDataURL(checkout.order.qris_string, {
        width: 380,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: '#0f172a', light: '#ffffff' },
      })
        .then((url) => {
          if (active) setQrImageUrl(url);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [checkout.qrDataUrl, checkout.order.qris_string]);

  const handlePaymentConfirmed = useCallback(
    async (
      source: 'WEBHOOK' | 'MUTATION_API' | 'ADMIN_MANUAL' | 'SANDBOX_TEST',
      paymentRef?: string,
      paidAt?: string
    ) => {
      if (paidHandledRef.current) return;
      paidHandledRef.current = true;
      setOrderStatus('PAID');
      setPaidInfo({
        paidAt: paidAt || new Date().toISOString(),
        paidSource: source,
        paymentRef,
      });
      setLastCheckMessage('Dana berhasil masuk! Semua E-Pass QR telah aktif secara otomatis.');

      await markOrderPaidLive(
        checkout.order.order_id,
        checkout.order.ticket_codes,
        source,
        paymentRef
      );

      const updatedTickets: ParticipantDoc[] = checkout.participants.map((p) => ({
        ...p,
        status: 'SUKSES',
        paid_at: paidAt || new Date().toISOString(),
        payment_ref: paymentRef,
      }));
      onPaid(checkout.order.order_id, updatedTickets);
    },
    [checkout.order.order_id, checkout.order.ticket_codes, checkout.participants, onPaid]
  );

  // Listen to Firestore order document in real time (instant cross-device update!)
  useEffect(() => {
    const unsub = subscribeToOrderById(checkout.order.order_id, (liveOrder) => {
      if (!liveOrder) return;
      if (liveOrder.status === 'PAID' && !paidHandledRef.current) {
        paidHandledRef.current = true;
        setOrderStatus('PAID');
        setPaidInfo({
          paidAt: liveOrder.paid_at,
          paidSource: liveOrder.paid_source,
          paymentRef: liveOrder.payment_ref,
        });
        const updatedTickets: ParticipantDoc[] = participantsRef.current.map((p) => ({
          ...p,
          status: 'SUKSES',
          paid_at: liveOrder.paid_at,
          payment_ref: liveOrder.payment_ref,
        }));
        onPaidRef.current(checkout.order.order_id, updatedTickets);
      } else if (liveOrder.status === 'EXPIRED' && orderStatusRef.current === 'PENDING') {
        setOrderStatus('EXPIRED');
      }
    });
    return () => unsub();
  }, [checkout.order.order_id]);

  // Countdown timer for QRIS expiry window
  useEffect(() => {
    if (orderStatus !== 'PENDING') return;
    const timer = window.setInterval(() => {
      const exp = checkout.order.expires_at
        ? new Date(checkout.order.expires_at).getTime()
        : Date.now() + 15 * 60 * 1000;
      const remaining = Math.max(0, Math.floor((exp - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining === 0) {
        setOrderStatus('EXPIRED');
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [orderStatus, checkout.order.expires_at]);

  // Gateway-style status check against server API
  const checkPaymentStatus = useCallback(
    async (isManual = false) => {
      if (orderStatus === 'PAID') return;
      if (isManual) setIsChecking(true);
      try {
        const resp = await fetch(apiUrl(`/api/payments/check/${encodeURIComponent(checkout.order.order_id)}`));
        if (!resp.ok) throw new Error('Gagal terhubung ke server pengecekan');
        const data = await resp.json();
        const timeNow = new Date().toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });
        setLastCheckedAt(timeNow);

        if (data.status === 'PAID') {
          await handlePaymentConfirmed(data.paidSource || 'WEBHOOK', data.paymentRef, data.paidAt);
        } else if (data.status === 'EXPIRED') {
          setOrderStatus('EXPIRED');
          setLastCheckMessage('Batas waktu pembayaran QRIS telah habis. Silakan buat pesanan baru.');
        } else if (isManual) {
          setLastCheckMessage(
            'Pembayaran belum terdeteksi masuk. Jika Anda baru saja scan & bayar, tunggu beberapa detik lalu cek kembali.'
          );
        }
      } catch {
        if (isManual) {
          setLastCheckMessage('Sedang memeriksa status secara sinkronisasi langsung dengan database.');
        }
      } finally {
        if (isManual) setIsChecking(false);
      }
    },
    [checkout.order.order_id, handlePaymentConfirmed, orderStatus]
  );

  // Automatic polling every 5 seconds while PENDING (like a real payment gateway)
  useEffect(() => {
    if (orderStatus !== 'PENDING') return;
    const interval = window.setInterval(() => {
      checkPaymentStatus(false);
    }, 5000);
    return () => window.clearInterval(interval);
  }, [orderStatus, checkPaymentStatus]);

  const copyValue = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(label);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const downloadQrisPoster = async () => {
    if (!qrImageUrl) return;
    const canvas = document.createElement('canvas');
    canvas.width = 620;
    canvas.height = 820;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Top accent
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(0, 0, canvas.width, 16);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 28px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('QRIS PEMBAYARAN RESMI', 310, 68);

    ctx.fillStyle = '#334155';
    ctx.font = 'bold 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(checkout.order.merchant_name || EVENT_CONFIG.merchantName, 310, 114);

    ctx.fillStyle = '#64748b';
    ctx.font = '500 17px "JetBrains Mono", monospace';
    ctx.fillText(`NMID : ${checkout.order.merchant_nmid || EVENT_CONFIG.merchantNmid}`, 310, 146);

    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(90, 168, 440, 64);
    ctx.fillStyle = '#0369a1';
    ctx.font = 'bold 14px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('NOMINAL OTOMATIS (TERKUNCI)', 310, 192);
    ctx.font = 'bold 28px "JetBrains Mono", monospace';
    ctx.fillText(formatRupiah(checkout.order.total_amount), 310, 222);

    const img = new Image();
    await new Promise<void>((resolve) => {
      img.onload = () => resolve();
      img.src = qrImageUrl;
    });
    ctx.drawImage(img, 120, 256, 380, 380);

    ctx.fillStyle = '#1e293b';
    ctx.font = 'bold 17px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`Order ID: ${checkout.order.order_id} • ${checkout.order.quantity} Tiket`, 310, 678);

    ctx.fillStyle = '#64748b';
    ctx.font = '500 15px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Buka DANA / GoPay / OVO / ShopeePay / m-Banking', 310, 712);
    ctx.fillText('Scan QRIS ini — nominal akan otomatis terisi tepat!', 310, 738);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 13px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Cinepreneur 2026 • Talkshow & Film Showcase', 310, 785);

    const a = document.createElement('a');
    a.download = `QRIS_${checkout.order.order_id}_${checkout.order.total_amount}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
  };

  // Fallback receipt image upload if user prefers manual verification backup
  const handleUploadFallbackProof = (file: File) => {
    setUploadingProof(true);
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = async () => {
        const maxWidth = 800;
        let w = img.width;
        let h = img.height;
        if (w > maxWidth) {
          h = Math.round((h * maxWidth) / w);
          w = maxWidth;
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
          for (const code of checkout.order.ticket_codes) {
            try {
              await updateDoc(doc(db, 'peserta', code), {
                payment_proof_url: dataUrl,
                updatedAt: new Date().toISOString(),
              });
            } catch {}
          }
          setProofUploaded(true);
          setUploadingProof(false);
        }
      };
      img.src = ev.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;

  if (orderStatus === 'PAID') {
    const activeTickets: ParticipantDoc[] = checkout.participants.map((p) => ({
      ...p,
      status: 'SUKSES',
      paid_at: paidInfo.paidAt,
      payment_ref: paidInfo.paymentRef,
    }));

    return (
      <div className="space-y-6">
        <div className="bg-[#e6eef8] rounded-3xl p-6 sm:p-8 shadow-[8px_8px_16px_#c3d1e5,-8px_-8px_16px_#ffffff] text-center space-y-4">
          <div className="w-16 h-16 mx-auto rounded-full bg-emerald-100 flex items-center justify-center shadow-[4px_4px_10px_#c3d1e5,-4px_-4px_10px_#ffffff]">
            <CheckCircle2 className="w-9 h-9 text-emerald-600" />
          </div>
          <div>
            <span className="inline-block text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-2xl uppercase tracking-wider mb-2">
              Pembayaran QRIS Berhasil
            </span>
            <h3 className="text-2xl font-extrabold text-slate-800">
              Terima Kasih! {checkout.order.quantity} E-Pass Aktif
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-md mx-auto">
              Total dibayarkan <strong className="text-slate-800">{formatRupiah(checkout.order.total_amount)}</strong> (Order{' '}
              <span className="font-mono font-bold text-sky-600">{checkout.order.order_id}</span>). Setiap peserta kini memiliki QR Code E-Pass unik tersendiri di bawah ini.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-2xl bg-[#e6eef8] text-slate-700 text-xs font-bold shadow-[4px_4px_8px_#c3d1e5,-4px_-4px_8px_#ffffff] cursor-pointer"
            >
              Buat Pesanan Lain
            </button>
          </div>
        </div>

        <MultiTicketPassCard
          tickets={activeTickets}
          isAdminLoggedIn={isAdminLoggedIn}
          highlightTitle={`${activeTickets.length} E-Pass QR Berhasil Diterbitkan`}
        />
      </div>
    );
  }

  return (
    <div className="bg-[#e6eef8] rounded-3xl p-5 sm:p-8 shadow-[8px_8px_16px_#c3d1e5,-8px_-8px_16px_#ffffff] space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-white/70">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-sky-700 bg-sky-50 border border-sky-200 px-3 py-1 rounded-2xl uppercase tracking-wider mb-1.5">
            <QrCode className="w-3.5 h-3.5" />
            QRIS Dinamis Otomatis
          </span>
          <h3 className="text-xl sm:text-2xl font-extrabold text-slate-800">
            Menunggu Pembayaran
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Order ID: <span className="font-mono font-bold text-sky-600">{checkout.order.order_id}</span> •{' '}
            <strong>{checkout.order.quantity} Peserta</strong> ({checkout.order.ticket_codes.length} E-Pass QR)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div
            className={`px-3.5 py-2 rounded-2xl text-xs font-bold flex items-center gap-1.5 shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff] ${
              orderStatus === 'EXPIRED' ? 'text-rose-600' : 'text-amber-700'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span className="font-mono tabular-nums">
              {orderStatus === 'EXPIRED' ? 'KEDALUWARSA' : `${padTwoDigits(mins)}:${padTwoDigits(secs)}`}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Tutup / Ubah Pesanan"
            className="p-2 rounded-2xl bg-[#e6eef8] text-slate-500 hover:text-slate-800 shadow-[4px_4px_8px_#c3d1e5,-4px_-4px_8px_#ffffff] cursor-pointer"
          >
            <XCircle className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Split: QRIS Card + Order Summary & Live Checker */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
        {/* Left: Official Dynamic QRIS Code */}
        <div className="md:col-span-6 p-5 rounded-3xl bg-white shadow-[6px_6px_16px_#c3d1e5,-6px_-6px_16px_#ffffff] text-center space-y-3 border border-slate-100">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 border-b border-slate-100 pb-2">
            <span className="tracking-widest font-extrabold text-slate-900 text-sm">QRIS</span>
            <span className="text-[10px] text-rose-600 font-extrabold uppercase tracking-wider">
              Satu QRIS Untuk Semua
            </span>
          </div>

          <div>
            <div className="text-base font-extrabold text-slate-900">
              {checkout.order.merchant_name || EVENT_CONFIG.merchantName}
            </div>
            <div className="text-[11px] font-mono text-slate-500">
              NMID : {checkout.order.merchant_nmid || EVENT_CONFIG.merchantNmid}
            </div>
          </div>

          {/* Dynamic QR Canvas */}
          <div className="w-56 h-56 mx-auto bg-white rounded-2xl p-2 border-2 border-dashed border-sky-200 flex items-center justify-center">
            {qrImageUrl ? (
              <img
                src={qrImageUrl}
                alt="QRIS Dinamis Pembayaran"
                className="w-full h-full object-contain"
              />
            ) : (
              <RefreshCw className="w-6 h-6 animate-spin text-sky-600" />
            )}
          </div>

          <div className="bg-sky-50 border border-sky-200 rounded-2xl p-2.5">
            <span className="text-[10px] font-bold text-sky-700 uppercase tracking-wider block">
              Nominal Otomatis Terkunci di QR
            </span>
            <span className="text-xl font-extrabold font-mono text-sky-700">
              {formatRupiah(checkout.order.total_amount)}
            </span>
          </div>

          <p className="text-[10px] text-slate-500 leading-relaxed">
            Scan menggunakan DANA, GoPay, OVO, ShopeePay, BCA, Mandiri, BRI, BNI, SeaBank, atau blu by BCA. <strong>Tidak perlu mengetik ulang nominal.</strong>
          </p>

          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={downloadQrisPoster}
              className="flex-1 py-2 px-3 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Simpan QRIS</span>
            </button>
            <button
              type="button"
              onClick={() => copyValue(checkout.order.qris_string || '', 'qris')}
              className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center gap-1 transition cursor-pointer"
            >
              {copiedField === 'qris' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedField === 'qris' ? 'Tersalin' : 'Kode'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowOriginalPoster((prev) => !prev)}
            className="text-[10px] text-slate-500 hover:text-sky-600 font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <ExternalLink className="w-3 h-3" />
            <span>{showOriginalPoster ? 'Tutup Poster QRIS Asli' : 'Lihat Poster QRIS Merchant Asli'}</span>
          </button>

          {showOriginalPoster && (
            <div className="pt-2">
              <img
                src={OFFICIAL_QRIS_IMAGE_PATH}
                alt="Poster QRIS Hafidz digital"
                className="w-44 mx-auto rounded-xl border border-slate-200 shadow-sm"
              />
            </div>
          )}
        </div>

        {/* Right: Breakdown, Ticket List & Live Payment Checker */}
        <div className="md:col-span-6 space-y-4">
          {/* Price Breakdown */}
          <div className="p-4 sm:p-5 rounded-2xl bg-[#e6eef8] shadow-[inset_4px_4px_8px_#c3d1e5,inset_-4px_-4px_8px_#ffffff] space-y-2.5 text-xs">
            <div className="font-bold text-slate-800 uppercase tracking-wider text-[11px] pb-1 border-b border-white/70">
              Rincian Tagihan Paket
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">
                Tiket Cinepreneur ({checkout.order.quantity} × {formatRupiah(checkout.order.unit_price)})
              </span>
              <span className="font-semibold text-slate-800">
                {formatRupiah(checkout.order.base_amount)}
              </span>
            </div>
            {checkout.order.unique_code > 0 && (
              <div className="flex justify-between">
                <span className="text-slate-600">Kode Unik Verifikasi</span>
                <span className="font-mono font-bold text-sky-600">
                  + {formatRupiah(checkout.order.unique_code)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between pt-2 border-t border-white/70">
              <span className="font-extrabold text-slate-800 text-sm">Total Bayar</span>
              <div className="flex items-center gap-2">
                <span className="font-mono font-extrabold text-lg text-sky-700">
                  {formatRupiah(checkout.order.total_amount)}
                </span>
                <button
                  type="button"
                  onClick={() => copyValue(String(checkout.order.total_amount), 'amount')}
                  className="p-1.5 rounded-xl bg-[#e6eef8] text-sky-600 shadow-[2px_2px_4px_#c3d1e5,-2px_-2px_4px_#ffffff] cursor-pointer"
                  title="Salin nominal tepat"
                >
                  {copiedField === 'amount' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Gateway Auto-Check Status Card */}
          <div className="p-4 rounded-2xl bg-[#e6eef8] shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-sky-600" />
                Cek Pembayaran Otomatis
              </span>
              <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-sky-700">
                <span className="w-2 h-2 rounded-full bg-sky-500 animate-pulse" />
                Live Gateway
              </span>
            </div>

            <p className="text-[11px] text-slate-600 leading-relaxed">
              Sistem memeriksa mutasi dana setiap <strong>5 detik</strong> secara otomatis. Begitu dana sebesar{' '}
              <strong className="font-mono text-slate-800">{formatRupiah(checkout.order.total_amount)}</strong> masuk, status berubah menjadi{' '}
              <strong className="text-emerald-700">SUKSES</strong> dan semua {checkout.order.quantity} E-Pass QR langsung aktif.
            </p>

            <button
              type="button"
              onClick={() => checkPaymentStatus(true)}
              disabled={isChecking || orderStatus === 'EXPIRED'}
              className="w-full py-3 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-600 hover:to-blue-700 text-white text-xs font-bold shadow-[5px_5px_12px_#b8c9df,-5px_-5px_12px_#ffffff] disabled:opacity-50 flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${isChecking ? 'animate-spin' : ''}`} />
              <span>{isChecking ? 'Memeriksa Dana Masuk...' : 'Cek Status Pembayaran Sekarang'}</span>
            </button>

            {isAdminLoggedIn && adminBearerToken && orderStatus === 'PENDING' && (
              <button
                type="button"
                onClick={async () => {
                  setIsChecking(true);
                  try {
                    const r = await fetch(apiUrl('/api/payments/simulate-webhook'), {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${adminBearerToken}`,
                      },
                      body: JSON.stringify({
                        orderId: checkout.order.order_id,
                        amount: checkout.order.total_amount,
                      }),
                    });
                    const d = await r.json();
                    if (d.matched && d.order) {
                      await handlePaymentConfirmed('SANDBOX_TEST', d.order.paymentRef, d.order.paidAt);
                    } else {
                      await handlePaymentConfirmed('SANDBOX_TEST', `SIM-${Date.now()}`);
                    }
                  } finally {
                    setIsChecking(false);
                  }
                }}
                className="w-full py-2.5 rounded-2xl bg-[#e6eef8] text-emerald-700 border border-emerald-200 text-[11px] font-bold shadow-[3px_3px_6px_#c3d1e5,-3px_-3px_6px_#ffffff] cursor-pointer"
              >
                Admin Test: Simulasikan Webhook Dana Masuk
              </button>
            )}

            {lastCheckMessage && (
              <div className="text-[11px] p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <div>
                  <span>{lastCheckMessage}</span>
                  {lastCheckedAt && (
                    <span className="block text-[10px] text-amber-700/80 mt-0.5 font-mono">
                      Terakhir dicek: {lastCheckedAt} WIB
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Reserved Ticket Codes Preview */}
          <div className="p-4 rounded-2xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff] space-y-2">
            <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider block">
              {checkout.participants.length} Tiket E-Pass QR Dipesan
            </span>
            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
              {checkout.participants.map((p, idx) => (
                <div
                  key={p.ticket_code}
                  className="flex items-center justify-between text-[11px] py-1.5 px-2.5 rounded-xl bg-[#e6eef8] shadow-[2px_2px_4px_#c3d1e5,-2px_-2px_4px_#ffffff]"
                >
                  <div className="min-w-0">
                    <span className="font-bold text-slate-800 block truncate">
                      #{idx + 1} {p.name}
                    </span>
                    <span className="text-[10px] text-slate-500 block truncate">{p.email}</span>
                  </div>
                  <span className="font-mono font-bold text-sky-600 shrink-0 ml-2">
                    {p.ticket_code}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Optional Proof Upload Fallback */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowFallbackUpload((prev) => !prev)}
              className="text-[11px] font-semibold text-slate-500 hover:text-sky-600 underline cursor-pointer"
            >
              {showFallbackUpload
                ? 'Sembunyikan unggah bukti manual'
                : 'Sudah transfer tapi belum terkonfirmasi? Unggah bukti bayar (opsional)'}
            </button>

            {showFallbackUpload && (
              <div className="mt-2 p-3 rounded-2xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff]">
                {proofUploaded ? (
                  <p className="text-xs text-emerald-700 font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    Bukti transfer terkirim ke panitia untuk verifikasi cepat!
                  </p>
                ) : (
                  <label className="flex items-center justify-center gap-2 text-xs font-bold text-sky-700 cursor-pointer py-2">
                    <Upload className="w-4 h-4" />
                    <span>{uploadingProof ? 'Mengunggah...' : 'Pilih Foto Bukti Bayar'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files?.[0]) handleUploadFallbackProof(e.target.files[0]);
                      }}
                    />
                  </label>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
