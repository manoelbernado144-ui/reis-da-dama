import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type UserCredential,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  increment,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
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

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export async function signInFirebaseWithGoogle(): Promise<void> {
  const provider = new GoogleAuthProvider();
  await signInWithPopup(auth, provider);
}

export async function signInFirebaseWithEmailPassword(
  email: string,
  password: string,
): Promise<UserCredential> {
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

/**
 * Signs out of Firebase Auth session only. Never modifies or deletes Firestore balance or history.
 */
export async function signOutFirebase(): Promise<void> {
  try {
    if (auth.currentUser) {
      await signOut(auth);
    }
  } catch {
    // Ignore sign-out errors if no active Firebase session
  }
}

const creditedPaymentIdsMemory = new Set<string>();

function sanitizeFirestoreId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || `pay_${Date.now()}`;
}

/**
 * Atomically increments `creditos` on `users/{uid}` in Firestore using `increment(valorCreditos)`
 * and records an immutable receipt in `pix_payments/{paymentId}` in the same transaction so each
 * approved Pix payment can ONLY be credited 1 time.
 */
export async function creditPixInFirestoreOnce(input: {
  paymentId: string;
  valorCreditos: number;
}): Promise<{ ok: boolean; credited: boolean; alreadyCredited?: boolean; skippedNoAuth?: boolean }> {
  const safePaymentId = sanitizeFirestoreId(input.paymentId);
  const valor = Number(Number(input.valorCreditos).toFixed(2));
  if (!safePaymentId || !Number.isFinite(valor) || valor <= 0 || valor > 5000) {
    return { ok: false, credited: false };
  }

  if (creditedPaymentIdsMemory.has(safePaymentId)) {
    return { ok: true, credited: false, alreadyCredited: true };
  }

  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.uid) {
    // Player is authenticated via Supabase session without an active Firebase Google session.
    // Do not throw an unhandled error or block automatic modal closing / balance update.
    return { ok: false, credited: false, skippedNoAuth: true };
  }

  const safeUid = sanitizeFirestoreId(fbUser.uid);
  const userPath = `users/${safeUid}`;
  const paymentPath = `pix_payments/${safePaymentId}`;

  try {
    const txResult = await runTransaction(db, async (transaction) => {
      const paymentRef = doc(db, 'pix_payments', safePaymentId);
      const userRef = doc(db, 'users', safeUid);

      const [paymentSnap, userSnap] = await Promise.all([
        transaction.get(paymentRef),
        transaction.get(userRef),
      ]);

      if (paymentSnap.exists()) {
        return { credited: false, alreadyCredited: true };
      }

      transaction.set(paymentRef, {
        paymentId: safePaymentId,
        userId: safeUid,
        valor,
        status: 'approved',
        createdAt: serverTimestamp(),
      });

      if (userSnap.exists()) {
        transaction.update(userRef, {
          creditos: increment(valor),
          saldo: increment(valor),
          lastPaymentId: safePaymentId,
          updatedAt: serverTimestamp(),
        });
      } else {
        transaction.set(userRef, {
          userId: safeUid,
          creditos: valor,
          saldo: valor,
          lastPaymentId: safePaymentId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      return { credited: true, alreadyCredited: false };
    });

    creditedPaymentIdsMemory.add(safePaymentId);
    return { ok: true, ...txResult };
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, `${userPath} + ${paymentPath}`);
    } catch {
      return { ok: false, credited: false };
    }
  }
}

export function subscribeUserFirestoreCredits(
  onCredits: (creditos: number) => void,
): Unsubscribe | null {
  const fbUser = auth.currentUser;
  if (!fbUser?.uid) return null;
  const safeUid = sanitizeFirestoreId(fbUser.uid);
  const userPath = `users/${safeUid}`;
  return onSnapshot(
    doc(db, 'users', safeUid),
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as { saldo?: unknown; creditos?: unknown };
      const raw = data.saldo !== undefined ? data.saldo : data.creditos;
      const val = Number(raw);
      if (Number.isFinite(val) && val >= 0) {
        onCredits(val);
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, userPath);
      } catch {
        // already logged by handleFirestoreError
      }
    },
  );
}

/**
 * Subscribes to the authenticated user's saved balance (`saldo` / `creditos`) in Firestore `users/{uid}`.
 * Restores the exact saved Firestore balance automatically whenever the user logs back in.
 */
export function subscribeUserFirestoreBalance(
  onBalanceCents: (balanceCents: number) => void,
): Unsubscribe {
  let docUnsub: Unsubscribe | null = null;
  const authUnsub = onAuthStateChanged(auth, (fbUser) => {
    if (docUnsub) {
      docUnsub();
      docUnsub = null;
    }
    if (!fbUser?.uid) return;
    const safeUid = sanitizeFirestoreId(fbUser.uid);
    const userPath = `users/${safeUid}`;
    docUnsub = onSnapshot(
      doc(db, 'users', safeUid),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as { saldo?: unknown; creditos?: unknown };
        const raw = data.saldo !== undefined ? data.saldo : data.creditos;
        const val = Number(raw);
        if (Number.isFinite(val) && val >= 0) {
          onBalanceCents(Math.round(val * 100));
        }
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, userPath);
        } catch {
          // already logged by handleFirestoreError
        }
      },
    );
  });

  return () => {
    authUnsub();
    if (docUnsub) docUnsub();
  };
}
