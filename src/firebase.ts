/**
 * Cinepreneur 2026 Talkshow - Real-Time Firebase Firestore Service
 * Connects directly to project: imagined-wallaby-t6tvw
 * Database ID: ai-studio-cinereneur2026ta-e4a90994-8ffd-41b5-89b4-129e7f90ad80
 * Enables instantaneous real-time multi-device synchronization via onSnapshot
 */

import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  onSnapshot,
  serverTimestamp,
  getDocs,
  getDocFromServer,
  writeBatch,
  Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export interface ParticipantDoc {
  id: string;
  name: string;
  email: string;
  phone: string;
  institution: string;
  payment_proof_url: string;
  payment_method?: 'QRIS_DINAMIS' | 'BANK_TRANSFER';
  order_id?: string;
  ticket_price?: number;
  status: 'PENDING' | 'SUKSES' | 'DITOLAK';
  check_in: boolean;
  food_taken: boolean;
  ticket_code: string;
  createdAt: string;
  check_in_time?: string;
  food_taken_time?: string;
  updatedAt?: string;
  paid_at?: string;
  payment_ref?: string;
  ticket_sent_at?: any;
  email_dispatch_status?: 'PENDING' | 'GENERATED' | 'DELIVERED' | 'FAILED';
  email_dispatch_id?: string;
}

export interface OrderDoc {
  id: string;
  order_id: string;
  buyer_email: string;
  buyer_name: string;
  quantity: number;
  unit_price: number;
  base_amount: number;
  unique_code: number;
  total_amount: number;
  payment_method: 'QRIS_DINAMIS' | 'BANK_TRANSFER';
  qris_string?: string;
  merchant_name?: string;
  merchant_nmid?: string;
  ticket_codes: string[];
  status: 'PENDING' | 'PAID' | 'EXPIRED' | 'CANCELLED';
  paid_at?: string;
  paid_source?: 'WEBHOOK' | 'MUTATION_API' | 'ADMIN_MANUAL' | 'SANDBOX_TEST';
  payment_ref?: string;
  expires_at?: string;
  createdAt: string;
  updatedAt?: string;
}

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const PARTICIPANTS_COL = 'peserta';
const ORDERS_COL = 'orders';
const LOCAL_STORAGE_KEY = 'cinepreneur_peserta_db';
const LOCAL_ORDERS_KEY = 'cinepreneur_orders_db';

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

function normalizeCreatedAt(raw: unknown): string {
  if (raw && typeof (raw as { toDate?: () => Date }).toDate === 'function') {
    return (raw as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof raw === 'string' && raw.length > 0) return raw;
  return new Date().toISOString();
}

function mapParticipantDoc(id: string, data: Record<string, any>): ParticipantDoc {
  return {
    id,
    name: data.name || '',
    email: data.email || '',
    phone: data.phone || '',
    institution: data.institution || '',
    payment_proof_url: data.payment_proof_url || '',
    payment_method: data.payment_method,
    order_id: data.order_id,
    ticket_price: typeof data.ticket_price === 'number' ? data.ticket_price : undefined,
    status: data.status || 'PENDING',
    check_in: Boolean(data.check_in),
    food_taken: Boolean(data.food_taken),
    ticket_code: data.ticket_code || '',
    createdAt: normalizeCreatedAt(data.createdAt),
    check_in_time: data.check_in_time,
    food_taken_time: data.food_taken_time,
    updatedAt: data.updatedAt,
    paid_at: data.paid_at,
    payment_ref: data.payment_ref,
    ticket_sent_at: data.ticket_sent_at,
    email_dispatch_status: data.email_dispatch_status,
    email_dispatch_id: data.email_dispatch_id,
  };
}

function mapOrderDoc(id: string, data: Record<string, any>): OrderDoc {
  return {
    id,
    order_id: data.order_id || id,
    buyer_email: data.buyer_email || '',
    buyer_name: data.buyer_name || '',
    quantity: Number(data.quantity || 1),
    unit_price: Number(data.unit_price || 10),
    base_amount: Number(data.base_amount || 10),
    unique_code: Number(data.unique_code || 0),
    total_amount: Number(data.total_amount || 10),
    payment_method: data.payment_method || 'QRIS_DINAMIS',
    qris_string: data.qris_string || '',
    merchant_name: data.merchant_name || '',
    merchant_nmid: data.merchant_nmid || '',
    ticket_codes: Array.isArray(data.ticket_codes) ? data.ticket_codes : [],
    status: data.status || 'PENDING',
    paid_at: data.paid_at,
    paid_source: data.paid_source,
    payment_ref: data.payment_ref,
    expires_at: data.expires_at,
    createdAt: normalizeCreatedAt(data.createdAt),
    updatedAt: data.updatedAt,
  };
}

/**
 * Real-time subscription to ALL participants (bounded for quota efficiency).
 */
export function subscribeToParticipants(
  onUpdate: (participants: ParticipantDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, PARTICIPANTS_COL), limit(300));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: ParticipantDoc[] = [];
      snapshot.forEach((d) => {
        list.push(mapParticipantDoc(d.id, d.data()));
      });
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(list));
      } catch {}

      onUpdate(list);
    },
    (err) => {
      console.warn('Realtime onSnapshot warning:', err);
      if (onError) onError(err);
      try {
        const local = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || '[]');
        if (local.length > 0) onUpdate(local);
      } catch {}
    }
  );
}

/**
 * Real-time subscription to ALL payment orders (bounded for quota efficiency).
 */
export function subscribeToOrders(
  onUpdate: (orders: OrderDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, ORDERS_COL), limit(200));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: OrderDoc[] = [];
      snapshot.forEach((d) => {
        list.push(mapOrderDoc(d.id, d.data()));
      });
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      try {
        localStorage.setItem(LOCAL_ORDERS_KEY, JSON.stringify(list));
      } catch {}

      onUpdate(list);
    },
    (err) => {
      console.warn('Realtime orders onSnapshot warning:', err);
      if (onError) onError(err);
      try {
        const local = JSON.parse(localStorage.getItem(LOCAL_ORDERS_KEY) || '[]');
        if (local.length > 0) onUpdate(local);
      } catch {}
    }
  );
}

/**
 * Real-time subscription to a single order document.
 */
export function subscribeToOrderById(
  orderId: string,
  onUpdate: (order: OrderDoc | null) => void
): Unsubscribe {
  const ref = doc(db, ORDERS_COL, orderId);
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        onUpdate(mapOrderDoc(snap.id, snap.data()));
      } else {
        onUpdate(null);
      }
    },
    (err) => {
      console.warn('Realtime order lookup warning:', err);
      try {
        const local: OrderDoc[] = JSON.parse(localStorage.getItem(LOCAL_ORDERS_KEY) || '[]');
        onUpdate(local.find((o) => o.order_id === orderId) || null);
      } catch {
        onUpdate(null);
      }
    }
  );
}

/**
 * Real-time subscription to participants matching an email address (returns ALL group tickets).
 */
export function subscribeToParticipantByEmail(
  email: string,
  onUpdate: (participant: ParticipantDoc | null) => void
): Unsubscribe {
  return subscribeToParticipantsBySearch(email, (list) => {
    onUpdate(list[0] || null);
  });
}

/**
 * Real-time search by email, order code (ORD-2026-...), or ticket code (CNR-2026-...).
 * Returns ALL matching participant tickets so group buyers immediately see every QR pass.
 */
export function subscribeToParticipantsBySearch(
  rawQuery: string,
  onUpdate: (participants: ParticipantDoc[]) => void
): Unsubscribe {
  const trimmed = rawQuery.trim();
  const upper = trimmed.toUpperCase();
  const lower = trimmed.toLowerCase();
  const colRef = collection(db, PARTICIPANTS_COL);

  let q;
  if (upper.startsWith('ORD-')) {
    q = query(colRef, where('order_id', '==', upper), limit(20));
  } else if (upper.startsWith('CNR-')) {
    q = query(colRef, where('ticket_code', '==', upper), limit(10));
  } else {
    q = query(colRef, where('email', '==', lower), limit(20));
  }

  return onSnapshot(
    q,
    (snapshot) => {
      const results: ParticipantDoc[] = [];
      snapshot.forEach((d) => {
        results.push(mapParticipantDoc(d.id, d.data()));
      });
      results.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      onUpdate(results);
    },
    (err) => {
      console.warn('Realtime search onSnapshot error:', err);
      try {
        const local: ParticipantDoc[] = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || '[]');
        const found = local.filter((p) => {
          if (upper.startsWith('ORD-')) return (p.order_id || '').toUpperCase() === upper;
          if (upper.startsWith('CNR-')) return (p.ticket_code || '').toUpperCase() === upper;
          return (p.email || '').toLowerCase() === lower;
        });
        onUpdate(found);
      } catch {
        onUpdate([]);
      }
    }
  );
}

/**
 * Real-time query to get participant by ticket code (CNR-2026-XXXXX)
 */
export async function getParticipantByTicketCodeLive(code: string): Promise<ParticipantDoc | null> {
  const cleanCode = code.trim().toUpperCase();
  try {
    const q = query(collection(db, PARTICIPANTS_COL), where('ticket_code', '==', cleanCode), limit(1));
    const snap = await getDocs(q);
    if (!snap.empty) {
      const d = snap.docs[0];
      return mapParticipantDoc(d.id, d.data());
    }
  } catch (e) {
    console.warn('Live fetch error, falling back:', e);
  }

  try {
    const local: ParticipantDoc[] = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || '[]');
    return local.find((p) => (p.ticket_code || '').toUpperCase() === cleanCode) || null;
  } catch {
    return null;
  }
}

/**
 * Atomically creates a parent order document and ALL participant ticket documents (1..10)
 * so every person in a group purchase immediately gets their own unique QR E-Pass ticket code.
 */
export async function createOrderAndParticipantsLive(params: {
  order: Omit<OrderDoc, 'id' | 'createdAt'>;
  participants: Array<{
    name: string;
    email: string;
    phone: string;
    institution: string;
    ticket_code: string;
    payment_proof_url?: string;
  }>;
}): Promise<{ order: OrderDoc; participants: ParticipantDoc[] }> {
  const nowIso = new Date().toISOString();
  const orderId = params.order.order_id;

  const createdOrder: OrderDoc = {
    id: orderId,
    ...params.order,
    createdAt: nowIso,
  };

  const createdParticipants: ParticipantDoc[] = params.participants.map((p) => ({
    id: p.ticket_code,
    name: p.name.trim(),
    email: p.email.trim().toLowerCase(),
    phone: p.phone.trim(),
    institution: p.institution.trim(),
    payment_proof_url: p.payment_proof_url || '',
    payment_method: params.order.payment_method,
    order_id: orderId,
    ticket_price: params.order.unit_price,
    status: 'PENDING',
    check_in: false,
    food_taken: false,
    ticket_code: p.ticket_code,
    createdAt: nowIso,
  }));

  try {
    const batch = writeBatch(db);
    const orderRef = doc(db, ORDERS_COL, orderId);
    batch.set(orderRef, {
      order_id: createdOrder.order_id,
      buyer_email: createdOrder.buyer_email,
      buyer_name: createdOrder.buyer_name,
      quantity: createdOrder.quantity,
      unit_price: createdOrder.unit_price,
      base_amount: createdOrder.base_amount,
      unique_code: createdOrder.unique_code,
      total_amount: createdOrder.total_amount,
      payment_method: createdOrder.payment_method,
      qris_string: createdOrder.qris_string || '',
      merchant_name: createdOrder.merchant_name || '',
      merchant_nmid: createdOrder.merchant_nmid || '',
      ticket_codes: createdOrder.ticket_codes,
      status: 'PENDING',
      expires_at: createdOrder.expires_at || '',
      createdAt: serverTimestamp(),
    });

    for (const p of createdParticipants) {
      const pRef = doc(db, PARTICIPANTS_COL, p.ticket_code);
      batch.set(pRef, {
        name: p.name,
        email: p.email,
        phone: p.phone,
        institution: p.institution,
        payment_proof_url: p.payment_proof_url || '',
        payment_method: p.payment_method || 'QRIS_DINAMIS',
        order_id: orderId,
        ticket_price: p.ticket_price ?? params.order.unit_price,
        status: 'PENDING',
        check_in: false,
        food_taken: false,
        ticket_code: p.ticket_code,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    console.warn('Firestore batch create warning (saving local fallback):', error);
    // Still cache locally so UI remains usable if offline
    try {
      const localOrders: OrderDoc[] = JSON.parse(localStorage.getItem(LOCAL_ORDERS_KEY) || '[]');
      localOrders.unshift(createdOrder);
      localStorage.setItem(LOCAL_ORDERS_KEY, JSON.stringify(localOrders));

      const localParticipants: ParticipantDoc[] = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || '[]');
      localStorage.setItem(
        LOCAL_STORAGE_KEY,
        JSON.stringify([...createdParticipants, ...localParticipants])
      );
    } catch {}
    // Surface detailed context for diagnosing rule errors without crashing checkout
    try {
      handleFirestoreError(error, OperationType.WRITE, `${ORDERS_COL}/${orderId}`);
    } catch {
      // Keep fallback operational for transient offline environments
    }
  }

  return { order: createdOrder, participants: createdParticipants };
}

/**
 * Atomically marks a QRIS order as PAID and upgrades ALL linked participant tickets to SUKSES.
 */
export async function markOrderPaidLive(
  orderId: string,
  ticketCodes: string[],
  paidSource: 'WEBHOOK' | 'MUTATION_API' | 'ADMIN_MANUAL' | 'SANDBOX_TEST' = 'ADMIN_MANUAL',
  paymentRef?: string
): Promise<void> {
  const nowIso = new Date().toISOString();
  const refCode = paymentRef || `PAY-${Date.now()}`;

  try {
    const batch = writeBatch(db);
    const orderRef = doc(db, ORDERS_COL, orderId);
    batch.update(orderRef, {
      status: 'PAID',
      paid_at: nowIso,
      paid_source: paidSource,
      payment_ref: refCode,
      updatedAt: nowIso,
    });

    // Update all ticket docs linked by ticketCodes (deduplicated)
    const updatedIds = new Set<string>();
    for (const code of ticketCodes) {
      if (!code || updatedIds.has(code)) continue;
      updatedIds.add(code);
      const pRef = doc(db, PARTICIPANTS_COL, code);
      batch.update(pRef, {
        status: 'SUKSES',
        paid_at: nowIso,
        payment_ref: refCode,
        updatedAt: nowIso,
      });
    }

    // Fallback: also query peserta where order_id == orderId in case doc IDs differed
    const q = query(collection(db, PARTICIPANTS_COL), where('order_id', '==', orderId), limit(20));
    const snap = await getDocs(q);
    snap.forEach((d) => {
      if (updatedIds.has(d.id)) return;
      updatedIds.add(d.id);
      batch.update(d.ref, {
        status: 'SUKSES',
        paid_at: nowIso,
        payment_ref: refCode,
        updatedAt: nowIso,
      });
    });

    await batch.commit();
  } catch (error) {
    console.warn('markOrderPaidLive error:', error);
    // Try updating individually if one doc ID didn't exist
    try {
      await updateDoc(doc(db, ORDERS_COL, orderId), {
        status: 'PAID',
        paid_at: nowIso,
        paid_source: paidSource,
        payment_ref: refCode,
        updatedAt: nowIso,
      });
      const q = query(collection(db, PARTICIPANTS_COL), where('order_id', '==', orderId), limit(20));
      const snap = await getDocs(q);
      for (const d of snap.docs) {
        await updateDoc(d.ref, {
          status: 'SUKSES',
          paid_at: nowIso,
          payment_ref: refCode,
          updatedAt: nowIso,
        });
      }
    } catch (innerErr) {
      console.warn('markOrderPaidLive fallback error:', innerErr);
    }
  }

  // Update local cache
  try {
    const localOrders: OrderDoc[] = JSON.parse(localStorage.getItem(LOCAL_ORDERS_KEY) || '[]');
    const orderItem = localOrders.find((o) => o.order_id === orderId);
    if (orderItem) {
      orderItem.status = 'PAID';
      orderItem.paid_at = nowIso;
      orderItem.paid_source = paidSource;
      orderItem.payment_ref = refCode;
      localStorage.setItem(LOCAL_ORDERS_KEY, JSON.stringify(localOrders));
    }
    const localParticipants: ParticipantDoc[] = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || '[]');
    for (const p of localParticipants) {
      if (p.order_id === orderId || ticketCodes.includes(p.ticket_code)) {
        p.status = 'SUKSES';
        p.paid_at = nowIso;
        p.payment_ref = refCode;
        p.updatedAt = nowIso;
      }
    }
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(localParticipants));
  } catch {}
}

/**
 * Legacy helper: add a single participant to live Firestore
 */
export async function addParticipantLive(data: {
  name: string;
  email: string;
  phone: string;
  institution: string;
  payment_proof_url: string;
  status: 'PENDING';
  check_in: boolean;
  food_taken: boolean;
  ticket_code: string;
  order_id?: string;
  payment_method?: 'QRIS_DINAMIS' | 'BANK_TRANSFER';
  ticket_price?: number;
}): Promise<{ success: boolean; id: string }> {
  try {
    const docRef = doc(db, PARTICIPANTS_COL, data.ticket_code);
    await setDoc(docRef, {
      ...data,
      createdAt: serverTimestamp(),
    });
    return { success: true, id: docRef.id };
  } catch (error) {
    try {
      const colRef = collection(db, PARTICIPANTS_COL);
      const docRef = await addDoc(colRef, {
        ...data,
        createdAt: serverTimestamp(),
      });
      return { success: true, id: docRef.id };
    } catch (innerErr) {
      console.warn('Live Firestore addDoc error, saving to local:', innerErr);
      const id = 'peserta-' + Date.now();
      const newDoc: ParticipantDoc = {
        id,
        ...data,
        createdAt: new Date().toISOString(),
      };
      try {
        const local = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || '[]');
        local.unshift(newDoc);
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(local));
      } catch {}
      return { success: true, id };
    }
  }
}

/**
 * Update participant status (PENDING / SUKSES / DITOLAK)
 */
export async function updateParticipantStatusLive(
  id: string,
  status: 'PENDING' | 'SUKSES' | 'DITOLAK'
) {
  try {
    if (!id.startsWith('peserta-')) {
      const docRef = doc(db, PARTICIPANTS_COL, id);
      await updateDoc(docRef, {
        status,
        updatedAt: new Date().toISOString(),
      });
    }
  } catch (error) {
    console.warn('Update status error:', error);
  }
  try {
    const local: ParticipantDoc[] = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || '[]');
    const item = local.find((p) => p.id === id);
    if (item) {
      item.status = status;
      item.updatedAt = new Date().toISOString();
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(local));
    }
  } catch {}
}

/**
 * Update Check-in status
 */
export async function updateParticipantCheckInLive(id: string, checkIn = true) {
  const timeStr =
    new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB';
  try {
    if (!id.startsWith('peserta-')) {
      const docRef = doc(db, PARTICIPANTS_COL, id);
      await updateDoc(docRef, {
        check_in: checkIn,
        check_in_time: timeStr,
        updatedAt: new Date().toISOString(),
      });
    }
  } catch (error) {
    console.warn('Update check_in error:', error);
  }
  try {
    const local: ParticipantDoc[] = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || '[]');
    const item = local.find((p) => p.id === id);
    if (item) {
      item.check_in = checkIn;
      item.check_in_time = timeStr;
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(local));
    }
  } catch {}
}

/**
 * Update Food status
 */
export async function updateParticipantFoodLive(id: string, foodTaken = true) {
  const timeStr =
    new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB';
  try {
    if (!id.startsWith('peserta-')) {
      const docRef = doc(db, PARTICIPANTS_COL, id);
      await updateDoc(docRef, {
        food_taken: foodTaken,
        food_taken_time: timeStr,
        updatedAt: new Date().toISOString(),
      });
    }
  } catch (error) {
    console.warn('Update food error:', error);
  }
  try {
    const local: ParticipantDoc[] = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || '[]');
    const item = local.find((p) => p.id === id);
    if (item) {
      item.food_taken = foodTaken;
      item.food_taken_time = timeStr;
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(local));
    }
  } catch {}
}

/**
 * Delete participant
 */
export async function deleteParticipantLive(id: string) {
  try {
    if (!id.startsWith('peserta-')) {
      const docRef = doc(db, PARTICIPANTS_COL, id);
      await deleteDoc(docRef);
    }
  } catch (error) {
    console.warn('Delete participant error:', error);
  }
  try {
    let local: ParticipantDoc[] = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || '[]');
    local = local.filter((p) => p.id !== id);
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(local));
  } catch {}
}
