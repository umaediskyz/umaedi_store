import { auth, db, isRealUser } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { collection, onSnapshot, doc, deleteDoc, updateDoc, increment } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import {
    formatRp,
    sanitize,
    showToast,
    showSkeleton,
    showConfirm,
    formatVariantsText,
    normalizeCustomFormsData,
    DEFAULT_PRODUCT_IMG
} from "./utils.js";

const cartItemsContainer = document.getElementById('cart-items');
const cartTotalPrice = document.getElementById('cart-total-price');
const checkoutBtn = document.getElementById('checkout-btn');
const cartItemCount = document.getElementById('cart-item-count');
const selectAllCheckbox = document.getElementById('select-all');

let currentUserId = null;
let cartItemsData = [];
let uncheckedIds = new Set();

onAuthStateChanged(auth, (user) => {
    if (isRealUser(user)) {
        currentUserId = user.uid;
        loadCartRealtime(user.uid);
    } else {
        currentUserId = null;
        cartItemsData = [];
        updateSummary();
        if (cartItemsContainer) {
            cartItemsContainer.innerHTML = `
                <div class="empty-state">
                    <span class="material-symbols-outlined">shopping_cart</span>
                    <h3>Keranjang Belanja</h3>
                    <p>Silakan masuk atau daftar akun untuk melihat keranjang dan melanjutkan pembelian.</p>
                    <button type="button" class="btn btn-primary" onclick="window.openAuthModal('login')">Masuk / Daftar Akun</button>
                </div>
            `;
        }
        window.openAuthModal?.('login');
    }
});

function loadCartRealtime(uid) {
    showSkeleton(cartItemsContainer, 3, 'list');

    const cartRef = collection(db, `cart/${uid}/items`);
    onSnapshot(cartRef, (snapshot) => {
        cartItemsData = [];
        if (snapshot.empty) {
            renderEmptyCart();
            updateSummary();
            return;
        }

        snapshot.forEach((docSnap) => {
            cartItemsData.push({ id: docSnap.id, ...docSnap.data() });
        });

        renderCartGroup();
        updateSummary();
    }, (error) => {
        console.error("Error loading cart:", error);
        showToast('Gagal memuat keranjang', 'error');
    });
}

function renderCartGroup() {
    const groupEl = document.createElement('div');
    groupEl.className = 'cart-store-group';
    groupEl.innerHTML = `
        <div class="cart-store-header">
            <img src="../assets/img/logo.png" alt="UmaDigi" style="width:22px;height:22px;border-radius:5px;">
            <span class="inline-star-tag" style="background:var(--primary);color:#fff;font-size:0.65rem;padding:1px 5px;border-radius:2px;">Star+</span>
            <span>UmaDigi Official Store</span>
        </div>
        <div class="cart-store-items"></div>
    `;

    const itemsWrap = groupEl.querySelector('.cart-store-items');
    cartItemsData.forEach(item => {
        itemsWrap.appendChild(createCartItemElement(item));
    });

    cartItemsContainer.innerHTML = '';
    cartItemsContainer.appendChild(groupEl);
}

function createCartItemElement(item) {
    const el = document.createElement('div');
    el.className = 'cart-item';

    const variantsStr = formatVariantsText(item.selectedVariants);
    const variantsHtml = variantsStr
        ? `<div class="item-variants"><span class="material-symbols-outlined" style="font-size:13px;">tune</span> ${sanitize(variantsStr)}</div>`
        : '';

    const formsArr = normalizeCustomFormsData(item.customForms);
    const formsHtml = formsArr.length > 0
        ? `<div class="item-forms">${formsArr.map(f => `<strong>${sanitize(f.label)}:</strong> ${sanitize(f.value)}`).join('<br>')}</div>`
        : '';

    const isChecked = !uncheckedIds.has(item.id);

    el.innerHTML = `
        <input type="checkbox" class="cart-item-check" data-id="${item.id}" ${isChecked ? 'checked' : ''}>
        <a href="product-detail.html?id=${item.productId}" class="cart-item-image-wrapper">
            <img src="${item.image || DEFAULT_PRODUCT_IMG}" alt="${sanitize(item.name)}" class="cart-item-image" onerror="this.src='${DEFAULT_PRODUCT_IMG}'">
        </a>
        <div class="cart-item-info">
            <a href="product-detail.html?id=${item.productId}"><h3 class="item-name">${sanitize(item.name)}</h3></a>
            ${variantsHtml}
            ${formsHtml}
            <div class="item-price">${formatRp(item.price)}</div>
            <div class="item-actions">
                <div class="qty-control">
                    <button type="button" class="btn-qty minus" data-id="${item.id}" data-qty="${item.quantity}"><span class="material-symbols-outlined">remove</span></button>
                    <span class="qty-value">${item.quantity}</span>
                    <button type="button" class="btn-qty plus" data-id="${item.id}"><span class="material-symbols-outlined">add</span></button>
                </div>
                <button type="button" class="btn-icon text-danger btn-delete" data-id="${item.id}" title="Hapus">
                    <span class="material-symbols-outlined">delete</span>
                </button>
            </div>
        </div>
    `;

    el.querySelector('.cart-item-check').addEventListener('change', (e) => {
        if (e.target.checked) {
            uncheckedIds.delete(item.id);
        } else {
            uncheckedIds.add(item.id);
        }
        updateSummary();
    });

    el.querySelector('.plus').addEventListener('click', () => updateQuantity(item.id, 1));
    el.querySelector('.minus').addEventListener('click', () => {
        if (Number(item.quantity) > 1) {
            updateQuantity(item.id, -1);
        } else {
            deleteItem(item.id);
        }
    });
    el.querySelector('.btn-delete').addEventListener('click', () => deleteItem(item.id));

    return el;
}

if (selectAllCheckbox) {
    selectAllCheckbox.addEventListener('change', (e) => {
        if (e.target.checked) {
            uncheckedIds.clear();
        } else {
            cartItemsData.forEach(item => uncheckedIds.add(item.id));
        }
        document.querySelectorAll('.cart-item-check').forEach(cb => {
            cb.checked = e.target.checked;
        });
        updateSummary();
    });
}

async function updateQuantity(itemId, change) {
    if (!currentUserId) return;
    try {
        const docRef = doc(db, `cart/${currentUserId}/items`, itemId);
        await updateDoc(docRef, {
            quantity: increment(change)
        });
    } catch (error) {
        console.error("Error updating quantity:", error);
        showToast('Gagal mengubah jumlah', 'error');
    }
}

async function deleteItem(itemId) {
    if (!currentUserId) return;
    const confirmed = await showConfirm('Hapus Produk', 'Hapus produk ini dari keranjang belanja?', 'Hapus', 'danger');
    if (!confirmed) return;

    try {
        await deleteDoc(doc(db, `cart/${currentUserId}/items`, itemId));
        uncheckedIds.delete(itemId);
        showToast('Produk dihapus dari keranjang', 'info');
    } catch (error) {
        console.error("Error deleting item:", error);
        showToast('Gagal menghapus produk', 'error');
    }
}

function updateSummary() {
    const selectedItems = cartItemsData.filter(item => !uncheckedIds.has(item.id));
    const total = selectedItems.reduce((sum, item) => sum + ((Number(item.price) || 0) * (Number(item.quantity) || 1)), 0);
    const totalCount = selectedItems.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0);

    cartTotalPrice.textContent = formatRp(total);
    cartItemCount.textContent = cartItemsData.length;
    checkoutBtn.textContent = `Checkout (${totalCount})`;

    if (selectAllCheckbox) {
        selectAllCheckbox.checked = cartItemsData.length > 0 && uncheckedIds.size === 0;
    }

    if (selectedItems.length > 0) {
        checkoutBtn.removeAttribute('disabled');
    } else {
        checkoutBtn.setAttribute('disabled', 'true');
    }
}

function renderEmptyCart() {
    cartItemsContainer.innerHTML = `
        <div class="empty-state">
            <span class="material-symbols-outlined">Remove_shopping_cart</span>
            <h3>Keranjang Belanja Kosong</h3>
            <p>Yuk, cari produk digital & kreatif favoritmu sekarang!</p>
            <a href="explore.html" class="btn btn-primary">Mulai Belanja</a>
        </div>
    `;
}

checkoutBtn.addEventListener('click', () => {
    window.location.href = 'checkout.html';
});