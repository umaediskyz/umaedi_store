import { auth, db } from "./firebase-config.js";
import { showToast } from "./utils.js";
import {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    sendPasswordResetEmail,
    updateProfile
} from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { doc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";

document.addEventListener('DOMContentLoaded', () => {
    // Toggle Password Visibility
    document.querySelectorAll('.toggle-password').forEach(btn => {
        btn.addEventListener('click', () => {
            const targetId = btn.getAttribute('data-target');
            const input = document.getElementById(targetId);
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

    // Register Handler
    const registerForm = document.getElementById('register-form');
    if (registerForm) {
        registerForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const submitBtn = registerForm.querySelector('button[type="submit"]');

            const fullName = registerForm.fullName.value.trim();
            const username = registerForm.username.value.trim();
            const email = registerForm.email.value.trim();
            const phone = registerForm.phone.value.trim();
            const password = registerForm.password.value;
            const confirmPassword = registerForm.confirmPassword.value;

            if (password !== confirmPassword) {
                showToast('Password dan Konfirmasi Password tidak cocok!', 'error');
                return;
            }
            if (password.length < 6) {
                showToast('Password minimal 6 karakter!', 'warning');
                return;
            }

            submitBtn.disabled = true;
            submitBtn.textContent = 'Memproses Pendaftaran...';
            window.__isRegistering = true;

            try {
                const userCredential = await createUserWithEmailAndPassword(auth, email, password);
                const user = userCredential.user;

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
                showToast('Pendaftaran berhasil! Selamat datang di UmaDigi Store', 'success');
                setTimeout(() => {
                    window.location.replace('home.html');
                }, 1000);
            } catch (error) {
                window.__isRegistering = false;
                console.error("Auth error:", error);
                let msg = 'Gagal mendaftar. Silakan coba lagi.';
                if (error.code === 'auth/email-already-in-use') msg = 'Email ini sudah terdaftar.';
                else if (error.code === 'auth/weak-password') msg = 'Password terlalu lemah (minimal 6 karakter).';
                else if (error.code === 'auth/invalid-email') msg = 'Format email tidak valid.';
                showToast(msg, 'error');
                submitBtn.disabled = false;
                submitBtn.textContent = 'Daftar Sekarang';
            }
        });
    }

    // Login Handler
    const loginForm = document.getElementById('login-form');
    if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const submitBtn = loginForm.querySelector('button[type="submit"]');
            const email = loginForm.email.value.trim();
            const password = loginForm.password.value;

            submitBtn.disabled = true;
            submitBtn.textContent = 'Memeriksa Akun...';

            try {
                await signInWithEmailAndPassword(auth, email, password);
                showToast('Login berhasil! Mengalihkan...', 'success');
                setTimeout(() => {
                    window.location.replace('home.html');
                }, 600);
            } catch (error) {
                console.error("Login error:", error);
                let msg = 'Email atau password salah.';
                if (error.code === 'auth/too-many-requests') {
                    msg = 'Terlalu banyak percobaan gagal. Coba beberapa saat lagi.';
                }
                showToast(msg, 'error');
                submitBtn.disabled = false;
                submitBtn.textContent = 'Log In';
            }
        });
    }

    // Forgot Password Handler
    const forgotPasswordLink = document.getElementById('forgot-password');
    if (forgotPasswordLink) {
        forgotPasswordLink.addEventListener('click', async (e) => {
            e.preventDefault();
            const emailInput = document.getElementById('email');
            const email = emailInput ? emailInput.value.trim() : '';

            if (!email) {
                showToast('Masukkan alamat email Anda terlebih dahulu pada kolom Email.', 'warning');
                emailInput?.focus();
                return;
            }

            try {
                await sendPasswordResetEmail(auth, email);
                showToast(`Link reset password telah dikirim ke ${email}`, 'info');
            } catch (error) {
                console.error("Reset password error:", error);
                showToast('Gagal mengirim email reset. Pastikan email benar.', 'error');
            }
        });
    }
});