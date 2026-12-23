import { auth, db } from "../js/firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import {
    collection,
    doc,
    getDoc,
    onSnapshot,
    addDoc,
    updateDoc,
    deleteDoc,
    serverTimestamp,
    increment
} from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import {
    formatRp,
    formatDate,
    sanitize,
    showToast,
    showConfirm,
    getStatusBadge,
    debounce,
    generateId,
    compressImage,
    normalizeVariants,
    formatVariantsText,
    normalizeCustomFormsData,
    DEFAULT_PRODUCT_IMG
} from "../js/utils.js";

const guardLoading = document.getElementById("admin-guard-loading");
const dashboardContent = document.getElementById("admin-dashboard-content");

let allProducts = [];
let allOrders = [];
let currentOrderStatusFilter = 'all';
let compressedProductImgDataUrl = '';

// Admin Auth Guard
onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.href = "login.html";
        return;
    }
    try {
        const userDoc = await getDoc(doc(db, "users", user.uid));
        const userData = userDoc.exists() ? userDoc.data() : {};
        if (userData.role === "admin" || userData.isAdmin === true) {
            guardLoading.classList.add("hidden");
            dashboardContent.classList.remove("hidden");
            initDashboard();
        } else {
            document.body.innerHTML = `
                <div class="empty-state" style="min-height:100vh;">
                    <span class="material-symbols-outlined">lock</span>
                    <h3>Akses Ditolak</h3>
                    <p>Halaman Seller Centre ini hanya untuk Admin UmaDigi Store.</p>
                    <a href="home.html" class="btn btn-primary">Kembali ke Beranda</a>
                </div>`;
        }
    } catch (err) {
        console.error("Auth check error", err);
        showToast("Gagal memverifikasi akses admin.", "error");
    }
});

function initDashboard() {
    initTabs();
    listenOrders();
    listenProducts();
    listenBanners();
    listenUsers();
    listenUnreadChats();
    setupModals();
    setupProductSearch();
    setupOrderSearchAndFilter();
    setupFormBuilders();
}

function initTabs() {
    const tabs = document.querySelectorAll(".admin-tabs .tab-btn");
    const sections = document.querySelectorAll(".admin-section");

    tabs.forEach(tab => {
        tab.addEventListener("click", () => {
            tabs.forEach(t => t.classList.remove("active"));
            sections.forEach(s => s.classList.add("hidden"));
            tab.classList.add("active");
            document.getElementById(tab.dataset.target)?.classList.remove("hidden");
        });
    });
}

// Listen Unread Customer Chats Badge
function listenUnreadChats() {
    const badge = document.getElementById('admin-unread-chat-badge');
    if (!badge) return;
    onSnapshot(collection(db, "chats"), (snap) => {
        let unreadTotal = 0;
        snap.forEach(d => {
            if (Number(d.data().unreadAdmin) > 0) unreadTotal++;
        });
        if (unreadTotal > 0) {
            badge.textContent = unreadTotal;
            badge.style.display = 'inline-flex';
        } else {
            badge.style.display = 'none';
        }
    }, () => {});
}

// ----------------- ORDERS MANAGEMENT -----------------
function listenOrders() {
    onSnapshot(collection(db, "orders"), (snapshot) => {
        allOrders = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        allOrders.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        filterAndRenderOrders();
        updateStats();
    }, (err) => {
        console.error("Orders listen error:", err);
    });
}

function filterAndRenderOrders() {
    const searchVal = (document.getElementById("search-order")?.value || '').toLowerCase().trim();
    let filtered = allOrders;

    if (currentOrderStatusFilter !== 'all') {
        filtered = filtered.filter(o => o.orderStatus === currentOrderStatusFilter);
    }

    if (searchVal) {
        filtered = filtered.filter(o =>
            o.id.toLowerCase().includes(searchVal) ||
            (o.customerName && o.customerName.toLowerCase().includes(searchVal)) ||
            (o.customerEmail && o.customerEmail.toLowerCase().includes(searchVal)) ||
            (o.customerPhone && o.customerPhone.toLowerCase().includes(searchVal))
        );
    }

    renderOrders(filtered);
}

function renderOrders(orders) {
    const tbody = document.getElementById("admin-orders-table");
    if (!tbody) return;

    if (orders.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:32px; color:var(--text-muted);">Belum ada pesanan pada filter ini.</td></tr>`;
        return;
    }

    tbody.innerHTML = orders.map(o => {
        const shortId = o.id.substring(0, 8).toUpperCase();
        const items = Array.isArray(o.items) ? o.items : [];
        const itemsSummary = items.map(i => {
            const vStr = formatVariantsText(i.selectedVariants);
            return `<div><strong>${sanitize(i.name)}</strong> x${i.quantity || 1} ${vStr ? `<span style="color:var(--text-muted); font-size:0.75rem;">(${sanitize(vStr)})</span>` : ''}</div>`;
        }).join('');

        return `
        <tr>
            <td>
                <strong>#${shortId}</strong>
                <div style="font-size:0.72rem; color:var(--text-muted);">${formatDate(o.createdAt)}</div>
            </td>
            <td>
                <div style="font-weight:600;">${sanitize(o.customerName || 'Pelanggan')}</div>
                <div style="font-size:0.74rem; color:var(--text-secondary);">${sanitize(o.customerPhone || '-')}</div>
                <div style="font-size:0.72rem; color:var(--text-muted);">${sanitize(o.customerEmail || '')}</div>
            </td>
            <td style="max-width:240px; font-size:0.8rem;">
                ${itemsSummary || '-'}
                ${o.notes ? `<div style="font-size:0.72rem; color:#B45309; margin-top:3px;">Catatan: "${sanitize(o.notes)}"</div>` : ''}
            </td>
            <td>
                <div style="font-weight:800; color:var(--primary);">${formatRp(o.total)}</div>
                <span class="badge badge-default" style="font-size:0.68rem;">${sanitize(o.paymentMethod || 'Transfer')}</span>
            </td>
            <td>
                ${o.paymentProof
                    ? `<button type="button" class="btn btn-outline btn-sm view-proof-btn" data-id="${o.id}">Lihat Bukti</button>`
                    : `<span class="text-muted" style="font-size:0.76rem;">Tidak ada</span>`
                }
            </td>
            <td>
                <select class="status-select" data-id="${o.id}">
                    <option value="pending" ${o.orderStatus === 'pending' ? 'selected' : ''}>⏳ Pending</option>
                    <option value="processing" ${o.orderStatus === 'processing' ? 'selected' : ''}>📦 Diproses</option>
                    <option value="completed" ${o.orderStatus === 'completed' ? 'selected' : ''}>✅ Selesai</option>
                    <option value="cancelled" ${o.orderStatus === 'cancelled' ? 'selected' : ''}>❌ Dibatalkan</option>
                </select>
            </td>
            <td>
                <div style="display:flex; gap:4px;">
                    <button type="button" class="btn-icon view-order-btn" data-id="${o.id}" title="Rincian Pesanan">
                        <span class="material-symbols-outlined">visibility</span>
                    </button>
                    <button type="button" class="btn-icon text-danger delete-order-btn" data-id="${o.id}" title="Hapus Pesanan">
                        <span class="material-symbols-outlined">delete</span>
                    </button>
                </div>
            </td>
        </tr>`;
    }).join("");
}

function setupOrderSearchAndFilter() {
    const searchInput = document.getElementById("search-order");
    searchInput?.addEventListener("input", debounce(filterAndRenderOrders, 200));

    const filterChips = document.getElementById("admin-order-filter-chips");
    filterChips?.addEventListener("click", (e) => {
        const chip = e.target.closest(".chip");
        if (!chip) return;
        filterChips.querySelectorAll(".chip").forEach(c => c.classList.remove("active"));
        chip.classList.add("active");
        currentOrderStatusFilter = chip.dataset.status;
        filterAndRenderOrders();
    });
}

// ----------------- PRODUCTS MANAGEMENT -----------------
function listenProducts() {
    onSnapshot(collection(db, "products"), (snapshot) => {
        allProducts = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        allProducts.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        renderProducts(allProducts);
        updateStats();
    }, (err) => {
        console.error("Products listen error:", err);
    });
}

function renderProducts(products) {
    const tbody = document.getElementById("admin-products-table");
    if (!tbody) return;

    if (products.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:32px; color:var(--text-muted);">Belum ada produk. Klik "+ Tambah Produk Baru" untuk memulai.</td></tr>`;
        return;
    }

    tbody.innerHTML = products.map(p => {
        const normVars = normalizeVariants(p.variants);
        const varCount = normVars.length;
        const formCount = Array.isArray(p.customForms) ? p.customForms.length : 0;
        const isActive = p.isActive !== false;

        return `
        <tr>
            <td>
                <div style="display:flex; align-items:center; gap:10px;">
                    <img src="${p.image || DEFAULT_PRODUCT_IMG}" alt="Img" style="width:48px;height:48px;object-fit:cover;border-radius:4px;border:1px solid var(--border);" onerror="this.src='${DEFAULT_PRODUCT_IMG}'">
                    <div style="font-weight:600; max-width:220px;">${sanitize(p.name)}</div>
                </div>
            </td>
            <td><span class="badge badge-primary">${sanitize(p.categoryName || 'Umum')}</span></td>
            <td style="font-weight:700; color:var(--primary);">${formatRp(p.price)}</td>
            <td style="font-size:0.76rem; color:var(--text-secondary);">
                ${varCount > 0 ? `${varCount} Grup Varian` : 'Tanpa Varian'}<br>
                ${formCount > 0 ? `${formCount} Kolom Form` : ''}
            </td>
            <td>${p.soldCount || 0}</td>
            <td>${isActive ? '<span class="badge badge-success">Aktif</span>' : '<span class="badge badge-warning">Nonaktif</span>'}</td>
            <td>
                <div style="display:flex; gap:4px;">
                    <button type="button" class="btn-icon edit-product-btn" data-id="${p.id}" title="Edit"><span class="material-symbols-outlined">edit</span></button>
                    <button type="button" class="btn-icon toggle-product-btn" data-id="${p.id}" data-active="${isActive}" title="${isActive ? 'Nonaktifkan' : 'Aktifkan'}">
                        <span class="material-symbols-outlined">${isActive ? 'visibility_off' : 'visibility'}</span>
                    </button>
                    <button type="button" class="btn-icon text-danger delete-product-btn" data-id="${p.id}" title="Hapus"><span class="material-symbols-outlined">delete</span></button>
                </div>
            </td>
        </tr>`;
    }).join("");
}

function setupProductSearch() {
    const searchInput = document.getElementById("search-product");
    searchInput?.addEventListener("input", debounce((e) => {
        const val = e.target.value.toLowerCase().trim();
        const filtered = allProducts.filter(p =>
            (p.name && p.name.toLowerCase().includes(val)) ||
            (p.categoryName && p.categoryName.toLowerCase().includes(val))
        );
        renderProducts(filtered);
    }, 200));
}

// ----------------- BANNERS MANAGEMENT -----------------
function listenBanners() {
    onSnapshot(collection(db, "banners"), (snapshot) => {
        const banners = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        banners.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        const tbody = document.getElementById("admin-banners-table");
        if (!tbody) return;

        tbody.innerHTML = banners.map(b => `
            <tr>
                <td><img src="${b.imageUrl}" style="width:130px; aspect-ratio:21/9; object-fit:cover; border-radius:4px; border:1px solid var(--border);"></td>
                <td style="font-weight:600;">${sanitize(b.title || 'Banner Promo')}</td>
                <td><span class="badge badge-success">Aktif</span></td>
                <td>
                    <button type="button" class="btn-icon text-danger delete-banner-btn" data-id="${b.id}">
                        <span class="material-symbols-outlined">delete</span>
                    </button>
                </td>
            </tr>
        `).join("") || `<tr><td colspan="4" style="text-align:center; padding:24px; color:var(--text-muted);">Menggunakan banner default toko.</td></tr>`;
    }, () => {});
}

// ----------------- USERS MANAGEMENT -----------------
function listenUsers() {
    onSnapshot(collection(db, "users"), (snapshot) => {
        const users = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        users.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        const tbody = document.getElementById("admin-users-table");
        if (!tbody) return;

        tbody.innerHTML = users.map(u => `
            <tr>
                <td>
                    <div style="font-weight:600;">${sanitize(u.name || 'Pelanggan')}</div>
                    <div style="font-size:0.74rem; color:var(--text-muted);">@${sanitize(u.username || 'user')}</div>
                </td>
                <td>${sanitize(u.email || '-')}</td>
                <td>${sanitize(u.phone || '-')}</td>
                <td><span class="badge ${u.role === 'admin' ? 'badge-primary' : 'badge-default'}">${sanitize(u.role || 'user')}</span></td>
                <td>${formatDate(u.createdAt)}</td>
            </tr>
        `).join("") || `<tr><td colspan="5" style="text-align:center; padding:24px;">Belum ada pelanggan</td></tr>`;
    }, () => {});
}

// ----------------- KPI STATS -----------------
function updateStats() {
    document.getElementById("stat-total-products").textContent = allProducts.length;
    document.getElementById("stat-total-orders").textContent = allOrders.length;
    document.getElementById("stat-pending-orders").textContent = allOrders.filter(o => o.orderStatus === 'pending').length;
    const rev = allOrders
        .filter(o => o.orderStatus === 'completed' || o.orderStatus === 'processing')
        .reduce((sum, o) => sum + (Number(o.total) || 0), 0);
    document.getElementById("stat-total-revenue").textContent = formatRp(rev);
}

// ----------------- MODALS & ACTIONS -----------------
function setupModals() {
    document.querySelectorAll('.close-modal').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.target.closest('.modal')?.classList.add('hidden');
        });
    });

    // Compress Product Image File on selection
    const prodFileInput = document.getElementById("prod-image-file");
    const prodPreview = document.getElementById("prod-image-preview");
    prodFileInput?.addEventListener("change", async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        try {
            compressedProductImgDataUrl = await compressImage(file, 800, 0.78);
            prodPreview.src = compressedProductImgDataUrl;
            prodPreview.classList.remove("hidden");
        } catch (err) {
            showToast("Gagal memproses gambar produk", "error");
        }
    });

    // Open Add Product Modal
    document.getElementById("btn-open-add-product")?.addEventListener("click", () => {
        document.getElementById("form-product").reset();
        document.getElementById("edit-id").value = "";
        compressedProductImgDataUrl = "";
        document.getElementById("modal-product-title").textContent = "Tambah Produk Baru";
        document.getElementById("variant-builder-container").innerHTML = "";
        document.getElementById("custom-form-builder-container").innerHTML = "";
        prodPreview.classList.add("hidden");
        document.getElementById("modal-product").classList.remove("hidden");
    });

    // Open Add Banner Modal
    document.getElementById("btn-open-add-banner")?.addEventListener("click", () => {
        document.getElementById("form-banner").reset();
        document.getElementById("modal-banner").classList.remove("hidden");
    });

    // Event Delegation for Table Buttons
    document.addEventListener("click", async (e) => {
        const target = e.target.closest("button");
        if (!target) return;

        // Toggle Product Active Status
        if (target.classList.contains("toggle-product-btn")) {
            const id = target.dataset.id;
            const active = target.dataset.active === "true";
            try {
                await updateDoc(doc(db, "products", id), { isActive: !active, updatedAt: serverTimestamp() });
                showToast(`Produk ${!active ? 'diaktifkan' : 'dinonaktifkan'}`, "success");
            } catch {
                showToast("Gagal memperbarui status produk", "error");
            }
        }

        // Delete Product
        if (target.classList.contains("delete-product-btn")) {
            const id = target.dataset.id;
            if (await showConfirm("Hapus Produk", "Yakin ingin menghapus produk ini secara permanen?")) {
                try {
                    await deleteDoc(doc(db, "products", id));
                    showToast("Produk berhasil dihapus", "success");
                } catch {
                    showToast("Gagal menghapus produk", "error");
                }
            }
        }

        // Edit Product
        if (target.classList.contains("edit-product-btn")) {
            const id = target.dataset.id;
            const product = allProducts.find(p => p.id === id);
            if (!product) return;

            document.getElementById("form-product").reset();
            document.getElementById("edit-id").value = id;
            compressedProductImgDataUrl = "";
            document.getElementById("modal-product-title").textContent = "Edit Produk";

            document.getElementById("prod-name").value = product.name || "";
            document.getElementById("prod-category").value = product.categoryName || "";
            document.getElementById("prod-price").value = product.price || 0;
            document.getElementById("prod-desc").value = product.description || "";
            document.getElementById("prod-image-url").value = (product.image && !product.image.startsWith('data:')) ? product.image : "";

            prodPreview.src = product.image || "";
            prodPreview.classList.toggle("hidden", !product.image);

            const varContainer = document.getElementById("variant-builder-container");
            varContainer.innerHTML = "";
            normalizeVariants(product.variants).forEach(v => createVariantGroup(varContainer, v));

            const formContainer = document.getElementById("custom-form-builder-container");
            formContainer.innerHTML = "";
            (product.customForms || []).forEach(f => createFormField(formContainer, f));

            document.getElementById("modal-product").classList.remove("hidden");
        }

        // View Payment Proof
        if (target.classList.contains("view-proof-btn")) {
            const order = allOrders.find(o => o.id === target.dataset.id);
            if (!order || !order.paymentProof) return;
            document.getElementById("proof-image-display").src = order.paymentProof;
            document.getElementById("modal-proof").classList.remove("hidden");
        }

        // View Full Order Detail
        if (target.classList.contains("view-order-btn")) {
            const id = target.dataset.id;
            const order = allOrders.find(o => o.id === id);
            if (!order) return;

            const items = Array.isArray(order.items) ? order.items : [];
            const waPhone = (order.customerPhone || '').replace(/^0/, '62').replace(/[^0-9]/g, '');

            const content = document.getElementById("order-detail-content");
            content.innerHTML = `
                <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap:12px; background:var(--surface-muted); border:1px solid var(--border); padding:14px; border-radius:var(--radius-sm); margin-bottom:14px;">
                    <div>
                        <p style="font-size:0.76rem; color:var(--text-muted);">Informasi Pembeli</p>
                        <p><strong>${sanitize(order.customerName || 'Pelanggan')}</strong></p>
                        <p style="font-size:0.82rem;">Email: ${sanitize(order.customerEmail || '-')}</p>
                        <p style="font-size:0.82rem;">WhatsApp: <strong>${sanitize(order.customerPhone || '-')}</strong></p>
                        ${waPhone ? `<a href="https://wa.me/${waPhone}" target="_blank" class="btn btn-secondary btn-sm mt-2">Hubungi via WhatsApp</a>` : ''}
                    </div>
                    <div>
                        <p style="font-size:0.76rem; color:var(--text-muted);">Info Pembayaran & Status</p>
                        <p>No. Pesanan: <strong>#${order.id.substring(0, 8).toUpperCase()}</strong></p>
                        <p style="font-size:0.82rem;">Metode: <strong>${sanitize(order.paymentMethod || '-')}</strong></p>
                        <p style="font-size:0.82rem;">Waktu: ${formatDate(order.createdAt)}</p>
                        <div class="mt-1">${getStatusBadge(order.orderStatus)}</div>
                    </div>
                </div>

                ${order.notes ? `<div style="background:#FFFBEB; border:1px solid #FDE68A; padding:10px; border-radius:6px; margin-bottom:12px; font-size:0.84rem;"><strong>Catatan Pembeli:</strong> "${sanitize(order.notes)}"</div>` : ''}

                <h4 style="font-size:0.9rem; margin-bottom:8px;">Daftar Produk yang Dipesan</h4>
                <div style="display:flex; flex-direction:column; gap:8px; margin-bottom:14px;">
                    ${items.map(i => {
                        const vStr = formatVariantsText(i.selectedVariants);
                        const fArr = normalizeCustomFormsData(i.customForms);
                        return `
                        <div style="display:flex; gap:12px; border:1px solid var(--border); padding:10px; border-radius:6px; align-items:center;">
                            <img src="${i.image || DEFAULT_PRODUCT_IMG}" style="width:56px;height:56px;border-radius:4px;object-fit:cover;" onerror="this.src='${DEFAULT_PRODUCT_IMG}'">
                            <div style="flex:1;">
                                <div style="font-weight:700;">${sanitize(i.name)}</div>
                                ${vStr ? `<div style="font-size:0.78rem; color:var(--primary); font-weight:600;">Varian: ${sanitize(vStr)}</div>` : ''}
                                ${fArr.length > 0 ? `<div style="font-size:0.78rem; background:#F8FAFC; padding:6px; border-radius:4px; margin-top:4px;">
                                    ${fArr.map(f => `<strong>${sanitize(f.label)}:</strong> ${sanitize(f.value)}`).join('<br>')}
                                </div>` : ''}
                            </div>
                            <div style="text-align:right;">
                                <div style="font-size:0.8rem; color:var(--text-muted);">${i.quantity || 1} x ${formatRp(i.price)}</div>
                                <div style="font-weight:800; color:var(--primary);">${formatRp((Number(i.price) || 0) * (Number(i.quantity) || 1))}</div>
                            </div>
                        </div>`;
                    }).join('')}
                </div>

                <div style="display:flex; justify-content:space-between; align-items:center; padding-top:10px; border-top:2px solid var(--divider);">
                    <span style="font-weight:700;">Total Pembayaran</span>
                    <span style="font-size:1.25rem; font-weight:800; color:var(--primary);">${formatRp(order.total)}</span>
                </div>
            `;
            document.getElementById("modal-order-detail").classList.remove("hidden");
        }

        // Delete Order
        if (target.classList.contains("delete-order-btn")) {
            const id = target.dataset.id;
            if (await showConfirm("Hapus Pesanan", "Yakin ingin menghapus data pesanan ini?")) {
                try {
                    await deleteDoc(doc(db, "orders", id));
                    showToast("Pesanan dihapus", "info");
                } catch {
                    showToast("Gagal menghapus pesanan", "error");
                }
            }
        }

        // Delete Banner
        if (target.classList.contains("delete-banner-btn")) {
            const id = target.dataset.id;
            if (await showConfirm("Hapus Banner", "Yakin ingin menghapus banner promo ini?")) {
                try {
                    await deleteDoc(doc(db, "banners", id));
                    showToast("Banner dihapus", "success");
                } catch {
                    showToast("Gagal menghapus banner", "error");
                }
            }
        }
    });

    // Order Status Update + Customer Notification + SoldCount Update
    document.addEventListener("change", async (e) => {
        if (!e.target.classList.contains("status-select")) return;
        const id = e.target.dataset.id;
        const newStatus = e.target.value;
        const order = allOrders.find(o => o.id === id);

        const STATUS_LABELS = {
            pending: 'Menunggu Konfirmasi',
            processing: 'Sedang Diproses oleh Admin',
            completed: 'Selesai — Terima kasih telah berbelanja!',
            cancelled: 'Dibatalkan'
        };

        try {
            await updateDoc(doc(db, "orders", id), {
                orderStatus: newStatus,
                updatedAt: serverTimestamp()
            });

            // Send realtime notification to the customer
            if (order && order.userId) {
                try {
                    await addDoc(collection(db, `notifications/${order.userId}/items`), {
                        title: `Update Pesanan #${id.substring(0, 8).toUpperCase()}`,
                        message: `Status pesanan Anda kini: ${STATUS_LABELS[newStatus] || newStatus}`,
                        type: 'order',
                        link: 'orders.html',
                        isRead: false,
                        createdAt: serverTimestamp()
                    });
                } catch {}
            }

            // Increment product soldCount when completed
            if (newStatus === 'completed' && order && Array.isArray(order.items)) {
                for (const item of order.items) {
                    if (item.productId) {
                        try {
                            await updateDoc(doc(db, "products", item.productId), {
                                soldCount: increment(Number(item.quantity) || 1)
                            });
                        } catch {}
                    }
                }
            }

            showToast("Status pesanan diperbarui & notifikasi dikirim ke pelanggan!", "success");
        } catch (err) {
            console.error(err);
            showToast("Gagal memperbarui status pesanan", "error");
        }
    });

    // Save Product (Add / Edit) using compressed Base64 or URL
    document.getElementById("form-product")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const id = document.getElementById("edit-id").value;
        const btn = document.querySelector('button[form="form-product"]');
        if (btn) {
            btn.disabled = true;
            btn.textContent = "Menyimpan...";
        }

        try {
            const existingProduct = id ? allProducts.find(p => p.id === id) : null;
            const urlInputVal = document.getElementById("prod-image-url").value.trim();

            let finalImage = existingProduct?.image || '';
            if (compressedProductImgDataUrl) {
                finalImage = compressedProductImgDataUrl;
            } else if (urlInputVal) {
                finalImage = urlInputVal;
            }

            const productData = {
                name: document.getElementById("prod-name").value.trim(),
                categoryName: document.getElementById("prod-category").value.trim() || 'Digital',
                price: Number(document.getElementById("prod-price").value) || 0,
                description: document.getElementById("prod-desc").value.trim(),
                image: finalImage,
                variants: extractVariants("variant-builder-container"),
                customForms: extractForms("custom-form-builder-container"),
                updatedAt: serverTimestamp()
            };

            if (id) {
                await updateDoc(doc(db, "products", id), productData);
                showToast("Produk berhasil diperbarui!", "success");
            } else {
                productData.isActive = true;
                productData.createdAt = serverTimestamp();
                productData.soldCount = 0;
                productData.rating = 4.9;
                await addDoc(collection(db, "products"), productData);
                showToast("Produk baru berhasil ditambahkan ke toko!", "success");
            }
            document.getElementById("modal-product").classList.add("hidden");
        } catch (err) {
            console.error(err);
            showToast(err.message || "Gagal menyimpan produk", "error");
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.textContent = "Simpan Produk";
            }
        }
    });

    // Save Banner using compressed Base64
    document.getElementById("form-banner")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = document.querySelector('button[form="form-banner"]');
        if (btn) {
            btn.disabled = true;
            btn.textContent = "Menyimpan...";
        }

        try {
            const title = document.getElementById("banner-title").value.trim();
            const file = document.getElementById("banner-image-file").files[0];
            if (!file) throw new Error("Pilih file gambar banner terlebih dahulu");

            const imageUrl = await compressImage(file, 1000, 0.8);
            await addDoc(collection(db, "banners"), {
                title,
                imageUrl,
                isActive: true,
                createdAt: serverTimestamp()
            });

            showToast("Banner promo berhasil ditambahkan!", "success");
            document.getElementById("modal-banner").classList.add("hidden");
        } catch (err) {
            showToast(err.message || "Gagal menambahkan banner", "error");
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.textContent = "Simpan Banner";
            }
        }
    });
}

// ----------------- VARIANT & FORM BUILDERS -----------------
function setupFormBuilders() {
    document.getElementById("btn-add-variant-group")?.addEventListener("click", () => {
        createVariantGroup(document.getElementById("variant-builder-container"));
    });
    document.getElementById("btn-add-custom-form")?.addEventListener("click", () => {
        createFormField(document.getElementById("custom-form-builder-container"));
    });
}

function createVariantGroup(container, data = null) {
    const groupId = generateId();
    const groupNameVal = data ? (data.name || data.groupName || '') : '';
    const div = document.createElement("div");
    div.className = "builder-box";
    div.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px;">
            <input type="text" class="var-group-name" placeholder="Nama Grup Varian (cth: Pilih Paket / Ukuran)" value="${sanitize(groupNameVal)}" style="flex:1;" required>
            <button type="button" class="btn-icon text-danger remove-builder-box" title="Hapus Grup"><span class="material-symbols-outlined">delete</span></button>
        </div>
        <div class="var-options-container" id="opts-${groupId}" style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:8px;"></div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <input type="text" id="opt-label-${groupId}" placeholder="Nama Opsi (cth: VIP / XL)" style="flex:1; min-width:120px;">
            <input type="number" id="opt-price-${groupId}" placeholder="Harga Opsi (Rp)" style="width:140px;">
            <button type="button" class="btn btn-outline btn-sm btn-add-opt" data-group-id="${groupId}">+ Tambah Opsi</button>
        </div>
    `;

    div.querySelector('.remove-builder-box').addEventListener('click', () => div.remove());
    div.querySelector('.btn-add-opt').addEventListener('click', () => {
        const labelInput = document.getElementById(`opt-label-${groupId}`);
        const priceInput = document.getElementById(`opt-price-${groupId}`);
        const lbl = labelInput.value.trim();
        if (!lbl) {
            showToast("Masukkan nama opsi varian terlebih dahulu", "warning");
            return;
        }
        addOptionBadge(document.getElementById(`opts-${groupId}`), lbl, Number(priceInput.value) || 0);
        labelInput.value = "";
        priceInput.value = "";
        labelInput.focus();
    });

    container.appendChild(div);

    if (data && Array.isArray(data.options)) {
        const optsWrap = document.getElementById(`opts-${groupId}`);
        data.options.forEach(opt => {
            const lbl = typeof opt === 'string' ? opt : (opt.label || opt.name || '');
            const prc = typeof opt === 'object' ? (Number(opt.price ?? opt.priceAdjustment) || 0) : 0;
            if (lbl) addOptionBadge(optsWrap, lbl, prc);
        });
    }
}

function addOptionBadge(container, label, price) {
    const span = document.createElement("span");
    span.className = "builder-opt-chip";
    span.innerHTML = `
        <span class="opt-data" data-label="${sanitize(label)}" data-price="${Number(price) || 0}">
            ${sanitize(label)} ${Number(price) > 0 ? `(${formatRp(price)})` : ''}
        </span>
        <span class="material-symbols-outlined remove-opt" style="font-size:15px; cursor:pointer;">close</span>
    `;
    span.querySelector('.remove-opt').addEventListener('click', () => span.remove());
    container.appendChild(span);
}

function extractVariants(containerId) {
    const container = document.getElementById(containerId);
    const groups = [];
    container.querySelectorAll(".builder-box").forEach(box => {
        const name = box.querySelector(".var-group-name")?.value.trim();
        const options = [];
        box.querySelectorAll(".opt-data").forEach(opt => {
            options.push({
                label: opt.dataset.label,
                price: Number(opt.dataset.price) || 0
            });
        });
        if (name && options.length > 0) {
            groups.push({ name, options });
        }
    });
    return groups;
}

function createFormField(container, data = null) {
    const div = document.createElement("div");
    div.className = "builder-box";
    div.innerHTML = `
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <input type="text" class="cf-label" placeholder="Nama Kolom (cth: Username IG / Email)" value="${data ? sanitize(data.label) : ''}" required style="flex:1; min-width:150px;">
            <select class="cf-type">
                <option value="text" ${data && data.type === 'text' ? 'selected' : ''}>Teks</option>
                <option value="number" ${data && data.type === 'number' ? 'selected' : ''}>Angka</option>
                <option value="email" ${data && data.type === 'email' ? 'selected' : ''}>Email</option>
                <option value="textarea" ${data && data.type === 'textarea' ? 'selected' : ''}>Catatan Panjang</option>
            </select>
            <label style="display:flex; align-items:center; gap:4px; font-size:0.8rem; margin:0;">
                <input type="checkbox" class="cf-req" ${!data || data.required !== false ? 'checked' : ''}> Wajib
            </label>
            <button type="button" class="btn-icon text-danger remove-cf"><span class="material-symbols-outlined">delete</span></button>
        </div>
    `;
    div.querySelector('.remove-cf').addEventListener('click', () => div.remove());
    container.appendChild(div);
}

function extractForms(containerId) {
    const container = document.getElementById(containerId);
    const forms = [];
    container.querySelectorAll(".builder-box").forEach(box => {
        const label = box.querySelector(".cf-label")?.value.trim();
        const type = box.querySelector(".cf-type")?.value || 'text';
        const required = box.querySelector(".cf-req")?.checked ?? true;
        if (label) {
            forms.push({ id: label.toLowerCase().replace(/\s+/g, '_'), label, type, required });
        }
    });
    return forms;
}