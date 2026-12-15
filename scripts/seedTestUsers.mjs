import fs from 'node:fs';
import path from 'node:path';
import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getFirestore, serverTimestamp, setDoc } from 'firebase/firestore';

function loadEnvLocal(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing ${filePath}. Create it from .env.example first.`);
  }
  const env = {};
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const value = trimmed.slice(eqIndex + 1).trim().replace(/^['"]|['"]$/g, '');
    env[key] = value;
  }
  return env;
}

const env = loadEnvLocal(path.resolve(process.cwd(), '.env.local'));

const firebaseConfig = {
  apiKey: env.VITE_PUBLIC_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_APP_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECTID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_APP_MESSAGE_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const PASSWORD = process.env.SEED_USER_PASSWORD || 'Test@1234';

const TEST_ACCOUNTS = [
  { name: 'Nikita', email: 'nikita@test.local', role: 'coordinator' },
  { name: 'Khitija', email: 'khitija@test.local', role: 'coordinator' },
  { name: 'Leepali', email: 'leepali@test.local', role: 'coordinator' },
  { name: 'Shruti', email: 'shruti@test.local', role: 'coordinator' },
  { name: 'Gopal', email: 'gopal@test.local', role: 'manager' },
  { name: 'Hari', email: 'hari@test.local', role: 'manager' },
  { name: 'Manoj K', email: 'manoj.k@test.local', role: 'trainer' },
  { name: 'Manish Sharma', email: 'manish.sharma@test.local', role: 'trainer' },
  { name: 'Dibakar S', email: 'dibakar.s@test.local', role: 'trainer' },
];

for (const account of TEST_ACCOUNTS) {
  try {
    let credential;
    let status = 'created';
    try {
      credential = await createUserWithEmailAndPassword(auth, account.email, PASSWORD);
    } catch (err) {
      if (err.code === 'auth/email-already-in-use') {
        credential = await signInWithEmailAndPassword(auth, account.email, PASSWORD);
        status = 'existing';
      } else {
        throw err;
      }
    }

    const { user } = credential;
    await updateProfile(user, { displayName: account.name });

    try {
      await setDoc(
        doc(db, 'users', user.uid),
        {
          uid: user.uid,
          name: account.name,
          email: account.email,
          role: account.role,
          createdAt: serverTimestamp(),
        },
        { merge: true },
      );
      console.log(`[OK] ${status}: ${account.name} <${account.email}> (${account.role}) uid=${user.uid}`);
    } catch (fsErr) {
      console.warn(
        `[WARN] Auth ${status} for ${account.email} (uid=${user.uid}), but Firestore role write failed (${fsErr.code || fsErr.message}). Promote to '${account.role}' in Admin Settings.`,
      );
    }

    await signOut(auth);
  } catch (err) {
    console.error(`[FAIL] ${account.email}: ${err.code || err.message}`);
  }
}

process.exit(0);
