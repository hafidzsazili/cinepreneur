import nodemailer from 'nodemailer';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

export interface EmailParticipant {
  name: string;
  email: string;
  phone: string;
  institution: string;
  ticket_code: string;
}

export interface EmailOrderPayload {
  orderId: string;
  buyerName: string;
  buyerEmail: string;
  quantity: number;
  unitPrice: number;
  baseAmount: number;
  uniqueCode: number;
  totalAmount: number;
  paymentMethod?: 'QRIS_DINAMIS' | 'BANK_TRANSFER';
  merchantName?: string;
  merchantNmid?: string;
  paidAt?: string;
  paidSource?: string;
  paymentRef?: string;
  participants: EmailParticipant[];
}

export interface EmailDispatchResult {
  ok: boolean;
  configured: boolean;
  invoiceSent: boolean;
  epassSentCount: number;
  epassTotalCount: number;
  errors: string[];
  sentAt: string;
}

export interface EmailEventDiagnostic {
  at: string;
  orderId: string;
  ok: boolean;
  invoiceSent: boolean;
  epassSentCount: number;
  epassTotalCount: number;
  error?: string;
}

const EVENT_META = {
  name: 'Cinepreneur 2026',
  subtitle: 'Talkshow & Film Showcase',
  tagline: 'Visual Creativity for Sustainable Business Development',
  packageName: 'Talkshow + E-Pass Film Showcase & Sesi Behind The Frame',
  dateLabel: 'Kamis, 10 Desember 2026',
  timeLabel: '08.00 WIB – Selesai',
  venue: 'Aula Global Institute',
  venueSub: 'Kampus Utama',
  merchantDefault: 'Hafidz digital',
  nmidDefault: 'ID1025405517729',
};

function formatRupiah(amount: number): string {
  return 'Rp ' + Math.round(amount).toLocaleString('id-ID');
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatWibDate(iso?: string): string {
  const date = iso ? new Date(iso) : new Date();
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  return (
    safeDate.toLocaleString('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }) + ' WIB'
  );
}

export function getSmtpStatus(): {
  configured: boolean;
  host: string;
  port: number;
  fromName: string;
  maskedUser: string | null;
} {
  const user = process.env.SMTP_USER?.trim() || '';
  const pass = (process.env.SMTP_PASS || '').replace(/\s+/g, '').trim();
  const host = process.env.SMTP_HOST?.trim() || 'smtp.gmail.com';
  const port = Number.parseInt(process.env.SMTP_PORT || '465', 10) || 465;
  const fromName = process.env.SMTP_FROM_NAME?.trim() || 'Cinepreneur 2026';

  let maskedUser: string | null = null;
  if (user && user.includes('@')) {
    const [local, domain] = user.split('@');
    const prefix = local.slice(0, 2);
    maskedUser = `${prefix}***@${domain}`;
  }

  return {
    configured: Boolean(user && pass),
    host,
    port,
    fromName,
    maskedUser,
  };
}

function createTransporter() {
  const user = process.env.SMTP_USER?.trim() || '';
  // Strip spaces so 16-char Gmail App Passwords pasted in 4-char groups work seamlessly
  const pass = (process.env.SMTP_PASS || '').replace(/\s+/g, '').trim();
  const host = process.env.SMTP_HOST?.trim() || 'smtp.gmail.com';
  const port = Number.parseInt(process.env.SMTP_PORT || '465', 10) || 465;
  const secure = port === 465;

  if (!user || !pass) {
    throw new Error('SMTP_USER dan SMTP_PASS (Gmail App Password) belum dikonfigurasi.');
  }

  return {
    user,
    fromName: process.env.SMTP_FROM_NAME?.trim() || 'Cinepreneur 2026',
    transporter: nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
    }),
  };
}

/**
 * Generates an A4 PDF Invoice styled to match the Cinepreneur 2026 neumorphic sky-blue UI.
 */
export function generateInvoicePdfBuffer(order: EmailOrderPayload): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 0,
        info: {
          Title: `Invoice Cinepreneur 2026 - ${order.orderId}`,
          Author: 'Cinepreneur 2026 Organizing Committee',
          Subject: 'Invoice Pembayaran Resmi Cinepreneur 2026',
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const pageW = doc.page.width; // 595.28
      const pageH = doc.page.height; // 841.89

      // 1. Soft Neumorphic Canvas Background (#e6eef8)
      doc.rect(0, 0, pageW, pageH).fill('#e6eef8');

      // Card geometry
      const cardX = 34;
      const cardY = 34;
      const cardW = pageW - 68;
      const cardH = pageH - 68;

      // Subtle card shadow layers (mimics neumorphic drop shadow)
      doc.roundedRect(cardX + 4, cardY + 5, cardW, cardH, 20).fill('#cbd7e6');
      doc.roundedRect(cardX - 2, cardY - 2, cardW, cardH, 20).fill('#f4f8fc');
      // Main white/ice card body
      doc.roundedRect(cardX, cardY, cardW, cardH, 20).fill('#ffffff');

      // 2. Sky-Blue Header Banner (#0284c7 -> accent #0ea5e9)
      doc.save();
      doc.roundedRect(cardX, cardY, cardW, 128, 20).clip();
      doc.rect(cardX, cardY, cardW, 128).fill('#0284c7');
      doc.circle(cardX + cardW - 30, cardY + 20, 120).fillOpacity(0.18).fill('#38bdf8');
      doc.circle(cardX + 40, cardY + 125, 90).fillOpacity(0.12).fill('#e0f2fe');
      doc.fillOpacity(1);
      doc.restore();

      doc
        .fillColor('#e0f2fe')
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .text('INVOICE PEMBAYARAN RESMI', cardX + 32, cardY + 28, { characterSpacing: 1.5 });
      doc
        .fillColor('#ffffff')
        .font('Helvetica-Bold')
        .fontSize(26)
        .text(EVENT_META.name.toUpperCase(), cardX + 32, cardY + 46);
      doc
        .fillColor('#bae6fd')
        .font('Helvetica-Bold')
        .fontSize(11.5)
        .text(EVENT_META.subtitle, cardX + 32, cardY + 78);
      doc
        .fillColor('#e0f2fe')
        .font('Helvetica')
        .fontSize(9)
        .text(EVENT_META.tagline, cardX + 32, cardY + 96);

      // Right-aligned LUNAS pill inside header
      const badgeW = 132;
      const badgeH = 30;
      const badgeX = cardX + cardW - badgeW - 32;
      const badgeY = cardY + 44;
      doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 15).fill('#ecfdf5');
      doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 15).lineWidth(1).strokeColor('#6ee7b7').stroke();
      doc
        .fillColor('#047857')
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .text('STATUS: LUNAS', badgeX, badgeY + 9.5, { width: badgeW, align: 'center' });

      // 3. Two-Column Order & Buyer Summary Cards (#f0f6fc)
      let y = cardY + 150;
      const colGap = 16;
      const colW = (cardW - 64 - colGap) / 2;

      // Left box: Diterbitkan Kepada
      doc.roundedRect(cardX + 32, y, colW, 108, 12).fill('#f0f6fc');
      doc.roundedRect(cardX + 32, y, colW, 108, 12).lineWidth(0.8).strokeColor('#dbeafe').stroke();

      doc
        .fillColor('#0284c7')
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text('DITERBITKAN KEPADA', cardX + 46, y + 14, { characterSpacing: 0.8 });
      doc
        .fillColor('#0f172a')
        .font('Helvetica-Bold')
        .fontSize(12)
        .text(order.buyerName || order.participants[0]?.name || 'Peserta Cinepreneur', cardX + 46, y + 30, {
          width: colW - 28,
        });
      doc
        .fillColor('#475569')
        .font('Helvetica')
        .fontSize(9)
        .text(order.buyerEmail, cardX + 46, y + 50, { width: colW - 28 })
        .text(order.participants[0]?.phone || '-', cardX + 46, y + 66, { width: colW - 28 })
        .text(order.participants[0]?.institution || '-', cardX + 46, y + 82, { width: colW - 28 });

      // Right box: Detail Transaksi
      const rightX = cardX + 32 + colW + colGap;
      doc.roundedRect(rightX, y, colW, 108, 12).fill('#f0f6fc');
      doc.roundedRect(rightX, y, colW, 108, 12).lineWidth(0.8).strokeColor('#dbeafe').stroke();

      doc
        .fillColor('#0284c7')
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text('DETAIL TRANSAKSI', rightX + 14, y + 14, { characterSpacing: 0.8 });

      const metaRows: Array<[string, string]> = [
        ['No. Invoice', order.orderId],
        ['Tanggal Lunas', formatWibDate(order.paidAt)],
        ['Metode Bayar', order.paymentMethod === 'BANK_TRANSFER' ? 'Transfer Bank' : 'QRIS Dinamis'],
        ['Ref. Pembayaran', order.paymentRef || '-'],
      ];
      let metaY = y + 30;
      for (const [label, value] of metaRows) {
        doc.fillColor('#64748b').font('Helvetica').fontSize(8.5).text(label, rightX + 14, metaY, { width: 82 });
        doc
          .fillColor('#0f172a')
          .font('Helvetica-Bold')
          .fontSize(8.5)
          .text(value, rightX + 94, metaY, { width: colW - 108 });
        metaY += 17;
      }

      // 4. Itemized Table
      y += 130;
      const tableX = cardX + 32;
      const tableW = cardW - 64;

      doc
        .fillColor('#0f172a')
        .font('Helvetica-Bold')
        .fontSize(11)
        .text('Rincian Pembayaran & Tiket E-Pass', tableX, y);
      y += 20;

      // Table header bar
      doc.roundedRect(tableX, y, tableW, 28, 8).fill('#0284c7');
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(9);
      doc.text('DESKRIPSI / PESERTA', tableX + 14, y + 9.5, { width: 235 });
      doc.text('KODE TIKET', tableX + 252, y + 9.5, { width: 105 });
      doc.text('QTY', tableX + 358, y + 9.5, { width: 32, align: 'center' });
      doc.text('HARGA', tableX + 392, y + 9.5, { width: 65, align: 'right' });
      y += 32;

      const visibleParticipants = order.participants.slice(0, 10);
      for (let idx = 0; idx < visibleParticipants.length; idx++) {
        const p = visibleParticipants[idx];
        const rowH = 32;
        if (idx % 2 === 0) {
          doc.rect(tableX, y, tableW, rowH).fill('#f8fafc');
        }
        doc
          .moveTo(tableX, y + rowH)
          .lineTo(tableX + tableW, y + rowH)
          .lineWidth(0.5)
          .strokeColor('#e2e8f0')
          .stroke();

        doc
          .fillColor('#0f172a')
          .font('Helvetica-Bold')
          .fontSize(9)
          .text(`${idx + 1}. ${p.name}`, tableX + 14, y + 6, { width: 232, lineBreak: false });
        doc
          .fillColor('#64748b')
          .font('Helvetica')
          .fontSize(7.5)
          .text(p.institution || EVENT_META.subtitle, tableX + 24, y + 18, { width: 222, lineBreak: false });

        doc
          .fillColor('#0284c7')
          .font('Courier-Bold')
          .fontSize(8.5)
          .text(p.ticket_code, tableX + 252, y + 11, { width: 105 });
        doc.fillColor('#334155').font('Helvetica').fontSize(9).text('1', tableX + 358, y + 11, { width: 32, align: 'center' });
        doc
          .fillColor('#0f172a')
          .font('Helvetica-Bold')
          .fontSize(9)
          .text(formatRupiah(order.unitPrice), tableX + 392, y + 11, { width: 65, align: 'right' });

        y += rowH;
      }

      // Totals Summary Box
      y += 14;
      const sumW = 240;
      const sumX = tableX + tableW - sumW;

      doc.fillColor('#64748b').font('Helvetica').fontSize(9).text('Subtotal Tiket', sumX, y, { width: 120 });
      doc
        .fillColor('#0f172a')
        .font('Helvetica-Bold')
        .fontSize(9)
        .text(formatRupiah(order.baseAmount), sumX + 120, y, { width: 120, align: 'right' });
      y += 17;

      if (order.uniqueCode > 0) {
        doc.fillColor('#64748b').font('Helvetica').fontSize(9).text('Kode Unik Verifikasi', sumX, y, { width: 120 });
        doc
          .fillColor('#0284c7')
          .font('Helvetica-Bold')
          .fontSize(9)
          .text(`+ ${formatRupiah(order.uniqueCode)}`, sumX + 120, y, { width: 120, align: 'right' });
        y += 17;
      }

      doc.roundedRect(sumX - 10, y, sumW + 10, 32, 10).fill('#e0f2fe');
      doc
        .fillColor('#0369a1')
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .text('TOTAL DIBAYAR', sumX, y + 10, { width: 115 });
      doc
        .fillColor('#0284c7')
        .font('Helvetica-Bold')
        .fontSize(12)
        .text(formatRupiah(order.totalAmount), sumX + 115, y + 9, { width: 120, align: 'right' });

      // Merchant Box on left of totals
      const merW = tableW - sumW - 24;
      const merY = y - (order.uniqueCode > 0 ? 34 : 17);
      doc.roundedRect(tableX, merY, merW, 56, 10).fill('#f8fafc');
      doc.roundedRect(tableX, merY, merW, 56, 10).lineWidth(0.7).strokeColor('#e2e8f0').stroke();
      doc
        .fillColor('#64748b')
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .text('MERCHANT PENERIMA QRIS', tableX + 12, merY + 10, { characterSpacing: 0.5 });
      doc
        .fillColor('#0f172a')
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .text(order.merchantName || EVENT_META.merchantDefault, tableX + 12, merY + 23);
      doc
        .fillColor('#64748b')
        .font('Helvetica')
        .fontSize(8)
        .text(`NMID: ${order.merchantNmid || EVENT_META.nmidDefault}`, tableX + 12, merY + 37);

      // 5. Event Venue & Note Box
      y = Math.max(y + 52, pageH - 180);
      doc.roundedRect(tableX, y, tableW, 66, 12).fill('#f0f6fc');
      doc.roundedRect(tableX, y, tableW, 66, 12).lineWidth(0.8).strokeColor('#bae6fd').stroke();
      doc
        .fillColor('#0284c7')
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text('INFORMASI ACARA & CHECK-IN', tableX + 16, y + 12, { characterSpacing: 0.6 });
      doc
        .fillColor('#0f172a')
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .text(`${EVENT_META.dateLabel}  •  ${EVENT_META.timeLabel}`, tableX + 16, y + 27);
      doc
        .fillColor('#475569')
        .font('Helvetica')
        .fontSize(8.5)
        .text(`Lokasi: ${EVENT_META.venue} (${EVENT_META.venueSub})  •  QR Code E-Pass dikirim pada email terpisah.`, tableX + 16, y + 43, {
          width: tableW - 32,
        });

      // 6. Footer
      const footerY = pageH - 78;
      doc
        .moveTo(tableX, footerY - 10)
        .lineTo(tableX + tableW, footerY - 10)
        .lineWidth(0.6)
        .strokeColor('#cbd5e1')
        .stroke();
      doc
        .fillColor('#64748b')
        .font('Helvetica')
        .fontSize(8)
        .text(
          `Invoice ini diterbitkan secara otomatis oleh sistem resmi ${EVENT_META.name} dan sah tanpa tanda tangan basah.`,
          tableX,
          footerY,
          { width: tableW, align: 'center' }
        );
      doc
        .fillColor('#94a3b8')
        .font('Helvetica')
        .fontSize(7.5)
        .text(`© 2026 ${EVENT_META.name} Organizing Committee • ${EVENT_META.venue}`, tableX, footerY + 13, {
          width: tableW,
          align: 'center',
        });

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

function buildInvoiceEmailHtml(order: EmailOrderPayload): string {
  const buyerName = escapeHtml(order.buyerName || order.participants[0]?.name || 'Peserta Cinepreneur');
  const orderId = escapeHtml(order.orderId);
  const paidDate = escapeHtml(formatWibDate(order.paidAt));
  const methodLabel = order.paymentMethod === 'BANK_TRANSFER' ? 'Transfer Bank' : 'QRIS Dinamis Otomatis';
  const ref = escapeHtml(order.paymentRef || '-');
  const merchant = escapeHtml(order.merchantName || EVENT_META.merchantDefault);
  const nmid = escapeHtml(order.merchantNmid || EVENT_META.nmidDefault);

  const rowsHtml = order.participants
    .map(
      (p, i) => `
      <tr>
        <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-size:12.5px;color:#0f172a;font-weight:700;">
          ${i + 1}. ${escapeHtml(p.name)}
          <div style="font-size:11px;color:#64748b;font-weight:500;">${escapeHtml(p.institution)}</div>
        </td>
        <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-family:Consolas,'Courier New',monospace;font-size:12px;color:#0284c7;font-weight:700;text-align:right;white-space:nowrap;">
          ${escapeHtml(p.ticket_code)}
        </td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>Invoice Pembayaran ${orderId} - ${EVENT_META.name}</title>
</head>
<body style="margin:0;padding:28px 12px;background-color:#e6eef8;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background-color:#ffffff;border-radius:24px;overflow:hidden;border:1px solid #dbeafe;">
          <tr>
            <td style="background:linear-gradient(135deg,#0284c7 0%,#0ea5e9 60%,#38bdf8 100%);padding:30px 28px;text-align:center;">
              <div style="font-size:11px;font-weight:700;color:#e0f2fe;letter-spacing:2px;text-transform:uppercase;">EMAIL 1 OF 2 • INVOICE PEMBAYARAN</div>
              <h1 style="margin:8px 0 4px;font-size:26px;font-weight:800;color:#ffffff;">${EVENT_META.name}</h1>
              <div style="font-size:13px;color:#bae6fd;font-weight:600;">${EVENT_META.subtitle}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 26px;">
              <div style="display:inline-block;background-color:#ecfdf5;color:#047857;border:1px solid #6ee7b7;border-radius:9999px;font-size:11px;font-weight:800;padding:6px 14px;text-transform:uppercase;letter-spacing:0.6px;">
                &#10004; PEMBAYARAN LUNAS
              </div>
              <h2 style="margin:16px 0 6px;font-size:20px;font-weight:800;color:#0f172a;">Halo, ${buyerName}!</h2>
              <p style="margin:0 0 20px;font-size:13.5px;line-height:1.6;color:#475569;">
                Pembayaran Anda untuk <strong>${EVENT_META.name}</strong> telah berhasil kami terima. File <strong>PDF Invoice resmi</strong> sudah kami lampirkan pada email ini, dan <strong>QR Code E-Pass</strong> dikirimkan pada email berikutnya.
              </p>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f0f6fc;border:1px solid #dbeafe;border-radius:16px;margin-bottom:20px;">
                <tr>
                  <td style="padding:14px 16px;font-size:12.5px;color:#64748b;">No. Invoice / Order ID</td>
                  <td style="padding:14px 16px;font-size:13px;color:#0284c7;font-weight:800;font-family:Consolas,'Courier New',monospace;text-align:right;">${orderId}</td>
                </tr>
                <tr>
                  <td style="padding:4px 16px 10px;font-size:12.5px;color:#64748b;">Waktu Verifikasi</td>
                  <td style="padding:4px 16px 10px;font-size:12.5px;color:#0f172a;font-weight:700;text-align:right;">${paidDate}</td>
                </tr>
                <tr>
                  <td style="padding:4px 16px 10px;font-size:12.5px;color:#64748b;">Metode Pembayaran</td>
                  <td style="padding:4px 16px 10px;font-size:12.5px;color:#0f172a;font-weight:700;text-align:right;">${methodLabel}</td>
                </tr>
                <tr>
                  <td style="padding:4px 16px 14px;font-size:12.5px;color:#64748b;">Merchant / Referensi</td>
                  <td style="padding:4px 16px 14px;font-size:12px;color:#334155;font-weight:600;text-align:right;">${merchant} (${nmid}) • ${ref}</td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;margin-bottom:18px;">
                <tr style="background-color:#0284c7;">
                  <th style="padding:10px 12px;font-size:11px;color:#ffffff;text-align:left;text-transform:uppercase;letter-spacing:0.6px;">Peserta (${order.quantity} Tiket)</th>
                  <th style="padding:10px 12px;font-size:11px;color:#ffffff;text-align:right;text-transform:uppercase;letter-spacing:0.6px;">Kode Tiket</th>
                </tr>
                ${rowsHtml}
                ${
                  order.uniqueCode > 0
                    ? `<tr>
                  <td style="padding:9px 12px;font-size:12px;color:#64748b;">Kode Unik Verifikasi</td>
                  <td style="padding:9px 12px;font-size:12px;color:#0284c7;font-weight:700;text-align:right;">+ ${formatRupiah(order.uniqueCode)}</td>
                </tr>`
                    : ''
                }
                <tr style="background-color:#e0f2fe;">
                  <td style="padding:12px;font-size:13px;color:#0369a1;font-weight:800;">TOTAL DIBAYAR</td>
                  <td style="padding:12px;font-size:15px;color:#0284c7;font-weight:800;font-family:Consolas,'Courier New',monospace;text-align:right;">${formatRupiah(order.totalAmount)}</td>
                </tr>
              </table>

              <div style="background-color:#f8fafc;border:1px dashed #7dd3fc;border-radius:14px;padding:14px 16px;font-size:12px;color:#475569;line-height:1.6;">
                &#128206; <strong>Lampiran:</strong> <code>Invoice_Cinepreneur2026_${orderId}.pdf</code><br />
                &#127915; <strong>Email berikutnya:</strong> Cek kotak masuk Anda untuk <strong>Email 2 (QR Code E-Pass)</strong> yang digunakan saat check-in di <strong>${EVENT_META.venue}</strong>.
              </div>
            </td>
          </tr>
          <tr>
            <td style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:18px 24px;text-align:center;font-size:11px;color:#94a3b8;line-height:1.5;">
              Email otomatis dari Panitia Resmi <strong>${EVENT_META.name}</strong>.<br />
              ${EVENT_META.dateLabel} • ${EVENT_META.timeLabel} • ${EVENT_META.venue}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildEpassEmailHtml(params: {
  participant: EmailParticipant;
  orderId: string;
  index: number;
  total: number;
  qrCid: string;
}): string {
  const { participant, orderId, index, total, qrCid } = params;
  const name = escapeHtml(participant.name);
  const ticketCode = escapeHtml(participant.ticket_code);
  const institution = escapeHtml(participant.institution || '-');
  const email = escapeHtml(participant.email);
  const orderLabel = escapeHtml(orderId);
  const slotLabel = total > 1 ? `E-Pass #${index + 1} dari ${total}` : 'Official E-Pass';

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>E-Pass QR ${ticketCode} - ${EVENT_META.name}</title>
</head>
<body style="margin:0;padding:28px 12px;background-color:#e6eef8;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr>
      <td align="center">
        <table role="presentation" width="580" cellpadding="0" cellspacing="0" style="max-width:580px;width:100%;background-color:#ffffff;border-radius:24px;overflow:hidden;border:1px solid #dbeafe;">
          <tr>
            <td style="background:linear-gradient(135deg,#0369a1 0%,#0284c7 55%,#0ea5e9 100%);padding:28px 26px;text-align:center;">
              <div style="font-size:11px;font-weight:700;color:#e0f2fe;letter-spacing:2px;text-transform:uppercase;">EMAIL 2 OF 2 • ${slotLabel}</div>
              <h1 style="margin:8px 0 4px;font-size:25px;font-weight:800;color:#ffffff;">${EVENT_META.name}</h1>
              <div style="font-size:13px;color:#bae6fd;font-weight:600;">${EVENT_META.subtitle}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 26px;text-align:center;">
              <div style="display:inline-block;background-color:#ecfdf5;color:#047857;border:1px solid #6ee7b7;border-radius:9999px;font-size:11px;font-weight:800;padding:6px 14px;text-transform:uppercase;letter-spacing:0.6px;">
                &#10004; TIKET AKTIF — SIAP CHECK-IN
              </div>

              <div style="background-color:#f0f6fc;border:2px dashed #7dd3fc;border-radius:20px;padding:22px 18px;margin:20px 0;">
                <div style="font-size:11px;font-weight:700;color:#0284c7;letter-spacing:1.4px;text-transform:uppercase;">Scan QR Code Ini Di Gate</div>
                <div style="margin:14px auto;width:210px;background-color:#ffffff;border-radius:16px;padding:12px;border:1px solid #dbeafe;">
                  <img src="cid:${qrCid}" alt="QR E-Pass ${ticketCode}" width="186" height="186" style="display:block;margin:0 auto;border-radius:8px;" />
                </div>
                <div style="font-family:Consolas,'Courier New',monospace;font-size:24px;font-weight:800;color:#0284c7;letter-spacing:2px;margin-top:6px;">
                  ${ticketCode}
                </div>
                <div style="font-size:11.5px;color:#64748b;margin-top:6px;">
                  Tunjukkan QR ini kepada panitia saat check-in di <strong>${EVENT_META.venue}</strong>.
                </div>
              </div>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="text-align:left;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;margin-bottom:18px;">
                <tr>
                  <td style="padding:10px 14px;font-size:12.5px;color:#64748b;border-bottom:1px solid #e2e8f0;">Nama Peserta</td>
                  <td style="padding:10px 14px;font-size:13px;color:#0f172a;font-weight:700;text-align:right;border-bottom:1px solid #e2e8f0;">${name}</td>
                </tr>
                <tr>
                  <td style="padding:10px 14px;font-size:12.5px;color:#64748b;border-bottom:1px solid #e2e8f0;">Email</td>
                  <td style="padding:10px 14px;font-size:12px;color:#0f172a;font-family:Consolas,'Courier New',monospace;text-align:right;border-bottom:1px solid #e2e8f0;">${email}</td>
                </tr>
                <tr>
                  <td style="padding:10px 14px;font-size:12.5px;color:#64748b;border-bottom:1px solid #e2e8f0;">Institusi</td>
                  <td style="padding:10px 14px;font-size:12.5px;color:#0f172a;font-weight:600;text-align:right;border-bottom:1px solid #e2e8f0;">${institution}</td>
                </tr>
                <tr>
                  <td style="padding:10px 14px;font-size:12.5px;color:#64748b;border-bottom:1px solid #e2e8f0;">Order ID</td>
                  <td style="padding:10px 14px;font-size:12px;color:#0284c7;font-family:Consolas,'Courier New',monospace;font-weight:700;text-align:right;border-bottom:1px solid #e2e8f0;">${orderLabel}</td>
                </tr>
                <tr>
                  <td style="padding:10px 14px;font-size:12.5px;color:#64748b;">Jadwal &amp; Lokasi</td>
                  <td style="padding:10px 14px;font-size:12px;color:#0f172a;font-weight:700;text-align:right;">${EVENT_META.dateLabel}<br /><span style="color:#475569;font-weight:500;">${EVENT_META.timeLabel} • ${EVENT_META.venue}</span></td>
                </tr>
              </table>

              <p style="margin:0;font-size:11.5px;color:#64748b;line-height:1.5;">
                File gambar PNG QR E-Pass juga terlampir agar dapat disimpan di galeri HP Anda untuk check-in offline.<br />
                Harap hadir 30 menit lebih awal sebelum acara dimulai.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:18px 24px;text-align:center;font-size:11px;color:#94a3b8;">
              &copy; 2026 <strong>${EVENT_META.name}</strong> • ${EVENT_META.venue} (${EVENT_META.venueSub})
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Dispatches 2 separate emails for a paid order:
 *  1. Invoice Pembayaran email with Cinepreneur-styled PDF attachment
 *  2. Official QR Code E-Pass email (one per participant) with inline QR + PNG attachment
 */
export async function sendOrderConfirmationEmails(
  order: EmailOrderPayload
): Promise<EmailDispatchResult> {
  const sentAt = new Date().toISOString();
  const status = getSmtpStatus();
  if (!status.configured) {
    return {
      ok: false,
      configured: false,
      invoiceSent: false,
      epassSentCount: 0,
      epassTotalCount: order.participants.length,
      errors: ['SMTP_USER / SMTP_PASS belum diatur di Settings → Secrets.'],
      sentAt,
    };
  }

  const errors: string[] = [];
  let invoiceSent = false;
  let epassSentCount = 0;

  let mailCtx: ReturnType<typeof createTransporter>;
  try {
    mailCtx = createTransporter();
  } catch (err) {
    return {
      ok: false,
      configured: false,
      invoiceSent: false,
      epassSentCount: 0,
      epassTotalCount: order.participants.length,
      errors: [err instanceof Error ? err.message : 'Gagal inisialisasi SMTP Gmail.'],
      sentAt,
    };
  }

  const fromHeader = `"${mailCtx.fromName.replace(/"/g, '')}" <${mailCtx.user}>`;

  // --- EMAIL 1: Invoice Pembayaran + PDF Attachment ---
  try {
    const invoicePdf = await generateInvoicePdfBuffer(order);
    const invoiceHtml = buildInvoiceEmailHtml(order);

    await mailCtx.transporter.sendMail({
      from: fromHeader,
      to: order.buyerEmail,
      subject: `[Invoice Lunas] ${EVENT_META.name} — ${order.orderId}`,
      html: invoiceHtml,
      attachments: [
        {
          filename: `Invoice_Cinepreneur2026_${order.orderId}.pdf`,
          content: invoicePdf,
          contentType: 'application/pdf',
        },
      ],
    });
    invoiceSent = true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    errors.push(`Gagal kirim Email 1 (Invoice PDF): ${msg}`);
    console.error('[mailer] Invoice email failed:', msg);
  }

  // --- EMAIL 2: QR Code E-Pass (inline CID + PNG attachment, per participant) ---
  for (let idx = 0; idx < order.participants.length; idx++) {
    const p = order.participants[idx];
    const targetEmail = (p.email || order.buyerEmail || '').trim();
    if (!targetEmail) {
      errors.push(`Email peserta #${idx + 1} kosong.`);
      continue;
    }

    try {
      const qrBuffer = await QRCode.toBuffer(p.ticket_code, {
        type: 'png',
        width: 440,
        margin: 2,
        errorCorrectionLevel: 'H',
        color: {
          dark: '#0f172a',
          light: '#ffffff',
        },
      });
      const qrCid = `epass_qr_${p.ticket_code.replace(/[^a-zA-Z0-9_-]/g, '')}`;
      const epassHtml = buildEpassEmailHtml({
        participant: p,
        orderId: order.orderId,
        index: idx,
        total: order.participants.length,
        qrCid,
      });

      await mailCtx.transporter.sendMail({
        from: fromHeader,
        to: targetEmail,
        subject: `[E-Pass QR] ${EVENT_META.name} — ${p.ticket_code}`,
        html: epassHtml,
        attachments: [
          {
            filename: `qr-${p.ticket_code}.png`,
            content: qrBuffer,
            contentType: 'image/png',
            cid: qrCid,
          },
          {
            filename: `EPass_Cinepreneur2026_${p.ticket_code}.png`,
            content: qrBuffer,
            contentType: 'image/png',
          },
        ],
      });
      epassSentCount += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`Gagal kirim Email 2 (E-Pass ${p.ticket_code}): ${msg}`);
      console.error('[mailer] E-Pass email failed:', p.ticket_code, msg);
    }
  }

  return {
    ok: invoiceSent && epassSentCount === order.participants.length,
    configured: true,
    invoiceSent,
    epassSentCount,
    epassTotalCount: order.participants.length,
    errors,
    sentAt,
  };
}
