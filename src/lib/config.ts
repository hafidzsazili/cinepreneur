/**
 * Shared Cinepreneur 2026 event & ticketing configuration constants.
 */

export const EVENT_CONFIG = {
  name: 'Cinepreneur 2026',
  subtitle: 'Talkshow & Film Showcase',
  tagline: 'Visual Creativity for Sustainable Business Development',
  theme: 'Building Creative Opportunities Through Cinematic and Digital Innovation',
  packageName: 'Talkshow + E-Pass Film Showcase & Sesi Behind The Frame',
  dateLabel: 'Kamis, 10 Desember 2026',
  timeLabel: '08.00 WIB - Selesai',
  venue: 'Aula Global Institute',
  venueSub: 'Kampus Terpadu',
  /** Event start timestamp in WIB (UTC+07:00) */
  eventStartIso: '2026-12-10T08:00:00+07:00',
  /** Official promo ticket price per person in IDR */
  ticketPrice: 10,
  /** Normal strikethrough ticket price per person in IDR */
  normalPrice: 100000,
  /** Max participants allowed in a single group registration order */
  maxTicketsPerOrder: 10,
  /** Payment window expiry duration for dynamic QRIS orders (minutes) */
  paymentExpiryMinutes: 15,
  /** Official merchant metadata from the attached QRIS */
  merchantName: 'Hafidz digital',
  merchantNmid: 'ID1025405517729',
  merchantCity: 'Kab. Tangerang',
} as const;

export function formatRupiah(amount: number): string {
  return 'Rp ' + Math.round(amount).toLocaleString('id-ID');
}

export function generateTicketCode(): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let part = '';
  for (let i = 0; i < 5; i++) {
    part += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `CNR-2026-${part}`;
}

export function generateOrderCode(): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let part = '';
  for (let i = 0; i < 6; i++) {
    part += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `ORD-2026-${part}`;
}
