import { auth, db, isRealUser, ensureGuestOrUserSession } from "./firebase-config.js";
import {
    onAuthStateChanged,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    sendPasswordResetEmail,
    updateProfile
} from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { collection, onSnapshot, getDoc, setDoc, doc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { showToast } from "./utils.js";

const currentPath = window.location.pathname;
const isRoot = currentPath.endsWith('/') || currentPath.endsWith('index.html');
const isLoginPage = currentPath.includes('login.html');
const isRegisterPage = currentPath.includes('register.html');
const isAuthPage = isLoginPage || isRegisterPage;
const isPagesDir = currentPath.includes('/pages/');

const getBaseUrl = () => (isPagesDir ? '.' : './pages');
const getLogoUrl = () => (isPagesDir ? '../assets/img/logo.png' : 'assets/img/logo.png');

// Always redirect root index.html straight to home.html
if (isRoot) {
    window.location.replace(`${getBaseUrl()}/home.html`);
}

// Activate Mobile & Desktop Nav Item
const activateNav = () => {
    const filename = currentPath.split('/').pop().split('?')[0] || 'home.html';
    document.querySelectorAll('.bottom-nav .nav-item, .desktop-nav .desktop-nav-link').forEach(item => {
        const href = item.getAttribute('href');
        if (href && href.includes(filename)) {
            item.classList.add('active');
        } else {
            item.classList.remove('active');
        }
    });
};

// ==================== GLOBAL POP-UP LOGIN & REGISTER MODAL ====================
let pendingAuthCallback = null;

function ensureAuthPopupModal() {
    if (isAuthPage) return null;
    let overlay = document.getElementById('global-auth-modal');
    if (overlay) return overlay;

    overlay = document.createElement('div');
    overlay.id = 'global-auth-modal';
    overlay.className = 'auth-popup-overlay';
    overlay.innerHTML = `
        <div class="auth-popup-card" role="dialog" aria-modal="true" aria-labelledby="auth-popup-title">
            <div class="auth-popup-header">
                <button type="button" class="auth-popup-close" id="btn-close-auth-popup" aria-label="Tutup">
                    <span class="material-symbols-outlined">close</span>
                </button>
                <img src="${getLogoUrl()}" alt="UmaDigi Store" class="auth-popup-logo">
                <h2 class="auth-popup-title" id="auth-popup-title">Masuk ke UmaDigi Store</h2>
                <p class="auth-popup-subtitle" id="auth-popup-subtitle">Silakan login atau daftar akun untuk melanjutkan pembelian</p>
            </div>

            <div class="auth-popup-tabs">
                <button type="button" class="auth-popup-tab active" data-auth-tab="login">Masuk (Log In)</button>
                <button type="button" class="auth-popup-tab" data-auth-tab="register">Daftar Akun</button>
            </div>

            <div class="auth-popup-body">
                <!-- LOGIN FORM -->
                <form id="popup-login-form">
                    <div class="form-group">
                        <label for="popup-login-email">Email</label>
                        <div class="auth-popup-input-wrap">
                            <span class="material-symbols-outlined input-icon">mail</span>
                            <input type="email" id="popup-login-email" placeholder="Masukkan email Anda" required autocomplete="email">
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="popup-login-password">Password</label>
                        <div class="auth-popup-input-wrap">
                            <span class="material-symbols-outlined input-icon">lock</span>
                            <input type="password" id="popup-login-password" placeholder="Masukkan password" required autocomplete="current-password">
                            <button type="button" class="popup-toggle-pw" data-target="popup-login-password" tabindex="-1">
                                <span class="material-symbols-outlined" style="font-size:19px;">visibility</span>
                            </button>
                        </div>
                    </div>
                    <div style="display:flex; justify-content:flex-end; margin-bottom:14px;">
                        <a href="#" id="popup-forgot-pw" style="font-size:0.78rem; font-weight:600; color:var(--primary);">Lupa Password?</a>
                    </div>
                    <button type="submit" class="btn btn-primary btn-block btn-lg" id="btn-popup-login-submit">Masuk Sekarang</button>
                </form>

                <!-- REGISTER FORM -->
                <form id="popup-register-form" class="hidden">
                    <div class="form-group">
                        <label for="popup-reg-name">Nama Lengkap</label>
                        <div class="auth-popup-input-wrap">
                            <span class="material-symbols-outlined input-icon">badge</span>
                            <input type="text" id="popup-reg-name" placeholder="Nama lengkap Anda" required>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="popup-reg-username">Username</label>
                        <div class="auth-popup-input-wrap">
                            <span class="material-symbols-outlined input-icon">person</span>
                            <input type="text" id="popup-reg-username" placeholder="Contoh: umaedi_01" required>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="popup-reg-email">Email</label>
                        <div class="auth-popup-input-wrap">
                            <span class="material-symbols-outlined input-icon">mail</span>
                            <input type="email" id="popup-reg-email" placeholder="contoh@email.com" required autocomplete="email">
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="popup-reg-phone">No. WhatsApp Aktif</label>
                        <div class="auth-popup-input-wrap">
                            <span class="material-symbols-outlined input-icon">call</span>
                            <input type="tel" id="popup-reg-phone" placeholder="081234567890" required>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="popup-reg-password">Password</label>
                        <div class="auth-popup-input-wrap">
                            <span class="material-symbols-outlined input-icon">lock</span>
                            <input type="password" id="popup-reg-password" placeholder="Minimal 6 karakter" required minlength="6" autocomplete="new-password">
                            <button type="button" class="popup-toggle-pw" data-target="popup-reg-password" tabindex="-1">
                                <span class="material-symbols-outlined" style="font-size:19px;">visibility</span>
                            </button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="popup-reg-confirm">Konfirmasi Password</label>
                        <div class="auth-popup-input-wrap">
                            <span class="material-symbols-outlined input-icon">lock</span>
                            <input type="password" id="popup-reg-confirm" placeholder="Ulangi password" required minlength="6" autocomplete="new-password">
                        </div>
                    </div>
                    <button type="submit" class="btn btn-primary btn-block btn-lg" id="btn-popup-reg-submit">Daftar & Masuk</button>
                </form>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);

    // Close events
    overlay.querySelector('#btn-close-auth-popup').addEventListener('click', () => window.closeAuthModal());
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) window.closeAuthModal();
    });

    // Tab switching
    overlay.querySelectorAll('.auth-popup-tab').forEach(tabBtn => {
        tabBtn.addEventListener('click', () => {
            switchAuthPopupTab(tabBtn.dataset.authTab);
        });
    });

    // Password visibility toggle
    overlay.querySelectorAll('.popup-toggle-pw').forEach(btn => {
        btn.addEventListener('click', () => {
            const input = document.getElementById(btn.dataset.target);
            const icon = btn.querySelector('.material-symbols-outlined');
            if (!input || !icon) return;
            if (input.type === 'password') {
                input.type = 'text';
                icon.textContent = 'visibility_off';
            } else {
                input.type = 'password';
                icon.textContent = 'visibility';
            }
        });
    });

    // Forgot Password inside Pop-up
    overlay.querySelector('#popup-forgot-pw').addEventListener('click', async (e) => {
        e.preventDefault();
        const emailInput = document.getElementById('popup-login-email');
        const email = emailInput ? emailInput.value.trim() : '';
        if (!email) {
            showToast('Masukkan email Anda terlebih dahulu pada kolom Email.', 'warning');
            emailInput?.focus();
            return;
        }
        try {
            await sendPasswordResetEmail(auth, email);
            showToast(`Link reset password telah dikirim ke ${email}`, 'info');
        } catch {
            showToast('Gagal mengirim email reset. Pastikan email benar.', 'error');
        }
    });

    // Submit Login inside Pop-up
    const loginForm = overlay.querySelector('#popup-login-form');
    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const submitBtn = document.getElementById('btn-popup-login-submit');
        const email = document.getElementById('popup-login-email').value.trim();
        const password = document.getElementById('popup-login-password').value;

        submitBtn.disabled = true;
        submitBtn.textContent = 'Memeriksa Akun...';

        try {
            const cred = await signInWithEmailAndPassword(auth, email, password);
            showToast('Berhasil masuk ke UmaDigi Store', 'success');
            loginForm.reset();
            const cb = pendingAuthCallback;
            pendingAuthCallback = null;
            window.closeAuthModal();
            if (typeof cb === 'function') {
                setTimeout(() => cb(cred.user), 150);
            }
        } catch (error) {
            console.error("Popup login error:", error);
            let msg = 'Email atau password salah.';
            if (error.code === 'auth/too-many-requests') {
                msg = 'Terlalu banyak percobaan gagal. Coba beberapa saat lagi.';
            }
            showToast(msg, 'error');
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Masuk Sekarang';
        }
    });

    // Submit Register inside Pop-up
    const regForm = overlay.querySelector('#popup-register-form');
    regForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const submitBtn = document.getElementById('btn-popup-reg-submit');
        const fullName = document.getElementById('popup-reg-name').value.trim();
        const username = document.getElementById('popup-reg-username').value.trim();
        const email = document.getElementById('popup-reg-email').value.trim();
        const phone = document.getElementById('popup-reg-phone').value.trim();
        const password = document.getElementById('popup-reg-password').value;
        const confirmPw = document.getElementById('popup-reg-confirm').value;

        if (password !== confirmPw) {
            showToast('Password dan Konfirmasi Password tidak cocok!', 'error');
            return;
        }
        if (password.length < 6) {
            showToast('Password minimal 6 karakter!', 'warning');
            return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = 'Membuat Akun...';
        window.__isRegistering = true;

        try {
            const cred = await createUserWithEmailAndPassword(auth, email, password);
            const user = cred.user;

            try {
                await updateProfile(user, { displayName: fullName });
            } catch {}

            await setDoc(doc(db, "users", user.uid), {
                uid: user.uid,
                name: fullName,
                username: username,
                email: email,
                phone: phone,
                photoURL: '',
                role: 'user',
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            });

            window.__isRegistering = false;
            showToast('Akun berhasil dibuat. Selamat berbelanja', 'success');
            regForm.reset();
            const cb = pendingAuthCallback;
            pendingAuthCallback = null;
            window.closeAuthModal();
            if (typeof cb === 'function') {
                setTimeout(() => cb(user), 150);
            }
        } catch (error) {
            window.__isRegistering = false;
            console.error("Popup register error:", error);
            let msg = 'Gagal mendaftar. Silakan coba lagi.';
            if (error.code === 'auth/email-already-in-use') msg = 'Email ini sudah terdaftar. Silakan pilih tab Masuk.';
            else if (error.code === 'auth/weak-password') msg = 'Password terlalu lemah (minimal 6 karakter).';
            else if (error.code === 'auth/invalid-email') msg = 'Format email tidak valid.';
            showToast(msg, 'error');
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Daftar & Masuk';
        }
    });

    return overlay;
}

function switchAuthPopupTab(mode = 'login') {
    const overlay = ensureAuthPopupModal();
    if (!overlay) return;
    const isReg = mode === 'register';

    overlay.querySelectorAll('.auth-popup-tab').forEach(t => {
        t.classList.toggle('active', t.dataset.authTab === mode);
    });

    const loginForm = overlay.querySelector('#popup-login-form');
    const regForm = overlay.querySelector('#popup-register-form');
    const titleEl = overlay.querySelector('#auth-popup-title');
    const subEl = overlay.querySelector('#auth-popup-subtitle');

    if (isReg) {
        loginForm.classList.add('hidden');
        regForm.classList.remove('hidden');
        titleEl.textContent = 'Daftar Akun UmaDigi Store';
        subEl.textContent = 'Buat akun pelanggan baru hanya dalam hitungan detik';
    } else {
        regForm.classList.add('hidden');
        loginForm.classList.remove('hidden');
        titleEl.textContent = 'Masuk ke UmaDigi Store';
        subEl.textContent = 'Silakan login atau daftar akun untuk melanjutkan pembelian';
    }
}

window.openAuthModal = function (mode = 'login', onSuccess = null) {
    if (typeof onSuccess === 'function') {
        pendingAuthCallback = onSuccess;
    }
    const overlay = ensureAuthPopupModal();
    if (!overlay) {
        window.location.href = `${getBaseUrl()}/login.html`;
        return;
    }
    switchAuthPopupTab(mode);
    overlay.classList.add('show');
};

window.closeAuthModal = function () {
    const overlay = document.getElementById('global-auth-modal');
    if (overlay) {
        overlay.classList.remove('show');
    }
};

window.requireAuth = function (onSuccess = null) {
    if (isRealUser(auth.currentUser)) {
        if (typeof onSuccess === 'function') onSuccess(auth.currentUser);
        return true;
    }
    window.openAuthModal('login', onSuccess);
    return false;
};

document.addEventListener('DOMContentLoaded', () => {
    activateNav();
    ensureAuthPopupModal();
});

let cartUnsubscribe = null;
let notifUnsubscribe = null;
let chatUnsubscribe = null;

onAuthStateChanged(auth, async (user) => {
    if (isRealUser(user)) {
        if (window.__isRegistering) return;

        // Close auth popup if open
        window.closeAuthModal();

        // Redirect if on root or standalone login/register page
        if (isRoot || isAuthPage) {
            window.location.replace(`${getBaseUrl()}/home.html`);
            return;
        }

        // Check user role for Admin buttons & ensure user doc exists in Firestore
        try {
            const userRef = doc(db, "users", user.uid);
            const userDoc = await getDoc(userRef);
            if (userDoc.exists()) {
                const userData = userDoc.data();
                const isAdmin = userData.role === 'admin' || userData.isAdmin === true;
                document.querySelectorAll('[data-admin-access]').forEach(el => {
                    el.style.display = isAdmin ? 'inline-flex' : 'none';
                });
            } else {
                await setDoc(userRef, {
                    uid: user.uid,
                    name: user.displayName || user.email?.split('@')[0] || 'Pelanggan',
                    username: user.email?.split('@')[0] || 'user',
                    email: user.email || '',
                    phone: '',
                    photoURL: user.photoURL || '',
                    role: 'user',
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp()
                }, { merge: true });
            }
        } catch (error) {
            console.error("Error fetching user data:", error);
        }

        // 1. Realtime Cart Badge Listener
        if (cartUnsubscribe) cartUnsubscribe();
        cartUnsubscribe = onSnapshot(collection(db, `cart/${user.uid}/items`), (snapshot) => {
            let totalItems = 0;
            snapshot.forEach(d => {
                totalItems += Number(d.data().quantity) || 1;
            });
            document.querySelectorAll('.cart-badge-count:not(.notif-badge-count):not(.chat-badge-count)').forEach(badge => {
                if (totalItems > 0) {
                    badge.textContent = totalItems > 99 ? '99+' : totalItems;
                    badge.style.display = 'inline-flex';
                } else {
                    badge.style.display = 'none';
                }
            });
        }, () => {});

        // 2. Realtime Notification Badge Listener
        if (notifUnsubscribe) notifUnsubscribe();
        notifUnsubscribe = onSnapshot(collection(db, `notifications/${user.uid}/items`), (snapshot) => {
            let unreadCount = 0;
            snapshot.forEach(d => {
                if (!d.data().isRead) unreadCount++;
            });
            document.querySelectorAll('#notif-badge, .notif-badge-count').forEach(badge => {
                if (unreadCount > 0) {
                    badge.textContent = unreadCount > 99 ? '99+' : unreadCount;
                    badge.style.display = 'inline-flex';
                } else {
                    badge.style.display = 'none';
                }
            });
        }, () => {});

        // 3. Realtime Chat Badge Listener
        if (chatUnsubscribe) chatUnsubscribe();
        chatUnsubscribe = onSnapshot(doc(db, "chats", user.uid), (docSnap) => {
            const unread = docSnap.exists() ? (Number(docSnap.data().unreadUser) || 0) : 0;
            document.querySelectorAll('.chat-badge-count').forEach(badge => {
                if (unread > 0) {
                    badge.textContent = unread > 99 ? '99+' : unread;
                    badge.style.display = 'inline-flex';
                } else {
                    badge.style.display = 'none';
                }
            });
        }, () => {});

    } else {
        document.querySelectorAll('[data-admin-access]').forEach(el => {
            el.style.display = 'none';
        });

        document.querySelectorAll('.cart-badge-count').forEach(badge => {
            badge.style.display = 'none';
        });

        if (cartUnsubscribe) { cartUnsubscribe(); cartUnsubscribe = null; }
        if (notifUnsubscribe) { notifUnsubscribe(); notifUnsubscribe = null; }
        if (chatUnsubscribe) { chatUnsubscribe(); chatUnsubscribe = null; }

        if (isRoot) {
            window.location.replace(`${getBaseUrl()}/home.html`);
            return;
        }

        // Ensure guest reader session is active if nobody is signed in at all
        if (!user && !isAuthPage) {
            ensureGuestOrUserSession();
        }
    }
});