/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { 
  Ticket, 
  ShieldCheck, 
  QrCode, 
  FileText, 
  Users, 
  Camera, 
  Upload, 
  CheckCircle2, 
  AlertTriangle, 
  XCircle, 
  Search, 
  Eye, 
  LogOut, 
  Lock, 
  Utensils, 
  Calendar, 
  Clock, 
  MapPin, 
  Copy,
  Sparkles,
  Wifi,
  Tag,
  Check,
  ChevronRight,
  RefreshCw,
  Info,
  CameraOff,
  Plus,
  Minus,
  Landmark,
  UserPlus,
  Wallet,
  Mail,
  MessageCircle
} from 'lucide-react';
import { Html5Qrcode } from 'html5-qrcode';
import { 
  ParticipantDoc,
  OrderDoc,
  subscribeToParticipants,
  subscribeToOrders,
  subscribeToParticipantsBySearch,
  createOrderAndParticipantsLive,
  markOrderPaidLive,
  updateParticipantStatusLive,
  updateParticipantCheckInLive,
  updateParticipantFoodLive,
  deleteParticipantLive
} from './firebase';
import { QrisPaymentGateway, type ActiveQrisCheckout } from './components/QrisPaymentGateway';
import { PaymentApiPanel } from './components/PaymentApiPanel';
import { MultiTicketPassCard } from './components/MultiTicketPassCard';
import { CountdownHero } from './components/CountdownHero';
import {
  EVENT_CONFIG,
  formatRupiah,
  generateOrderCode,
  generateTicketCode,
} from './lib/config';
import { generateCinepreneurDynamicQris } from './lib/qris';
import { apiUrl } from './lib/apiBase';

interface ParticipantFormEntry {
  name: string;
  email: string;
  phone: string;
  institution: string;
}

const emptyParticipant = (): ParticipantFormEntry => ({
  name: '',
  email: '',
  phone: '',
  institution: '',
});

export type Participant = ParticipantDoc;

export default function App() {
  const [activeTab, setActiveTab] = useState<'public' | 'admin-login' | 'admin-dash' | 'scanner'>('public');
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [orders, setOrders] = useState<OrderDoc[]>([]);
  const [searchEmail, setSearchEmail] = useState('');
  const [searchResults, setSearchResults] = useState<Participant[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [isSearching, setIsSearching] = useState(false);

  // Multi-Participant Form State (1..10 tickets per order)
  const [ticketQuantity, setTicketQuantity] = useState<number>(1);
  const [participantForms, setParticipantForms] = useState<ParticipantFormEntry[]>([emptyParticipant()]);
  const [paymentMethod, setPaymentMethod] = useState<'QRIS_DINAMIS' | 'BANK_TRANSFER'>('QRIS_DINAMIS');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [compressedDataUrl, setCompressedDataUrl] = useState<string | null>(null);
  const [origSize, setOrigSize] = useState<number>(0);
  const [compSize, setCompSize] = useState<number>(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copiedAccount, setCopiedAccount] = useState<string | null>(null);
  const [activeCheckout, setActiveCheckout] = useState<ActiveQrisCheckout | null>(null);
  const [uiNotice, setUiNotice] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const [gatewayConfig, setGatewayConfig] = useState<{
    webhookConfigured: boolean;
    mutationApiConfigured: boolean;
    adminConfigured: boolean;
  }>({ webhookConfigured: false, mutationApiConfigured: false, adminConfigured: false });

  // Admin state (Bearer token stored strictly in React memory, never localStorage)
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminBearerToken, setAdminBearerToken] = useState<string | null>(null);
  const [adminNeedsClaim, setAdminNeedsClaim] = useState(false);
  const [isAdminLoggedIn, setIsAdminLoggedIn] = useState(false);
  const [adminSubTab, setAdminSubTab] = useState<'peserta' | 'orders'>('orders');
  const [adminFilter, setAdminFilter] = useState<'ALL' | 'PENDING' | 'SUKSES' | 'DITOLAK'>('ALL');
  const [adminSearch, setAdminSearch] = useState('');
  const [selectedProof, setSelectedProof] = useState<Participant | null>(null);
  const [resendingOrderId, setResendingOrderId] = useState<string | null>(null);
  const [resendingWaOrderId, setResendingWaOrderId] = useState<string | null>(null);

  // Scanner state
  const [scannerMode, setScannerMode] = useState<'ENTRY' | 'FOOD'>('ENTRY');
  const [manualTicketCode, setManualTicketCode] = useState('');
  const [scanFeedback, setScanFeedback] = useState<{
    type: 'green' | 'yellow' | 'red';
    title: string;
    subtitle: string;
    details: string;
  } | null>(null);

  // Live camera scanner state
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const qrScannerRef = useRef<Html5Qrcode | null>(null);

  const [isRealtimeConnected, setIsRealtimeConnected] = useState(true);
  const statusUnsubRef = useRef<(() => void) | null>(null);

  const showNotice = (type: 'success' | 'error' | 'info', message: string) => {
    setUiNotice({ type, message });
    window.setTimeout(() => {
      setUiNotice((prev) => (prev?.message === message ? null : prev));
    }, 6000);
  };

  const updateTicketQuantity = (nextQty: number) => {
    const clamped = Math.min(EVENT_CONFIG.maxTicketsPerOrder, Math.max(1, nextQty));
    setTicketQuantity(clamped);
    setParticipantForms((prev) => {
      if (clamped > prev.length) {
        return [...prev, ...Array.from({ length: clamped - prev.length }, () => emptyParticipant())];
      }
      return prev.slice(0, clamped);
    });
  };

  const updateParticipantField = (
    idx: number,
    field: keyof ParticipantFormEntry,
    value: string
  ) => {
    setParticipantForms((prev) => prev.map((item, i) => (i === idx ? { ...item, [field]: value } : item)));
  };

  const copySharedDetailsFromFirst = () => {
    if (participantForms.length < 2) return;
    const first = participantForms[0];
    setParticipantForms((prev) =>
      prev.map((item, idx) =>
        idx === 0
          ? item
          : {
              ...item,
              phone: item.phone || first.phone,
              institution: item.institution || first.institution,
            }
      )
    );
    showNotice('info', 'No. WhatsApp dan Instansi dari Peserta #1 berhasil disalin ke peserta lainnya.');
  };

  // Audio feedback synthesizer
  const playBeep = (type: 'success' | 'warning' | 'error') => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      if (type === 'success') {
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.15);
        gain.gain.setValueAtTime(0.3, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.2);
        osc.start();
        osc.stop(ctx.currentTime + 0.2);
      } else if (type === 'warning') {
        osc.frequency.setValueAtTime(440, ctx.currentTime);
        gain.gain.setValueAtTime(0.3, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.25);
        osc.start();
        osc.stop(ctx.currentTime + 0.25);
      } else {
        osc.frequency.setValueAtTime(220, ctx.currentTime);
        osc.frequency.setValueAtTime(180, ctx.currentTime + 0.1);
        gain.gain.setValueAtTime(0.35, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
        osc.start();
        osc.stop(ctx.currentTime + 0.3);
      }
    } catch (e) {
      // AudioContext might require user gesture
    }
  };

  // Real-time multi-device subscription to Firebase Firestore
  useEffect(() => {
    const unsubscribe = subscribeToParticipants(
      (liveList) => {
        setParticipants(liveList);
        setIsRealtimeConnected(true);
      },
      (err) => {
        console.warn('Realtime sync warning:', err);
      }
    );

    const unsubscribeOrders = subscribeToOrders(
      (liveOrders) => {
        setOrders(liveOrders);
      },
      (err) => {
        console.warn('Realtime orders sync warning:', err);
      }
    );

    fetch(apiUrl('/api/payments/config'))
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg) => {
        if (cfg) {
          setGatewayConfig({
            webhookConfigured: Boolean(cfg.webhookConfigured),
            mutationApiConfigured: Boolean(cfg.mutationApiConfigured),
            adminConfigured: Boolean(cfg.adminConfigured),
          });
          setAdminNeedsClaim(!cfg.adminConfigured);
        }
      })
      .catch(() => {});

    const checkHash = () => {
      const hash = window.location.hash.toLowerCase();
      if (hash === '#admin' || hash === '#login') {
        setActiveTab('admin-login');
      } else if (hash === '#scanner' || hash === '#scan') {
        setActiveTab('scanner');
      } else if (hash === '#dashboard' || hash === '#dash') {
        setActiveTab('admin-dash');
      }
    };
    checkHash();
    window.addEventListener('hashchange', checkHash);

    return () => {
      unsubscribe();
      unsubscribeOrders();
      window.removeEventListener('hashchange', checkHash);
      if (statusUnsubRef.current) {
        statusUnsubRef.current();
      }
    };
  }, []);

  // Image compression via Canvas (max width 800px)
  const handleImageUpload = (file: File) => {
    setSelectedFile(file);
    setOrigSize(file.size);

    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        const maxWidth = 800;

        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, width, height);

          const compressed = canvas.toDataURL('image/jpeg', 0.82);
          setCompressedDataUrl(compressed);
          const head = 'data:image/jpeg;base64,';
          const sizeInBytes = Math.round((compressed.length - head.length) * 3 / 4);
          setCompSize(sizeInBytes);
        }
      };
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  // Multi-participant registration supporting Dynamic QRIS (verssache/qris-dinamis) & Bank Transfer
  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();

    const emailPattern = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    for (let i = 0; i < participantForms.length; i++) {
      const pf = participantForms[i];
      const name = pf.name.trim();
      const email = pf.email.trim();
      const phone = pf.phone.trim();
      const institution = pf.institution.trim();
      if (!name || !email || !phone || !institution) {
        showNotice('error', `Harap lengkapi semua kolom wajib untuk Peserta #${i + 1}.`);
        return;
      }
      if (name.length < 2 || name.length > 100) {
        showNotice('error', `Nama lengkap Peserta #${i + 1} minimal 2 karakter.`);
        return;
      }
      if (!emailPattern.test(email) || email.length < 5 || email.length > 120) {
        showNotice('error', `Format email Peserta #${i + 1} tidak valid.`);
        return;
      }
      if (phone.length < 8 || phone.length > 25) {
        showNotice('error', `No. WhatsApp Peserta #${i + 1} minimal 8 digit.`);
        return;
      }
      if (institution.length < 2 || institution.length > 150) {
        showNotice('error', `Instansi/Sekolah Peserta #${i + 1} minimal 2 karakter.`);
        return;
      }
    }

    if (paymentMethod === 'BANK_TRANSFER' && !compressedDataUrl) {
      showNotice('error', 'Harap unggah foto/tangkapan layar bukti transfer terlebih dahulu.');
      return;
    }

    setIsSubmitting(true);
    const orderId = generateOrderCode();
    const usedCodes = new Set<string>();
    const preparedParticipants = participantForms.map((pf) => {
      let ticketCode = generateTicketCode();
      while (usedCodes.has(ticketCode)) {
        ticketCode = generateTicketCode();
      }
      usedCodes.add(ticketCode);
      return {
        name: pf.name.trim(),
        email: pf.email.trim().toLowerCase(),
        phone: pf.phone.trim(),
        institution: pf.institution.trim(),
        ticket_code: ticketCode,
        payment_proof_url: paymentMethod === 'BANK_TRANSFER' ? compressedDataUrl || '' : '',
      };
    });

    try {
      const quantity = preparedParticipants.length;
      const baseAmount = quantity * EVENT_CONFIG.ticketPrice;

      if (paymentMethod === 'QRIS_DINAMIS') {
        let finalOrderId = orderId;
        let uniqueCode = 0;
        let totalAmount = baseAmount;
        let qrisString = '';
        let qrDataUrl: string | undefined;
        let expiresAt = new Date(Date.now() + EVENT_CONFIG.paymentExpiryMinutes * 60 * 1000).toISOString();
        let merchantName: string = EVENT_CONFIG.merchantName;
        let merchantNmid: string = EVENT_CONFIG.merchantNmid;
        let finalParticipants = preparedParticipants;

        // Try authoritative backend payment gateway route first
        try {
          const resp = await fetch(apiUrl('/api/payments/create'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              orderId,
              participants: preparedParticipants,
              useUniqueCode: false,
            }),
          });
          if (resp.ok) {
            const data = await resp.json();
            finalOrderId = data.orderId || orderId;
            uniqueCode = Number(data.uniqueCode ?? 0);
            totalAmount = Number(data.totalAmount ?? baseAmount);
            qrisString = data.qrisString || '';
            qrDataUrl = data.qrDataUrl;
            expiresAt = data.expiresAt || expiresAt;
            merchantName = data.merchantName || merchantName;
            merchantNmid = data.merchantNmid || merchantNmid;
            if (Array.isArray(data.tickets) && data.tickets.length === preparedParticipants.length) {
              finalParticipants = preparedParticipants.map((p, idx) => ({
                ...p,
                ticket_code: data.tickets[idx],
              }));
            }
          }
        } catch (apiErr) {
          console.warn('Payment API unavailable, using local QRIS converter fallback:', apiErr);
        }

        // Local verssache/qris-dinamis fallback if server route didn't return qrisString
        if (!qrisString) {
          const localQris = generateCinepreneurDynamicQris(totalAmount);
          qrisString = localQris.qrisString;
          merchantName = localQris.info.merchantName || merchantName;
          merchantNmid = localQris.info.nmid || merchantNmid;
        }

        const { order, participants: savedTickets } = await createOrderAndParticipantsLive({
          order: {
            order_id: finalOrderId,
            buyer_email: finalParticipants[0].email,
            buyer_name: finalParticipants[0].name,
            quantity,
            unit_price: EVENT_CONFIG.ticketPrice,
            base_amount: baseAmount,
            unique_code: uniqueCode,
            total_amount: totalAmount,
            payment_method: 'QRIS_DINAMIS',
            qris_string: qrisString,
            merchant_name: merchantName,
            merchant_nmid: merchantNmid,
            ticket_codes: finalParticipants.map((p) => p.ticket_code),
            status: 'PENDING',
            expires_at: expiresAt,
          },
          participants: finalParticipants,
        });

        setActiveCheckout({ order, participants: savedTickets, qrDataUrl });
        setSearchEmail(finalOrderId);
        if (statusUnsubRef.current) statusUnsubRef.current();
        statusUnsubRef.current = subscribeToParticipantsBySearch(finalOrderId, (list) => {
          setSearchResults(list);
          setHasSearched(true);
        });

        showNotice(
          'success',
          `QRIS Dinamis berhasil dibuat! Nominal ${formatRupiah(totalAmount)} sudah terkunci otomatis untuk ${quantity} peserta.`
        );
      } else {
        // Bank Transfer Manual supporting 1..10 group participants
        const { participants: savedTickets } = await createOrderAndParticipantsLive({
          order: {
            order_id: orderId,
            buyer_email: preparedParticipants[0].email,
            buyer_name: preparedParticipants[0].name,
            quantity,
            unit_price: EVENT_CONFIG.ticketPrice,
            base_amount: baseAmount,
            unique_code: 0,
            total_amount: baseAmount,
            payment_method: 'BANK_TRANSFER',
            ticket_codes: preparedParticipants.map((p) => p.ticket_code),
            status: 'PENDING',
          },
          participants: preparedParticipants,
        });

        setSearchEmail(orderId);
        setSearchResults(savedTickets);
        setHasSearched(true);
        if (statusUnsubRef.current) statusUnsubRef.current();
        statusUnsubRef.current = subscribeToParticipantsBySearch(orderId, (list) => {
          setSearchResults(list);
          setHasSearched(true);
        });

        setParticipantForms([emptyParticipant()]);
        setTicketQuantity(1);
        setSelectedFile(null);
        setCompressedDataUrl(null);

        showNotice(
          'success',
          `Pesanan grup ${quantity} tiket berhasil! Order ID: ${orderId}. Semua ${quantity} kode QR menunggu verifikasi.`
        );
      }
    } catch (err: any) {
      console.error('Register error:', err);
      showNotice('error', 'Terjadi kesalahan saat memproses pendaftaran: ' + (err.message || 'Coba lagi'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCheckStatus = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = searchEmail.trim();
    if (!raw) return;

    if (statusUnsubRef.current) {
      statusUnsubRef.current();
    }

    setIsSearching(true);
    setHasSearched(false);
    statusUnsubRef.current = subscribeToParticipantsBySearch(raw, (list) => {
      setSearchResults(list);
      setHasSearched(true);
      setIsSearching(false);
    });
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const emailClean = adminEmail.trim().toLowerCase();
    if (adminPassword.length < 6) {
      showNotice('error', 'Kata sandi minimal 6 karakter.');
      return;
    }

    try {
      const endpoint = adminNeedsClaim ? '/api/payments/admin-claim' : '/api/payments/admin-login';
      const resp = await fetch(apiUrl(endpoint), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailClean, passcode: adminPassword }),
      });
      const data = await resp.json();

      if (resp.status === 428 && data.needsClaim) {
        setAdminNeedsClaim(true);
        showNotice('info', 'Buat kata sandi admin server pertama kali untuk mengaktifkan verifikasi pesanan.');
        return;
      }

      if (!resp.ok) {
        showNotice('error', data.error || 'Gagal login sebagai admin.');
        return;
      }

      setAdminBearerToken(data.token);
      setAdminNeedsClaim(false);
      setIsAdminLoggedIn(true);
      setActiveTab('admin-dash');
      setAdminPassword('');
      showNotice('success', 'Berhasil masuk ke Dashboard Admin Cinepreneur 2026.');
    } catch {
      showNotice('error', 'Tidak dapat terhubung ke server otentikasi panitia.');
    }
  };

  const handleAdminLogout = () => {
    setAdminBearerToken(null);
    setIsAdminLoggedIn(false);
    setActiveTab('admin-login');
  };

  const handleResendOrderEmails = async (order: OrderDoc) => {
    if (!adminBearerToken) {
      showNotice('error', 'Silakan login ulang sebagai Admin untuk mengirim email.');
      return;
    }
    setResendingOrderId(order.order_id);
    try {
      const orderParticipants = participants
        .filter((p) => p.order_id === order.order_id || order.ticket_codes.includes(p.ticket_code))
        .map((p) => ({
          name: p.name,
          email: p.email,
          phone: p.phone,
          institution: p.institution,
          ticket_code: p.ticket_code,
        }));

      const fallbackParticipants =
        orderParticipants.length > 0
          ? orderParticipants
          : order.ticket_codes.map((code, idx) => ({
              name: order.buyer_name || `Peserta ${idx + 1}`,
              email: order.buyer_email,
              phone: '-',
              institution: '-',
              ticket_code: code,
            }));

      const resp = await fetch(apiUrl('/api/payments/send-emails'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminBearerToken}`,
        },
        body: JSON.stringify({
          orderId: order.order_id,
          force: true,
          orderSnapshot: {
            buyerName: order.buyer_name,
            buyerEmail: order.buyer_email,
            quantity: order.quantity,
            unitPrice: order.unit_price,
            baseAmount: order.base_amount,
            uniqueCode: order.unique_code,
            totalAmount: order.total_amount,
            paymentMethod: order.payment_method,
            merchantName: order.merchant_name,
            merchantNmid: order.merchant_nmid,
            paidAt: order.paid_at,
            paidSource: order.paid_source,
            paymentRef: order.payment_ref,
            participants: fallbackParticipants,
          },
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.ok) {
        const msg =
          (Array.isArray(data.errors) && data.errors[0]) ||
          data.error ||
          'Gagal mengirim email. Pastikan SMTP_USER & SMTP_PASS sudah diatur di Settings → Secrets.';
        showNotice('error', msg);
        return;
      }
      showNotice(
        'success',
        `2 email untuk ${order.order_id} terkirim! Invoice PDF: OK, E-Pass QR: ${data.epassSentCount}/${data.epassTotalCount}.`
      );
    } catch {
      showNotice('error', 'Tidak dapat terhubung ke server pengiriman email.');
    } finally {
      setResendingOrderId(null);
    }
  };

  const handleResendOrderWhatsApp = async (order: OrderDoc) => {
    if (!adminBearerToken) {
      showNotice('error', 'Silakan login ulang sebagai Admin untuk mengirim WhatsApp.');
      return;
    }
    setResendingWaOrderId(order.order_id);
    try {
      const orderParticipants = participants
        .filter((p) => p.order_id === order.order_id || order.ticket_codes.includes(p.ticket_code))
        .map((p) => ({
          name: p.name,
          email: p.email,
          phone: p.phone,
          institution: p.institution,
          ticket_code: p.ticket_code,
        }));

      if (orderParticipants.length === 0) {
        showNotice('error', `Data nomor WhatsApp peserta untuk ${order.order_id} belum ditemukan.`);
        return;
      }

      const resp = await fetch(apiUrl('/api/payments/send-whatsapp'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminBearerToken}`,
        },
        body: JSON.stringify({
          orderId: order.order_id,
          orderSnapshot: {
            buyerName: order.buyer_name,
            buyerEmail: order.buyer_email,
            quantity: order.quantity,
            unitPrice: order.unit_price,
            baseAmount: order.base_amount,
            uniqueCode: order.unique_code,
            totalAmount: order.total_amount,
            paymentMethod: order.payment_method,
            merchantName: order.merchant_name,
            merchantNmid: order.merchant_nmid,
            paidAt: order.paid_at,
            paidSource: order.paid_source,
            paymentRef: order.payment_ref,
            participants: orderParticipants,
          },
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.ok) {
        const msg =
          (Array.isArray(data.errors) && data.errors[0]) ||
          data.error ||
          'Gagal mengirim WhatsApp. Pastikan WAHA aktif & WHATSAPP_API_URL sudah diisi di Settings → Secrets.';
        showNotice('error', msg);
        return;
      }
      showNotice(
        'success',
        `2 pesan WA untuk ${order.order_id} terkirim! Invoice PDF: OK, E-Pass PNG: ${data.epassSentCount}/${data.epassTotalCount}.`
      );
    } catch {
      showNotice('error', 'Tidak dapat terhubung ke gateway WhatsApp server.');
    } finally {
      setResendingWaOrderId(null);
    }
  };

  const handleConfirmOrderPaid = async (order: OrderDoc) => {
    const refCode = `ADM-${Date.now().toString().slice(-6)}`;
    if (adminBearerToken) {
      try {
        await fetch(apiUrl('/api/payments/admin-verify'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminBearerToken}`,
          },
          body: JSON.stringify({ orderId: order.order_id, paymentRef: refCode }),
        });
      } catch {}
    }
    await markOrderPaidLive(order.order_id, order.ticket_codes, 'ADMIN_MANUAL', refCode);
    showNotice(
      'success',
      `Order ${order.order_id} dikonfirmasi LUNAS! Semua ${order.quantity} tiket QR otomatis menjadi SUKSES.`
    );
  };

  const handleSimulateOrderWebhook = async (order: OrderDoc) => {
    if (!adminBearerToken) {
      showNotice('error', 'Silakan login ulang sebagai Admin untuk menguji webhook API.');
      return;
    }
    try {
      const resp = await fetch(apiUrl('/api/payments/simulate-webhook'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminBearerToken}`,
        },
        body: JSON.stringify({
          orderId: order.order_id,
          amount: order.total_amount,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        showNotice('error', data?.error || 'Gagal menjalankan uji webhook API.');
        return;
      }
      const refCode = data?.order?.paymentRef || `SIM-WH-${Date.now().toString().slice(-6)}`;
      await markOrderPaidLive(order.order_id, order.ticket_codes, 'SANDBOX_TEST', refCode);
      showNotice(
        'success',
        `Uji webhook berhasil untuk ${order.order_id}! Semua ${order.quantity} tiket QR aktif otomatis (ref: ${refCode}).`
      );
    } catch {
      showNotice('error', 'Tidak dapat terhubung ke endpoint uji webhook server.');
    }
  };

  const updateStatus = async (id: string, newStatus: 'SUKSES' | 'DITOLAK') => {
    await updateParticipantStatusLive(id, newStatus);
    setSelectedProof(null);
  };

  const processScanCode = async (code: string) => {
    let cleanCode = code.trim().toUpperCase();

    // Extract ticket code if QR contains URL or query parameter
    if (cleanCode.includes('CODE=')) {
      const matchParam = cleanCode.match(/CODE=([A-Z0-9-]+)/i);
      if (matchParam) cleanCode = matchParam[1].toUpperCase();
    } else if (cleanCode.includes('/EPASS/')) {
      const parts = cleanCode.split('/EPASS/');
      if (parts[1]) cleanCode = parts[1].trim().toUpperCase();
    }

    const match = participants.find(
      p => p.ticket_code.toUpperCase() === cleanCode || p.id === cleanCode
    );

    if (!match) {
      playBeep('error');
      setScanFeedback({
        type: 'red',
        title: 'TIKET TIDAK DITEMUKAN',
        subtitle: `Barcode: ${cleanCode}`,
        details: 'Kode tiket tidak terdaftar dalam database Cinepreneur 2026.'
      });
      return;
    }

    if (scannerMode === 'ENTRY') {
      if (match.status !== 'SUKSES') {
        playBeep('error');
        setScanFeedback({
          type: 'red',
          title: 'STATUS TIKET BELUM SUKSES',
          subtitle: `${match.name} (${match.ticket_code})`,
          details: `Status saat ini masih "${match.status}". Harap verifikasi bukti pembayaran terlebih dahulu.`
        });
      } else if (match.check_in) {
        playBeep('warning');
        setScanFeedback({
          type: 'yellow',
          title: 'PESERTA SUDAH CHECK-IN!',
          subtitle: `${match.name} (${match.ticket_code})`,
          details: 'Tiket ini telah digunakan untuk masuk pintu venue sebelumnya.'
        });
      } else {
        await updateParticipantCheckInLive(match.id, true);
        playBeep('success');
        setScanFeedback({
          type: 'green',
          title: 'CHECK-IN BERHASIL (VALID)',
          subtitle: match.name,
          details: `${match.institution} • Akses Gate Terbuka. Silakan masuk.`
        });
      }
    } else {
      if (match.status !== 'SUKSES') {
        playBeep('error');
        setScanFeedback({
          type: 'red',
          title: 'TIKET BELUM TERVERIFIKASI',
          subtitle: `${match.name} (${match.ticket_code})`,
          details: 'Peserta belum memiliki status tiket SUKSES.'
        });
      } else if (!match.check_in) {
        playBeep('error');
        setScanFeedback({
          type: 'red',
          title: 'PESERTA BELUM CHECK-IN GATE',
          subtitle: `${match.name} (${match.ticket_code})`,
          details: 'Peserta harus melalui pintu masuk utama sebelum dapat mengambil konsumsi.'
        });
      } else if (match.food_taken) {
        playBeep('warning');
        setScanFeedback({
          type: 'yellow',
          title: 'KONSUMSI SUDAH DIAMBIL!',
          subtitle: `${match.name} (${match.ticket_code})`,
          details: 'Jatah makanan & souvenir telah diambil sebelumnya.'
        });
      } else {
        await updateParticipantFoodLive(match.id, true);
        playBeep('success');
        setScanFeedback({
          type: 'green',
          title: 'KONSUMSI BERHASIL DIAMBIL',
          subtitle: match.name,
          details: 'Paket konsumsi & seminar kit telah berhasil diserahkan.'
        });
      }
    }
  };

  const startCamera = async () => {
    setCameraError(null);
    try {
      if (qrScannerRef.current) {
        try {
          await qrScannerRef.current.stop();
          qrScannerRef.current.clear();
        } catch (e) {}
      }

      const qrScanner = new Html5Qrcode("interactive-qr-reader");
      qrScannerRef.current = qrScanner;

      await qrScanner.start(
        { facingMode: "environment" },
        {
          fps: 10,
          qrbox: { width: 250, height: 250 }
        },
        (decodedText) => {
          processScanCode(decodedText);
        },
        () => {
          // Frame scan callback
        }
      );
      setIsCameraActive(true);
    } catch (err: any) {
      console.error("Camera scanner start error:", err);
      setCameraError(err?.message || "Tidak dapat mengakses kamera. Pastikan izin kamera aktif pada browser.");
      setIsCameraActive(false);
    }
  };

  const stopCamera = async () => {
    if (qrScannerRef.current) {
      try {
        await qrScannerRef.current.stop();
        qrScannerRef.current.clear();
      } catch (e) {
        console.warn("Camera stop error:", e);
      }
      qrScannerRef.current = null;
      setIsCameraActive(false);
    }
  };

  const handleFileQrScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const scanner = new Html5Qrcode("file-qr-temp");
      const result = await scanner.scanFile(file, false);
      scanner.clear();
      processScanCode(result);
    } catch {
      showNotice('error', 'Tidak dapat membaca barcode atau QR code dari gambar tersebut. Pastikan foto jelas.');
    }
  };

  useEffect(() => {
    if (activeTab !== 'scanner' && isCameraActive) {
      stopCamera();
    }
  }, [activeTab]);

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedAccount(label);
    setTimeout(() => setCopiedAccount(null), 2500);
  };

  const formatBytes = (bytes: number) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const filteredParticipants = participants.filter(p => {
    if (adminFilter !== 'ALL' && p.status !== adminFilter) return false;
    if (!adminSearch) return true;
    const q = adminSearch.toLowerCase();
    return (
      p.name.toLowerCase().includes(q) ||
      p.email.toLowerCase().includes(q) ||
      p.ticket_code.toLowerCase().includes(q) ||
      p.institution.toLowerCase().includes(q)
    );
  });

  const totalCount = participants.length;
  const pendingCount = participants.filter(p => p.status === 'PENDING').length;
  const successCount = participants.filter(p => p.status === 'SUKSES').length;
  const rejectedCount = participants.filter(p => p.status === 'DITOLAK').length;
  const checkedInCount = participants.filter(p => p.check_in).length;

  return (
    <div className="min-h-screen bg-[#e6eef8] text-slate-800 font-sans antialiased flex flex-col">
      {/* Neumorphic Navigation Bar */}
      <header className="sticky top-0 z-50 bg-[#e6eef8] px-4 py-3 sm:px-8 border-b border-white/60 shadow-[0_4px_16px_#c3d1e5]">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          
          {/* Brand Logo & Name */}
          <div 
            onClick={() => setActiveTab('public')}
            className="flex items-center gap-3 cursor-pointer group"
          >
            <div className="w-12 h-12 rounded-2xl bg-[#e6eef8] shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff] flex items-center justify-center text-sky-600 transition-all duration-300 group-hover:shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff]">
              <Ticket className="w-6 h-6 text-sky-600" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xl font-extrabold tracking-tight text-slate-800">
                  Cinepreneur <span className="text-sky-600">2026</span>
                </span>
                <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100/80 text-emerald-700">
                  <Wifi className="w-3 h-3 text-emerald-600" />
                  Live Sync
                </span>
              </div>
              <p className="text-xs text-slate-500 font-medium hidden sm:block">
                Visual Creativity for Sustainable Business Development
              </p>
            </div>
          </div>

          {/* Module Navigation Tabs */}
          <nav className="flex items-center gap-2 sm:gap-3">
            <button
              onClick={() => setActiveTab('public')}
              className={`px-3 sm:px-4 py-2 rounded-2xl text-xs sm:text-sm font-semibold transition-all duration-200 ${
                activeTab === 'public'
                  ? 'bg-[#e6eef8] text-sky-600 shadow-[inset_4px_4px_8px_#c3d1e5,inset_-4px_-4px_8px_#ffffff]'
                  : 'bg-[#e6eef8] text-slate-600 shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff] hover:shadow-[8px_8px_16px_#b8c9df,-8px_-8px_16px_#ffffff]'
              }`}
            >
              Registrasi &amp; E-Pass
            </button>
            {activeTab !== 'public' && (
              <button
                onClick={() => setActiveTab('public')}
                className="px-3 sm:px-4 py-2 rounded-2xl text-xs sm:text-sm font-semibold transition-all duration-200 bg-[#e6eef8] text-slate-600 shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff] hover:shadow-[8px_8px_16px_#b8c9df,-8px_-8px_16px_#ffffff]"
              >
                ← Kembali
              </button>
            )}
          </nav>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-10">
        
        {/* PUBLIC MODULE: EVENT SHOWCASE, REGISTRATION & STATUS CHECK */}
        {activeTab === 'public' && (
          <div className="space-y-12">
            
            {/* Neumorphic Hero Card */}
            <div className="bg-[#e6eef8] rounded-3xl p-6 sm:p-10 shadow-[8px_8px_16px_#c3d1e5,-8px_-8px_16px_#ffffff] relative overflow-hidden">
              <div className="max-w-4xl space-y-4">
                
                {/* Brand Badge */}
                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#e6eef8] shadow-[inset_2px_2px_4px_#c3d1e5,inset_-2px_-2px_4px_#ffffff] text-sky-600 text-xs font-bold uppercase tracking-wider">
                  <Sparkles className="w-3.5 h-3.5" />
                  Official Event &amp; E-Pass Portal
                </div>

                <h1 className="text-3xl sm:text-5xl font-extrabold text-slate-800 tracking-tight leading-tight">
                  Cinepreneur <span className="text-sky-600">2026</span>
                </h1>
                
                <p className="text-lg sm:text-xl font-bold text-slate-700">
                  Talkshow &amp; Film Showcase — {EVENT_CONFIG.tagline}
                </p>

                <p className="text-slate-600 text-sm leading-relaxed max-w-2xl">
                  Daftarkan diri atau grup (1–{EVENT_CONFIG.maxTicketsPerOrder} orang) untuk menghadiri talkshow kreatif, pemutaran film independen, dan sesi behind the frame. Pembayaran via <strong>QRIS Dinamis otomatis</strong> — status E-Pass berubah <strong>SUKSES</strong> otomatis begitu dana masuk.
                </p>

                {/* Countdown Timer */}
                <div className="pt-2">
                  <CountdownHero />
                </div>

                {/* Key Event Info Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2">
                  <div className="p-4 rounded-2xl bg-[#e6eef8] shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff] flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff] flex items-center justify-center text-sky-600 shrink-0">
                      <Calendar className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Tanggal</span>
                      <span className="text-xs font-bold text-slate-800">{EVENT_CONFIG.dateLabel}</span>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-[#e6eef8] shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff] flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff] flex items-center justify-center text-sky-600 shrink-0">
                      <Clock className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Waktu</span>
                      <span className="text-xs font-bold text-slate-800">{EVENT_CONFIG.timeLabel}</span>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-[#e6eef8] shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff] flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff] flex items-center justify-center text-sky-600 shrink-0">
                      <MapPin className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Lokasi</span>
                      <span className="text-xs font-bold text-slate-800">{EVENT_CONFIG.venue}</span>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-[#e6eef8] shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff] flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff] flex items-center justify-center text-emerald-600 shrink-0">
                      <Tag className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">HTM Promo</span>
                      <span className="text-sm font-extrabold font-mono text-emerald-600">{formatRupiah(EVENT_CONFIG.ticketPrice)}</span>
                    </div>
                  </div>
                </div>

                {/* Package Inclusions */}
                <div className="pt-2">
                  <div className="p-3.5 rounded-2xl bg-[#e6eef8] shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff] flex items-center gap-3">
                    <CheckCircle2 className="w-5 h-5 text-sky-600 shrink-0" />
                    <p className="text-xs sm:text-sm text-slate-700 font-medium">
                      <strong>Paket Termasuk:</strong> {EVENT_CONFIG.packageName}. Setiap peserta mendapatkan E-Pass QR unik setelah pembayaran terverifikasi.
                    </p>
                  </div>
                </div>

              </div>
            </div>

            {/* Inline Notification Banner */}
            {uiNotice && (
              <div
                className={`p-4 rounded-2xl border text-xs sm:text-sm font-semibold flex items-center justify-between gap-3 ${
                  uiNotice.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : uiNotice.type === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : 'bg-sky-50 border-sky-200 text-sky-800'
                }`}
              >
                <span>{uiNotice.message}</span>
                <button
                  type="button"
                  onClick={() => setUiNotice(null)}
                  className="text-xs opacity-70 hover:opacity-100 cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            )}

            {/* Two Column Layout: Registration Form / QRIS Gateway + Live E-Pass Checker */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              
              {/* Form Registrasi OR Active Dynamic QRIS Gateway (Col 7) */}
              <div className="lg:col-span-7">
                {activeCheckout ? (
                  <QrisPaymentGateway
                    checkout={activeCheckout}
                    isAdminLoggedIn={isAdminLoggedIn}
                    adminBearerToken={adminBearerToken}
                    onClose={() => {
                      setActiveCheckout(null);
                      setParticipantForms([emptyParticipant()]);
                      setTicketQuantity(1);
                    }}
                    onPaid={(_orderId, updatedTickets) => {
                      setSearchResults(updatedTickets);
                      setHasSearched(true);
                      showNotice('success', `Pembayaran berhasil! Semua ${updatedTickets.length} QR E-Pass telah aktif.`);
                    }}
                  />
                ) : (
                  <div className="bg-[#e6eef8] rounded-3xl p-6 sm:p-8 shadow-[8px_8px_16px_#c3d1e5,-8px_-8px_16px_#ffffff] space-y-6">
                    <div>
                      <h2 className="text-xl sm:text-2xl font-bold text-slate-800 tracking-tight flex items-center gap-2">
                        <FileText className="w-5 h-5 text-sky-600" />
                        Formulir Pendaftaran Peserta
                      </h2>
                      <p className="text-xs sm:text-sm text-slate-600 mt-1">
                        Pilih jumlah tiket (1–{EVENT_CONFIG.maxTicketsPerOrder} orang). Setiap peserta mendapatkan QR E-Pass unik dan nominal QRIS otomatis mengikuti total paket.
                      </p>
                    </div>

                    <form onSubmit={handleRegister} className="space-y-6">
                      {/* Quantity Selector for Single or Group Registration */}
                      <div className="p-4 sm:p-5 rounded-2xl bg-[#e6eef8] shadow-[inset_4px_4px_8px_#c3d1e5,inset_-4px_-4px_8px_#ffffff] space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <span className="text-xs font-extrabold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                              <Users className="w-4 h-4 text-sky-600" />
                              Jumlah Peserta / Tiket
                            </span>
                            <span className="text-[11px] text-slate-500 block mt-0.5">
                              {formatRupiah(EVENT_CONFIG.ticketPrice)} / orang (Promo Spesial)
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => updateTicketQuantity(ticketQuantity - 1)}
                              disabled={ticketQuantity <= 1}
                              className="w-9 h-9 rounded-xl bg-[#e6eef8] text-slate-700 shadow-[3px_3px_6px_#c3d1e5,-3px_-3px_6px_#ffffff] active:shadow-[inset_2px_2px_4px_#c3d1e5,inset_-2px_-2px_4px_#ffffff] disabled:opacity-40 flex items-center justify-center cursor-pointer"
                              aria-label="Kurangi jumlah peserta"
                            >
                              <Minus className="w-4 h-4" />
                            </button>
                            <span className="w-10 text-center text-lg font-extrabold font-mono text-sky-700">
                              {ticketQuantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateTicketQuantity(ticketQuantity + 1)}
                              disabled={ticketQuantity >= EVENT_CONFIG.maxTicketsPerOrder}
                              className="w-9 h-9 rounded-xl bg-[#e6eef8] text-sky-600 shadow-[3px_3px_6px_#c3d1e5,-3px_-3px_6px_#ffffff] active:shadow-[inset_2px_2px_4px_#c3d1e5,inset_-2px_-2px_4px_#ffffff] disabled:opacity-40 flex items-center justify-center cursor-pointer"
                              aria-label="Tambah jumlah peserta"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/70">
                          <div className="flex items-center gap-1.5">
                            {[1, 2, 3, 5].map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => updateTicketQuantity(preset)}
                                className={`px-3 py-1 rounded-xl text-[11px] font-bold transition cursor-pointer ${
                                  ticketQuantity === preset
                                    ? 'bg-sky-600 text-white shadow-sm'
                                    : 'bg-[#e6eef8] text-slate-600 shadow-[2px_2px_4px_#c3d1e5,-2px_-2px_4px_#ffffff]'
                                }`}
                              >
                                {preset} Org
                              </button>
                            ))}
                          </div>
                          <div className="text-right">
                            <span className="text-[10px] font-bold text-slate-500 uppercase block">Total Paket</span>
                            <span className="text-base font-extrabold font-mono text-sky-700">
                              {formatRupiah(ticketQuantity * EVENT_CONFIG.ticketPrice)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Dynamic Participant Forms (1..N) */}
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                            <UserPlus className="w-4 h-4 text-sky-600" />
                            Data Peserta ({participantForms.length} Orang)
                          </span>
                          {ticketQuantity > 1 && (
                            <button
                              type="button"
                              onClick={copySharedDetailsFromFirst}
                              className="text-[11px] font-bold text-sky-600 hover:text-sky-700 underline cursor-pointer"
                            >
                              Samakan WA &amp; Instansi dari Peserta #1
                            </button>
                          )}
                        </div>

                        {participantForms.map((pf, idx) => (
                          <div
                            key={idx}
                            className="p-4 sm:p-5 rounded-2xl bg-[#e6eef8] shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff] space-y-4"
                          >
                            <div className="flex items-center justify-between pb-2 border-b border-white/70">
                              <span className="text-xs font-extrabold text-slate-800">
                                {idx === 0 ? 'Peserta #1 (Pemesan Utama)' : `Peserta #${idx + 1}`}
                              </span>
                              <span className="text-[10px] font-mono font-bold text-sky-600 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded-lg">
                                1 QR E-Pass Unik
                              </span>
                            </div>

                            <div className="space-y-1.5">
                              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                                Nama Lengkap <span className="text-rose-500">*</span>
                              </label>
                              <input
                                type="text"
                                required
                                placeholder={idx === 0 ? 'Contoh: Muhammad Hafidz Sazili' : `Nama lengkap peserta ke-${idx + 1}`}
                                value={pf.name}
                                onChange={(e) => updateParticipantField(idx, 'name', e.target.value)}
                                className="w-full px-4 py-2.5 rounded-2xl bg-[#e6eef8] shadow-[inset_4px_4px_8px_#c3d1e5,inset_-4px_-4px_8px_#ffffff] border-none text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-400 text-sm transition"
                              />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                              <div className="space-y-1.5">
                                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                                  Alamat Email Aktif <span className="text-rose-500">*</span>
                                </label>
                                <input
                                  type="email"
                                  required
                                  placeholder="nama@gmail.com"
                                  value={pf.email}
                                  onChange={(e) => updateParticipantField(idx, 'email', e.target.value)}
                                  className="w-full px-4 py-2.5 rounded-2xl bg-[#e6eef8] shadow-[inset_4px_4px_8px_#c3d1e5,inset_-4px_-4px_8px_#ffffff] border-none text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-400 text-sm transition"
                                />
                              </div>

                              <div className="space-y-1.5">
                                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                                  No. WhatsApp <span className="text-rose-500">*</span>
                                </label>
                                <input
                                  type="tel"
                                  required
                                  placeholder="081234567890"
                                  value={pf.phone}
                                  onChange={(e) => updateParticipantField(idx, 'phone', e.target.value)}
                                  className="w-full px-4 py-2.5 rounded-2xl bg-[#e6eef8] shadow-[inset_4px_4px_8px_#c3d1e5,inset_-4px_-4px_8px_#ffffff] border-none text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-400 text-sm transition"
                                />
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                                Institusi / Universitas / Komunitas <span className="text-rose-500">*</span>
                              </label>
                              <input
                                type="text"
                                required
                                placeholder="Contoh: Global Institute / Umum"
                                value={pf.institution}
                                onChange={(e) => updateParticipantField(idx, 'institution', e.target.value)}
                                className="w-full px-4 py-2.5 rounded-2xl bg-[#e6eef8] shadow-[inset_4px_4px_8px_#c3d1e5,inset_-4px_-4px_8px_#ffffff] border-none text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-400 text-sm transition"
                              />
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Payment Method Switcher */}
                      <div className="space-y-3">
                        <span className="block text-xs font-extrabold text-slate-700 uppercase tracking-wider">
                          Pilih Metode Pembayaran
                        </span>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <button
                            type="button"
                            onClick={() => setPaymentMethod('QRIS_DINAMIS')}
                            className={`p-4 rounded-2xl text-left transition cursor-pointer ${
                              paymentMethod === 'QRIS_DINAMIS'
                                ? 'bg-[#e6eef8] shadow-[inset_4px_4px_8px_#c3d1e5,inset_-4px_-4px_8px_#ffffff] ring-2 ring-sky-500'
                                : 'bg-[#e6eef8] shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff]'
                            }`}
                          >
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                                <QrCode className="w-4 h-4 text-sky-600" />
                                QRIS Dinamis Otomatis
                              </span>
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">
                                OTOMATIS
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 leading-snug">
                              Nominal {formatRupiah(ticketQuantity * EVENT_CONFIG.ticketPrice)} terkunci di QR. Tanpa ketik ulang &amp; cek dana otomatis.
                            </p>
                          </button>

                          <button
                            type="button"
                            onClick={() => setPaymentMethod('BANK_TRANSFER')}
                            className={`p-4 rounded-2xl text-left transition cursor-pointer ${
                              paymentMethod === 'BANK_TRANSFER'
                                ? 'bg-[#e6eef8] shadow-[inset_4px_4px_8px_#c3d1e5,inset_-4px_-4px_8px_#ffffff] ring-2 ring-sky-500'
                                : 'bg-[#e6eef8] shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff]'
                            }`}
                          >
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                                <Landmark className="w-4 h-4 text-slate-600" />
                                Transfer Bank Manual
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 leading-snug">
                              Transfer via SeaBank / blu by BCA &amp; unggah foto bukti transfer.
                            </p>
                          </button>
                        </div>
                      </div>

                      {/* QRIS Dinamis Info Box */}
                      {paymentMethod === 'QRIS_DINAMIS' && (
                        <div className="p-4 sm:p-5 rounded-2xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff] space-y-2 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-slate-800 flex items-center gap-1.5">
                              <Wallet className="w-4 h-4 text-sky-600" />
                              Merchant Resmi QRIS
                            </span>
                            <span className="font-mono font-bold text-sky-700">
                              {formatRupiah(ticketQuantity * EVENT_CONFIG.ticketPrice)}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 leading-relaxed">
                            <strong>{EVENT_CONFIG.merchantName}</strong> (NMID: <span className="font-mono">{EVENT_CONFIG.merchantNmid}</span>). Setelah klik tombol di bawah, QRIS Dinamis berstandar EMVCo akan dibuat otomatis untuk{' '}
                            <strong>{ticketQuantity} peserta</strong> sehingga Anda tinggal scan &amp; bayar dari aplikasi DANA, GoPay, OVO, ShopeePay, atau m-Banking mana pun.
                          </p>
                        </div>
                      )}

                      {/* Manual Bank Transfer Info + Receipt Upload */}
                      {paymentMethod === 'BANK_TRANSFER' && (
                        <div className="space-y-4">
                          <div className="p-4 sm:p-5 rounded-2xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff] space-y-3">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2 text-xs font-bold text-slate-800 uppercase tracking-wider">
                                <Info className="w-4 h-4 text-sky-600" />
                                Rekening Transfer Resmi
                              </div>
                              <span className="text-xs font-extrabold text-sky-600">
                                {formatRupiah(ticketQuantity * EVENT_CONFIG.ticketPrice)}
                              </span>
                            </div>

                            <div className="flex items-center justify-between p-3 rounded-xl bg-[#e6eef8] shadow-[4px_4px_8px_#c3d1e5,-4px_-4px_8px_#ffffff]">
                              <div>
                                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">SeaBank</span>
                                <span className="text-sm font-mono font-bold text-slate-800">901346257647</span>
                                <span className="text-[11px] text-slate-600 block">a.n Zahra Intan</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => copyToClipboard('901346257647', 'SeaBank')}
                                className="px-3 py-1.5 rounded-xl bg-[#e6eef8] text-xs font-bold text-sky-600 shadow-[3px_3px_6px_#c3d1e5,-3px_-3px_6px_#ffffff] flex items-center gap-1 cursor-pointer"
                              >
                                {copiedAccount === 'SeaBank' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                                {copiedAccount === 'SeaBank' ? 'Tersalin' : 'Salin'}
                              </button>
                            </div>

                            <div className="flex items-center justify-between p-3 rounded-xl bg-[#e6eef8] shadow-[4px_4px_8px_#c3d1e5,-4px_-4px_8px_#ffffff]">
                              <div>
                                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">blu by BCA</span>
                                <span className="text-sm font-mono font-bold text-slate-800">007130193252</span>
                                <span className="text-[11px] text-slate-600 block">a.n Zahra Intan</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => copyToClipboard('007130193252', 'blu')}
                                className="px-3 py-1.5 rounded-xl bg-[#e6eef8] text-xs font-bold text-sky-600 shadow-[3px_3px_6px_#c3d1e5,-3px_-3px_6px_#ffffff] flex items-center gap-1 cursor-pointer"
                              >
                                {copiedAccount === 'blu' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                                {copiedAccount === 'blu' ? 'Tersalin' : 'Salin'}
                              </button>
                            </div>
                          </div>

                          <div className="space-y-2">
                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                              Upload Bukti Pembayaran <span className="text-rose-500">*</span>
                            </label>
                            {!compressedDataUrl ? (
                              <label className="cursor-pointer block p-6 rounded-2xl bg-[#e6eef8] shadow-[inset_4px_4px_8px_#c3d1e5,inset_-4px_-4px_8px_#ffffff] text-center hover:bg-[#e1e9f4] transition">
                                <Upload className="w-8 h-8 text-sky-600 mx-auto mb-2" />
                                <span className="text-xs font-bold text-slate-700 block">
                                  Pilih Foto / Tangkapan Layar Bukti Transfer
                                </span>
                                <span className="text-[11px] text-slate-500 block mt-1">
                                  Format JPG, PNG, WEBP (Otomatis dikompresi)
                                </span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  onChange={(e) => {
                                    if (e.target.files?.[0]) handleImageUpload(e.target.files[0]);
                                  }}
                                />
                              </label>
                            ) : (
                              <div className="p-4 rounded-2xl bg-[#e6eef8] shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff] flex items-center gap-4">
                                <img
                                  src={compressedDataUrl}
                                  alt="Bukti Transfer"
                                  className="w-16 h-16 object-cover rounded-xl shadow-[inset_2px_2px_4px_#c3d1e5,inset_-2px_-2px_4px_#ffffff]"
                                />
                                <div className="flex-1 min-w-0">
                                  <span className="text-xs font-bold text-slate-800 block truncate">
                                    {selectedFile?.name || 'Bukti Pembayaran Terkompresi'}
                                  </span>
                                  <span className="text-[11px] text-slate-500 block">
                                    Asli: {formatBytes(origSize)} &rarr; Terkompresi: {formatBytes(compSize)}
                                  </span>
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 mt-1">
                                    <CheckCircle2 className="w-3 h-3" /> Siap dikirim
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedFile(null);
                                    setCompressedDataUrl(null);
                                  }}
                                  className="p-2 rounded-xl bg-[#e6eef8] text-rose-500 shadow-[3px_3px_6px_#c3d1e5,-3px_-3px_6px_#ffffff] cursor-pointer"
                                >
                                  <XCircle className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Submit Button */}
                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="w-full py-4 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 text-white font-bold text-sm shadow-[6px_6px_14px_#b8c9df,-6px_-6px_14px_#ffffff] hover:from-sky-600 hover:to-blue-700 active:shadow-[inset_3px_3px_6px_rgba(0,0,0,0.35)] transition-all duration-200 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                      >
                        {isSubmitting ? (
                          <>
                            <RefreshCw className="w-4 h-4 animate-spin" />
                            <span>Membuat Tagihan &amp; {ticketQuantity} E-Pass QR...</span>
                          </>
                        ) : paymentMethod === 'QRIS_DINAMIS' ? (
                          <>
                            <QrCode className="w-4 h-4" />
                            <span>
                              Bayar dengan QRIS • {formatRupiah(ticketQuantity * EVENT_CONFIG.ticketPrice)} ({ticketQuantity} Tiket)
                            </span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-4 h-4" />
                            <span>
                              Daftar &amp; Kirim Bukti ({ticketQuantity} Tiket)
                            </span>
                          </>
                        )}
                      </button>
                    </form>
                  </div>
                )}
              </div>

              {/* Status Checker & Multi-QR E-Pass Preview (Col 5) */}
              <div className="lg:col-span-5 space-y-6">
                
                {/* Search Form Card */}
                <div className="bg-[#e6eef8] rounded-3xl p-6 sm:p-8 shadow-[8px_8px_16px_#c3d1e5,-8px_-8px_16px_#ffffff] space-y-4">
                  <div>
                    <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                      <Search className="w-5 h-5 text-sky-600" />
                      Cek Status &amp; E-Pass QR
                    </h3>
                    <p className="text-xs text-slate-600 mt-1">
                      Masukkan <strong>Email</strong>, <strong>Order ID</strong> (ORD-2026-...), atau <strong>Kode Tiket</strong> (CNR-2026-...) untuk melihat status pendaftaran Anda secara realtime.
                    </p>
                  </div>

                  <form onSubmit={handleCheckStatus} className="space-y-3">
                    <input
                      type="text"
                      required
                      placeholder="Email / ORD-2026-... / CNR-2026-..."
                      value={searchEmail}
                      onChange={(e) => setSearchEmail(e.target.value)}
                      className="w-full px-4 py-3 rounded-2xl bg-[#e6eef8] shadow-[inset_4px_4px_8px_#c3d1e5,inset_-4px_-4px_8px_#ffffff] border-none text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-400 text-sm transition"
                    />
                    <button
                      type="submit"
                      disabled={isSearching}
                      className="w-full py-3 rounded-2xl bg-[#e6eef8] text-sky-600 font-bold text-xs shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff] hover:shadow-[8px_8px_16px_#b8c9df,-8px_-8px_16px_#ffffff] active:shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff] transition flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {isSearching ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                      <span>Periksa Status Pembayaran</span>
                    </button>
                  </form>
                </div>

                {/* Not Found State */}
                {hasSearched && searchResults.length === 0 && (
                  <div className="bg-[#e6eef8] rounded-3xl p-6 shadow-[8px_8px_16px_#c3d1e5,-8px_-8px_16px_#ffffff] text-center space-y-2">
                    <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto" />
                    <h4 className="text-sm font-bold text-slate-800">Pesanan Belum Ditemukan</h4>
                    <p className="text-xs text-slate-600">
                      Pencarian <strong className="text-slate-800">{searchEmail}</strong> belum terdaftar. Pastikan email atau kode order/voucher sudah benar.
                    </p>
                  </div>
                )}

                {/* Multiple / Single E-Pass QR Cards */}
                {searchResults.length > 0 && (
                  <MultiTicketPassCard
                    tickets={searchResults}
                    isAdminLoggedIn={isAdminLoggedIn}
                  />
                )}

              </div>

            </div>

          </div>
        )}

        {/* ADMIN LOGIN MODULE */}
        {activeTab === 'admin-login' && (
          <div className="max-w-md mx-auto py-8">
            <div className="bg-[#e6eef8] rounded-3xl p-8 shadow-[8px_8px_16px_#c3d1e5,-8px_-8px_16px_#ffffff] space-y-6">
              <div className="text-center space-y-2">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-[#e6eef8] shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff] flex items-center justify-center text-sky-600">
                  <Lock className="w-6 h-6" />
                </div>
                <h2 className="text-xl font-extrabold text-slate-800">
                  {adminNeedsClaim ? 'Setup Kata Sandi Admin' : 'Login Administrator'}
                </h2>
                <p className="text-xs text-slate-600">
                  {adminNeedsClaim
                    ? 'Kata sandi admin server belum diatur. Buat kata sandi baru untuk mengamankan verifikasi pembayaran QRIS.'
                    : 'Portal khusus admin verifikasi pembayaran QRIS Cinepreneur 2026.'}
                </p>
              </div>

              {uiNotice && (
                <div
                  className={`p-3 rounded-xl text-xs font-semibold ${
                    uiNotice.type === 'error'
                      ? 'bg-rose-50 text-rose-700 border border-rose-200'
                      : 'bg-sky-50 text-sky-700 border border-sky-200'
                  }`}
                >
                  {uiNotice.message}
                </div>
              )}

              <form onSubmit={handleAdminLogin} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Email Admin
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="admin@cinepreneur.com"
                    value={adminEmail}
                    onChange={(e) => setAdminEmail(e.target.value)}
                    className="w-full px-4 py-3 rounded-2xl bg-[#e6eef8] shadow-[inset_4px_4px_8px_#c3d1e5,inset_-4px_-4px_8px_#ffffff] border-none text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-400 text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    {adminNeedsClaim ? 'Buat Kata Sandi Baru (min 6 karakter)' : 'Kata Sandi'}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    className="w-full px-4 py-3 rounded-2xl bg-[#e6eef8] shadow-[inset_4px_4px_8px_#c3d1e5,inset_-4px_-4px_8px_#ffffff] border-none text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-400 text-sm"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 text-white font-bold text-sm shadow-[6px_6px_14px_#b8c9df,-6px_-6px_14px_#ffffff] hover:from-sky-600 hover:to-blue-700 active:shadow-[inset_3px_3px_6px_rgba(0,0,0,0.35)] transition cursor-pointer"
                >
                  {adminNeedsClaim ? 'Simpan Sandi & Masuk Dashboard' : 'Masuk ke Dashboard'}
                </button>
              </form>

              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('public');
                    window.location.hash = '';
                  }}
                  className="text-xs font-semibold text-slate-500 hover:text-sky-600 transition cursor-pointer"
                >
                  ← Kembali ke Halaman Utama
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ADMIN DASHBOARD MODULE */}
        {activeTab === 'admin-dash' && (
          <div className="space-y-8">
            
            {/* Top Stat Cards Grid */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
              
              <div className="bg-[#e6eef8] p-5 rounded-2xl shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff]">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Total Peserta</span>
                <span className="text-2xl font-extrabold text-slate-800 mt-1 block">{totalCount}</span>
                <span className="text-[10px] text-slate-500">Pendaftar Terdata</span>
              </div>

              <div className="bg-[#e6eef8] p-5 rounded-2xl shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff]">
                <span className="text-[11px] font-bold text-amber-600 uppercase tracking-wider block">Pending</span>
                <span className="text-2xl font-extrabold text-amber-700 mt-1 block">{pendingCount}</span>
                <span className="text-[10px] text-amber-600">Perlu Verifikasi</span>
              </div>

              <div className="bg-[#e6eef8] p-5 rounded-2xl shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff]">
                <span className="text-[11px] font-bold text-emerald-600 uppercase tracking-wider block">Sukses (Valid)</span>
                <span className="text-2xl font-extrabold text-emerald-700 mt-1 block">{successCount}</span>
                <span className="text-[10px] text-emerald-600">Terbit E-Pass</span>
              </div>

              <div className="bg-[#e6eef8] p-5 rounded-2xl shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff]">
                <span className="text-[11px] font-bold text-rose-600 uppercase tracking-wider block">Ditolak</span>
                <span className="text-2xl font-extrabold text-rose-700 mt-1 block">{rejectedCount}</span>
                <span className="text-[10px] text-rose-600">Bukti Tidak Valid</span>
              </div>

              <div className="col-span-2 lg:col-span-1 bg-[#e6eef8] p-5 rounded-2xl shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff]">
                <span className="text-[11px] font-bold text-sky-600 uppercase tracking-wider block">Hadir di Lokasi</span>
                <span className="text-2xl font-extrabold text-sky-700 mt-1 block">{checkedInCount}</span>
                <span className="text-[10px] text-sky-600">Check-in Pintu</span>
              </div>

            </div>

            {/* Admin Sub-Navigation & Logout */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 p-1.5 rounded-2xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff]">
                <button
                  type="button"
                  onClick={() => setAdminSubTab('orders')}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                    adminSubTab === 'orders'
                      ? 'bg-[#e6eef8] text-sky-600 shadow-[3px_3px_6px_#c3d1e5,-3px_-3px_6px_#ffffff]'
                      : 'text-slate-600'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Order QRIS ({orders.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAdminSubTab('peserta')}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                    adminSubTab === 'peserta'
                      ? 'bg-[#e6eef8] text-sky-600 shadow-[3px_3px_6px_#c3d1e5,-3px_-3px_6px_#ffffff]'
                      : 'text-slate-600'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Peserta &amp; Tiket ({totalCount})</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('scanner')}
                  className="px-4 py-2 rounded-2xl bg-[#e6eef8] text-sky-700 text-xs font-bold shadow-[4px_4px_8px_#c3d1e5,-4px_-4px_8px_#ffffff] flex items-center gap-1.5 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Buka Scanner</span>
                </button>
                <button
                  type="button"
                  onClick={handleAdminLogout}
                  className="px-4 py-2 rounded-2xl bg-[#e6eef8] text-rose-600 text-xs font-bold shadow-[4px_4px_8px_#c3d1e5,-4px_-4px_8px_#ffffff] flex items-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Keluar</span>
                </button>
              </div>
            </div>

            {uiNotice && (
              <div
                className={`p-3.5 rounded-2xl text-xs font-semibold ${
                  uiNotice.type === 'success'
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : uiNotice.type === 'error'
                    ? 'bg-rose-50 text-rose-800 border border-rose-200'
                    : 'bg-sky-50 text-sky-800 border border-sky-200'
                }`}
              >
                {uiNotice.message}
              </div>
            )}

            {/* Admin Order QRIS & Webhook Panel */}
            {adminSubTab === 'orders' && (
              <div className="space-y-6">
                <div className="bg-[#e6eef8] rounded-3xl p-6 shadow-[8px_8px_16px_#c3d1e5,-8px_-8px_16px_#ffffff] space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-800">
                        Daftar Transaksi QRIS Dinamis &amp; Grup
                      </h3>
                      <p className="text-xs text-slate-600">
                        Konfirmasi dana masuk untuk langsung mengaktifkan semua QR E-Pass dalam 1 order secara realtime.
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-bold px-3 py-1 rounded-2xl border ${
                        gatewayConfig.webhookConfigured || gatewayConfig.mutationApiConfigured
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-amber-50 text-amber-700 border-amber-200'
                      }`}
                    >
                      {gatewayConfig.webhookConfigured || gatewayConfig.mutationApiConfigured
                        ? 'Auto-Webhook / Mutasi Aktif'
                        : 'Webhook Siap Dihubungkan'}
                    </span>
                  </div>

                  <div className="overflow-x-auto rounded-2xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#e6eef8] text-slate-600 uppercase font-bold text-[11px] border-b border-white/80">
                        <tr>
                          <th className="py-3 px-4">Order ID</th>
                          <th className="py-3 px-4">Pemesan Utama</th>
                          <th className="py-3 px-4 text-center">Qty Tiket</th>
                          <th className="py-3 px-4">Total Unik</th>
                          <th className="py-3 px-4 text-center">Metode</th>
                          <th className="py-3 px-4 text-center">Status</th>
                          <th className="py-3 px-4 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/60">
                        {orders.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="py-8 text-center text-slate-500">
                              Belum ada transaksi order grup / QRIS tercatat.
                            </td>
                          </tr>
                        ) : (
                          orders.map((ord) => (
                            <tr key={ord.id} className="hover:bg-white/30 transition">
                              <td className="py-3 px-4 font-mono font-bold text-sky-600">{ord.order_id}</td>
                              <td className="py-3 px-4">
                                <span className="font-bold text-slate-800 block">{ord.buyer_name}</span>
                                <span className="text-[10px] font-mono text-slate-500">{ord.buyer_email}</span>
                              </td>
                              <td className="py-3 px-4 text-center font-bold text-slate-800">
                                {ord.quantity} QR
                              </td>
                              <td className="py-3 px-4">
                                <span className="font-mono font-extrabold text-slate-800 block">
                                  {formatRupiah(ord.total_amount)}
                                </span>
                                {ord.unique_code > 0 && (
                                  <span className="text-[10px] text-sky-600 font-semibold">
                                    Kode unik: +{ord.unique_code}
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-4 text-center">
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700">
                                  {ord.payment_method === 'QRIS_DINAMIS' ? 'QRIS' : 'Bank'}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-center">
                                {ord.status === 'PAID' ? (
                                  <span className="px-2.5 py-0.5 rounded-2xl text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    LUNAS
                                  </span>
                                ) : ord.status === 'EXPIRED' ? (
                                  <span className="px-2.5 py-0.5 rounded-2xl text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                    EXPIRED
                                  </span>
                                ) : (
                                  <span className="px-2.5 py-0.5 rounded-2xl text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                    PENDING
                                  </span>
                                )}
                              </td>
                                <td className="py-3 px-4 text-right whitespace-nowrap">
                                  {ord.status !== 'PAID' ? (
                                    <div className="inline-flex items-center justify-end gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => handleSimulateOrderWebhook(ord)}
                                        className="px-2.5 py-1.5 rounded-xl bg-[#e6eef8] text-sky-700 border border-sky-200 text-[11px] font-bold shadow-[2px_2px_4px_#c3d1e5,-2px_-2px_4px_#ffffff] cursor-pointer"
                                      >
                                        Uji Webhook API
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleConfirmOrderPaid(ord)}
                                        className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 text-white text-[11px] font-bold shadow-sm cursor-pointer"
                                      >
                                        Konfirmasi Dana Masuk
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                                      <span className="text-[10px] text-emerald-700 font-semibold font-mono">
                                        {ord.paid_source || 'PAID'}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handleResendOrderEmails(ord)}
                                        disabled={resendingOrderId === ord.order_id}
                                        className="px-2.5 py-1.5 rounded-xl bg-[#e6eef8] text-sky-700 border border-sky-200 text-[11px] font-bold shadow-[2px_2px_4px_#c3d1e5,-2px_-2px_4px_#ffffff] inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                                      >
                                        <Mail className="w-3 h-3" />
                                        <span>
                                          {resendingOrderId === ord.order_id ? 'Mengirim...' : 'Kirim Ulang Email'}
                                        </span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleResendOrderWhatsApp(ord)}
                                        disabled={resendingWaOrderId === ord.order_id}
                                        className="px-2.5 py-1.5 rounded-xl bg-[#e6eef8] text-emerald-700 border border-emerald-200 text-[11px] font-bold shadow-[2px_2px_4px_#c3d1e5,-2px_-2px_4px_#ffffff] inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                                      >
                                        <MessageCircle className="w-3 h-3" />
                                        <span>
                                          {resendingWaOrderId === ord.order_id ? 'Mengirim...' : 'Kirim WA'}
                                        </span>
                                      </button>
                                    </div>
                                  )}
                                </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Live REST API Catalog & Multi-Gateway Webhook Panel */}
                <PaymentApiPanel
                  isAdminLoggedIn={isAdminLoggedIn}
                  adminBearerToken={adminBearerToken}
                  defaultTestEmail={adminEmail}
                />
              </div>
            )}

            {/* Filter & Search Bar (Peserta Table) */}
            {adminSubTab === 'peserta' && (
            <div className="bg-[#e6eef8] rounded-3xl p-6 shadow-[8px_8px_16px_#c3d1e5,-8px_-8px_16px_#ffffff] space-y-4">
              
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                
                {/* Tabs Filter */}
                <div className="flex items-center gap-2 p-1.5 rounded-2xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff] w-full sm:w-auto">
                  {(['ALL', 'PENDING', 'SUKSES', 'DITOLAK'] as const).map((tab) => (
                    <button
                      key={tab}
                      onClick={() => setAdminFilter(tab)}
                      className={`flex-1 sm:flex-initial px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                        adminFilter === tab
                          ? 'bg-[#e6eef8] text-sky-600 shadow-[3px_3px_6px_#c3d1e5,-3px_-3px_6px_#ffffff]'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab === 'ALL' ? 'Semua' : tab}
                    </button>
                  ))}
                </div>

                {/* Search Input */}
                <div className="w-full sm:w-72">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Cari nama, email, kode..."
                      value={adminSearch}
                      onChange={(e) => setAdminSearch(e.target.value)}
                      className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff] border-none text-slate-800 placeholder:text-slate-400 text-xs focus:outline-none focus:ring-2 focus:ring-sky-400 transition"
                    />
                  </div>
                </div>

              </div>

              {/* Participants Table */}
              <div className="overflow-x-auto rounded-2xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#e6eef8] text-slate-600 uppercase font-bold text-[11px] border-b border-white/80">
                    <tr>
                      <th className="py-3 px-4">Peserta</th>
                      <th className="py-3 px-4">Kontak</th>
                      <th className="py-3 px-4">Institusi</th>
                      <th className="py-3 px-4">Kode Tiket / Order</th>
                      <th className="py-3 px-4 text-center">Bukti / Metode</th>
                      <th className="py-3 px-4 text-center">Status</th>
                      <th className="py-3 px-4 text-center">Gate / Food</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/60">
                    {filteredParticipants.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-slate-500">
                          Tidak ada peserta yang cocok dengan filter.
                        </td>
                      </tr>
                    ) : (
                      filteredParticipants.map((p) => (
                        <tr key={p.id} className="hover:bg-white/30 transition">
                          <td className="py-3 px-4 font-bold text-slate-800">{p.name}</td>
                          <td className="py-3 px-4">
                            <span className="block font-mono text-[11px] text-slate-700">{p.email}</span>
                            <span className="text-[10px] text-slate-500">{p.phone}</span>
                          </td>
                          <td className="py-3 px-4 text-slate-600">{p.institution}</td>
                          <td className="py-3 px-4">
                            <span className="font-mono font-bold text-sky-600 block">{p.ticket_code}</span>
                            {p.order_id && (
                              <span className="text-[10px] font-mono text-slate-400 block">{p.order_id}</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center">
                            {p.payment_proof_url ? (
                              <button
                                onClick={() => setSelectedProof(p)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[#e6eef8] text-sky-600 font-bold shadow-[2px_2px_4px_#c3d1e5,-2px_-2px_4px_#ffffff] active:shadow-[inset_2px_2px_3px_#c3d1e5,inset_-2px_-2px_3px_#ffffff] cursor-pointer"
                              >
                                <Eye className="w-3 h-3" />
                                <span>Lihat</span>
                              </button>
                            ) : (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-sky-50 text-sky-700 border border-sky-200">
                                {p.payment_method === 'QRIS_DINAMIS' ? 'QRIS Auto' : 'No File'}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center">
                            {p.status === 'PENDING' && (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                PENDING
                              </span>
                            )}
                            {p.status === 'SUKSES' && (
                              <div className="flex flex-col items-center gap-0.5">
                                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  SUKSES
                                </span>
                                <span className="text-[9px] text-sky-600 font-semibold" title="Automated email confirmation triggered by Cloud Functions">
                                  {p.email_dispatch_status === 'DELIVERED' ? 'Email Terkirim' : 'Email Otomatis'}
                                </span>
                              </div>
                            )}
                            {p.status === 'DITOLAK' && (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                DITOLAK
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold mr-1 ${p.check_in ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>
                              Gate: {p.check_in ? 'Ya' : 'No'}
                            </span>
                            <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${p.food_taken ? 'bg-sky-100 text-sky-800' : 'bg-slate-200 text-slate-600'}`}>
                              Food: {p.food_taken ? 'Ya' : 'No'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right space-x-1 whitespace-nowrap">
                            {p.status !== 'SUKSES' && (
                              <button
                                onClick={() => updateStatus(p.id, 'SUKSES')}
                                title="Verifikasi Lolos"
                                className="p-1.5 rounded-xl bg-[#e6eef8] text-emerald-600 shadow-[2px_2px_4px_#c3d1e5,-2px_-2px_4px_#ffffff] active:shadow-[inset_2px_2px_3px_#c3d1e5,inset_-2px_-2px_3px_#ffffff] cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {p.status !== 'DITOLAK' && (
                              <button
                                onClick={() => updateStatus(p.id, 'DITOLAK')}
                                title="Tolak Pendaftaran"
                                className="p-1.5 rounded-xl bg-[#e6eef8] text-rose-600 shadow-[2px_2px_4px_#c3d1e5,-2px_-2px_4px_#ffffff] active:shadow-[inset_2px_2px_3px_#c3d1e5,inset_-2px_-2px_3px_#ffffff] cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              onClick={async () => {
                                await deleteParticipantLive(p.id);
                                showNotice('info', `Data ${p.name} dihapus.`);
                              }}
                              title="Hapus"
                              className="p-1.5 rounded-xl bg-[#e6eef8] text-slate-400 hover:text-rose-600 shadow-[2px_2px_4px_#c3d1e5,-2px_-2px_4px_#ffffff] active:shadow-[inset_2px_2px_3px_#c3d1e5,inset_-2px_-2px_3px_#ffffff] cursor-pointer"
                            >
                              <LogOut className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

            </div>
            )}

          </div>
        )}

        {/* SCANNER MODULE */}
        {activeTab === 'scanner' && (
          <div className="max-w-3xl mx-auto space-y-6">
            
            {/* Header / Mode Controller Card */}
            <div className="bg-[#e6eef8] rounded-3xl p-6 sm:p-8 shadow-[8px_8px_16px_#c3d1e5,-8px_-8px_16px_#ffffff] space-y-6">
              
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#e6eef8] shadow-[inset_2px_2px_4px_#c3d1e5,inset_-2px_-2px_4px_#ffffff] text-sky-600 text-[11px] font-bold uppercase tracking-wider mb-2">
                    <QrCode className="w-3.5 h-3.5" />
                    Official E-Pass Scanner
                  </div>
                  <h3 className="text-xl sm:text-2xl font-extrabold text-slate-800">
                    Scanner Cinepreneur 2026
                  </h3>
                  <p className="text-xs text-slate-600 mt-1">
                    Gunakan kamera HP/laptop untuk scan barcode QR tiket peserta secara otomatis.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setActiveTab('public')}
                    className="px-3.5 py-2 rounded-2xl bg-[#e6eef8] text-slate-700 text-xs font-bold shadow-[4px_4px_8px_#c3d1e5,-4px_-4px_8px_#ffffff] hover:shadow-[inset_2px_2px_4px_#c3d1e5,inset_-2px_-2px_4px_#ffffff] active:shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff] transition cursor-pointer"
                  >
                    ← Kembali
                  </button>
                  {isAdminLoggedIn && (
                    <button
                      onClick={() => setActiveTab('admin-dash')}
                      className="px-3.5 py-2 rounded-2xl bg-[#e6eef8] text-sky-700 text-xs font-bold shadow-[4px_4px_8px_#c3d1e5,-4px_-4px_8px_#ffffff] hover:shadow-[inset_2px_2px_4px_#c3d1e5,inset_-2px_-2px_4px_#ffffff] transition cursor-pointer"
                    >
                      Dashboard
                    </button>
                  )}
                </div>
              </div>

              {/* Mode Selector */}
              <div className="grid grid-cols-2 gap-3 p-2 rounded-2xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff]">
                <button
                  onClick={() => setScannerMode('ENTRY')}
                  className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
                    scannerMode === 'ENTRY'
                      ? 'bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-[2px_2px_6px_rgba(16,185,129,0.3)]'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>1. Pintu Masuk (Gate Access)</span>
                </button>
                <button
                  onClick={() => setScannerMode('FOOD')}
                  className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
                    scannerMode === 'FOOD'
                      ? 'bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-[2px_2px_6px_rgba(14,165,233,0.3)]'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Utensils className="w-4 h-4" />
                  <span>2. Konsumsi & Kit (Food)</span>
                </button>
              </div>

              {/* Live Event Check-in Counters */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-2xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff] text-center">
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">Total Peserta</span>
                  <span className="text-lg font-extrabold text-slate-800">{totalCount}</span>
                </div>
                <div className="p-3.5 rounded-2xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff] text-center">
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">Tiket SUKSES</span>
                  <span className="text-lg font-extrabold text-emerald-600">{successCount}</span>
                </div>
                <div className="p-3.5 rounded-2xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff] text-center">
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">Gate Masuk</span>
                  <span className="text-lg font-extrabold text-sky-600">{checkedInCount}</span>
                </div>
                <div className="p-3.5 rounded-2xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff] text-center">
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">Konsumsi</span>
                  <span className="text-lg font-extrabold text-amber-600">
                    {participants.filter(p => p.food_taken).length}
                  </span>
                </div>
              </div>

              {/* CAMERA SCANNER VIEWPORT */}
              <div className="space-y-4">
                <div className="p-4 sm:p-6 rounded-3xl bg-[#e6eef8] shadow-[inset_4px_4px_8px_#c3d1e5,inset_-4px_-4px_8px_#ffffff] flex flex-col items-center justify-center">
                  
                  {!isCameraActive ? (
                    <div className="text-center py-6 sm:py-8 space-y-4 max-w-sm">
                      <div className="w-16 h-16 mx-auto rounded-2xl bg-[#e6eef8] shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff] flex items-center justify-center text-sky-600">
                        <Camera className="w-8 h-8" />
                      </div>
                      <div>
                        <h4 className="text-base font-bold text-slate-800">Kamera Scanner Belum Aktif</h4>
                        <p className="text-xs text-slate-500 mt-1">
                          Klik tombol di bawah untuk menyalakan kamera smartphone atau webcam Anda.
                        </p>
                      </div>
                      
                      <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                        <button
                          onClick={startCamera}
                          className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 text-white font-bold text-xs shadow-[4px_4px_12px_rgba(14,165,233,0.3)] hover:from-sky-600 hover:to-blue-700 active:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.2)] flex items-center justify-center gap-2 transition cursor-pointer"
                        >
                          <Camera className="w-4 h-4" />
                          <span>Aktifkan Kamera Scanner</span>
                        </button>
                        
                        <label className="w-full sm:w-auto px-4 py-3 rounded-2xl bg-[#e6eef8] text-slate-700 font-bold text-xs shadow-[4px_4px_8px_#c3d1e5,-4px_-4px_8px_#ffffff] hover:shadow-[inset_2px_2px_4px_#c3d1e5,inset_-2px_-2px_4px_#ffffff] flex items-center justify-center gap-2 cursor-pointer transition">
                          <Upload className="w-4 h-4 text-slate-500" />
                          <span>Unggah Gambar QR</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={handleFileQrScan}
                          />
                        </label>
                      </div>

                      {cameraError && (
                        <p className="text-xs text-rose-600 bg-rose-50 border border-rose-200 p-2.5 rounded-xl">
                          {cameraError}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="w-full space-y-4">
                      <div className="relative w-full max-w-sm mx-auto aspect-square rounded-3xl overflow-hidden bg-slate-900 shadow-2xl flex items-center justify-center">
                        <div id="interactive-qr-reader" className="w-full h-full"></div>
                        
                        {/* Target Reticle Frame */}
                        <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center p-6">
                          <div className="relative w-56 h-56 border border-dashed border-sky-400/70 rounded-2xl">
                            <div className="absolute -top-1 -left-1 w-6 h-6 border-t-4 border-l-4 border-sky-400 rounded-tl-lg"></div>
                            <div className="absolute -top-1 -right-1 w-6 h-6 border-t-4 border-r-4 border-sky-400 rounded-tr-lg"></div>
                            <div className="absolute -bottom-1 -left-1 w-6 h-6 border-b-4 border-l-4 border-sky-400 rounded-bl-lg"></div>
                            <div className="absolute -bottom-1 -right-1 w-6 h-6 border-b-4 border-r-4 border-sky-400 rounded-br-lg"></div>
                          </div>
                          <span className="mt-4 px-3 py-1 bg-slate-900/80 backdrop-blur text-[11px] text-white font-medium rounded-full">
                            Posisikan QR Tiket di dalam kotak
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-center gap-3">
                        <button
                          onClick={stopCamera}
                          className="px-5 py-2.5 rounded-2xl bg-[#e6eef8] text-rose-600 text-xs font-bold shadow-[4px_4px_8px_#c3d1e5,-4px_-4px_8px_#ffffff] hover:shadow-[inset_2px_2px_4px_#c3d1e5,inset_-2px_-2px_4px_#ffffff] flex items-center gap-2 transition cursor-pointer"
                        >
                          <CameraOff className="w-4 h-4" />
                          <span>Matikan Kamera</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Hidden element for file scanning */}
                  <div id="file-qr-temp" className="hidden"></div>
                </div>
              </div>

              {/* Manual Input Code Box */}
              <div className="p-5 rounded-2xl bg-[#e6eef8] shadow-[inset_4px_4px_8px_#c3d1e5,inset_-4px_-4px_8px_#ffffff] space-y-3">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Verifikasi Manual via Kode Tiket
                  </label>
                  <span className="text-[10px] font-mono text-slate-500">Format: CNR-2026-XXXXX</span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Contoh: CNR-2026-AB12C"
                    value={manualTicketCode}
                    onChange={(e) => setManualTicketCode(e.target.value.toUpperCase())}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && manualTicketCode) {
                        processScanCode(manualTicketCode);
                        setManualTicketCode('');
                      }
                    }}
                    className="flex-1 px-4 py-2.5 rounded-xl bg-[#e6eef8] shadow-[inset_2px_2px_4px_#c3d1e5,inset_-2px_-2px_4px_#ffffff] border-none font-mono text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                  <button
                    onClick={() => {
                      if (manualTicketCode) {
                        processScanCode(manualTicketCode);
                        setManualTicketCode('');
                      }
                    }}
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 text-white font-bold text-xs shadow-[3px_3px_6px_#b8c9df,-3px_-3px_6px_#ffffff] active:shadow-[inset_2px_2px_3px_rgba(0,0,0,0.3)] transition cursor-pointer"
                  >
                    Verifikasi
                  </button>
                </div>
              </div>

              {/* Scanner Visual Feedback Result */}
              {scanFeedback && (
                <div
                  className={`p-6 rounded-3xl border text-center space-y-2 transition-all duration-300 ${
                    scanFeedback.type === 'green'
                      ? 'bg-emerald-50/90 border-emerald-300 text-emerald-900 shadow-[6px_6px_16px_rgba(16,185,129,0.2)]'
                      : scanFeedback.type === 'yellow'
                      ? 'bg-amber-50/90 border-amber-300 text-amber-900 shadow-[6px_6px_16px_rgba(245,158,11,0.2)]'
                      : 'bg-rose-50/90 border-rose-300 text-rose-900 shadow-[6px_6px_16px_rgba(244,63,94,0.2)]'
                  }`}
                >
                  <div className="w-14 h-14 mx-auto rounded-full flex items-center justify-center bg-white shadow-md">
                    {scanFeedback.type === 'green' && <CheckCircle2 className="w-8 h-8 text-emerald-600" />}
                    {scanFeedback.type === 'yellow' && <AlertTriangle className="w-8 h-8 text-amber-600" />}
                    {scanFeedback.type === 'red' && <XCircle className="w-8 h-8 text-rose-600" />}
                  </div>

                  <h4 className="text-lg font-extrabold tracking-tight">{scanFeedback.title}</h4>
                  <p className="text-sm font-bold font-mono">{scanFeedback.subtitle}</p>
                  <p className="text-xs opacity-90 max-w-md mx-auto">{scanFeedback.details}</p>
                </div>
              )}

              {/* Recent Check-ins List */}
              <div className="space-y-3 pt-2">
                <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-sky-600" />
                  Daftar Peserta Baru Check-In
                </h4>

                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {participants.filter(p => p.check_in || p.food_taken).length === 0 ? (
                    <div className="p-4 rounded-2xl bg-[#e6eef8] shadow-[inset_2px_2px_4px_#c3d1e5,inset_-2px_-2px_4px_#ffffff] text-center text-xs text-slate-500">
                      Belum ada peserta yang check-in. Mulai scan barcode tiket di atas.
                    </div>
                  ) : (
                    participants
                      .filter(p => p.check_in || p.food_taken)
                      .slice(0, 8)
                      .map(p => (
                        <div
                          key={p.id}
                          className="p-3 rounded-2xl bg-[#e6eef8] shadow-[4px_4px_8px_#c3d1e5,-4px_-4px_8px_#ffffff] flex items-center justify-between text-xs"
                        >
                          <div>
                            <span className="font-bold text-slate-800">{p.name}</span>
                            <span className="text-[11px] text-slate-500 block">{p.institution} • {p.ticket_code}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {p.check_in && (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                                Gate In
                              </span>
                            )}
                            {p.food_taken && (
                              <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-700 text-[10px] font-bold">
                                Food Kit
                              </span>
                            )}
                          </div>
                        </div>
                      ))
                  )}
                </div>
              </div>

            </div>

          </div>
        )}

      </main>

      {/* Proof of Payment Modal Viewer */}
      {selectedProof && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#e6eef8] rounded-3xl max-w-lg w-full p-6 shadow-[8px_8px_24px_rgba(0,0,0,0.2)] space-y-4">
            
            <div className="flex items-center justify-between pb-2 border-b border-white/60">
              <div>
                <h4 className="text-base font-bold text-slate-800">Bukti Pembayaran</h4>
                <p className="text-xs text-slate-600">{selectedProof.name} ({selectedProof.ticket_code})</p>
              </div>
              <button
                onClick={() => setSelectedProof(null)}
                className="p-1.5 rounded-xl bg-[#e6eef8] text-slate-500 shadow-[3px_3px_6px_#c3d1e5,-3px_-3px_6px_#ffffff]"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-2xl overflow-hidden bg-white p-2 shadow-[inset_2px_2px_4px_#c3d1e5,inset_-2px_-2px_4px_#ffffff] max-h-96 flex items-center justify-center">
              <img
                src={selectedProof.payment_proof_url}
                alt="Bukti Transfer"
                className="max-h-92 object-contain rounded-xl"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                onClick={() => updateStatus(selectedProof.id, 'DITOLAK')}
                className="px-4 py-2 rounded-xl bg-[#e6eef8] text-rose-600 font-bold text-xs shadow-[3px_3px_6px_#c3d1e5,-3px_-3px_6px_#ffffff] active:shadow-[inset_2px_2px_4px_#c3d1e5,inset_-2px_-2px_4px_#ffffff]"
              >
                Tolak
              </button>
              <button
                onClick={() => updateStatus(selectedProof.id, 'SUKSES')}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-bold text-xs shadow-[3px_3px_6px_#b8c9df,-3px_-3px_6px_#ffffff] active:shadow-[inset_2px_2px_3px_rgba(0,0,0,0.3)]"
              >
                Setujui (SUKSES)
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Clean Neumorphic Footer */}
      <footer className="mt-16 bg-[#e6eef8] border-t border-white/80 py-6 text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center sm:text-left flex flex-col sm:flex-row items-center justify-between gap-4">
          <div>
            &copy; 2026 <strong className="text-slate-700">Cinepreneur 2026</strong>. Visual Creativity for Sustainable Business Development.
          </div>
          <div className="text-[11px] text-slate-500 font-medium">
            {EVENT_CONFIG.dateLabel} • {EVENT_CONFIG.venue}
          </div>
        </div>
      </footer>

    </div>
  );
}
