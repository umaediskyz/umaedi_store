import { auth, db, isRealUser } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { collection, onSnapshot, doc, deleteDoc } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { formatRp, sanitize, showToast, showSkeleton, DEFAULT_PRODUCT_IMG } from "./utils.js";

const wishlistContainer = document.getElementById('wishlist-container');
let wishlistUnsubscribe = null;

if (wishlistContainer) {
    onAuthStateChanged(auth, (user) => {
        if (wishlistUnsubscribe) {
            wishlistUnsubscribe();
            wishlistUnsubscribe = null;
        }

        if (isRealUser(user)) {
            showSkeleton(wishlistContainer, 4, 'card');
            const q = collection(db, `wishlist/${user.uid}/items`);

            wishlistUnsubscribe = onSnapshot(q, (snapshot) => {
                const items = [];
                snapshot.forEach(docSnap => items.push({ id: docSnap.id, ...docSnap.data() }));
                renderWishlist(items);
            }, (error) => {
                console.error("Wishlist error:", error);
                wishlistContainer.innerHTML = '<div class="empty-state" style="grid-column:1/-1"><p>Gagal memuat daftar favorit.</p></div>';
            });
        } else {
            wishlistContainer.innerHTML = `
                <div class="empty-state" style="grid-column: 1 / -1;">
                    <span class="material-symbols-outlined">favorite</span>
                    <h3>Favorit Saya</h3>
                    <p>Silakan masuk ke akun Anda untuk melihat produk favorit yang disimpan.</p>
                    <button type="button" class="btn btn-primary" onclick="window.openAuthModal('login')">Masuk / Daftar Akun</button>
                </div>
            `;
            window.openAuthModal?.('login');
        }
    });
}

function renderWishlist(items) {
    if (items.length === 0) {
        wishlistContainer.innerHTML = `
            <div class="empty-state" style="grid-column: 1 / -1;">
                <span class="material-symbols-outlined">favorite</span>
                <h3>Belum Ada Produk Favorit</h3>
                <p>Klik ikon hati pada produk untuk menyimpannya di halaman ini.</p>
                <a href="explore.html" class="btn btn-primary btn-sm">Jelajahi Katalog</a>
            </div>
        `;
        return;
    }

    wishlistContainer.innerHTML = items.map(item => {
        const pid = item.productId || item.id;
        return `
        <article class="product-card" onclick="window.location.href='product-detail.html?id=${pid}'">
            <div class="product-img-wrapper">
                <img src="${item.image || DEFAULT_PRODUCT_IMG}" alt="${sanitize(item.name)}" class="product-img" onerror="this.src='${DEFAULT_PRODUCT_IMG}'">
                <button type="button" class="wishlist-btn active" onclick="window.removeWishlistItem(event, '${pid}')" title="Hapus dari Favorit">
                    <span class="material-symbols-outlined">favorite</span>
                </button>
            </div>
            <div class="product-info">
                <div>
                    <div class="product-category-label">${sanitize(item.categoryName || 'Produk Digital')}</div>
                    <h3 class="product-title">${sanitize(item.name)}</h3>
                </div>
                <div class="product-price">${formatRp(item.price)}</div>
            </div>
        </article>`;
    }).join('');
}

window.removeWishlistItem = async function (e, productId) {
    e.preventDefault();
    e.stopPropagation();
    if (!auth.currentUser) return;

    try {
        await deleteDoc(doc(db, `wishlist/${auth.currentUser.uid}/items`, productId));
        showToast("Dihapus dari Favorit Saya", "info");
    } catch (error) {
        console.error("Remove error:", error);
        showToast("Gagal menghapus dari favorit", "error");
    }
};