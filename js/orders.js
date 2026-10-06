import { auth, db, isRealUser } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { collection, query, where, onSnapshot } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import {
    formatRp,
    formatDate,
    sanitize,
    showToast,
    showSkeleton,
    getStatusBadge,
    formatVariantsText,
    normalizeCustomFormsData,
    DEFAULT_PRODUCT_IMG
} from "./utils.js";

const ordersListContainer = document.getElementById('orders-list');
const statusTabs = document.querySelectorAll('.tab-btn');
const orderModal = document.getElementById('user-order-modal');
const orderModalBody = document.getElementById('user-order-modal-body');

let ordersData = [];
let currentFilter = 'all';

// Check URL query parameter ?status=...
const urlParams = new URLSearchParams(window.location.search);
if (urlParams.get('status')) {
    currentFilter = urlParams.get('status');
    statusTabs.forEach(t => {
        t.classList.toggle('active', t.dataset.status === currentFilter);
    });
}

onAuthStateChanged(auth, (user) => {
    if (isRealUser(user)) {
        loadOrdersRealtime(user.uid);
    } else {
        ordersData = [];
        if (ordersListContainer) {
            ordersListContainer.innerHTML = `
                <div class="empty-state">
                    <span class="material-symbols-outlined">receipt_long</span>
                    <h3>Pesanan Saya</h3>
                    <p>Silakan masuk ke akun Anda untuk melihat riwayat dan status pesanan.</p>
                    <button type="button" class="btn btn-primary" onclick="window.openAuthModal('login')">Masuk / Daftar Akun</button>
                </div>
            `;
        }
        window.openAuthModal?.('login');
    }
});

function loadOrdersRealtime(uid) {
    showSkeleton(ordersListContainer, 3, 'list');

    // Query without orderBy to avoid Firestore composite index error, then sort client-side
    const q = query(collection(db, 'orders'), where('userId', '==', uid));

    onSnapshot(q, (snapshot) => {
        ordersData = [];
        snapshot.forEach((docSnap) => {
            ordersData.push({ id: docSnap.id, ...docSnap.data() });
        });
        // Sort newest first
        ordersData.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        renderOrders();
    }, (error) => {
        console.error("Error loading orders:", error);
        showToast('Gagal memuat daftar pesanan', 'error');
        ordersListContainer.innerHTML = '<div class="empty-state"><p>Gagal memuat pesanan.</p></div>';
    });
}

function renderOrders() {
    ordersListContainer.innerHTML = '';

    const filteredOrders = currentFilter === 'all'
        ? ordersData
        : ordersData.filter(order => order.orderStatus === currentFilter);

    if (filteredOrders.length === 0) {
        ordersListContainer.innerHTML = `
            <div class="empty-state">
                <span class="material-symbols-outlined">receipt_long</span>
                <h3>Belum Ada Pesanan</h3>
                <p>Pesanan kamu pada kategori ini masih kosong.</p>
                <a href="explore.html" class="btn btn-primary btn-sm">Belanja Sekarang</a>
            </div>
        `;
        return;
    }

    filteredOrders.forEach(order => {
        const orderEl = document.createElement('div');
        orderEl.className = 'order-card';

        const shortId = order.id.substring(0, 8).toUpperCase();
        const dateStr = formatDate(order.createdAt);
        const badgeHtml = getStatusBadge(order.orderStatus);
        const items = Array.isArray(order.items) ? order.items : [];
        const firstProductId = items[0]?.productId || '';

        const itemsHtml = items.map(item => {
            const variantsStr = formatVariantsText(item.selectedVariants);
            const formsArr = normalizeCustomFormsData(item.customForms);
            return `
                <div class="order-item-row">
                    <img src="${item.image || DEFAULT_PRODUCT_IMG}" alt="${sanitize(item.name)}" class="order-item-thumb" onerror="this.src='${DEFAULT_PRODUCT_IMG}'">
                    <div class="order-item-info">
                        <div class="order-item-name">${sanitize(item.name)}</div>
                        ${variantsStr ? `<div class="order-item-meta">Varian: ${sanitize(variantsStr)}</div>` : ''}
                        ${formsArr.length > 0 ? `<div class="order-item-meta">${formsArr.map(f => `${sanitize(f.label)}: ${sanitize(f.value)}`).join(' · ')}</div>` : ''}
                        <div class="order-item-qty-row">
                            <span>x${item.quantity || 1}</span>
                            <strong style="color:var(--text);">${formatRp(item.price)}</strong>
                        </div>
                    </div>
                </div>
            `;
        }).join('');

        orderEl.innerHTML = `
            <div class="order-card-header">
                <div class="order-store-info">
                    <img src="../assets/img/logo.png" alt="UmaDigi" style="width:20px;height:20px;border-radius:4px;">
                    <span class="inline-star-tag" style="background:var(--primary);color:#fff;font-size:0.62rem;padding:1px 5px;border-radius:2px;">Star+</span>
                    <span>UmaDigi Official Store</span>
                    <span style="color:var(--text-muted); font-weight:400;">#${shortId}</span>
                </div>
                <div>${badgeHtml}</div>
            </div>
            <div class="order-items-container">
                ${itemsHtml}
            </div>
            <div class="order-card-footer">
                <div class="order-total-row">
                    <span class="order-date-text">${dateStr} · ${sanitize(order.paymentMethod || 'Transfer')}</span>
                    <div>
                        <span style="font-size:0.78rem; color:var(--text-secondary);">Total Pesanan: </span>
                        <span class="order-total-price">${formatRp(order.total)}</span>
                    </div>
                </div>
                <div class="order-actions-row">
                    <button type="button" class="btn btn-ghost btn-sm btn-detail" data-id="${order.id}">Rincian</button>
                    <a href="chat.html" class="btn btn-outline btn-sm">Hubungi Admin</a>
                    ${firstProductId ? `<a href="product-detail.html?id=${firstProductId}" class="btn btn-primary btn-sm">Beli Lagi</a>` : ''}
                </div>
            </div>
        `;

        orderEl.querySelector('.btn-detail').addEventListener('click', () => openOrderDetailModal(order));
        ordersListContainer.appendChild(orderEl);
    });
}

function openOrderDetailModal(order) {
    if (!orderModal || !orderModalBody) return;
    const shortId = order.id.substring(0, 8).toUpperCase();
    const items = Array.isArray(order.items) ? order.items : [];

    orderModalBody.innerHTML = `
        <div style="background:#EFF6FF; border:1px solid #DBEAFE; padding:10px 12px; border-radius:6px; margin-bottom:12px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                <strong>No. Pesanan: #${shortId}</strong>
                ${getStatusBadge(order.orderStatus)}
            </div>
            <div style="font-size:0.78rem; color:var(--text-secondary);">Waktu Pemesanan: ${formatDate(order.createdAt)}</div>
            <div style="font-size:0.78rem; color:var(--text-secondary);">Metode Pembayaran: <strong>${sanitize(order.paymentMethod || '-')}</strong></div>
            ${order.notes ? `<div style="font-size:0.78rem; color:var(--text-secondary); margin-top:4px;">Catatan: "${sanitize(order.notes)}"</div>` : ''}
        </div>

        <h4 style="font-size:0.84rem; margin-bottom:8px;">Produk Dipesan</h4>
        <div style="border:1px solid var(--border); border-radius:6px; padding:8px; margin-bottom:12px;">
            ${items.map(i => {
                const vStr = formatVariantsText(i.selectedVariants);
                const fArr = normalizeCustomFormsData(i.customForms);
                return `
                <div style="display:flex; gap:10px; padding:6px 0; border-bottom:1px solid var(--divider);">
                    <img src="${i.image || DEFAULT_PRODUCT_IMG}" style="width:48px;height:48px;border-radius:4px;object-fit:cover;" onerror="this.src='${DEFAULT_PRODUCT_IMG}'">
                    <div style="flex:1;">
                        <div style="font-weight:600;">${sanitize(i.name)}</div>
                        ${vStr ? `<div style="font-size:0.74rem; color:var(--text-secondary);">Varian: ${sanitize(vStr)}</div>` : ''}
                        ${fArr.length ? `<div style="font-size:0.74rem; color:var(--text-muted);">${fArr.map(f => `${sanitize(f.label)}: ${sanitize(f.value)}`).join(' · ')}</div>` : ''}
                        <div style="font-size:0.78rem; color:var(--primary); font-weight:700;">${i.quantity} x ${formatRp(i.price)}</div>
                    </div>
                </div>`;
            }).join('')}
            <div style="display:flex; justify-content:space-between; padding-top:8px; font-weight:800; font-size:0.95rem;">
                <span>Total Pembayaran</span>
                <span style="color:var(--primary);">${formatRp(order.total)}</span>
            </div>
        </div>

        ${order.paymentProof ? `
            <h4 style="font-size:0.84rem; margin-bottom:6px;">Bukti Pembayaran</h4>
            <img src="${order.paymentProof}" alt="Bukti Bayar" style="max-height:220px; border-radius:6px; border:1px solid var(--border); margin:0 auto;">
        ` : ''}
    `;

    orderModal.classList.add('show');
}

document.getElementById('close-user-order-modal')?.addEventListener('click', () => {
    orderModal?.classList.remove('show');
});
orderModal?.addEventListener('click', (e) => {
    if (e.target === orderModal) orderModal.classList.remove('show');
});

statusTabs.forEach(tab => {
    tab.addEventListener('click', (e) => {
        statusTabs.forEach(t => t.classList.remove('active'));
        e.currentTarget.classList.add('active');
        currentFilter = e.currentTarget.dataset.status;
        renderOrders();
    });
});