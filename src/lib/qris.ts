/**
 * QRIS Dinamis Converter & EMVCo TLV Validator
 * Based on https://github.com/verssache/qris-dinamis
 *
 * Converts a static Indonesian QRIS payload (Tag 01 = "11") into a dynamic
 * QRIS payload (Tag 01 = "12") with an embedded exact transaction amount
 * (Tag 54), optional service fee (Tags 55/56/57), and recalculated
 * CRC16-CCITT checksum (Tag 63).
 */

export const OFFICIAL_STATIC_QRIS =
  '00020101021126570011ID.DANA.WWW011893600915391247807102099124780710303UMI51440014ID.CO.QRIS.WWW0215ID10254055177290303UMI5204599953033605802ID5914Hafidz digital6014Kab. Tangerang610515571630480AB';

const viteBaseUrl =
  typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL
    ? import.meta.env.BASE_URL
    : '/';

export const OFFICIAL_QRIS_IMAGE_PATH =
  `${viteBaseUrl}assets/aistudio/qr_ID1025405517729_15.10.26_1792069034_1792069034201_9b6ce53a.jpeg`;

export type QrisFeeType = 'rupiah' | 'percent';

export interface QrisConvertOptions {
  /** Nominal tagihan dalam Rupiah (bilangan bulat positif). */
  amount: number;
  /** Biaya layanan opsional (default: tidak ada). */
  fee?: {
    type: QrisFeeType;
    value: number;
  };
}

export interface QrisMerchantInfo {
  merchantName: string;
  merchantCity: string;
  postalCode: string;
  nmid: string;
  acquirer: string;
  countryCode: string;
  currencyCode: string;
  pointOfInitiation: '11' | '12' | string;
  amount: number | null;
  crc: string;
  isValidCrc: boolean;
}

export interface TlvNode {
  tag: string;
  length: number;
  value: string;
}

/**
 * Calculates CRC16-CCITT (polynomial 0x1021, initial value 0xFFFF)
 * matching verssache/qris-dinamis and the EMVCo QR Code Specification.
 */
export function convertCRC16(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Parses an EMVCo TLV (Tag-Length-Value) string into ordered nodes.
 */
export function parseTlv(qris: string): TlvNode[] {
  const nodes: TlvNode[] = [];
  let cursor = 0;
  while (cursor + 4 <= qris.length) {
    const tag = qris.slice(cursor, cursor + 2);
    const lenStr = qris.slice(cursor + 2, cursor + 4);
    const length = Number.parseInt(lenStr, 10);
    if (!Number.isFinite(length) || length < 0 || cursor + 4 + length > qris.length) {
      break;
    }
    const value = qris.slice(cursor + 4, cursor + 4 + length);
    nodes.push({ tag, length, value });
    cursor += 4 + length;
  }
  return nodes;
}

/**
 * Formats a single EMVCo TLV field.
 */
function formatTlv(tag: string, value: string): string {
  const len = value.length.toString().padStart(2, '0');
  return `${tag}${len}${value}`;
}

/**
 * Validates the CRC16-CCITT checksum of any QRIS string.
 */
export function verifyQrisCrc(qris: string): boolean {
  const clean = qris.trim();
  if (clean.length < 10) return false;
  const crcTagIndex = clean.lastIndexOf('6304');
  if (crcTagIndex === -1 || crcTagIndex + 8 !== clean.length) return false;
  const body = clean.slice(0, crcTagIndex + 4);
  const actualCrc = clean.slice(crcTagIndex + 4).toUpperCase();
  return convertCRC16(body) === actualCrc;
}

/**
 * Extracts merchant & transaction details from a QRIS payload.
 */
export function parseQrisInfo(qris: string): QrisMerchantInfo {
  const clean = qris.trim();
  const nodes = parseTlv(clean);
  const map = new Map<string, string>();
  for (const node of nodes) {
    map.set(node.tag, node.value);
  }

  let nmid = '';
  const tag51 = map.get('51');
  if (tag51) {
    const sub51 = parseTlv(tag51);
    const nmidNode = sub51.find((n) => n.tag === '02');
    if (nmidNode) nmid = nmidNode.value;
  }

  let acquirer = '';
  const tag26 = map.get('26');
  if (tag26) {
    const sub26 = parseTlv(tag26);
    const domainNode = sub26.find((n) => n.tag === '00');
    if (domainNode) acquirer = domainNode.value;
  }

  const amountStr = map.get('54');
  const parsedAmount = amountStr ? Number(amountStr) : null;

  return {
    merchantName: map.get('59') || 'Merchant',
    merchantCity: map.get('60') || '',
    postalCode: map.get('61') || '',
    nmid,
    acquirer,
    countryCode: map.get('58') || 'ID',
    currencyCode: map.get('53') || '360',
    pointOfInitiation: map.get('01') || '',
    amount: parsedAmount !== null && Number.isFinite(parsedAmount) ? parsedAmount : null,
    crc: map.get('63') || '',
    isValidCrc: verifyQrisCrc(clean),
  };
}

/**
 * Converts a static QRIS payload to a dynamic QRIS payload with exact locked amount.
 * Follows the verssache/qris-dinamis logic with strict TLV tag ordering so that
 * existing Tag 54/55/56/57 values are cleanly replaced without corrupting checksums.
 */
export function convertStaticToDynamicQris(
  staticQris: string,
  options: QrisConvertOptions
): string {
  const clean = staticQris.trim();
  if (!clean || !clean.startsWith('000201')) {
    throw new Error('Format QRIS statis tidak valid.');
  }

  const amountInt = Math.round(options.amount);
  if (!Number.isFinite(amountInt) || amountInt <= 0) {
    throw new Error('Nominal transaksi QRIS harus lebih dari 0.');
  }

  if (amountInt > 100_000_000) {
    throw new Error('Nominal transaksi melebihi batas maksimum QRIS.');
  }

  // Strip trailing CRC16 value if present
  const withoutCrc = clean.includes('6304')
    ? clean.slice(0, clean.lastIndexOf('6304'))
    : clean.slice(0, -4);

  const nodes = parseTlv(withoutCrc);
  if (nodes.length === 0) {
    throw new Error('Gagal membaca struktur TLV pada QRIS.');
  }

  // Remove old dynamic fields (amount, convenience fee, old CRC)
  const filtered = nodes.filter(
    (node) => !['54', '55', '56', '57', '63'].includes(node.tag)
  );

  // Switch Point of Initiation Method (Tag 01): "11" (Static) -> "12" (Dynamic)
  const updated: TlvNode[] = filtered.map((node) => {
    if (node.tag === '01') {
      return { tag: '01', length: 2, value: '12' };
    }
    return node;
  });

  // Build Tag 54 (Transaction Amount) & optional fee tags (55/56/57)
  const dynamicTags: TlvNode[] = [
    { tag: '54', length: String(amountInt).length, value: String(amountInt) },
  ];

  if (options.fee && options.fee.value > 0) {
    if (options.fee.type === 'rupiah') {
      const feeVal = String(Math.round(options.fee.value));
      dynamicTags.push({ tag: '55', length: 2, value: '02' });
      dynamicTags.push({ tag: '56', length: feeVal.length, value: feeVal });
    } else if (options.fee.type === 'percent') {
      const feeVal = String(options.fee.value);
      dynamicTags.push({ tag: '55', length: 2, value: '03' });
      dynamicTags.push({ tag: '57', length: feeVal.length, value: feeVal });
    }
  }

  // Insert dynamic tags directly before Country Code (Tag 58), matching verssache/qris-dinamis
  const insertIdx = updated.findIndex((n) => n.tag === '58');
  if (insertIdx >= 0) {
    updated.splice(insertIdx, 0, ...dynamicTags);
  } else {
    updated.push(...dynamicTags);
  }

  const body = updated.map((n) => formatTlv(n.tag, n.value)).join('') + '6304';
  const crc = convertCRC16(body);
  return body + crc;
}

/**
 * Convenience helper using the official Cinepreneur 2026 static QRIS (Hafidz digital).
 */
export function generateCinepreneurDynamicQris(
  amount: number,
  fee?: QrisConvertOptions['fee']
): { qrisString: string; info: QrisMerchantInfo } {
  const qrisString = convertStaticToDynamicQris(OFFICIAL_STATIC_QRIS, { amount, fee });
  return {
    qrisString,
    info: parseQrisInfo(qrisString),
  };
}
