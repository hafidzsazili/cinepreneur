/**
 * Cinepreneur 2026 Talkshow - QR Scanner Logic
 * Route Guard, HTML5 Camera Integration, Audio Synthesis, Gate Check-In & Food Redemption
 */

import { AuthService, DataService } from '../../js/firebase-config.js';

// 1. Strict Route Guard
const currentAdmin = AuthService.getCurrentAdmin ? AuthService.getCurrentAdmin() : null;
const allowedAdmins = ["admin@cinepreneur.com", "admin@cinereneur.com", "hafidzsazili07@gmail.com"];
if (!currentAdmin || !allowedAdmins.includes((currentAdmin.email || '').toLowerCase())) {
  try {
    const raw = localStorage.getItem('cinepreneur_admin_session') || localStorage.getItem('cinereneur_admin_session') || localStorage.getItem('cinereneur_admin_auth');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (!allowedAdmins.includes((parsed.email || '').toLowerCase())) {
        window.location.href = 'login.html';
      }
    } else {
      window.location.href = 'login.html';
    }
  } catch (_) {
    window.location.href = 'login.html';
  }
}

// DOM Elements
const modeEntryBtn = document.getElementById('modeEntryBtn');
const modeFoodBtn = document.getElementById('modeFoodBtn');
const modeStatusBanner = document.getElementById('modeStatusBanner');
const scanResultCard = document.getElementById('scanResultCard');
const manualCodeForm = document.getElementById('manualCodeForm');
const manualCodeInput = document.getElementById('manualCodeInput');
const cameraToggleBtn = document.getElementById('cameraToggleBtn');

// Scanner State
let currentMode = 'ENTRY'; // 'ENTRY' or 'FOOD'
let html5QrCode = null;
let currentFacingMode = 'environment';
let isScanningActive = false;
let isProcessingCooldown = false;

// Audio Chime Synthesizer using Web Audio API
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

function playSound(type = 'success') {
  try {
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);

    if (type === 'success') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1320, audioCtx.currentTime + 0.15);
      gain.gain.setValueAtTime(0.3, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.3);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.3);
    } else if (type === 'warning') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(587, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.25, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.25);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.25);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, audioCtx.currentTime);
      osc.frequency.linearRampToValueAtTime(110, audioCtx.currentTime + 0.3);
      gain.gain.setValueAtTime(0.35, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.35);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.35);
    }
  } catch (e) {
    console.warn("Audio playback notice:", e);
  }
}

// Mode Toggling
if (modeEntryBtn) modeEntryBtn.addEventListener('click', () => switchMode('ENTRY'));
if (modeFoodBtn) modeFoodBtn.addEventListener('click', () => switchMode('FOOD'));

function switchMode(mode) {
  currentMode = mode;
  if (scanResultCard) scanResultCard.classList.add('hidden');

  if (mode === 'ENTRY') {
    modeEntryBtn.className = 'py-3 px-3 rounded-xl font-bold text-xs tracking-wide transition flex items-center justify-center gap-2 bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-sm cursor-pointer';
    modeFoodBtn.className = 'py-3 px-3 rounded-xl font-bold text-xs tracking-wide transition flex items-center justify-center gap-2 text-slate-600 hover:text-slate-900 cursor-pointer';

    modeStatusBanner.className = 'p-2.5 rounded-2xl text-center text-xs font-bold neu-pressed-sm text-emerald-800 bg-emerald-50 border border-emerald-200';
    modeStatusBanner.innerHTML = 'Mode: <strong>1. Check-In Pintu Masuk (Gate Access)</strong>';
  } else {
    modeFoodBtn.className = 'py-3 px-3 rounded-xl font-bold text-xs tracking-wide transition flex items-center justify-center gap-2 bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-sm cursor-pointer';
    modeEntryBtn.className = 'py-3 px-3 rounded-xl font-bold text-xs tracking-wide transition flex items-center justify-center gap-2 text-slate-600 hover:text-slate-900 cursor-pointer';

    modeStatusBanner.className = 'p-2.5 rounded-2xl text-center text-xs font-bold neu-pressed-sm text-sky-800 bg-sky-50 border border-sky-200';
    modeStatusBanner.innerHTML = 'Mode: <strong>2. Penukaran Makanan & Snack (Food Claim)</strong>';
  }
}

// Process Scanned Ticket Code
async function processTicketCode(rawCode) {
  if (isProcessingCooldown) return;
  isProcessingCooldown = true;

  const ticketCode = (rawCode || '').trim();
  if (!ticketCode) {
    isProcessingCooldown = false;
    return;
  }

  const participant = await DataService.getParticipantByTicketCode(ticketCode);

  if (!participant) {
    playSound('error');
    renderFeedback({
      type: 'red',
      title: 'TIKET TIDAK DITEMUKAN',
      subtitle: `Kode barcode: ${ticketCode} tidak terdaftar di sistem.`,
      details: 'Harap periksa kembali atau hubungi meja panitia.'
    });
    cooldownReset();
    return;
  }

  const status = (participant.status || '').toUpperCase();

  // Mode 1: ENTRY
  if (currentMode === 'ENTRY') {
    if (status !== 'SUKSES') {
      playSound('error');
      renderFeedback({
        type: 'red',
        title: 'STATUS TIKET BELUM SUKSES',
        subtitle: `${participant.name} (${participant.ticket_code})`,
        details: `Status pendaftaran masih "${status}". Bukti transfer belum diverifikasi oleh panitia.`
      });
    } else if (participant.check_in === true) {
      playSound('warning');
      renderFeedback({
        type: 'yellow',
        title: 'PESERTA SUDAH CHECK-IN!',
        subtitle: `${participant.name} (${participant.ticket_code})`,
        details: 'Tiket ini sudah pernah di-scan masuk pintu venue sebelumnya.'
      });
    } else {
      await DataService.updateCheckIn(participant.id, true);
      playSound('success');
      renderFeedback({
        type: 'green',
        title: 'CHECK-IN BERHASIL (VALID)',
        subtitle: `${participant.name}`,
        details: `${participant.institution || ''} • Silakan masuk ke Aula Global Institute.`
      });
    }
  } 
  // Mode 2: FOOD
  else if (currentMode === 'FOOD') {
    if (participant.check_in !== true) {
      playSound('error');
      renderFeedback({
        type: 'red',
        title: 'BELUM CHECK-IN PINTU MASUK',
        subtitle: `${participant.name} (${participant.ticket_code})`,
        details: 'Peserta wajib melakukan scan Gate Entry di pintu utama terlebih dahulu.'
      });
    } else if (participant.food_taken === true) {
      playSound('warning');
      renderFeedback({
        type: 'yellow',
        title: 'KONSUMSI SUDAH PERNAH DIAMBIL!',
        subtitle: `${participant.name} (${participant.ticket_code})`,
        details: 'Kupon makan/snack untuk tiket ini sudah pernah ditukarkan sebelumnya.'
      });
    } else {
      await DataService.updateFoodTaken(participant.id, true);
      playSound('success');
      renderFeedback({
        type: 'green',
        title: 'KUPON KONSUMSI VALID!',
        subtitle: `${participant.name}`,
        details: '1x Paket Snack & Seminar Kit berhasil ditukarkan.'
      });
    }
  }

  cooldownReset();
}

function cooldownReset() {
  setTimeout(() => {
    isProcessingCooldown = false;
  }, 2500);
}

// Render Colored Soft UI Feedback
function renderFeedback({ type, title, subtitle, details }) {
  if (!scanResultCard) return;
  scanResultCard.classList.remove('hidden');

  if (type === 'green') {
    scanResultCard.className = 'p-5 rounded-2xl bg-emerald-50 text-emerald-900 border border-emerald-200 neu-flat text-center space-y-1.5';
    scanResultCard.innerHTML = `
      <div class="w-12 h-12 mx-auto rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center font-extrabold text-xl mb-1 shadow-sm">
        ✓
      </div>
      <h3 class="text-base font-extrabold tracking-wide">${title}</h3>
      <p class="text-xs font-bold text-emerald-700 font-mono">${subtitle}</p>
      <p class="text-xs text-slate-600 mt-1">${details}</p>
    `;
  } else if (type === 'yellow') {
    scanResultCard.className = 'p-5 rounded-2xl bg-amber-50 text-amber-900 border border-amber-200 neu-flat text-center space-y-1.5';
    scanResultCard.innerHTML = `
      <div class="w-12 h-12 mx-auto rounded-full bg-amber-100 text-amber-700 flex items-center justify-center font-extrabold text-xl mb-1 shadow-sm">
        !
      </div>
      <h3 class="text-base font-extrabold tracking-wide">${title}</h3>
      <p class="text-xs font-bold text-amber-700 font-mono">${subtitle}</p>
      <p class="text-xs text-slate-600 mt-1">${details}</p>
    `;
  } else {
    scanResultCard.className = 'p-5 rounded-2xl bg-rose-50 text-rose-900 border border-rose-200 neu-flat text-center space-y-1.5';
    scanResultCard.innerHTML = `
      <div class="w-12 h-12 mx-auto rounded-full bg-rose-100 text-rose-700 flex items-center justify-center font-extrabold text-xl mb-1 shadow-sm">
        ✕
      </div>
      <h3 class="text-base font-extrabold tracking-wide">${title}</h3>
      <p class="text-xs font-bold text-rose-700 font-mono">${subtitle}</p>
      <p class="text-xs text-slate-600 mt-1">${details}</p>
    `;
  }
}

// Initialize Html5Qrcode Scanner
function startCamera() {
  if (typeof Html5Qrcode === 'undefined') {
    console.warn("Html5Qrcode library not loaded yet.");
    return;
  }

  html5QrCode = new Html5Qrcode("reader");

  const config = {
    fps: 15,
    qrbox: { width: 250, height: 250 },
    aspectRatio: 1.0
  };

  html5QrCode.start(
    { facingMode: currentFacingMode },
    config,
    (decodedText) => {
      processTicketCode(decodedText);
    },
    (_errorMessage) => {
      // scanning frames...
    }
  ).then(() => {
    isScanningActive = true;
  }).catch((err) => {
    console.warn("Camera start warning:", err);
  });
}

// Toggle Camera Front / Back
if (cameraToggleBtn) {
  cameraToggleBtn.addEventListener('click', async () => {
    if (html5QrCode && isScanningActive) {
      await html5QrCode.stop();
      isScanningActive = false;
      currentFacingMode = currentFacingMode === 'environment' ? 'user' : 'environment';
      startCamera();
    }
  });
}

// Manual Form Submit Fallback
if (manualCodeForm) {
  manualCodeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = manualCodeInput.value.trim().toUpperCase();
    if (code) {
      processTicketCode(code);
      manualCodeInput.value = '';
    }
  });
}

// Start Camera on load
window.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => {
    startCamera();
  }, 400);
});
