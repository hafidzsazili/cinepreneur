/**
 * Cinepreneur 2026 Talkshow - Admin Dashboard Logic
 * Strict Route Guard, Real-time Participant Table, Proof Modal, Verification & Rejection
 */

import { AuthService, DataService } from '../../js/firebase-config.js';

// 1. STRICT ROUTE GUARD: Check Admin Access Immediately
const currentAdmin = AuthService.getCurrentAdmin ? AuthService.getCurrentAdmin() : null;
const allowedAdmins = ["admin@cinepreneur.com", "admin@cinereneur.com", "hafidzsazili07@gmail.com"];
if (!currentAdmin || !allowedAdmins.includes((currentAdmin.email || '').toLowerCase())) {
  // Check localStorage session fallback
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
const participantTableBody = document.getElementById('participantTableBody');
const searchInput = document.getElementById('searchInput');
const tabButtons = document.querySelectorAll('.tab-btn');
const logoutBtn = document.getElementById('logoutBtn');

// KPI Counter Elements
const statTotal = document.getElementById('statTotal');
const statPending = document.getElementById('statPending');
const statSukses = document.getElementById('statSukses');
const statDitolak = document.getElementById('statDitolak');
const statCheckIn = document.getElementById('statCheckIn');
const statFood = document.getElementById('statFood');

const tabCountAll = document.getElementById('tabCountAll');
const tabCountPending = document.getElementById('tabCountPending');
const tabCountSukses = document.getElementById('tabCountSukses');
const tabCountDitolak = document.getElementById('tabCountDitolak');

// Modal Elements
const proofModal = document.getElementById('proofModal');
const closeModalBtn = document.getElementById('closeModalBtn');
const modalProofImg = document.getElementById('modalProofImg');
const modalParticipantName = document.getElementById('modalParticipantName');
const modalParticipantDetails = document.getElementById('modalParticipantDetails');
const modalDirectLink = document.getElementById('modalDirectLink');
const modalActionButtons = document.getElementById('modalActionButtons');

// State
let participants = [];
let activeFilter = 'PENDING';
let searchQuery = '';

// Load Data with Real-time multi-device synchronization
function initRealtimeDashboard() {
  DataService.subscribeToParticipants((updatedList) => {
    participants = updatedList;
    updateKPIs();
    renderTable();
  });
}

function loadParticipants() {
  initRealtimeDashboard();
}

// Update KPI Metrics and Tab Counts
function updateKPIs() {
  const total = participants.length;
  const pending = participants.filter(p => (p.status || '').toUpperCase() === 'PENDING').length;
  const sukses = participants.filter(p => (p.status || '').toUpperCase() === 'SUKSES').length;
  const ditolak = participants.filter(p => (p.status || '').toUpperCase() === 'DITOLAK').length;
  const checkIn = participants.filter(p => p.check_in === true).length;
  const food = participants.filter(p => p.food_taken === true).length;

  if (statTotal) statTotal.textContent = total;
  if (statPending) statPending.textContent = pending;
  if (statSukses) statSukses.textContent = sukses;
  if (statDitolak) statDitolak.textContent = ditolak;
  if (statCheckIn) statCheckIn.textContent = checkIn;
  if (statFood) statFood.textContent = food;

  if (tabCountAll) tabCountAll.textContent = total;
  if (tabCountPending) tabCountPending.textContent = pending;
  if (tabCountSukses) tabCountSukses.textContent = sukses;
  if (tabCountDitolak) tabCountDitolak.textContent = ditolak;
}

// Render Table Rows in pure Neumorphic palette
function renderTable() {
  if (!participantTableBody) return;

  let filtered = participants;

  if (activeFilter !== 'ALL') {
    filtered = filtered.filter(p => (p.status || 'PENDING').toUpperCase() === activeFilter);
  }

  if (searchQuery.trim() !== '') {
    const q = searchQuery.toLowerCase();
    filtered = filtered.filter(p => 
      (p.name || '').toLowerCase().includes(q) ||
      (p.email || '').toLowerCase().includes(q) ||
      (p.institution || '').toLowerCase().includes(q) ||
      (p.ticket_code || '').toLowerCase().includes(q) ||
      (p.phone || '').includes(q)
    );
  }

  if (filtered.length === 0) {
    participantTableBody.innerHTML = `
      <tr>
        <td colspan="7" class="py-12 text-center text-slate-500 font-medium">
          Tidak ada data peserta pada filter "${activeFilter}"
        </td>
      </tr>
    `;
    return;
  }

  participantTableBody.innerHTML = filtered.map(p => {
    const status = (p.status || 'PENDING').toUpperCase();
    
    let statusBadge = '';
    if (status === 'SUKSES') {
      statusBadge = '<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">✓ SUKSES</span>';
    } else if (status === 'DITOLAK') {
      statusBadge = '<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">✕ DITOLAK</span>';
    } else {
      statusBadge = '<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">⏳ PENDING</span>';
    }

    return `
      <tr class="hover:bg-white/40 transition">
        <!-- Participant & Institution -->
        <td class="py-3.5 px-4">
          <div class="font-bold text-slate-800 text-sm">${escapeHtml(p.name)}</div>
          <div class="text-[11px] text-slate-500 font-medium">${escapeHtml(p.institution || '-')}</div>
        </td>

        <!-- Contact Info -->
        <td class="py-3.5 px-4 font-mono text-[11px]">
          <div class="text-slate-800 select-all font-semibold">${escapeHtml(p.email)}</div>
          <div class="text-slate-500">${escapeHtml(p.phone || '-')}</div>
        </td>

        <!-- Ticket Code -->
        <td class="py-3.5 px-4 font-mono">
          <span class="px-2 py-1 rounded-xl neu-pressed-sm text-sky-600 font-bold tracking-wider select-all">
            ${p.ticket_code || '-'}
          </span>
        </td>

        <!-- View Proof Button -->
        <td class="py-3.5 px-4 text-center">
          ${p.payment_proof_url ? `
            <button 
              type="button"
              onclick="window.openProofModal('${p.id}')"
              class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl neu-btn text-sky-600 font-bold text-[11px]"
            >
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/></svg>
              <span>Lihat Bukti</span>
            </button>
          ` : '<span class="text-slate-400 italic text-[11px]">Tidak ada</span>'}
        </td>

        <!-- Status -->
        <td class="py-3.5 px-4 text-center">
          ${statusBadge}
        </td>

        <!-- Check-in & Food Claims -->
        <td class="py-3.5 px-4 text-[11px] text-center">
          <span class="inline-block px-2 py-0.5 rounded-lg ${p.check_in ? 'bg-emerald-100 text-emerald-800 font-bold' : 'bg-slate-200 text-slate-600'} mr-1">
            Gate: ${p.check_in ? '✓' : '—'}
          </span>
          <span class="inline-block px-2 py-0.5 rounded-lg ${p.food_taken ? 'bg-sky-100 text-sky-800 font-bold' : 'bg-slate-200 text-slate-600'}">
            Food: ${p.food_taken ? '✓' : '—'}
          </span>
        </td>

        <!-- Actions -->
        <td class="py-3.5 px-4 text-right">
          <div class="inline-flex items-center gap-1.5">
            ${status !== 'SUKSES' ? `
              <button 
                type="button"
                onclick="window.handleVerify('${p.id}', '${escapeHtml(p.name)}')"
                class="px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-bold text-[11px] shadow-[3px_3px_6px_#b8c9df,-3px_-3px_6px_#ffffff] active:shadow-[inset_2px_2px_3px_rgba(0,0,0,0.3)] transition"
                title="Verifikasi Tiket"
              >
                VERIFIKASI
              </button>
            ` : ''}

            ${status !== 'DITOLAK' ? `
              <button 
                type="button"
                onclick="window.handleReject('${p.id}', '${escapeHtml(p.name)}')"
                class="px-2.5 py-1.5 rounded-xl neu-btn text-rose-600 font-bold text-[11px]"
                title="Tolak Pendaftaran"
              >
                TOLAK
              </button>
            ` : ''}

            <button 
              type="button"
              onclick="window.handleDelete('${p.id}', '${escapeHtml(p.name)}')"
              class="p-1.5 rounded-xl neu-btn text-slate-400 hover:text-rose-600"
              title="Hapus Data"
            >
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/[&<>'"]/g, 
    tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
  );
}

// Global action handlers accessible from HTML onclick strings
window.handleVerify = async (id, name) => {
  const result = await Swal.fire({
    title: 'Verifikasi Pendaftaran?',
    html: `Ubah status <strong class="text-slate-900">${name}</strong> menjadi <span class="text-emerald-600 font-bold">SUKSES</span>? QR E-Pass akan aktif seketika.`,
    icon: 'question',
    showCancelButton: true,
    confirmButtonColor: '#0284c7',
    cancelButtonColor: '#94a3b8',
    confirmButtonText: 'Ya, Verifikasi Sekarang',
    cancelButtonText: 'Batal',
    background: '#e6eef8',
    color: '#1e293b'
  });

  if (result.isConfirmed) {
    try {
      await DataService.updateParticipantStatus(id, 'SUKSES');
      Swal.fire({
        icon: 'success',
        title: 'Tiket Diverifikasi!',
        text: `Peserta ${name} berhasil disetujui.`,
        timer: 1500,
        showConfirmButton: false,
        background: '#e6eef8',
        color: '#1e293b'
      });
      loadParticipants();
      closeModal();
    } catch (e) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Memperbarui',
        text: e.message,
        background: '#e6eef8',
        color: '#1e293b'
      });
    }
  }
};

window.handleReject = async (id, name) => {
  const result = await Swal.fire({
    title: 'Tolak Pendaftaran?',
    html: `Tolak pendaftaran peserta <strong class="text-rose-600">${name}</strong>?`,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonColor: '#e11d48',
    cancelButtonColor: '#94a3b8',
    confirmButtonText: 'Ya, Tolak',
    cancelButtonText: 'Batal',
    background: '#e6eef8',
    color: '#1e293b'
  });

  if (result.isConfirmed) {
    try {
      await DataService.updateParticipantStatus(id, 'DITOLAK');
      Swal.fire({
        icon: 'info',
        title: 'Status Diperbarui',
        text: `Pendaftaran ${name} telah ditandai DITOLAK.`,
        timer: 1500,
        showConfirmButton: false,
        background: '#e6eef8',
        color: '#1e293b'
      });
      loadParticipants();
      closeModal();
    } catch (e) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Memperbarui',
        text: e.message,
        background: '#e6eef8',
        color: '#1e293b'
      });
    }
  }
};

window.handleDelete = async (id, name) => {
  const result = await Swal.fire({
    title: 'Hapus Peserta?',
    html: `Hapus data permanen untuk <strong class="text-rose-600">${name}</strong>? Tindakan ini tidak dapat dibatalkan.`,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonColor: '#e11d48',
    cancelButtonColor: '#94a3b8',
    confirmButtonText: 'Ya, Hapus',
    cancelButtonText: 'Batal',
    background: '#e6eef8',
    color: '#1e293b'
  });

  if (result.isConfirmed) {
    try {
      await DataService.deleteParticipant(id);
      loadParticipants();
    } catch (e) {
      console.error(e);
    }
  }
};

window.openProofModal = (id) => {
  const p = participants.find(item => item.id === id);
  if (!p) return;

  modalParticipantName.textContent = p.name;
  modalParticipantDetails.textContent = `${p.institution || ''} • Kode Tiket: ${p.ticket_code}`;
  modalProofImg.src = p.payment_proof_url;
  modalDirectLink.href = p.payment_proof_url;

  modalActionButtons.innerHTML = `
    <button 
      onclick="window.handleVerify('${p.id}', '${escapeHtml(p.name)}')" 
      class="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-bold text-xs shadow-md transition"
    >
      Verifikasi Sukses
    </button>
    <button 
      onclick="window.handleReject('${p.id}', '${escapeHtml(p.name)}')" 
      class="px-3 py-2 rounded-xl neu-btn text-rose-600 font-bold text-xs"
    >
      Tolak
    </button>
  `;

  proofModal.classList.remove('hidden');
};

function closeModal() {
  if (proofModal) {
    proofModal.classList.add('hidden');
    modalProofImg.src = '';
  }
}

if (closeModalBtn) {
  closeModalBtn.addEventListener('click', closeModal);
}

if (proofModal) {
  proofModal.addEventListener('click', (e) => {
    if (e.target === proofModal) {
      closeModal();
    }
  });
}

// Search Filter Input
if (searchInput) {
  searchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value;
    renderTable();
  });
}

// Tab Filter Buttons
tabButtons.forEach(btn => {
  btn.addEventListener('click', () => {
    tabButtons.forEach(b => {
      b.classList.remove('neu-btn', 'text-amber-700', 'text-sky-600');
      b.classList.add('text-slate-600');
    });
    btn.classList.add('neu-btn', 'text-sky-600');
    btn.classList.remove('text-slate-600');
    activeFilter = btn.getAttribute('data-filter') || 'ALL';
    renderTable();
  });
});

// Logout Action
if (logoutBtn) {
  logoutBtn.addEventListener('click', () => {
    localStorage.removeItem('cinepreneur_admin_session');
    localStorage.removeItem('cinereneur_admin_session');
    localStorage.removeItem('cinereneur_admin_auth');
    if (AuthService.logout) AuthService.logout();
    window.location.href = 'login.html';
  });
}

// Initialize on page load
loadParticipants();
