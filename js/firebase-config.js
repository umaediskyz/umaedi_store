// ============================================
// UmaDigi Store V3 — Firebase Configuration
// Firebase Modular SDK v12.18.0
// ============================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import {
    getAuth,
    onAuthStateChanged,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword
} from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-storage.js";

const firebaseConfig = {
    apiKey: "AIzaSyAth9rU8cJlikAPmXBCh7bxhNhx1Lorl7c",
    authDomain: "umadigi-store-v2.firebaseapp.com",
    projectId: "umadigi-store-v2",
    storageBucket: "umadigi-store-v2.firebasestorage.app",
    messagingSenderId: "147068858092",
    appId: "1:147068858092:web:ad4b38b481356bdab5bfc9",
    measurementId: "G-3SZ3GMXFVF"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);

// Public Guest Reader account used ONLY so unauthenticated visitors can read
// public catalog collections (products & banners) when Firestore rules require auth != null.
export const GUEST_READER_EMAIL = "tamu.publik@umadigistore.com";
const GUEST_READER_PASS = "UmaDigiGuest2026!";

export function isRealUser(user = auth.currentUser) {
    return Boolean(
        user &&
        !user.isAnonymous &&
        user.email &&
        user.email.toLowerCase() !== GUEST_READER_EMAIL
    );
}

let guestSessionPromise = null;

export function ensureGuestOrUserSession() {
    if (auth.currentUser) {
        return Promise.resolve(auth.currentUser);
    }
    if (guestSessionPromise) {
        return guestSessionPromise;
    }

    guestSessionPromise = new Promise((resolve) => {
        const unsub = onAuthStateChanged(auth, async (user) => {
            unsub();
            if (user) {
                guestSessionPromise = null;
                resolve(user);
                return;
            }
            try {
                const cred = await signInWithEmailAndPassword(auth, GUEST_READER_EMAIL, GUEST_READER_PASS);
                guestSessionPromise = null;
                resolve(cred.user);
            } catch {
                try {
                    const cred = await createUserWithEmailAndPassword(auth, GUEST_READER_EMAIL, GUEST_READER_PASS);
                    guestSessionPromise = null;
                    resolve(cred.user);
                } catch (err) {
                    console.warn("Guest reader fallback warning:", err);
                    guestSessionPromise = null;
                    resolve(null);
                }
            }
        });
    });

    return guestSessionPromise;
}