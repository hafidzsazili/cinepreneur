import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Download,
  ShieldCheck,
  Utensils,
  Users,
  Copy,
  Check,
  AlertTriangle,
} from 'lucide-react';
import type { ParticipantDoc } from '../firebase';
import { EVENT_CONFIG } from '../lib/config';
import { updateParticipantCheckInLive, updateParticipantFoodLive } from '../firebase';

interface MultiTicketPassCardProps {
  tickets: ParticipantDoc[];
  isAdminLoggedIn?: boolean;
  highlightTitle?: string;
}

export const MultiTicketPassCard: React.FC<MultiTicketPassCardProps> = ({
  tickets,
  isAdminLoggedIn = false,
  highlightTitle,
}) => {
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const generateAll = async () => {
      const next: Record<string, string> = {};
      for (const t of tickets) {
        try {
          const url = await QRCode.toDataURL(t.ticket_code, {
            width: 320,
            margin: 2,
            errorCorrectionLevel: 'M',
            color: { dark: '#0f172a', light: '#ffffff' },
          });
          next[t.ticket_code] = url;
        } catch (err) {
          console.error('QR generation failed for', t.ticket_code, err);
        }
      }
      if (active) setQrMap(next);
    };
    generateAll();
    return () => {
      active = false;
    };
  }, [tickets]);

  const downloadTicketPng = async (ticket: ParticipantDoc) => {
    const qrUrl = qrMap[ticket.ticket_code];
    if (!qrUrl) return;

    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 860;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Background
    ctx.fillStyle = '#e6eef8';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Inner white card
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(40, 40, 560, 780);

    // Header bar
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(40, 40, 560, 120);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('CINEPRENEUR 2026', 320, 96);
    ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = '#e0f2fe';
    ctx.fillText('OFFICIAL E-PASS • TALKSHOW & FILM SHOWCASE', 320, 130);

    // Status pill
    ctx.fillStyle = ticket.status === 'SUKSES' ? '#ecfdf5' : '#fffbeb';
    ctx.fillRect(190, 185, 260, 40);
    ctx.fillStyle = ticket.status === 'SUKSES' ? '#047857' : '#b45309';
    ctx.font = 'bold 16px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      ticket.status === 'SUKSES' ? 'STATUS: TERVERIFIKASI (LUNAS)' : `STATUS: ${ticket.status}`,
      320,
      211
    );

    // QR Image
    const img = new Image();
    await new Promise<void>((resolve) => {
      img.onload = () => resolve();
      img.src = qrUrl;
    });
    ctx.drawImage(img, 180, 250, 280, 280);

    // Ticket code
    ctx.fillStyle = '#0284c7';
    ctx.font = 'bold 30px "JetBrains Mono", monospace';
    ctx.fillText(ticket.ticket_code, 320, 570);

    // Details
    ctx.fillStyle = '#1e293b';
    ctx.font = 'bold 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(ticket.name, 320, 620);

    ctx.fillStyle = '#64748b';
    ctx.font = '500 17px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(ticket.institution, 320, 650);
    ctx.fillText(ticket.email, 320, 678);

    // Event footer
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(70, 710, 500, 82);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 16px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`${EVENT_CONFIG.dateLabel} • ${EVENT_CONFIG.timeLabel}`, 320, 745);
    ctx.fillStyle = '#475569';
    ctx.font = '500 15px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(EVENT_CONFIG.venue, 320, 772);

    const link = document.createElement('a');
    link.download = `EPass_${ticket.ticket_code}_${ticket.name.replace(/\s+/g, '_')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const handleDownloadAll = async () => {
    for (const t of tickets) {
      await downloadTicketPng(t);
    }
  };

  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  if (tickets.length === 0) return null;

  const orderId = tickets[0]?.order_id;
  const isGroup = tickets.length > 1;

  return (
    <div className="space-y-4">
      {isGroup && (
        <div className="bg-[#e6eef8] rounded-3xl p-4 sm:p-5 shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#e6eef8] shadow-[inset_3px_3px_6px_#c3d1e5,inset_-3px_-3px_6px_#ffffff] flex items-center justify-center text-sky-600">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xs font-extrabold text-slate-800 block">
                {highlightTitle || `Pesanan Grup • ${tickets.length} E-Pass QR Aktif`}
              </span>
              {orderId && (
                <span className="text-[11px] font-mono text-sky-600 font-bold">
                  Order ID: {orderId}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleDownloadAll}
            className="px-4 py-2 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 text-white text-xs font-bold shadow-[4px_4px_10px_#b8c9df,-4px_-4px_10px_#ffffff] flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Unduh Semua ({tickets.length})</span>
          </button>
        </div>
      )}

      <div className="space-y-5">
        {tickets.map((ticket, index) => (
          <div
            key={ticket.id || ticket.ticket_code}
            className="bg-[#e6eef8] rounded-3xl p-5 sm:p-7 shadow-[8px_8px_16px_#c3d1e5,-8px_-8px_16px_#ffffff] space-y-4"
          >
            {/* Header with Status Badge */}
            <div className="flex items-center justify-between pb-3 border-b border-white/70 gap-2">
              <div>
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                  {isGroup ? `E-Pass Peserta #${index + 1} dari ${tickets.length}` : 'Official E-Pass'}
                </span>
                <h4 className="text-base font-extrabold text-slate-800">Cinepreneur 2026</h4>
              </div>

              {ticket.status === 'PENDING' && (
                <span className="px-3 py-1 rounded-2xl text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
                  PENDING
                </span>
              )}
              {ticket.status === 'SUKSES' && (
                <span className="px-3 py-1 rounded-2xl text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> SUKSES
                </span>
              )}
              {ticket.status === 'DITOLAK' && (
                <span className="px-3 py-1 rounded-2xl text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">
                  DITOLAK
                </span>
              )}
            </div>

            {/* QR Code Presentation (generated locally via qrcode) */}
            <div className="p-4 rounded-2xl bg-[#e6eef8] shadow-[inset_4px_4px_8px_#c3d1e5,inset_-4px_-4px_8px_#ffffff] text-center space-y-2.5">
              <div className="w-40 h-40 mx-auto bg-white p-2.5 rounded-2xl shadow-md flex items-center justify-center">
                {qrMap[ticket.ticket_code] ? (
                  <img
                    src={qrMap[ticket.ticket_code]}
                    alt={`QR Code ${ticket.ticket_code}`}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <span className="text-[11px] text-slate-400">Membuat QR...</span>
                )}
              </div>

              <div className="flex items-center justify-center gap-2">
                <span className="font-mono font-extrabold text-base text-slate-800 tracking-wider">
                  {ticket.ticket_code}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopyCode(ticket.ticket_code)}
                  title="Salin Kode Tiket"
                  className="p-1.5 rounded-xl bg-[#e6eef8] text-sky-600 shadow-[2px_2px_4px_#c3d1e5,-2px_-2px_4px_#ffffff] cursor-pointer"
                >
                  {copiedCode === ticket.ticket_code ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              <p className="text-[11px] text-slate-500">
                {ticket.status === 'SUKSES'
                  ? 'Tiket aktif! Tunjukkan QR ini saat check-in di Aula Global Institute.'
                  : 'Menunggu konfirmasi pembayaran agar QR tiket dapat dipindai di pintu masuk.'}
              </p>

              <button
                type="button"
                onClick={() => downloadTicketPng(ticket)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl bg-[#e6eef8] text-sky-700 text-xs font-bold shadow-[4px_4px_8px_#c3d1e5,-4px_-4px_8px_#ffffff] active:shadow-[inset_2px_2px_4px_#c3d1e5,inset_-2px_-2px_4px_#ffffff] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh E-Pass PNG</span>
              </button>
            </div>

            {/* Participant Specs */}
            <div className="space-y-2 text-xs">
              <div className="flex justify-between gap-2 py-1 border-b border-slate-200/50">
                <span className="text-slate-500 font-medium">Nama Peserta:</span>
                <span className="font-bold text-slate-800 text-right">{ticket.name}</span>
              </div>
              <div className="flex justify-between gap-2 py-1 border-b border-slate-200/50">
                <span className="text-slate-500 font-medium">Email:</span>
                <span className="font-mono text-slate-800 text-right break-all">{ticket.email}</span>
              </div>
              <div className="flex justify-between gap-2 py-1 border-b border-slate-200/50">
                <span className="text-slate-500 font-medium">Institusi:</span>
                <span className="text-slate-800 font-medium text-right">{ticket.institution}</span>
              </div>
              {ticket.order_id && (
                <div className="flex justify-between gap-2 py-1 border-b border-slate-200/50">
                  <span className="text-slate-500 font-medium">Order ID:</span>
                  <span className="font-mono font-bold text-sky-600 text-right">{ticket.order_id}</span>
                </div>
              )}

              {/* Gate Check-in Row */}
              <div className="py-2 border-b border-slate-200/50">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-sky-600" />
                    Gate Check-in:
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-2xl text-[11px] font-bold ${
                      ticket.check_in
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                        : 'bg-amber-100 text-amber-800 border border-amber-300'
                    }`}
                  >
                    {ticket.check_in ? `Sudah (${ticket.check_in_time || 'OK'})` : 'Belum Masuk'}
                  </span>
                </div>

                {ticket.status !== 'SUKSES' && (
                  <div className="mt-2 p-2.5 rounded-xl bg-amber-50/90 border border-amber-200/80 text-[11px] text-amber-800 flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      Check-in hanya aktif setelah pembayaran terverifikasi (Status: <strong>SUKSES</strong>).
                    </span>
                  </div>
                )}

                {isAdminLoggedIn && (
                  <button
                    type="button"
                    onClick={async () => {
                      await updateParticipantCheckInLive(ticket.id, !ticket.check_in);
                    }}
                    className="mt-2 w-full py-1.5 px-3 rounded-xl bg-[#e6eef8] text-sky-700 text-[11px] font-bold shadow-[2px_2px_5px_#c3d1e5,-2px_-2px_5px_#ffffff] active:shadow-[inset_2px_2px_4px_#c3d1e5,inset_-2px_-2px_4px_#ffffff] transition flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-sky-600" />
                    <span>
                      {ticket.check_in
                        ? 'Panitia: Batalkan Check-In'
                        : 'Panitia: Verifikasi Check-In Manual'}
                    </span>
                  </button>
                )}
              </div>

              {/* Konsumsi Row */}
              <div className="py-2">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 font-semibold flex items-center gap-1.5">
                    <Utensils className="w-3.5 h-3.5 text-sky-600" />
                    Konsumsi:
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-2xl text-[11px] font-bold ${
                      ticket.food_taken
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                        : 'bg-slate-100 text-slate-700 border border-slate-300'
                    }`}
                  >
                    {ticket.food_taken ? `Sudah (${ticket.food_taken_time || 'OK'})` : 'Belum Diambil'}
                  </span>
                </div>

                {isAdminLoggedIn && (
                  <button
                    type="button"
                    onClick={async () => {
                      await updateParticipantFoodLive(ticket.id, !ticket.food_taken);
                    }}
                    className="mt-2 w-full py-1.5 px-3 rounded-xl bg-[#e6eef8] text-sky-700 text-[11px] font-bold shadow-[2px_2px_5px_#c3d1e5,-2px_-2px_5px_#ffffff] active:shadow-[inset_2px_2px_4px_#c3d1e5,inset_-2px_-2px_4px_#ffffff] transition flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Utensils className="w-3.5 h-3.5 text-sky-600" />
                    <span>
                      {ticket.food_taken
                        ? 'Panitia: Batalkan Status Konsumsi'
                        : 'Panitia: Serahkan Konsumsi Manual'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
