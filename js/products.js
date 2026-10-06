import { auth, db, isRealUser, ensureGuestOrUserSession } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { collection, onSnapshot, doc, getDoc, setDoc, deleteDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import {
    formatRp,
    sanitize,
    showToast,
    showSkeleton,
    safeEncode,
    normalizeVariants,
    DEFAULT_PRODUCT_IMG
} from "./utils.js";

// DOM Elements
const homeProducts = document.getElementById('featured-products');
const flashSaleList = document.getElementById('flash-sale-list');
const flashSaleSection = document.getElementById('flash-sale-section');
const exploreProducts = document.getElementById('explore-products');
const exploreCountLabel = document.getElementById('explore-count-label');
const productDetailContainer = document.getElementById('product-detail-container');
const homeChips = document.getElementById('home-category-chips');
const exploreChips = document.getElementById('explore-category-chips');
const sortSelect = document.getElementById('sort-select');

let currentProducts = [];
let activeCategory = 'Semua';
let userWishlist = new Set();
let wishlistUnsubscribe = null;

// Check URL category param if on explore.html
const urlParams = new URLSearchParams(window.location.search);
if (urlParams.get('category')) {
    activeCategory = urlParams.get('category');
}

// Listen to user's wishlist (only for real logged-in users)
onAuthStateChanged(auth, (user) => {
    if (wishlistUnsubscribe) {
        wishlistUnsubscribe();
        wishlistUnsubscribe = null;
    }
    if (isRealUser(user)) {
        wishlistUnsubscribe = onSnapshot(collection(db, `wishlist/${user.uid}/items`), (snapshot) => {
            userWishlist.clear();
            snapshot.forEach(d => userWishlist.add(d.id));
            updateWishlistButtonsUI();
        }, () => {});
    } else {
        userWishlist.clear();
        updateWishlistButtonsUI();
    }
});

function updateWishlistButtonsUI() {
    document.querySelectorAll('[data-wishlist-id]').forEach(btn => {
        const id = btn.dataset.wishlistId;
        btn.classList.toggle('active', userWishlist.has(id));
    });
}

// Global Wishlist Toggle
window.toggleWishlist = async function (e, productId) {
    if (e) {
        e.preventDefault();
        e.stopPropagation();
    }

    if (!isRealUser(auth.currentUser)) {
        if (typeof window.openAuthModal === 'function') {
            window.openAuthModal('login', () => window.toggleWishlist(null, productId));
        } else {
            showToast("Silakan login untuk menyimpan ke Favorit", "warning");
        }
        return;
    }

    const product = currentProducts.find(p => p.id === productId) || window.__currentDetailProduct;
    const docRef = doc(db, `wishlist/${auth.currentUser.uid}/items`, productId);

    try {
        if (userWishlist.has(productId)) {
            await deleteDoc(docRef);
            showToast("Dihapus dari Favorit Saya", "info");
        } else {
            await setDoc(docRef, {
                productId,
                name: product?.name || 'Produk',
                price: Number(product?.price) || 0,
                image: product?.image || '',
                categoryName: product?.categoryName || 'Digital',
                addedAt: serverTimestamp()
            });
            showToast("Ditambahkan ke Favorit Saya ❤️", "success");
        }
    } catch (error) {
        console.error("Wishlist error:", error);
        showToast("Gagal memperbarui Favorit", "error");
    }
};

// Quick Buy Button on Product Cards (Home & Explore)
window.handleQuickBuy = function (e, productId) {
    if (e) {
        e.preventDefault();
        e.stopPropagation();
    }
    if (!isRealUser(auth.currentUser)) {
        if (typeof window.openAuthModal === 'function') {
            window.openAuthModal('login', () => {
                window.location.href = `product-detail.html?id=${productId}&buy=1`;
            });
            return;
        }
    }
    window.location.href = `product-detail.html?id=${productId}&buy=1`;
};

// Dynamic Category Chips Builder (merges standard + admin's custom categories)
function renderCategoryChips(container, products) {
    if (!container) return;
    const categoriesSet = new Set(['Semua']);
    products.forEach(p => {
        if (p.categoryName && p.categoryName.trim()) {
            categoriesSet.add(p.categoryName.trim());
        }
    });

    const categories = Array.from(categoriesSet);
    if (!categories.includes(activeCategory)) {
        activeCategory = 'Semua';
    }

    container.innerHTML = categories.map(cat => `
        <button type="button" class="chip ${cat === activeCategory ? 'active' : ''}" data-category="${sanitize(cat)}">
            ${sanitize(cat)}
        </button>
    `).join('');
}

// Render Shopee Product Cards
function renderProductGrid(products, container) {
    if (!container) return;
    if (products.length === 0) {
        container.innerHTML = `
            <div class="empty-state" style="grid-column: 1 / -1;">
                <span class="material-symbols-outlined">inventory_2</span>
                <h3>Belum Ada Produk</h3>
                <p>Produk untuk kategori ini belum tersedia.</p>
            </div>`;
        return;
    }

    container.innerHTML = products.map(product => {
        const isWishlisted = userWishlist.has(product.id);
        const seed = product.id.charCodeAt(0) || 7;
        const rating = product.rating ? Number(product.rating).toFixed(1) : (4.8 + (seed % 3) * 0.1).toFixed(1);
        const soldCount = product.soldCount !== undefined ? product.soldCount : ((seed * 11) % 90 + 12);
        const hasVariants = Array.isArray(product.variants) && product.variants.length > 0;

        return `
        <div class="product-card" onclick="window.location.href='product-detail.html?id=${product.id}'">
            <div class="product-img-wrapper">
                <span class="shopee-star-badge">Star+</span>
                <img src="${product.image || DEFAULT_PRODUCT_IMG}" alt="${sanitize(product.name)}" class="product-img" loading="lazy" onerror="this.src='${DEFAULT_PRODUCT_IMG}'">
                ${product.categoryName ? `<span class="category-badge">${sanitize(product.categoryName)}</span>` : ''}
                <button type="button" class="wishlist-btn ${isWishlisted ? 'active' : ''}" data-wishlist-id="${product.id}" onclick="window.toggleWishlist(event, '${product.id}')" aria-label="Favorit">
                    <span class="material-symbols-outlined">favorite</span>
                </button>
            </div>
            <div class="product-info">
                <div>
                    <h3 class="product-title"><span class="inline-star-tag">Star+</span>${sanitize(product.name)}</h3>
                    <div class="product-tags-row">
                        <span class="shopee-tag-free">Proses Instan</span>
                        ${hasVariants ? `<span class="shopee-tag-cashback">Banyak Varian</span>` : `<span class="shopee-tag-cashback">Original</span>`}
                    </div>
                </div>
                <div>
                    <div class="product-bottom-row" style="align-items:center;">
                        <div class="product-price">${formatRp(product.price)}</div>
                        <button type="button" class="btn btn-primary btn-sm" style="padding:3px 10px; font-size:0.72rem;" onclick="window.handleQuickBuy(event, '${product.id}')">Beli</button>
                    </div>
                    <div class="product-stats">
                        <span class="rating"><span class="material-symbols-outlined">star</span> ${rating}</span>
                        <span class="sold">${soldCount} Terjual</span>
                    </div>
                </div>
            </div>
        </div>`;
    }).join('');
}

// Render Shopee Flash Sale Horizontal Strip
function renderFlashSale(products) {
    if (!flashSaleList || !flashSaleSection) return;
    if (products.length === 0) {
        flashSaleSection.classList.add('hidden');
        return;
    }
    flashSaleSection.classList.remove('hidden');
    const flashItems = products.slice(0, 8);
    flashSaleList.innerHTML = flashItems.map((p, idx) => {
        const discount = 15 + ((idx * 7) % 25);
        const soldPct = Math.min(92, 45 + ((idx * 13) % 45));
        const soldNum = p.soldCount || (12 + idx * 5);
        return `
        <a href="product-detail.html?id=${p.id}" class="fs-item">
            <div class="fs-img-wrap">
                <img src="${p.image || DEFAULT_PRODUCT_IMG}" alt="${sanitize(p.name)}" loading="lazy" onerror="this.src='${DEFAULT_PRODUCT_IMG}'">
                <span class="fs-discount-badge">-${discount}%</span>
            </div>
            <div class="fs-info">
                <div class="fs-price">${formatRp(p.price)}</div>
                <div class="fs-progress">
                    <div class="fs-progress-bar" style="width: ${soldPct}%"></div>
                    <span class="fs-progress-text">🔥 ${soldNum} Terjual</span>
                </div>
            </div>
        </a>`;
    }).join('');
}

// ==================== HOME & EXPLORE CATALOG ====================
if (homeProducts || exploreProducts) {
    if (homeProducts) showSkeleton(homeProducts, 6, 'card');
    if (exploreProducts) showSkeleton(exploreProducts, 8, 'card');

    let productsUnsub = null;

    async function subscribeCatalogProducts() {
        await ensureGuestOrUserSession();
        if (productsUnsub) productsUnsub();

        productsUnsub = onSnapshot(collection(db, "products"), (snapshot) => {
            currentProducts = [];
            snapshot.forEach(docSnap => {
                const data = docSnap.data();
                if (data.isActive !== false) {
                    currentProducts.push({ id: docSnap.id, ...data });
                }
            });

            // Sort newest first by default
            currentProducts.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));

            if (homeProducts) {
                renderCategoryChips(homeChips, currentProducts);
                renderFlashSale(currentProducts);
                filterAndRenderHome();
            }
            if (exploreProducts) {
                renderCategoryChips(exploreChips, currentProducts);
                filterAndSortExplore();
            }
        }, async (error) => {
            console.warn("Retrying product catalog listener:", error);
            await ensureGuestOrUserSession();
            setTimeout(subscribeCatalogProducts, 400);
        });
    }

    subscribeCatalogProducts();

    if (homeChips) {
        homeChips.addEventListener('click', (e) => {
            const chip = e.target.closest('.chip');
            if (!chip) return;
            homeChips.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            activeCategory = chip.dataset.category;
            filterAndRenderHome();
        });
    }

    if (exploreChips) {
        exploreChips.addEventListener('click', (e) => {
            const chip = e.target.closest('.chip');
            if (!chip) return;
            exploreChips.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            activeCategory = chip.dataset.category;
            filterAndSortExplore();
        });
    }

    if (sortSelect) {
        sortSelect.addEventListener('change', filterAndSortExplore);
    }
}

function filterAndRenderHome() {
    if (!homeProducts) return;
    const filtered = activeCategory === 'Semua'
        ? currentProducts
        : currentProducts.filter(p => (p.categoryName || '').trim() === activeCategory);
    renderProductGrid(filtered, homeProducts);
}

function filterAndSortExplore() {
    if (!exploreProducts) return;
    const filtered = activeCategory === 'Semua'
        ? [...currentProducts]
        : currentProducts.filter(p => (p.categoryName || '').trim() === activeCategory);

    const sortVal = sortSelect ? sortSelect.value : 'newest';
    filtered.sort((a, b) => {
        if (sortVal === 'newest') return (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0);
        if (sortVal === 'price-low') return (Number(a.price) || 0) - (Number(b.price) || 0);
        if (sortVal === 'price-high') return (Number(b.price) || 0) - (Number(a.price) || 0);
        if (sortVal === 'bestselling') return (Number(b.soldCount) || 0) - (Number(a.soldCount) || 0);
        return 0;
    });

    if (exploreCountLabel) {
        exploreCountLabel.textContent = `${filtered.length} Produk (${activeCategory})`;
    }
    renderProductGrid(filtered, exploreProducts);
}

// ==================== SHOPEE PRODUCT DETAIL PAGE ====================
if (productDetailContainer) {
    const productId = urlParams.get('id');
    let productData = null;
    let normalizedVariantGroups = [];
    let selectedVariantsMap = {};
    let currentUnitPrice = 0;
    let selectedQty = 1;
    let pendingActionType = 'cart'; // 'cart' | 'buy'

    if (!productId) {
        window.location.replace('home.html');
    } else {
        loadProductDetail();
    }

    async function loadProductDetail() {
        try {
            productDetailContainer.innerHTML = `
                <div class="loading-state">
                    <div class="loading-spinner"></div>
                    <p>Memuat detail produk...</p>
                </div>`;

            await ensureGuestOrUserSession();
            const docRef = doc(db, "products", productId);
            const docSnap = await getDoc(docRef);

            if (!docSnap.exists()) {
                productDetailContainer.innerHTML = `
                    <div class="empty-state">
                        <span class="material-symbols-outlined">Search_off</span>
                        <h3>Produk Tidak Ditemukan</h3>
                        <p>Produk ini mungkin sudah dihapus atau tidak tersedia.</p>
                        <a href="home.html" class="btn btn-primary">Kembali ke Beranda</a>
                    </div>`;
                return;
            }

            productData = { id: docSnap.id, ...docSnap.data() };
            window.__currentDetailProduct = productData;
            normalizedVariantGroups = normalizeVariants(productData.variants);
            currentUnitPrice = Number(productData.price) || 0;

            renderDetail();
            if (urlParams.get('buy') === '1') {
                setTimeout(() => window.handleActionTrigger('buy'), 200);
            }
        } catch (error) {
            console.error("Detail error:", error);
            showToast("Gagal memuat detail produk", "error");
        }
    }

    function renderDetail() {
        const isWishlisted = userWishlist.has(productData.id);
        const seed = productData.id.charCodeAt(0) || 7;
        const rating = productData.rating ? Number(productData.rating).toFixed(1) : (4.8 + (seed % 3) * 0.1).toFixed(1);
        const soldCount = productData.soldCount !== undefined ? productData.soldCount : ((seed * 11) % 90 + 12);
        const oldPrice = Math.round((Number(productData.price) || 0) * 1.25);
        const hasVariants = normalizedVariantGroups.length > 0;
        const hasForms = Array.isArray(productData.customForms) && productData.customForms.length > 0;

        const variantSummaryNames = normalizedVariantGroups.map(g => g.name).join(', ');
        const formSummaryNames = (productData.customForms || []).map(f => f.label).join(', ');

        productDetailContainer.innerHTML = `
            <div class="product-detail-layout">
                <!-- Gallery -->
                <div class="detail-gallery">
                    <span class="shopee-star-badge" style="top:12px; font-size:0.75rem; padding:3px 10px;">Star+</span>
                    <img src="${productData.image || DEFAULT_PRODUCT_IMG}" alt="${sanitize(productData.name)}" onerror="this.src='${DEFAULT_PRODUCT_IMG}'">
                    <button type="button" class="wishlist-btn-large ${isWishlisted ? 'active' : ''}" data-wishlist-id="${productData.id}" onclick="window.toggleWishlist(event, '${productData.id}')">
                        <span class="material-symbols-outlined">favorite</span>
                    </button>
                </div>

                <!-- Right Column Info -->
                <div class="detail-info-col">
                    <!-- Shopee Flash Price Banner -->
                    <div class="shopee-price-banner">
                        <div>
                            <div class="shopee-price-main" id="detail-main-price">${formatRp(productData.price)}</div>
                            <div class="shopee-price-sub">${formatRp(oldPrice)}</div>
                        </div>
                        <div class="shopee-flash-tag">
                            <span class="material-symbols-outlined" style="font-size:16px;">bolt</span>
                            HARGA SPESIAL
                        </div>
                    </div>

                    <!-- Title & Rating Card -->
                    <div class="detail-card">
                        <div style="margin-bottom:6px;">
                            <span class="badge badge-primary">${sanitize(productData.categoryName || 'Produk Digital')}</span>
                        </div>
                        <h1 class="detail-title">
                            <span class="inline-star-tag" style="font-size:0.7rem; padding:1px 6px;">Star+</span>
                            ${sanitize(productData.name)}
                        </h1>
                        <div class="detail-stats-row">
                            <div class="detail-stat-item">
                                <span class="material-symbols-outlined">star</span>
                                <strong>${rating}</strong>/5.0
                            </div>
                            <span>|</span>
                            <div class="detail-stat-item">
                                <strong>${soldCount}</strong> Terjual
                            </div>
                            <span>|</span>
                            <div class="detail-stat-item" style="color:var(--secondary);">
                                <span class="material-symbols-outlined" style="color:var(--secondary);">verified</span>
                                100% Original
                            </div>
                        </div>
                    </div>

                    <!-- Clickable Variant / Form Row (Shopee Style) -->
                    ${(hasVariants || hasForms) ? `
                    <div class="shopee-select-row" onclick="window.handleActionTrigger('cart')">
                        <div class="shopee-select-left">
                            <span class="material-symbols-outlined" style="color:var(--primary);">tune</span>
                            <div>
                                <div>Pilih ${hasVariants ? `Varian (${sanitize(variantSummaryNames)})` : 'Data Pesanan'}</div>
                                ${hasForms ? `<div style="font-size:0.74rem; color:var(--text-muted); font-weight:400;">Form: ${sanitize(formSummaryNames)}</div>` : ''}
                            </div>
                        </div>
                        <span class="material-symbols-outlined" style="color:var(--text-muted);">chevron_right</span>
                    </div>
                    ` : ''}

                    <!-- Shopee Guarantee Strip -->
                    <div class="guarantee-strip">
                        <div class="g-item">
                            <span class="material-symbols-outlined">verified_user</span>
                            Garansi Resmi UmaDigi
                        </div>
                        <div class="g-item">
                            <span class="material-symbols-outlined">bolt</span>
                            Proses Cepat & Instan
                        </div>
                        <div class="g-item">
                            <span class="material-symbols-outlined">support_agent</span>
                            Full Support Admin
                        </div>
                    </div>

                    <!-- Shopee Store Info Card -->
                    <div class="seller-card">
                        <div class="seller-left">
                            <div class="seller-avatar" style="background:#FFFFFF; border:1px solid var(--border); padding:3px;">
                                <img src="../assets/img/logo.png" alt="UmaDigi Logo" style="width:100%; height:100%; border-radius:50%; object-fit:contain;">
                                <span class="seller-mall-tag">Star+</span>
                            </div>
                            <div>
                                <div class="seller-name">UmaDigi Official Store</div>
                                <div class="seller-status">
                                    <span style="width:7px;height:7px;border-radius:50%;background:var(--secondary);display:inline-block;"></span>
                                    Online · Respon Cepat
                                </div>
                            </div>
                        </div>
                        <div style="display:flex; gap:6px;">
                            <a href="chat.html" class="btn btn-outline btn-sm">
                                <span class="material-symbols-outlined" style="font-size:16px;">chat</span> Chat
                            </a>
                            <a href="explore.html" class="btn btn-ghost btn-sm">Kunjungi Toko</a>
                        </div>
                    </div>

                    <!-- Product Description -->
                    <div class="detail-card detail-desc-box">
                        <h3>Deskripsi Produk</h3>
                        <div class="desc-content">${sanitize(productData.description || 'Produk original berkualitas dari UmaDigi Store.')}</div>
                    </div>
                </div>
            </div>

            <!-- Shopee Fixed Bottom Action Bar -->
            <div class="shopee-bottom-action-bar">
                <a href="chat.html" class="action-btn-teal">
                    <span class="material-symbols-outlined">chat</span>
                    <span>Chat</span>
                </a>
                <button type="button" class="action-btn-cart" onclick="window.handleActionTrigger('cart')">
                    <span class="material-symbols-outlined">add_shopping_cart</span>
                    <span>+ Keranjang</span>
                </button>
                <button type="button" class="action-btn-buy" onclick="window.handleActionTrigger('buy')">
                    Beli Sekarang
                </button>
            </div>
        `;
    }

    // Trigger Variant Modal or Add to Cart (Shows Pop-up Login if not logged in)
    window.handleActionTrigger = function (action) {
        if (!isRealUser(auth.currentUser)) {
            if (typeof window.openAuthModal === 'function') {
                window.openAuthModal('login', () => {
                    pendingActionType = action;
                    openVariantModal();
                });
            } else {
                showToast("Silakan login terlebih dahulu", "warning");
            }
            return;
        }
        pendingActionType = action;
        openVariantModal();
    };

    function recalculateModalPrice() {
        let price = Number(productData.price) || 0;
        Object.values(selectedVariantsMap).forEach(opt => {
            if (opt && Number(opt.price) > 0) {
                price = Number(opt.price);
            }
        });
        currentUnitPrice = price;

        const priceEl = document.getElementById('v-modal-price');
        if (priceEl) {
            priceEl.textContent = formatRp(currentUnitPrice * selectedQty);
        }

        const labelEl = document.getElementById('v-modal-selected-label');
        if (labelEl) {
            const chosen = Object.entries(selectedVariantsMap).map(([g, o]) => `${g}: ${o.label}`).join(', ');
            labelEl.textContent = chosen ? `Dipilih: ${chosen}` : 'Stok Tersedia · Pengiriman Instan';
        }
    }

    function openVariantModal() {
        const overlay = document.getElementById('variant-overlay');
        const img = document.getElementById('v-modal-img');
        const container = document.getElementById('variant-selectors-container');
        const confirmBtn = document.getElementById('btn-confirm-variant');

        img.src = productData.image || DEFAULT_PRODUCT_IMG;
        img.onerror = () => { img.src = DEFAULT_PRODUCT_IMG; };

        selectedQty = 1;
        const qtyValEl = document.getElementById('v-qty-val');
        if (qtyValEl) qtyValEl.textContent = '1';

        if (confirmBtn) {
            confirmBtn.textContent = pendingActionType === 'buy' ? 'Beli Sekarang' : 'Masukkan Keranjang';
        }

        let html = '';

        // 1. Render Multi-Group Variants
        if (normalizedVariantGroups.length > 0) {
            normalizedVariantGroups.forEach((group, gIdx) => {
                // Preselect first option if none selected yet
                if (!selectedVariantsMap[group.name] && group.options.length > 0) {
                    selectedVariantsMap[group.name] = group.options[0];
                }
                const currentChosen = selectedVariantsMap[group.name]?.label;

                html += `
                    <div class="v-section" data-group-index="${gIdx}">
                        <h4>${sanitize(group.name)}</h4>
                        <div class="v-chips-container">
                            ${group.options.map((opt, oIdx) => `
                                <button type="button"
                                    class="v-chip ${currentChosen === opt.label ? 'active' : ''}"
                                    data-group="${sanitize(group.name)}"
                                    data-label="${sanitize(opt.label)}"
                                    data-price="${Number(opt.price) || 0}"
                                    data-opt-idx="${oIdx}">
                                    ${sanitize(opt.label)} ${Number(opt.price) > 0 ? `(${formatRp(opt.price)})` : ''}
                                </button>
                            `).join('')}
                        </div>
                    </div>`;
            });
        }

        // 2. Render Custom Forms
        if (Array.isArray(productData.customForms) && productData.customForms.length > 0) {
            html += `<div class="v-section"><h4>Data Pesanan Pelanggan</h4>`;
            productData.customForms.forEach((f) => {
                const isReq = f.required !== false;
                const placeholder = f.placeholder || `Masukkan ${f.label}...`;
                html += `
                    <div class="form-group" style="margin-bottom: 10px;">
                        <label>${sanitize(f.label)} ${isReq ? '<span class="text-danger">*</span>' : ''}</label>
                        ${f.type === 'textarea'
                            ? `<textarea class="form-control custom-form-input" data-label="${sanitize(f.label)}" placeholder="${sanitize(placeholder)}" ${isReq ? 'required' : ''} rows="2"></textarea>`
                            : `<input type="${sanitize(f.type || 'text')}" class="form-control custom-form-input" data-label="${sanitize(f.label)}" placeholder="${sanitize(placeholder)}" ${isReq ? 'required' : ''}>`
                        }
                    </div>`;
            });
            html += `</div>`;
        }

        container.innerHTML = html;
        recalculateModalPrice();
        overlay.classList.add('show');

        // Chip selection listeners
        container.querySelectorAll('.v-chip').forEach(chip => {
            chip.addEventListener('click', (e) => {
                const btn = e.currentTarget;
                const grpName = btn.dataset.group;
                const section = btn.closest('.v-section');
                section.querySelectorAll('.v-chip').forEach(c => c.classList.remove('active'));
                btn.classList.add('active');

                selectedVariantsMap[grpName] = {
                    label: btn.dataset.label,
                    price: Number(btn.dataset.price) || 0
                };
                recalculateModalPrice();
            });
        });
    }

    // Modal Quantity Controls
    document.getElementById('v-qty-minus')?.addEventListener('click', () => {
        if (selectedQty > 1) {
            selectedQty--;
            document.getElementById('v-qty-val').textContent = String(selectedQty);
            recalculateModalPrice();
        }
    });
    document.getElementById('v-qty-plus')?.addEventListener('click', () => {
        selectedQty++;
        document.getElementById('v-qty-val').textContent = String(selectedQty);
        recalculateModalPrice();
    });

    // Close Modal
    const closeVariantModal = () => {
        document.getElementById('variant-overlay')?.classList.remove('show');
    };
    document.getElementById('btn-close-variant')?.addEventListener('click', closeVariantModal);
    document.getElementById('variant-overlay')?.addEventListener('click', (e) => {
        if (e.target.id === 'variant-overlay') closeVariantModal();
    });

    // Confirm Variant & Execute Action
    document.getElementById('btn-confirm-variant')?.addEventListener('click', async () => {
        // Validate all variant groups selected
        for (const group of normalizedVariantGroups) {
            if (!selectedVariantsMap[group.name]) {
                showToast(`Silakan pilih ${group.name} terlebih dahulu`, "warning");
                return;
            }
        }

        // Validate Custom Forms
        let formsValid = true;
        const collectedFormsObj = {};
        document.querySelectorAll('.custom-form-input').forEach(input => {
            const val = input.value.trim();
            if (input.required && !val) {
                formsValid = false;
                input.style.borderColor = 'var(--danger)';
            } else {
                input.style.borderColor = 'var(--border)';
                if (val) {
                    collectedFormsObj[input.dataset.label] = val;
                }
            }
        });

        if (!formsValid) {
            showToast("Mohon lengkapi semua data wajib (*)", "warning");
            return;
        }

        await executeCartAction(collectedFormsObj);
    });

    async function executeCartAction(formsObj = {}) {
        if (!isRealUser(auth.currentUser)) {
            if (typeof window.openAuthModal === 'function') {
                window.openAuthModal('login', () => executeCartAction(formsObj));
            }
            return;
        }
        const uid = auth.currentUser.uid;
        const confirmBtn = document.getElementById('btn-confirm-variant');
        if (confirmBtn) {
            confirmBtn.disabled = true;
            confirmBtn.textContent = 'Memproses...';
        }

        try {
            const variantKey = JSON.stringify(selectedVariantsMap);
            const formKey = JSON.stringify(formsObj);
            const cartItemId = safeEncode(`${productId}_${variantKey}_${formKey}`);

            const cartRef = doc(db, `cart/${uid}/items`, cartItemId);
            const cartSnap = await getDoc(cartRef);

            if (cartSnap.exists()) {
                const prevQty = Number(cartSnap.data().quantity) || 1;
                await setDoc(cartRef, {
                    quantity: prevQty + selectedQty,
                    price: currentUnitPrice,
                    updatedAt: serverTimestamp()
                }, { merge: true });
            } else {
                await setDoc(cartRef, {
                    productId: productData.id,
                    name: productData.name,
                    price: currentUnitPrice,
                    image: productData.image || '',
                    quantity: selectedQty,
                    selectedVariants: Object.keys(selectedVariantsMap).length > 0 ? selectedVariantsMap : null,
                    customForms: Object.keys(formsObj).length > 0 ? formsObj : null,
                    updatedAt: serverTimestamp()
                });
            }

            closeVariantModal();

            if (pendingActionType === 'buy') {
                window.location.href = 'checkout.html';
            } else {
                showToast("Berhasil dimasukkan ke Keranjang! 🛒", "success");
            }
        } catch (error) {
            console.error("Cart error:", error);
            showToast("Gagal menambahkan ke keranjang", "error");
        } finally {
            if (confirmBtn) {
                confirmBtn.disabled = false;
                confirmBtn.textContent = 'Konfirmasi';
            }
        }
    }
}