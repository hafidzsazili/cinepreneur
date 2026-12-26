/**
 * Cinepreneur 2026 Talkshow - User Public Page Logic
 * Handles HTML5 Canvas Image Compression, Firebase Upload, Registration, and Real-time Status Checker
 */

import { DataService } from './firebase-config.js';

// DOM Elements
const registrationForm = document.getElementById('registrationForm');
const paymentProofInput = document.getElementById('paymentProofInput');
const dropZone = document.getElementById('dropZone');
const previewContainer = document.getElementById('previewContainer');
const previewImage = document.getElementById('previewImage');
const compressionBadge = document.getElementById('compressionBadge');
const removeImageBtn = document.getElementById('removeImageBtn');
const submitBtn = document.getElementById('submitBtn');

const checkStatusForm = document.getElementById('checkStatusForm');
const statusEmailInput = document.getElementById('statusEmailInput');
const statusResultContainer = document.getElementById('statusResultContainer');

// State
let compressedBlob = null;
let originalFileSize = 0;
let compressedFileSize = 0;

/**
 * Compress image using HTML5 Canvas
 * Max width 800px, JPEG quality 0.82
 */
function compressImage(file, maxWidth = 800, quality = 0.82) {
  return new Promise((resolve, reject) => {
    if (!file.type.match(/image.*/)) {
      reject(new Error("File yang dipilih bukan merupakan format gambar yang valid."));
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            if (blob) {
              resolve(blob);
            } else {
              reject(new Error("Gagal mengompresi gambar canvas."));
            }
          },
          'image/jpeg',
          quality
        );
      };
      img.onerror = () => reject(new Error("Gagal membaca berkas gambar."));
      img.src = e.target.result;
    };
    reader.onerror = () => reject(new Error("Gagal memproses berkas."));
    reader.readAsDataURL(file);
  });
}

function formatBytes(bytes, decimals = 1) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

// Handle File Selection & Auto-Compression
async function handleFile(file) {
  if (!file) return;

  originalFileSize = file.size;

  const Toast = Swal.mixin({
    toast: true,
    position: 'top-end',
    showConfirmButton: false,
    timer: 1500,
    background: '#e6eef8',
    color: '#1e293b'
  });

  Toast.fire({
    icon: 'info',
    title: 'Mengompresi bukti bayar...'
  });

  try {
    compressedBlob = await compressImage(file, 800, 0.82);
    compressedFileSize = compressedBlob.size;

    const previewUrl = URL.createObjectURL(compressedBlob);
    previewImage.src = previewUrl;

    dropZone.classList.add('hidden');
    previewContainer.classList.remove('hidden');

    const ratio = Math.max(0, Math.round(((originalFileSize - compressedFileSize) / originalFileSize) * 100));

    compressionBadge.innerHTML = `
      <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
        <svg class="w-3.5 h-3.5 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
        Kompresi Canvas: ${formatBytes(originalFileSize)} &rarr; ${formatBytes(compressedFileSize)} (Hemat ${ratio}%)
      </span>
    `;
  } catch (error) {
    Swal.fire({
      icon: 'error',
      title: 'Gagal Memproses Gambar',
      text: error.message || 'Pastikan file yang diunggah berupa gambar JPG, PNG, atau WEBP.',
      background: '#e6eef8',
      color: '#1e293b',
      confirmButtonColor: '#0284c7'
    });
    resetFileInput();
  }
}

function resetFileInput() {
  compressedBlob = null;
  paymentProofInput.value = '';
  previewContainer.classList.add('hidden');
  dropZone.classList.remove('hidden');
  previewImage.src = '';
  compressionBadge.innerHTML = '';
}

if (paymentProofInput) {
  paymentProofInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      handleFile(e.target.files[0]);
    }
  });
}

if (dropZone) {
  ['dragenter', 'dragover'].forEach(eventName => {
    dropZone.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropZone.classList.add('bg-[#e0e9f5]');
    });
  });

  ['dragleave', 'drop'].forEach(eventName => {
    dropZone.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropZone.classList.remove('bg-[#e0e9f5]');
    });
  });

  dropZone.addEventListener('drop', (e) => {
    const dt = e.dataTransfer;
    const files = dt.files;
    if (files && files[0]) {
      handleFile(files[0]);
    }
  });
}

if (removeImageBtn) {
  removeImageBtn.addEventListener('click', resetFileInput);
}

function generateTicketCode() {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let randomStr = '';
  for (let i = 0; i < 5; i++) {
    randomStr += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `CNR-2026-${randomStr}`;
}

// Handle Participant Registration Form Submit
if (registrationForm) {
  registrationForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const name = document.getElementById('nameInput').value.trim();
    const email = document.getElementById('emailInput').value.trim().toLowerCase();
    const phone = document.getElementById('phoneInput').value.trim();
    const institution = document.getElementById('institutionInput').value.trim();

    if (!name || !email || !phone || !institution) {
      Swal.fire({
        icon: 'warning',
        title: 'Form Belum Lengkap',
        text: 'Harap isi semua data formulir pendaftaran dengan lengkap.',
        background: '#e6eef8',
        color: '#1e293b',
        confirmButtonColor: '#0284c7'
      });
      return;
    }

    if (!compressedBlob) {
      Swal.fire({
        icon: 'warning',
        title: 'Bukti Pembayaran Diperlukan',
        text: 'Silakan unggah bukti transfer pembayaran tiket terlebih dahulu.',
        background: '#e6eef8',
        color: '#1e293b',
        confirmButtonColor: '#0284c7'
      });
      return;
    }

    Swal.fire({
      title: 'Memproses Pendaftaran...',
      html: `
        <div class="space-y-3 py-2 text-slate-700 text-sm text-left">
          <div class="flex items-center gap-2 text-sky-600 font-semibold">
            <span class="inline-block w-4 h-4 border-2 border-sky-600 border-t-transparent rounded-full animate-spin"></span>
            Menyimpan data pendaftaran ke Firebase Firestore...
          </div>
          <div class="text-xs text-slate-500">Mengamankan kode tiket Cinepreneur 2026 secara real-time...</div>
        </div>
      `,
      allowOutsideClick: false,
      showConfirmButton: false,
      background: '#e6eef8',
      color: '#1e293b'
    });

    try {
      const fileName = `receipt_${Date.now()}_${name.replace(/[^a-zA-Z0-9]/g, '_')}.jpg`;
      const downloadUrl = await DataService.uploadPaymentProof(compressedBlob, fileName);
      const ticketCode = generateTicketCode();

      const participantPayload = {
        name,
        email,
        phone,
        institution,
        payment_proof_url: downloadUrl,
        status: "PENDING",
        check_in: false,
        food_taken: false,
        ticket_code: ticketCode
      };

      await DataService.addParticipant(participantPayload);

      Swal.fire({
        icon: 'success',
        title: 'Pendaftaran Berhasil!',
        html: `
          <div class="text-left space-y-4 py-2 text-slate-700">
            <p class="text-sm">Terima kasih <strong class="text-slate-900">${name}</strong>! Formulir pendaftaran dan bukti transfer berhasil diterima oleh panitia Cinepreneur 2026.</p>
            
            <div class="p-4 rounded-2xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff] text-center">
              <span class="text-xs text-sky-600 uppercase tracking-widest font-bold block mb-1">Kode Tiket Anda</span>
              <span class="text-2xl font-mono font-extrabold tracking-wider text-slate-900 select-all">${ticketCode}</span>
            </div>

            <div class="text-xs text-amber-800 bg-amber-50 border border-amber-200 p-3 rounded-xl flex items-start gap-2">
              <svg class="w-5 h-5 text-amber-600 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/></svg>
              <span>Status saat ini adalah <strong>PENDING</strong>. Admin akan memverifikasi dalam waktu 1x24 jam. Anda dapat memantau status di panel Cek Tiket menggunakan email: <strong>${email}</strong>.</span>
            </div>
          </div>
        `,
        background: '#e6eef8',
        color: '#1e293b',
        confirmButtonText: 'Cek Status Sekarang',
        showCancelButton: true,
        cancelButtonText: 'Selesai',
        confirmButtonColor: '#0284c7',
        cancelButtonColor: '#94a3b8'
      }).then((resultAction) => {
        registrationForm.reset();
        resetFileInput();
        if (resultAction.isConfirmed) {
          statusEmailInput.value = email;
          document.getElementById('status-section').scrollIntoView({ behavior: 'smooth' });
          checkStatus(email);
        }
      });

    } catch (err) {
      console.error("Submission error:", err);
      Swal.fire({
        icon: 'error',
        title: 'Pendaftaran Gagal Diproses',
        text: err.message || 'Terjadi gangguan jaringan saat menyimpan pendaftaran. Silakan coba kembali.',
        background: '#e6eef8',
        color: '#1e293b',
        confirmButtonColor: '#0284c7'
      });
    }
  });
}

// Function to check ticket status in real-time by email
let activeStatusUnsubscribe = null;

function checkStatus(email) {
  if (!email) return;

  if (activeStatusUnsubscribe) {
    try { activeStatusUnsubscribe(); } catch (_) {}
    activeStatusUnsubscribe = null;
  }

  statusResultContainer.innerHTML = `
    <div class="py-12 text-center text-slate-500">
      <div class="inline-block w-8 h-8 border-3 border-sky-600 border-t-transparent rounded-full animate-spin mb-3"></div>
      <p class="text-sm font-medium">Menghubungkan sinkronisasi real-time Cinepreneur 2026...</p>
    </div>
  `;
  statusResultContainer.classList.remove('hidden');

  activeStatusUnsubscribe = DataService.subscribeToParticipantByEmail(email, (participant) => {
    if (!participant) {
      statusResultContainer.innerHTML = `
        <div class="p-6 rounded-3xl neu-flat text-center animate-fade-in space-y-3">
          <div class="w-12 h-12 mx-auto rounded-full bg-rose-50 text-rose-600 flex items-center justify-center border border-rose-200">
            <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
          </div>
          <h4 class="text-base font-bold text-slate-800">Data Tidak Ditemukan</h4>
          <p class="text-xs text-slate-600">Email <span class="font-semibold text-rose-600">${email}</span> belum terdaftar dalam sistem Cinepreneur 2026 Talkshow.</p>
          <a href="#register-section" class="inline-flex items-center gap-2 px-4 py-2 rounded-2xl neu-btn text-sky-600 font-bold text-xs">
            Daftar Sekarang &rarr;
          </a>
        </div>
      `;
      return;
    }

    renderStatusCard(participant);
  });
}

// Render Status Card UI in Pure Neumorphic Style
function renderStatusCard(p) {
  const status = (p.status || 'PENDING').toUpperCase();

  let badgeColor = '';
  let badgeText = '';
  let statusDescription = '';

  if (status === 'SUKSES') {
    badgeColor = 'bg-emerald-50 text-emerald-700 border-emerald-200';
    badgeText = 'SUKSES / TERVERIFIKASI';
    statusDescription = 'Selamat! Pembayaran Anda telah diverifikasi oleh panitia. QR Code di bawah adalah E-Pass resmi Anda untuk akses masuk (Gate Entry) dan pengambilan konsumsi (Food Claim) di Aula Global Institute.';
  } else if (status === 'DITOLAK') {
    badgeColor = 'bg-rose-50 text-rose-700 border-rose-200';
    badgeText = 'DITOLAK';
    statusDescription = 'Mohon maaf, bukti pembayaran yang diunggah tidak valid atau mutasi tidak terkonfirmasi. Silakan hubungi panitia via WhatsApp untuk klarifikasi atau melakukan pendaftaran ulang.';
  } else {
    badgeColor = 'bg-amber-50 text-amber-700 border-amber-200';
    badgeText = 'PENDING VERIFIKASI';
    statusDescription = 'Data dan bukti pembayaran Anda sedang ditinjau oleh tim Finance panitia. E-Pass akan aktif secara otomatis setelah disetujui.';
  }

  const qrData = encodeURIComponent(p.ticket_code);
  const qrApiUrl = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${qrData}&color=0284c7&bgcolor=ffffff`;

  statusResultContainer.innerHTML = `
    <div class="p-6 md:p-8 rounded-3xl neu-flat space-y-6">
      
      <div class="flex flex-wrap items-center justify-between gap-4 border-b border-white/80 pb-4">
        <div>
          <span class="text-[10px] uppercase tracking-wider text-slate-500 font-bold block">Status Tiket Peserta</span>
          <h3 class="text-xl font-extrabold text-slate-800">${p.name}</h3>
        </div>
        <div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${badgeColor}">
          <span>${badgeText}</span>
        </div>
      </div>

      <div class="space-y-4">
        <p class="text-xs text-slate-600 leading-relaxed">${statusDescription}</p>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs neu-pressed p-4 rounded-2xl">
          <div>
            <span class="text-slate-500 block mb-0.5 font-medium">Kode Tiket:</span>
            <span class="font-mono font-bold text-sky-600 text-sm">${p.ticket_code}</span>
          </div>
          <div>
            <span class="text-slate-500 block mb-0.5 font-medium">Email:</span>
            <span class="font-medium text-slate-800 text-xs truncate block">${p.email}</span>
          </div>
          <div>
            <span class="text-slate-500 block mb-0.5 font-medium">Institusi:</span>
            <span class="font-medium text-slate-800 text-xs">${p.institution}</span>
          </div>
          <div>
            <span class="text-slate-500 block mb-0.5 font-medium">Gate Check-In:</span>
            <span class="font-bold text-xs ${p.check_in ? 'text-emerald-600' : 'text-slate-400'}">
              ${p.check_in ? '✓ Sudah Masuk' : 'Belum Check-In'}
            </span>
          </div>
          <div>
            <span class="text-slate-500 block mb-0.5 font-medium">Kupon Konsumsi:</span>
            <span class="font-bold text-xs ${p.food_taken ? 'text-emerald-600' : 'text-slate-400'}">
              ${p.food_taken ? '✓ Sudah Diambil' : 'Belum Ditukarkan'}
            </span>
          </div>
          <div>
            <span class="text-slate-500 block mb-0.5 font-medium">Tanggal Registrasi:</span>
            <span class="font-medium text-slate-800 text-xs">${new Date(p.createdAt || Date.now()).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
          </div>
        </div>

        <!-- QR Code E-Pass Area -->
        <div class="flex flex-col items-center justify-center p-5 rounded-2xl neu-flat-sm text-center">
          ${status === 'SUKSES' ? `
            <div class="p-3 bg-white rounded-2xl shadow-md mb-2">
              <img src="${qrApiUrl}" alt="QR E-Pass ${p.ticket_code}" class="w-36 h-36 rounded-xl mx-auto" />
            </div>
            <span class="font-mono text-xs font-extrabold text-sky-600 tracking-wider">${p.ticket_code}</span>
            <span class="text-[11px] text-slate-500 mt-1">Tunjukkan barcode ini kepada petugas scan di Aula Global Institute.</span>
            <button onclick="window.print()" class="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl neu-btn text-sky-600 text-xs font-bold">
              Cetak / Simpan Pass
            </button>
          ` : status === 'PENDING' ? `
            <div class="w-16 h-16 rounded-full bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mb-2">
              <svg class="w-8 h-8 animate-pulse" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
            </div>
            <span class="text-xs font-bold text-amber-700">Menunggu Verifikasi</span>
            <span class="text-[11px] text-slate-500 mt-1 max-w-[220px]">QR Code E-Pass akan aktif seketika setelah pembayaran disetujui.</span>
          ` : `
            <div class="w-16 h-16 rounded-full bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mb-2">
              <svg class="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
            </div>
            <span class="text-xs font-bold text-rose-700">Verifikasi Ditolak</span>
            <a href="https://wa.me/6281234567890?text=Halo%20Panitia%20Cinepreneur%2C%20saya%20ingin%20klarifikasi%20tiket%20${p.ticket_code}" target="_blank" class="mt-2 text-xs text-sky-600 font-semibold hover:underline">Hubungi Panitia WhatsApp &rarr;</a>
          `}
        </div>

      </div>
    </div>
  `;
}

if (checkStatusForm) {
  checkStatusForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = statusEmailInput.value.trim().toLowerCase();
    checkStatus(email);
  });
}
