import { auth, db, isRealUser } from "./firebase-config.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { doc, getDoc, setDoc, collection, query, where, onSnapshot, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { formatDate, showToast, showConfirm, compressImage } from "./utils.js";

document.addEventListener("DOMContentLoaded", () => {
    let currentUser = null;
    let currentProfileData = {};

    const profileName = document.getElementById("profile-name");
    const profileEmail = document.getElementById("profile-email");
    const profileRole = document.getElementById("profile-role");
    const profileJoined = document.getElementById("profile-joined");
    const profileAvatar = document.getElementById("profile-avatar");
    const avatarUpload = document.getElementById("avatar-upload");
    const btnLogout = document.getElementById("btn-logout");
    const wishlistCountEl = document.getElementById("wishlist-count");

    onAuthStateChanged(auth, async (user) => {
        if (isRealUser(user)) {
            currentUser = user;
            if (btnLogout) {
                btnLogout.innerHTML = '<span class="material-symbols-outlined">logout</span> Log Out Akun';
            }
            await loadProfile(user);
            listenUserCounters(user.uid);
        } else {
            currentUser = null;
            profileName.textContent = "Pengunjung Tamu";
            profileEmail.textContent = "Belum masuk ke akun UmaDigi Store";
            profileRole.textContent = "TAMU";
            profileJoined.textContent = "Klik Masuk / Daftar";
            profileAvatar.src = "https://ui-avatars.com/api/?name=U&background=EFF6FF&color=2563EB&bold=true";
            if (btnLogout) {
                btnLogout.innerHTML = '<span class="material-symbols-outlined">login</span> Masuk / Daftar Akun';
            }
            window.openAuthModal?.('login');
        }
    });

    async function loadProfile(user) {
        try {
            const userDoc = await getDoc(doc(db, "users", user.uid));
            if (userDoc.exists()) {
                const data = userDoc.data();
                currentProfileData = data;

                profileName.textContent = data.name || user.displayName || "Pelanggan";
                profileEmail.textContent = data.email || user.email || "";

                const isAdmin = data.role === 'admin' || data.isAdmin === true;
                profileRole.textContent = isAdmin ? "ADMIN / SELLER" : "MEMBER SHOPEE";
                profileRole.classList.toggle("admin-badge", isAdmin);

                if (data.createdAt) {
                    profileJoined.textContent = `Sejak ${formatDate(data.createdAt)}`;
                }

                if (data.photoURL) {
                    profileAvatar.src = data.photoURL;
                } else {
                    profileAvatar.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(data.name || 'U')}&background=EFF6FF&color=2563EB&bold=true`;
                }
            }
        } catch (error) {
            console.error("Error loading profile:", error);
        }
    }

    function listenUserCounters(uid) {
        // 1. Wishlist counter
        onSnapshot(collection(db, `wishlist/${uid}/items`), (snap) => {
            if (wishlistCountEl) {
                wishlistCountEl.textContent = snap.size > 0 ? `${snap.size} Produk` : '';
            }
        }, () => {});

        // 2. Order status counters
        onSnapshot(query(collection(db, "orders"), where("userId", "==", uid)), (snap) => {
            let pending = 0, processing = 0, completed = 0;
            snap.forEach(d => {
                const st = d.data().orderStatus;
                if (st === 'pending') pending++;
                else if (st === 'processing') processing++;
                else if (st === 'completed') completed++;
            });

            const setBadge = (id, count) => {
                const el = document.getElementById(id);
                if (!el) return;
                if (count > 0) {
                    el.textContent = count;
                    el.style.display = 'inline-flex';
                } else {
                    el.style.display = 'none';
                }
            };
            setBadge('badge-order-pending', pending);
            setBadge('badge-order-processing', processing);
            setBadge('badge-order-completed', completed);
        }, () => {});
    }

    // Avatar Upload with automatic Canvas compression (no Firebase Storage needed)
    avatarUpload?.addEventListener("change", async (e) => {
        const file = e.target.files[0];
        if (!file || !currentUser) return;

        try {
            showToast("Memproses foto profil...", "info");
            const compressedDataUrl = await compressImage(file, 300, 0.8);

            await setDoc(doc(db, "users", currentUser.uid), {
                photoURL: compressedDataUrl,
                updatedAt: serverTimestamp()
            }, { merge: true });

            profileAvatar.src = compressedDataUrl;
            showToast("Foto profil berhasil diperbarui!", "success");
        } catch (error) {
            console.error("Error uploading avatar:", error);
            showToast("Gagal memperbarui foto profil", "error");
        }
    });

    // Edit Profile Modal
    const editModal = document.getElementById('modal-edit-profile');
    const openEditModal = () => {
        if (!currentUser) {
            window.openAuthModal?.('login');
            return;
        }
        document.getElementById('edit-profile-name').value = currentProfileData.name || '';
        document.getElementById('edit-profile-username').value = currentProfileData.username || '';
        document.getElementById('edit-profile-phone').value = currentProfileData.phone || '';
        editModal?.classList.add('show');
    };
    document.getElementById('menu-edit-profile')?.addEventListener('click', openEditModal);
    document.getElementById('btn-open-settings')?.addEventListener('click', openEditModal);
    document.getElementById('close-edit-profile')?.addEventListener('click', () => editModal?.classList.remove('show'));

    document.getElementById('form-edit-profile')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!currentUser) return;
        const newName = document.getElementById('edit-profile-name').value.trim();
        const newUsername = document.getElementById('edit-profile-username').value.trim();
        const newPhone = document.getElementById('edit-profile-phone').value.trim();

        try {
            await setDoc(doc(db, "users", currentUser.uid), {
                name: newName,
                username: newUsername,
                phone: newPhone,
                updatedAt: serverTimestamp()
            }, { merge: true });

            currentProfileData = { ...currentProfileData, name: newName, username: newUsername, phone: newPhone };
            profileName.textContent = newName;
            editModal?.classList.remove('show');
            showToast("Profil berhasil diperbarui!", "success");
        } catch (err) {
            showToast("Gagal menyimpan perubahan profil", "error");
        }
    });

    // About Modal
    const aboutModal = document.getElementById('modal-about-store');
    document.getElementById('menu-about-app')?.addEventListener('click', () => aboutModal?.classList.add('show'));
    document.getElementById('close-about-store')?.addEventListener('click', () => aboutModal?.classList.remove('show'));

    // Logout (or Login if Guest)
    btnLogout?.addEventListener("click", async () => {
        if (!currentUser) {
            window.openAuthModal?.('login');
            return;
        }
        const confirmed = await showConfirm(
            "Log Out Akun",
            "Apakah Anda yakin ingin keluar dari akun UmaDigi Store?",
            "Log Out",
            "danger"
        );
        if (confirmed) {
            try {
                await signOut(auth);
                showToast("Berhasil keluar dari akun", "info");
                window.location.replace("home.html");
            } catch (error) {
                showToast("Gagal keluar akun", "error");
            }
        }
    });
});