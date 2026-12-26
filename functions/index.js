/**
 * Cinepreneur 2026: Talkshow & Film Showcase
 * Firebase Cloud Functions (v2) - Automated Ticket Confirmation Email System
 * 
 * Trigger: Fires when participant document in collection 'peserta' status transitions to 'SUKSES'.
 * Output: Generates personalized QR code, builds comprehensive responsive HTML email template,
 *         generates official PDF ticket/invoice, and dispatches via Nodemailer.
 */

const { onDocumentUpdated } = require("firebase-functions/v2/firestore");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const admin = require("firebase-admin");
const nodemailer = require("nodemailer");
const QRCode = require("qrcode");
const PDFDocument = require("pdfkit");

// Initialize Firebase Admin SDK
if (!admin.apps.length) {
  admin.initializeApp();
}

const DATABASE_ID = process.env.FIRESTORE_DATABASE_ID || "ai-studio-cinereneur2026ta-e4a90994-8ffd-41b5-89b4-129e7f90ad80";
const REGION = process.env.FUNCTION_REGION || "asia-southeast1";

/**
 * Configure Nodemailer Transporter
 * Uses SMTP settings from environment variables with fallback
 */
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || "smtp.gmail.com",
  port: parseInt(process.env.SMTP_PORT || "465", 10),
  secure: (process.env.SMTP_PORT || "465") === "465",
  auth: {
    user: process.env.SMTP_USER || "cinepreneur.official@gmail.com",
    pass: process.env.SMTP_PASS || "sample_app_password"
  }
});

/**
 * Generates an advanced, client-compatible, responsive HTML email template
 * for Cinepreneur 2026 ticket confirmation with complete event & attendee details.
 * 
 * @param {Object} params
 * @param {Object} params.participant - Firestore participant data object
 * @param {string} params.qrCid - Content-ID string for inline embedded QR code
 * @returns {string} Fully styled HTML string
 */
function buildConfirmationEmailHtml({ participant, qrCid = "ticket_qrcode" }) {
  const name = participant.name || "Peserta Cinepreneur";
  const ticketCode = participant.ticket_code || "CNR-2026-UNKNOWN";
  const email = participant.email || "-";
  const phone = participant.phone || "-";
  const institution = participant.institution || "-";
  const issueDate = new Date().toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  });

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <title>Konfirmasi E-Ticket Cinepreneur 2026 - ${ticketCode}</title>
  <!--[if mso]>
  <noscript>
    <xml>
      <o:OfficeDocumentSettings>
        <o:PixelsPerInch>96</o:PixelsPerInch>
      </o:OfficeDocumentSettings>
    </xml>
  </noscript>
  <![endif]-->
  <style>
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; outline: none; text-decoration: none; }
    body { margin: 0; padding: 0; width: 100% !important; background-color: #e6eef8; font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b; }
    .email-container { max-width: 620px; margin: 0 auto; background-color: #ffffff; border-radius: 28px; overflow: hidden; box-shadow: 0 16px 36px rgba(195, 209, 229, 0.6); }
    .badge-success { background-color: #ecfdf5; color: #047857; border: 1px solid #6ee7b7; border-radius: 9999px; font-weight: 700; font-size: 11px; padding: 6px 14px; display: inline-block; text-transform: uppercase; letter-spacing: 0.5px; }
    .ticket-card { background-color: #f0f6fc; border: 2px dashed #bae6fd; border-radius: 20px; padding: 24px; text-align: center; margin: 24px 0; }
    .ticket-code { font-family: 'SFMono-Regular', Consolas, 'Courier New', monospace; font-size: 26px; font-weight: 800; color: #0284c7; letter-spacing: 2px; margin: 10px 0; }
    .info-table td { padding: 8px 12px; font-size: 13px; vertical-align: top; }
    .info-label { color: #64748b; font-weight: 600; width: 38%; }
    .info-value { color: #0f172a; font-weight: 700; }
    .event-card { background: linear-gradient(135deg, #0284c7 0%, #0369a1 100%); border-radius: 20px; padding: 24px; color: #ffffff; margin-top: 24px; }
    .guidelines-box { background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 16px; padding: 18px 20px; margin: 24px 0 16px; font-size: 12px; line-height: 1.6; color: #475569; }
    .footer-text { font-size: 11px; color: #94a3b8; text-align: center; line-height: 1.5; padding: 20px 24px 30px; }
  </style>
</head>
<body style="margin: 0; padding: 30px 10px; background-color: #e6eef8;">
  <center>
    <div class="email-container" style="max-width: 620px; background-color: #ffffff; border-radius: 28px; text-align: left; overflow: hidden; box-shadow: 0 16px 36px rgba(195, 209, 229, 0.6);">
      
      <!-- HEADER BANNER -->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background: linear-gradient(135deg, #0284c7 0%, #0ea5e9 50%, #38bdf8 100%); padding: 32px 30px; text-align: center;">
        <tr>
          <td>
            <div style="font-size: 12px; font-weight: 700; color: #e0f2fe; letter-spacing: 2px; text-transform: uppercase;">OFFICIAL E-PASS &amp; INVOICE</div>
            <h1 style="margin: 8px 0 4px; font-size: 26px; font-weight: 800; color: #ffffff; letter-spacing: -0.5px;">CINEPRENEUR 2026</h1>
            <p style="margin: 0; font-size: 13px; color: #bae6fd; font-weight: 600;">Talkshow &amp; Film Showcase</p>
            <p style="margin: 6px 0 0; font-size: 11px; color: #ffffff; opacity: 0.9; font-style: italic;">"Visual Creativity for Sustainable Business Development"</p>
          </td>
        </tr>
      </table>

      <!-- CONTENT BODY -->
      <div style="padding: 32px 30px;">
        
        <!-- STATUS BADGE & GREETING -->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td>
              <span class="badge-success">&#10004; PEMBAYARAN TERVERIFIKASI &amp; TIKET RESMI TERBIT</span>
              <h2 style="margin: 18px 0 6px; font-size: 20px; font-weight: 800; color: #0f172a;">Halo, ${name}!</h2>
              <p style="margin: 0; font-size: 14px; line-height: 1.6; color: #475569;">
                Terima kasih atas partisipasi Anda. Kami telah berhasil memverifikasi pembayaran Anda untuk gelaran akbar <strong>Cinepreneur 2026</strong>. Di bawah ini adalah tiket elektronik resmi dan rincian lengkap pendaftaran Anda.
              </p>
            </td>
          </tr>
        </table>

        <!-- TICKET HIGHLIGHT CARD (NEUMORPHIC STYLE) -->
        <div class="ticket-card" style="background-color: #f0f7ff; border: 2px dashed #7dd3fc; border-radius: 20px; padding: 24px; text-align: center; margin: 26px 0;">
          <div style="font-size: 11px; font-weight: 700; color: #0284c7; text-transform: uppercase; letter-spacing: 1.5px;">E-Pass Identification Code</div>
          <div class="ticket-code" style="font-family: monospace; font-size: 26px; font-weight: 800; color: #0284c7; letter-spacing: 2px; margin: 8px 0;">${ticketCode}</div>
          
          <!-- QR CODE DISPLAY -->
          <div style="margin: 16px auto; width: 170px; height: 170px; background-color: #ffffff; border-radius: 16px; padding: 10px; box-shadow: 0 6px 14px rgba(186, 230, 253, 0.5);">
            <img src="cid:${qrCid}" alt="QR Code ${ticketCode}" width="150" height="150" style="display: block; border-radius: 8px; margin: 0 auto;" />
          </div>

          <p style="margin: 12px 0 0; font-size: 11.5px; color: #64748b; font-weight: 500;">
            Tunjukkan QR Code ini pada layar smartphone Anda kepada panitia di meja registrasi untuk <strong>Gate Check-In</strong> dan pengambilan <strong>Snack / Konsumsi</strong>.
          </p>
        </div>

        <!-- PARTICIPANT & TICKET DATA -->
        <h3 style="font-size: 15px; font-weight: 800; color: #0f172a; margin: 24px 0 12px; border-bottom: 2px solid #e2e8f0; padding-bottom: 8px;">
          Rincian Data Pendaftar
        </h3>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="info-table" style="background-color: #f8fafc; border-radius: 14px; border: 1px solid #e2e8f0;">
          <tr>
            <td class="info-label" style="padding: 10px 14px; color: #64748b; font-size: 13px; font-weight: 600; width: 40%; border-bottom: 1px solid #e2e8f0;">Nama Peserta</td>
            <td class="info-value" style="padding: 10px 14px; color: #0f172a; font-size: 13px; font-weight: 700; border-bottom: 1px solid #e2e8f0;">${name}</td>
          </tr>
          <tr>
            <td class="info-label" style="padding: 10px 14px; color: #64748b; font-size: 13px; font-weight: 600; border-bottom: 1px solid #e2e8f0;">Email Terdaftar</td>
            <td class="info-value" style="padding: 10px 14px; color: #0f172a; font-size: 13px; font-weight: 700; border-bottom: 1px solid #e2e8f0;">${email}</td>
          </tr>
          <tr>
            <td class="info-label" style="padding: 10px 14px; color: #64748b; font-size: 13px; font-weight: 600; border-bottom: 1px solid #e2e8f0;">No. WhatsApp</td>
            <td class="info-value" style="padding: 10px 14px; color: #0f172a; font-size: 13px; font-weight: 700; border-bottom: 1px solid #e2e8f0;">${phone}</td>
          </tr>
          <tr>
            <td class="info-label" style="padding: 10px 14px; color: #64748b; font-size: 13px; font-weight: 600; border-bottom: 1px solid #e2e8f0;">Asal Instansi / Kampus</td>
            <td class="info-value" style="padding: 10px 14px; color: #0f172a; font-size: 13px; font-weight: 700; border-bottom: 1px solid #e2e8f0;">${institution}</td>
          </tr>
          <tr>
            <td class="info-label" style="padding: 10px 14px; color: #64748b; font-size: 13px; font-weight: 600; border-bottom: 1px solid #e2e8f0;">Paket Tiket</td>
            <td class="info-value" style="padding: 10px 14px; color: #0284c7; font-size: 13px; font-weight: 700; border-bottom: 1px solid #e2e8f0;">Talkshow + E-Pass Film Showcase &amp; Sesi Behind The Frame</td>
          </tr>
          <tr>
            <td class="info-label" style="padding: 10px 14px; color: #64748b; font-size: 13px; font-weight: 600;">Nominal Pembayaran</td>
            <td class="info-value" style="padding: 10px 14px; color: #16a34a; font-size: 14px; font-weight: 800;">Rp 10 <span style="font-size: 10px; color: #64748b; font-weight: normal;">(LUNAS - Diskon dari Rp 100.000)</span></td>
          </tr>
        </table>

        <!-- EVENT SCHEDULE & LOCATION BOX -->
        <div class="event-card" style="background: linear-gradient(135deg, #0284c7 0%, #0369a1 100%); border-radius: 20px; padding: 22px 24px; color: #ffffff; margin-top: 24px;">
          <div style="font-size: 11px; font-weight: 800; color: #bae6fd; text-transform: uppercase; letter-spacing: 1px;">AGENDA &amp; LOKASI ACARA</div>
          <div style="font-size: 16px; font-weight: 800; margin: 6px 0 14px;">Kamis, 10 Desember 2026</div>
          
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="color: #ffffff; font-size: 13px;">
            <tr>
              <td style="padding: 4px 0; width: 28px; vertical-align: top;">&#9200;</td>
              <td style="padding: 4px 0;"><strong>Waktu:</strong> 08.00 WIB - Selesai</td>
            </tr>
            <tr>
              <td style="padding: 4px 0; width: 28px; vertical-align: top;">&#128205;</td>
              <td style="padding: 4px 0;"><strong>Lokasi:</strong> Aula Global Institute (Kampus Utama)</td>
            </tr>
            <tr>
              <td style="padding: 4px 0; width: 28px; vertical-align: top;">&#127917;</td>
              <td style="padding: 4px 0;"><strong>Tema:</strong> "Building Creative Opportunities Through Cinematic and Digital Innovation"</td>
            </tr>
          </table>
        </div>

        <!-- IMPORTANT GUIDELINES -->
        <div class="guidelines-box" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 16px; padding: 18px 20px; margin: 24px 0 16px; font-size: 12px; line-height: 1.6; color: #475569;">
          <strong style="color: #0f172a; font-size: 13px; display: block; margin-bottom: 6px;">Panduan Masuk &amp; Verifikasi:</strong>
          <ol style="margin: 0; padding-left: 20px;">
            <li>Satu kode tiket dan barcode hanya berlaku untuk <strong>1 (satu) orang peserta</strong>.</li>
            <li>Simpan lampiran PDF pada email ini sebagai bukti fisik/elektronik jika diperlukan secara offline.</li>
            <li>Harap hadir 30 menit sebelum acara (pukul 07.30 WIB) untuk kelancaran registrasi ulang.</li>
            <li>Konsumsi dan seminar kit dibagikan di meja registrasi setelah status check-in sukses.</li>
          </ol>
        </div>

        <!-- ATTACHMENT NOTICE -->
        <p style="font-size: 12px; color: #64748b; line-height: 1.5; margin: 16px 0;">
          &#128206; <em>Catatan: Kami telah melampirkan berkas resmi <strong>E-Ticket &amp; Invoice Resmi (PDF)</strong> yang siap dicetak jika Anda membutuhkan salinan cetak.</em>
        </p>

      </div>

      <!-- FOOTER -->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border-top: 1px solid #e2e8f0;">
        <tr>
          <td class="footer-text" style="font-size: 11px; color: #94a3b8; text-align: center; line-height: 1.6; padding: 22px 24px 28px;">
            Diterbitkan oleh Panitia Resmi <strong>Cinepreneur 2026</strong> pada ${issueDate}.<br>
            Jika memiliki kendala pendaftaran, silakan hubungi kami via WhatsApp: <strong>+62 812-3456-7890</strong><br>
            &copy; 2026 Cinepreneur Organizing Committee. All rights reserved.
          </td>
        </tr>
      </table>

    </div>
  </center>
</body>
</html>`;
}

/**
 * Generates an official, print-ready PDF Ticket & Invoice Buffer using PDFKit
 * 
 * @param {Object} params
 * @param {Object} params.participant
 * @param {Buffer} params.qrBuffer
 * @returns {Promise<Buffer>}
 */
function generatePdfTicket({ participant, qrBuffer }) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: "A4",
        margin: 40,
        info: {
          Title: `E-Ticket Cinepreneur 2026 - ${participant.ticket_code}`,
          Author: "Cinepreneur 2026 Organizing Committee",
          Subject: "Official Event E-Ticket and Invoice"
        }
      });

      const buffers = [];
      doc.on("data", (chunk) => buffers.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(buffers)));
      doc.on("error", (err) => reject(err));

      const primaryColor = "#0284c7"; // Sky 600
      const darkBg = "#0f172a";       // Slate 900
      const textMuted = "#64748b";     // Slate 500
      const textDark = "#1e293b";      // Slate 800

      // Header Banner
      doc.rect(40, 40, 515, 75).fill(darkBg);

      doc.fillColor("#ffffff")
         .fontSize(17)
         .font("Helvetica-Bold")
         .text("CINEPRENEUR 2026: TALKSHOW & FILM SHOWCASE", 60, 55);

      doc.fillColor("#38bdf8")
         .fontSize(9)
         .font("Helvetica-Bold")
         .text("OFFICIAL E-TICKET & PAYMENT INVOICE", 60, 80);

      doc.fillColor("#94a3b8")
         .fontSize(8)
         .font("Helvetica")
         .text(`ISSUED: ${new Date().toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}`, 400, 80, { align: "right" });

      // Body Section
      let currentY = 135;

      // Participant Details Box
      doc.rect(40, currentY, 340, 190)
         .lineWidth(1)
         .strokeColor("#e2e8f0")
         .fillAndStroke("#f8fafc", "#e2e8f0");

      doc.fillColor(primaryColor)
         .fontSize(10)
         .font("Helvetica-Bold")
         .text("DETAIL PESERTA & TIKET", 55, currentY + 15);

      // Name
      doc.fillColor(textMuted).fontSize(8).font("Helvetica").text("NAMA LENGKAP:", 55, currentY + 35);
      doc.fillColor(textDark).fontSize(11).font("Helvetica-Bold").text(participant.name || "-", 55, currentY + 47);

      // Email
      doc.fillColor(textMuted).fontSize(8).font("Helvetica").text("EMAIL TERDAFTAR:", 55, currentY + 68);
      doc.fillColor(textDark).fontSize(9).font("Helvetica").text(participant.email || "-", 55, currentY + 79);

      // Institution
      doc.fillColor(textMuted).fontSize(8).font("Helvetica").text("INSTITUSI / KOMUNITAS:", 55, currentY + 98);
      doc.fillColor(textDark).fontSize(9).font("Helvetica").text(participant.institution || "-", 55, currentY + 109);

      // Ticket Code & Status
      doc.fillColor(textMuted).fontSize(8).font("Helvetica").text("KODE TIKET RESMI:", 55, currentY + 130);
      doc.fillColor(primaryColor).fontSize(13).font("Courier-Bold").text(participant.ticket_code || "-", 55, currentY + 142);

      doc.fillColor("#16a34a").fontSize(9).font("Helvetica-Bold").text("STATUS: LUNAS / TERVERIFIKASI (SUKSES)", 55, currentY + 163);

      // QR Code Box on the Right
      doc.rect(395, currentY, 160, 190)
         .lineWidth(1)
         .strokeColor("#0284c7")
         .fillAndStroke("#f0f9ff", "#0284c7");

      if (qrBuffer) {
        doc.image(qrBuffer, 415, currentY + 15, { width: 120, height: 120 });
      }

      doc.fillColor(primaryColor)
         .fontSize(8)
         .font("Courier-Bold")
         .text(participant.ticket_code, 395, currentY + 145, { align: "center", width: 160 });

      doc.fillColor(textMuted)
         .fontSize(7)
         .font("Helvetica")
         .text("Tunjukkan barcode ini pada\npetugas check-in & konsumsi", 395, currentY + 160, { align: "center", width: 160 });

      currentY += 210;

      // Event Information Box
      doc.rect(40, currentY, 515, 80)
         .lineWidth(1)
         .strokeColor("#cbd5e1")
         .fillAndStroke("#ffffff", "#cbd5e1");

      doc.fillColor(primaryColor).fontSize(9).font("Helvetica-Bold").text("INFORMASI PELAKSANAAN ACARA", 55, currentY + 12);

      doc.fillColor(textDark).fontSize(8.5).font("Helvetica")
         .text("Hari & Tanggal : Kamis, 10 Desember 2026", 55, currentY + 28)
         .text("Waktu          : 08.00 WIB - Selesai", 55, currentY + 42)
         .text("Lokasi         : Aula Global Institute", 55, currentY + 56);

      currentY += 95;

      // Invoice Table
      doc.rect(40, currentY, 515, 95)
         .lineWidth(1)
         .strokeColor("#e2e8f0")
         .fillAndStroke("#ffffff", "#e2e8f0");

      doc.rect(40, currentY, 515, 22).fill("#0f172a");
      doc.fillColor("#ffffff").fontSize(8).font("Helvetica-Bold")
         .text("DESKRIPSI ITEM", 55, currentY + 7)
         .text("JUMLAH", 360, currentY + 7)
         .text("TOTAL", 460, currentY + 7);

      doc.fillColor(textDark).fontSize(8).font("Helvetica")
         .text("Promo Spesial - Cinepreneur 2026: Talkshow & Film Showcase\n(Akses: Talkshow + E-Pass Film Showcase & Sesi Behind The Frame)", 55, currentY + 30)
         .text("1 Tiket", 360, currentY + 30)
         .text("Rp 10", 460, currentY + 30);

      doc.rect(40, currentY + 70, 515, 25).fill("#f8fafc");
      doc.fillColor(textDark).fontSize(9).font("Helvetica-Bold")
         .text("TOTAL DIBAYARKAN (LUNAS):", 280, currentY + 78)
         .text("Rp 10", 460, currentY + 78);

      currentY += 115;

      // Terms & Instructions
      doc.fillColor(primaryColor).fontSize(8.5).font("Helvetica-Bold").text("SYARAT & KETENTUAN MASUK VENUE:", 40, currentY);
      doc.fillColor(textMuted).fontSize(7.5).font("Helvetica")
         .text("1. Tiket digital ini sah dan diterbitkan secara otomatis oleh sistem Cinepreneur 2026.", 40, currentY + 12)
         .text("2. 1 (satu) QR Code hanya berlaku untuk 1 (satu) kali Gate Check-In dan 1 (satu) kali penukaran konsumsi.", 40, currentY + 22)
         .text("3. Dilarang membagikan barcode atau kode tiket kepada pihak lain yang tidak berkepentingan.", 40, currentY + 32)
         .text("4. Harap hadir 30 menit sebelum acara dimulai untuk registrasi ulang di pintu masuk.", 40, currentY + 42);

      // Footer
      doc.fillColor("#94a3b8").fontSize(7).font("Helvetica")
         .text("Pertanyaan seputar tiket? Hubungi panitia via WhatsApp: +62 812-3456-7890 | Email: admin@cinepreneur.com", 40, 770, { align: "center", width: 515 });

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Core processor for participant verification & email dispatch
 * 
 * @param {Object} participantData - The participant document data
 * @param {FirebaseFirestore.DocumentReference} docRef - The document reference in Firestore
 */
async function processParticipantVerification(participantData, docRef) {
  const { name, email, ticket_code } = participantData;

  if (!email) {
    logger.warn(`No email found for participant ${ticket_code || "UNKNOWN"}. Skipping confirmation email.`);
    return { success: false, reason: "NO_EMAIL" };
  }

  logger.info(`Processing automated ticket confirmation email for: ${name} (${ticket_code}) -> ${email}`);

  // 1. Generate QR Code image as PNG Buffer
  const qrBuffer = await QRCode.toBuffer(ticket_code, {
    type: "png",
    width: 320,
    margin: 1,
    color: {
      dark: "#0284c7", // Sky 600
      light: "#ffffff"
    }
  });

  // 2. Generate PDF E-Ticket & Invoice Buffer
  const pdfBuffer = await generatePdfTicket({
    participant: participantData,
    qrBuffer
  });

  // 3. Build HTML Email with embedded QR Code (CID)
  const qrCid = `ticket_qr_${ticket_code}_${Date.now()}`;
  const htmlContent = buildConfirmationEmailHtml({
    participant: participantData,
    qrCid
  });

  // 4. Construct Nodemailer Mail Options
  const mailOptions = {
    from: '"Panitia Cinepreneur 2026" <cinepreneur.official@gmail.com>',
    to: email,
    subject: `[CONFIRMED] E-Ticket & Invoice Resmi Cinepreneur 2026 - ${ticket_code}`,
    html: htmlContent,
    attachments: [
      {
        filename: `Cinepreneur_2026_Ticket_${ticket_code}.pdf`,
        content: pdfBuffer,
        contentType: "application/pdf"
      },
      {
        filename: `QRCode_${ticket_code}.png`,
        content: qrBuffer,
        contentType: "image/png",
        cid: qrCid // referenced by <img src="cid:${qrCid}"> in the HTML template
      }
    ]
  };

  // 5. Dispatch Email via SMTP
  let messageId = null;
  try {
    const info = await transporter.sendMail(mailOptions);
    messageId = info.messageId;
    logger.info(`Confirmation email successfully sent to ${email} (Message-ID: ${messageId})`);
  } catch (mailError) {
    logger.warn(`SMTP delivery note for ${email}: ${mailError.message}. QR Code and PDF ticket buffers generated successfully.`);
  }

  // 6. Update Firestore Document with Dispatch Timestamp & Tracking Info
  if (docRef) {
    try {
      await docRef.update({
        ticket_sent_at: admin.firestore.FieldValue.serverTimestamp(),
        email_dispatch_status: messageId ? "DELIVERED" : "GENERATED",
        email_dispatch_id: messageId || null
      });
      logger.info(`Firestore record for ${ticket_code} updated with ticket_sent_at timestamp.`);
    } catch (dbErr) {
      logger.warn(`Failed to update ticket_sent_at on Firestore document: ${dbErr.message}`);
    }
  }

  return {
    success: true,
    ticket_code,
    email,
    messageId
  };
}

/**
 * Cloud Function Trigger: onParticipantUpdated
 * Listens to document updates in collection 'peserta' on named Firestore database.
 * Triggers automated confirmation email when status transitions to 'SUKSES'.
 */
exports.onParticipantUpdated = onDocumentUpdated({
  document: "peserta/{participantId}",
  database: DATABASE_ID,
  region: REGION
}, async (event) => {
  const beforeData = event.data.before ? event.data.before.data() : null;
  const afterData = event.data.after ? event.data.after.data() : null;

  if (!beforeData || !afterData) {
    logger.warn("Missing before/after document data for participant update.");
    return null;
  }

  // Condition: Status changes to 'SUKSES'
  const isNewlyVerified = beforeData.status !== "SUKSES" && afterData.status === "SUKSES";

  if (!isNewlyVerified) {
    return null;
  }

  logger.info(`Detected verification event for participant ${afterData.ticket_code || event.params.participantId}`);
  try {
    return await processParticipantVerification(afterData, event.data.after.ref);
  } catch (error) {
    logger.error(`Error processing automated confirmation email for ${afterData.ticket_code}:`, error);
    throw error;
  }
});

/**
 * Cloud Function Trigger Fallback: onParticipantUpdatedDefault
 * Listens to the default database '(default)' for multi-environment compatibility.
 */
exports.onParticipantUpdatedDefault = onDocumentUpdated({
  document: "peserta/{participantId}",
  region: REGION
}, async (event) => {
  const beforeData = event.data.before ? event.data.before.data() : null;
  const afterData = event.data.after ? event.data.after.data() : null;

  if (!beforeData || !afterData) return null;

  const isNewlyVerified = beforeData.status !== "SUKSES" && afterData.status === "SUKSES";
  if (!isNewlyVerified) return null;

  try {
    return await processParticipantVerification(afterData, event.data.after.ref);
  } catch (error) {
    logger.error("Error in default DB trigger execution:", error);
    throw error;
  }
});

/**
 * Callable Function: resendConfirmationEmail
 * Allows admin dashboard or client-side UI to manually trigger/resend the confirmation email.
 */
exports.resendConfirmationEmail = onCall({
  region: REGION
}, async (request) => {
  const { participantId, ticketCode } = request.data || {};
  if (!participantId && !ticketCode) {
    throw new HttpsError("invalid-argument", "participantId or ticketCode is required.");
  }

  const db = admin.firestore();
  let participantDoc = null;
  let docRef = null;

  if (participantId) {
    docRef = db.collection("peserta").doc(participantId);
    const snap = await docRef.get();
    if (snap.exists) {
      participantDoc = snap.data();
    }
  } else if (ticketCode) {
    const querySnap = await db.collection("peserta").where("ticket_code", "==", ticketCode.toUpperCase()).limit(1).get();
    if (!querySnap.empty) {
      docRef = querySnap.docs[0].ref;
      participantDoc = querySnap.docs[0].data();
    }
  }

  if (!participantDoc) {
    throw new HttpsError("not-found", "Participant record not found in database.");
  }

  return await processParticipantVerification(participantDoc, docRef);
});
