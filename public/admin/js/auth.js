/**
 * Cinepreneur 2026 Talkshow - Admin Authentication Logic
 * Enforces email authorization for admin@cinepreneur.com
 */

import { AuthService } from '../../js/firebase-config.js';

const loginForm = document.getElementById('adminLoginForm');
const emailInput = document.getElementById('adminEmail');
const passwordInput = document.getElementById('adminPassword');
const quickFillBtn = document.getElementById('quickFillBtn');
const loginBtn = document.getElementById('loginBtn');

// Auto-redirect if already logged in as authorized admin
const currentAdmin = AuthService.getCurrentAdmin ? AuthService.getCurrentAdmin() : null;
if (currentAdmin && (currentAdmin.email === 'admin@cinepreneur.com' || currentAdmin.email === 'admin@cinereneur.com')) {
  window.location.href = 'dashboard.html';
}

if (quickFillBtn) {
  quickFillBtn.addEventListener('click', () => {
    emailInput.value = 'admin@cinepreneur.com';
    passwordInput.value = 'admin123456';
    Swal.fire({
      toast: true,
      position: 'top-end',
      icon: 'info',
      title: 'Kredensial admin diisi!',
      showConfirmButton: false,
      timer: 1500,
      background: '#e6eef8',
      color: '#1e293b'
    });
  });
}

if (loginForm) {
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const email = emailInput.value.trim().toLowerCase();
    const password = passwordInput.value;

    const allowed = ['admin@cinepreneur.com', 'admin@cinereneur.com', 'hafidzsazili07@gmail.com'];
    if (!allowed.includes(email)) {
      Swal.fire({
        icon: 'error',
        title: 'Akses Dilarang',
        text: 'Akses ditolak. Hanya email "admin@cinepreneur.com" yang diizinkan mengakses panel ini.',
        background: '#e6eef8',
        color: '#1e293b',
        confirmButtonColor: '#0284c7'
      });
      return;
    }

    loginBtn.disabled = true;
    loginBtn.innerHTML = `
      <span class="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
      <span>Memverifikasi Otoritas Admin...</span>
    `;

    try {
      await AuthService.login(email, password);

      Swal.fire({
        icon: 'success',
        title: 'Autentikasi Berhasil',
        text: 'Selamat datang, Administrator Cinepreneur 2026. Mengalihkan ke Dashboard...',
        timer: 1200,
        showConfirmButton: false,
        background: '#e6eef8',
        color: '#1e293b'
      });

      setTimeout(() => {
        window.location.href = 'dashboard.html';
      }, 1200);

    } catch (error) {
      console.error("Login failed:", error);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Masuk',
        text: error.message || 'Email atau kata sandi tidak sesuai.',
        background: '#e6eef8',
        color: '#1e293b',
        confirmButtonColor: '#0284c7'
      });
      loginBtn.disabled = false;
      loginBtn.innerHTML = `
        <svg class="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 16l-4-4m0 0l4-4m-4 4h14m-5 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h7a3 3 0 013 3v1"/></svg>
        <span>Masuk ke Dashboard Admin</span>
      `;
    }
  });
}
