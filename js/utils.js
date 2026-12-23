// ============================================
// UmaDigi Store — Shared Utilities (Shopee Edition)
// Centralized helper functions for all modules
// ============================================

/**
 * Format number to Indonesian Rupiah currency (Shopee style: Rp15.000)
 * @param {number} amount
 * @returns {string}
 */
export function formatRp(amount) {
    const num = Number(amount) || 0;
    return 'Rp' + new Intl.NumberFormat('id-ID', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 0
    }).format(num);
}

/**
 * Format Firestore Timestamp or Date to readable Indonesian date
 * @param {object|Date|number} timestamp
 * @returns {string}
 */
export function formatDate(timestamp) {
    if (!timestamp) return '-';
    try {
        const date = typeof timestamp.toDate === 'function' ? timestamp.toDate() : new Date(timestamp);
        if (isNaN(date.getTime())) return '-';
        return new Intl.DateTimeFormat('id-ID', {
            day: 'numeric', month: 'short', year: 'numeric',
            hour: '2-digit', minute: '2-digit'
        }).format(date);
    } catch {
        return '-';
    }
}

/**
 * Format relative time (e.g., "5 menit lalu")
 * @param {object|Date|number} timestamp
 * @returns {string}
 */
export function formatTimeAgo(timestamp) {
    if (!timestamp) return 'Baru saja';
    try {
        const date = typeof timestamp.toDate === 'function' ? timestamp.toDate() : new Date(timestamp);
        if (isNaN(date.getTime())) return 'Baru saja';
        const now = new Date();
        const diff = Math.floor((now - date) / 1000);

        if (diff < 60) return 'Baru saja';
        if (diff < 3600) return `${Math.floor(diff / 60)} menit lalu`;
        if (diff < 86400) return `${Math.floor(diff / 3600)} jam lalu`;
        if (diff < 604800) return `${Math.floor(diff / 86400)} hari lalu`;
        return formatDate(timestamp);
    } catch {
        return 'Baru saja';
    }
}

/**
 * Sanitize string to prevent XSS — escapes HTML entities including quotes
 * @param {any} str
 * @returns {string}
 */
export function sanitize(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Compress & resize image file client-side to a lightweight Base64 DataURL
 * Prevents Firestore 1MB limit errors and works without Firebase Storage Blaze plan
 * @param {File} file
 * @param {number} maxWidth
 * @param {number} quality
 * @returns {Promise<string>} Base64 DataURL
 */
export function compressImage(file, maxWidth = 800, quality = 0.78) {
    return new Promise((resolve, reject) => {
        if (!file) {
            reject(new Error('File tidak ditemukan'));
            return;
        }
        if (!file.type.startsWith('image/')) {
            reject(new Error('File harus berupa gambar (JPG, PNG, WEBP)'));
            return;
        }
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Gagal membaca file gambar'));
        reader.onload = (e) => {
            const img = new Image();
            img.onerror = () => reject(new Error('Format gambar tidak valid'));
            img.onload = () => {
                let width = img.width;
                let height = img.height;
                if (width > maxWidth) {
                    height = Math.round((height * maxWidth) / width);
                    width = maxWidth;
                }
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(0, 0, width, height);
                ctx.drawImage(img, 0, 0, width, height);

                let dataUrl = canvas.toDataURL('image/jpeg', quality);
                // If still large (> 450KB base64), compress slightly more
                if (dataUrl.length > 450000) {
                    dataUrl = canvas.toDataURL('image/jpeg', 0.55);
                }
                resolve(dataUrl);
            };
            img.src = e.target.result;
        };
        reader.readAsDataURL(file);
    });
}

/**
 * Normalize product variants from any schema version (V2 or V3) into standard format:
 * [{ name: "Ukuran", options: [{ label: "XL", price: 50000 }] }]
 * @param {Array} variants
 * @returns {Array<{name: string, options: Array<{label: string, price: number}>}>}
 */
export function normalizeVariants(variants) {
    if (!Array.isArray(variants) || variants.length === 0) return [];

    // Case 1: Flat array of options without sub-options: [{ name: 'VIP', price: 50000 }]
    if (variants[0] && !Array.isArray(variants[0].options)) {
        return [{
            name: 'Pilih Paket / Varian',
            options: variants.map(v => ({
                label: String(v.label || v.name || 'Varian'),
                price: Number(v.price ?? v.priceAdjustment ?? 0)
            }))
        }];
    }

    // Case 2: Standard grouped variants: [{ name/groupName, options: [...] }]
    return variants.map(group => {
        const groupName = String(group.name || group.groupName || 'Varian');
        const rawOptions = Array.isArray(group.options) ? group.options : [];
        const options = rawOptions.map(opt => {
            if (typeof opt === 'string') {
                return { label: opt, price: 0 };
            }
            return {
                label: String(opt.label || opt.name || opt.option || ''),
                price: Number(opt.price ?? opt.priceAdjustment ?? 0)
            };
        }).filter(o => o.label);
        return { name: groupName, options };
    }).filter(g => g.name && g.options.length > 0);
}

/**
 * Format selectedVariants (from cart or order item) into readable string
 * Supports Object { Group: { label, price } }, Object { Group: "Label" }, or Array [{ name, label, group, option }]
 * @param {any} selectedVariants
 * @returns {string}
 */
export function formatVariantsText(selectedVariants) {
    if (!selectedVariants) return '';
    if (typeof selectedVariants === 'string') return selectedVariants;

    if (Array.isArray(selectedVariants)) {
        return selectedVariants.map(v => {
            if (typeof v === 'string') return v;
            const grp = v.group || v.groupName || '';
            const lbl = v.label || v.option || v.name || '';
            return grp ? `${grp}: ${lbl}` : lbl;
        }).filter(Boolean).join(', ');
    }

    if (typeof selectedVariants === 'object') {
        return Object.entries(selectedVariants).map(([group, val]) => {
            if (val === null || val === undefined) return '';
            if (typeof val === 'object') {
                const lbl = val.label || val.option || val.name || '';
                return lbl ? `${group}: ${lbl}` : '';
            }
            return `${group}: ${val}`;
        }).filter(Boolean).join(', ');
    }
    return '';
}

/**
 * Format customForms (from cart or order item) into array of { label, value }
 * Supports Object { Label: "Value" } or Array [{ label, value }]
 * @param {any} customForms
 * @returns {Array<{label: string, value: string}>}
 */
export function normalizeCustomFormsData(customForms) {
    if (!customForms) return [];
    if (Array.isArray(customForms)) {
        return customForms
            .map(f => ({ label: String(f.label || ''), value: String(f.value || '') }))
            .filter(f => f.label && f.value);
    }
    if (typeof customForms === 'object') {
        return Object.entries(customForms)
            .map(([k, v]) => ({ label: String(k), value: String(v ?? '') }))
            .filter(f => f.label && f.value);
    }
    return [];
}

/**
 * Default fallback image SVG data URI so broken images NEVER occur
 */
export const DEFAULT_PRODUCT_IMG = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='400' viewBox='0 0 400 400'%3E%3Crect width='400' height='400' fill='%23F3F3EF'/%3E%3Crect x='148' y='146' width='104' height='76' rx='6' fill='none' stroke='%23B8B8AE' stroke-width='4'/%3E%3Ccircle cx='178' cy='172' r='8' fill='%23B8B8AE'/%3E%3Cpath d='M152 214l30-24 22 18 18-14 26 20' fill='none' stroke='%23B8B8AE' stroke-width='4' stroke-linecap='round' stroke-linejoin='round'/%3E%3Ctext x='200' y='254' font-family='sans-serif' font-size='14' font-weight='600' fill='%2376766E' text-anchor='middle'%3EUmaDigi Store%3C/text%3E%3C/svg%3E";

/**
 * Create toast container if it doesn't exist
 */
function createToastContainer() {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.setAttribute('aria-live', 'polite');
        document.body.appendChild(container);
    }
    return container;
}

const TOAST_ICONS = {
    success: 'check_circle',
    error: 'error',
    warning: 'warning',
    info: 'info'
};

/**
 * Show a Shopee-style toast notification
 * @param {string} message
 * @param {'success'|'error'|'warning'|'info'} type
 * @param {number} duration
 */
export function showToast(message, type = 'success', duration = 3000) {
    const container = createToastContainer();
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `
        <span class="material-symbols-outlined toast-icon">${TOAST_ICONS[type] || 'info'}</span>
        <span class="toast-msg">${sanitize(message)}</span>
    `;
    container.appendChild(toast);
    requestAnimationFrame(() => {
        requestAnimationFrame(() => toast.classList.add('show'));
    });
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 300);
    }, duration);
}

/**
 * Show skeleton loading placeholders
 * @param {HTMLElement} container
 * @param {number} count
 * @param {'card'|'list'|'banner'} type
 */
export function showSkeleton(container, count = 4, type = 'card') {
    if (!container) return;
    let html = '';
    for (let i = 0; i < count; i++) {
        if (type === 'card') {
            html += `
                <div class="skeleton-card">
                    <div class="skeleton skeleton-img"></div>
                    <div class="skeleton-body">
                        <div class="skeleton skeleton-text" style="width:85%"></div>
                        <div class="skeleton skeleton-text" style="width:55%"></div>
                        <div class="skeleton skeleton-text" style="width:70%"></div>
                    </div>
                </div>`;
        } else if (type === 'list') {
            html += `
                <div class="skeleton-list-item">
                    <div class="skeleton skeleton-avatar"></div>
                    <div class="skeleton-body" style="flex:1">
                        <div class="skeleton skeleton-text" style="width:70%"></div>
                        <div class="skeleton skeleton-text" style="width:45%"></div>
                    </div>
                </div>`;
        } else if (type === 'banner') {
            html += `<div class="skeleton skeleton-banner"></div>`;
        }
    }
    container.innerHTML = html;
}

/**
 * Get Shopee-style order status badge HTML
 * @param {string} status
 * @returns {string}
 */
export function getStatusBadge(status) {
    const map = {
        pending: { label: 'Menunggu Konfirmasi', color: 'warning', icon: 'schedule' },
        processing: { label: 'Sedang Diproses', color: 'info', icon: 'inventory_2' },
        shipped: { label: 'Dikirim', color: 'info', icon: 'local_shipping' },
        completed: { label: 'Selesai', color: 'success', icon: 'check_circle' },
        cancelled: { label: 'Dibatalkan', color: 'danger', icon: 'cancel' }
    };
    const s = map[status] || { label: status || 'Pending', color: 'default', icon: 'help' };
    return `<span class="badge badge-${s.color}"><span class="material-symbols-outlined" style="font-size:14px">${s.icon}</span> ${s.label}</span>`;
}

/**
 * Debounce function calls
 * @param {Function} fn
 * @param {number} delay
 * @returns {Function}
 */
export function debounce(fn, delay = 250) {
    let timer;
    return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), delay);
    };
}

/**
 * Generate a short random ID
 * @returns {string}
 */
export function generateId() {
    return Date.now().toString(36) + Math.random().toString(36).substring(2, 7);
}

/**
 * Encode string safely for Firestore document IDs
 * @param {string} str
 * @returns {string}
 */
export function safeEncode(str) {
    return encodeURIComponent(str).replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 80);
}

/**
 * Show Shopee-style confirmation dialog
 * @param {string} title
 * @param {string} message
 * @param {string} confirmText
 * @param {'danger'|'primary'} type
 * @returns {Promise<boolean>}
 */
export function showConfirm(title, message, confirmText = 'Ya', type = 'danger') {
    return new Promise((resolve) => {
        const overlay = document.createElement('div');
        overlay.className = 'confirm-overlay';
        overlay.innerHTML = `
            <div class="confirm-dialog">
                <h3 class="confirm-title">${sanitize(title)}</h3>
                <p class="confirm-message">${sanitize(message)}</p>
                <div class="confirm-actions">
                    <button type="button" class="btn btn-ghost" id="confirm-cancel">Batal</button>
                    <button type="button" class="btn btn-${type === 'danger' ? 'danger' : 'primary'}" id="confirm-ok">${sanitize(confirmText)}</button>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));

        const close = (result) => {
            overlay.classList.remove('show');
            setTimeout(() => overlay.remove(), 250);
            resolve(result);
        };

        overlay.querySelector('#confirm-cancel').onclick = () => close(false);
        overlay.querySelector('#confirm-ok').onclick = () => close(true);
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) close(false);
        });
    });
}
