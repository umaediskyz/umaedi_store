import { auth, db, isRealUser } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import {
    collection,
    doc,
    setDoc,
    addDoc,
    getDoc,
    getDocs,
    query,
    where,
    orderBy,
    onSnapshot,
    serverTimestamp,
    increment
} from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import {
    sanitize,
    showToast,
    formatRp,
    compressImage,
    DEFAULT_PRODUCT_IMG
} from "./utils.js";

let currentUser = null;
let currentUserName = "Pelanggan";
let currentUserEmail = "";
let allMessages = [];
let cachedProducts = [];
let cachedOrders = [];

// Pending composer context
let pendingReply = null;       // { id, senderName, text }
let pendingImageData = '';     // compressed base64 dataURL
let pendingProduct = null;     // { id, name, price, image }
let pendingOrder = null;       // { id, shortId, total, status }
let typingTimer = null;
let lastTypingSent = 0;

function formatClock(timestamp) {
    if (!timestamp) return 'Baru';
    try {
        const d = typeof timestamp.toDate === 'function' ? timestamp.toDate() : new Date(timestamp);
        if (isNaN(d.getTime())) return 'Baru';
        return new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' }).format(d);
    } catch {
        return 'Baru';
    }
}

function getDateKey(timestamp) {
    if (!timestamp) return '';
    try {
        const d = typeof timestamp.toDate === 'function' ? timestamp.toDate() : new Date(timestamp);
        if (isNaN(d.getTime())) return '';
        return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    } catch {
        return '';
    }
}

function formatDateLabel(timestamp) {
    if (!timestamp) return 'Hari ini';
    try {
        const d = typeof timestamp.toDate === 'function' ? timestamp.toDate() : new Date(timestamp);
        if (isNaN(d.getTime())) return 'Hari ini';
        const today = new Date();
        const yesterday = new Date();
        yesterday.setDate(today.getDate() - 1);
        const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
        if (sameDay(d, today)) return 'Hari ini';
        if (sameDay(d, yesterday)) return 'Kemarin';
        return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
    } catch {
        return 'Hari ini';
    }
}

function safeLinkify(rawText) {
    const escaped = sanitize(rawText);
    return escaped.replace(/(https?:\/\/[^\s<]+)/g, (url) => {
        return `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`;
    });
}

function statusLabel(status) {
    const map = {
        pending: 'Menunggu',
        processing: 'Diproses',
        shipped: 'Dikirim',
        completed: 'Selesai',
        cancelled: 'Dibatalkan'
    };
    return map[status] || status || 'Pending';
}

document.addEventListener("DOMContentLoaded", () => {
    const chatBox = document.getElementById("chat-box");
    const chatForm = document.getElementById("chat-form");
    const chatInput = document.getElementById("chat-input");
    const btnSend = document.getElementById("btn-send-chat");
    const quickBar = document.getElementById("chat-quick-bar");
    const charCount = document.getElementById("chat-char-count");
    const scrollBottomBtn = document.getElementById("btn-scroll-bottom");

    // Search
    const searchBar = document.getElementById("chat-search-bar");
    const searchInput = document.getElementById("chat-search-input");
    const searchCount = document.getElementById("chat-search-count");

    // Preview & Attach
    const previewBar = document.getElementById("chat-preview-bar");
    const previewContent = document.getElementById("chat-preview-content");
    const btnClearPreview = document.getElementById("btn-clear-preview");
    const attachMenu = document.getElementById("attach-menu");
    const btnToggleAttach = document.getElementById("btn-toggle-attach");
    const chatImageFile = document.getElementById("chat-image-file");

    // Lightbox
    const lightbox = document.getElementById("chat-lightbox");
    const lightboxImg = document.getElementById("lightbox-img");

    function openLightbox(src) {
        if (!src || !lightbox || !lightboxImg) return;
        lightboxImg.src = src;
        lightbox.classList.add("show");
    }
    document.getElementById("btn-close-lightbox")?.addEventListener("click", () => lightbox?.classList.remove("show"));
    lightbox?.addEventListener("click", (e) => {
        if (e.target === lightbox) lightbox.classList.remove("show");
    });

    // Modal helpers
    document.querySelectorAll('[data-close-modal]').forEach(btn => {
        btn.addEventListener('click', () => {
            document.getElementById(btn.dataset.closeModal)?.classList.remove('show');
        });
    });
    document.querySelectorAll('.modal-overlay').forEach(overlay => {
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) overlay.classList.remove('show');
        });
    });
    document.getElementById("btn-open-chat-info")?.addEventListener("click", () => {
        document.getElementById("modal-chat-info")?.classList.add("show");
    });

    // Toggle search
    document.getElementById("btn-toggle-search")?.addEventListener("click", () => {
        searchBar?.classList.toggle("show");
        if (searchBar?.classList.contains("show")) {
            searchInput?.focus();
        } else {
            if (searchInput) searchInput.value = "";
            if (searchCount) searchCount.textContent = "";
            renderMessages(allMessages, false);
        }
    });
    document.getElementById("btn-close-search")?.addEventListener("click", () => {
        searchBar?.classList.remove("show");
        if (searchInput) searchInput.value = "";
        if (searchCount) searchCount.textContent = "";
        renderMessages(allMessages, false);
    });
    searchInput?.addEventListener("input", () => {
        const term = searchInput.value.trim().toLowerCase();
        renderMessages(allMessages, false, term);
    });

    // Auto-grow textarea & char count
    function resizeTextarea() {
        if (!chatInput) return;
        chatInput.style.height = 'auto';
        chatInput.style.height = `${Math.min(110, chatInput.scrollHeight)}px`;
        const len = chatInput.value.length;
        if (charCount) {
            charCount.classList.toggle('show', len >= 1500);
            charCount.classList.toggle('warn', len >= 1900);
            charCount.textContent = `${len}/2000`;
        }
    }
    chatInput?.addEventListener("input", () => {
        resizeTextarea();
        notifyTyping();
    });
    chatInput?.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            chatForm?.dispatchEvent(new Event("submit", { cancelable: true }));
        }
    });

    function notifyTyping() {
        if (!currentUser) return;
        const now = Date.now();
        if (now - lastTypingSent > 3000) {
            lastTypingSent = now;
            setDoc(doc(db, "chats", currentUser.uid), { typingUser: true }, { merge: true }).catch(() => {});
        }
        clearTimeout(typingTimer);
        typingTimer = setTimeout(() => {
            if (currentUser) {
                setDoc(doc(db, "chats", currentUser.uid), { typingUser: false }, { merge: true }).catch(() => {});
            }
        }, 3500);
    }

    // Scroll-to-bottom visibility
    chatBox?.addEventListener("scroll", () => {
        const dist = chatBox.scrollHeight - chatBox.scrollTop - chatBox.clientHeight;
        scrollBottomBtn?.classList.toggle("show", dist > 160);
    });
    scrollBottomBtn?.addEventListener("click", () => {
        if (chatBox) chatBox.scrollTop = chatBox.scrollHeight;
    });

    // Preview bar management
    function updatePreviewBar() {
        if (!previewBar || !previewContent) return;
        if (pendingImageData) {
            previewContent.innerHTML = `
                <img src="${pendingImageData}" class="chat-preview-thumb" alt="Preview">
                <div class="chat-preview-text">
                    <strong>Foto siap dikirim</strong>
                    <span>Tambahkan keterangan jika diperlukan</span>
                </div>`;
            previewBar.classList.add("show");
        } else if (pendingProduct) {
            previewContent.innerHTML = `
                <img src="${pendingProduct.image || DEFAULT_PRODUCT_IMG}" class="chat-preview-thumb" alt="">
                <div class="chat-preview-text">
                    <strong>Tanyakan Produk</strong>
                    <span>${sanitize(pendingProduct.name)} &middot; ${formatRp(pendingProduct.price)}</span>
                </div>`;
            previewBar.classList.add("show");
        } else if (pendingOrder) {
            previewContent.innerHTML = `
                <div class="chat-preview-text">
                    <strong>Lampirkan Pesanan #${sanitize(pendingOrder.shortId)}</strong>
                    <span>${formatRp(pendingOrder.total)} &middot; ${sanitize(statusLabel(pendingOrder.status))}</span>
                </div>`;
            previewBar.classList.add("show");
        } else if (pendingReply) {
            previewContent.innerHTML = `
                <div class="chat-preview-text">
                    <strong>Membalas ${sanitize(pendingReply.senderName)}</strong>
                    <span>${sanitize(pendingReply.text)}</span>
                </div>`;
            previewBar.classList.add("show");
        } else {
            previewBar.classList.remove("show");
            previewContent.innerHTML = "";
        }
    }

    function clearPending() {
        pendingReply = null;
        pendingImageData = '';
        pendingProduct = null;
        pendingOrder = null;
        if (chatImageFile) chatImageFile.value = '';
        updatePreviewBar();
    }
    btnClearPreview?.addEventListener("click", clearPending);

    // Attachment popover toggle
    btnToggleAttach?.addEventListener("click", (e) => {
        e.stopPropagation();
        attachMenu?.classList.toggle("show");
    });
    document.addEventListener("click", (e) => {
        if (attachMenu && !attachMenu.contains(e.target) && e.target !== btnToggleAttach) {
            attachMenu.classList.remove("show");
        }
    });

    // Attach image
    document.getElementById("btn-attach-image")?.addEventListener("click", () => {
        attachMenu?.classList.remove("show");
        chatImageFile?.click();
    });
    chatImageFile?.addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            showToast("Memproses gambar...", "info");
            const dataUrl = await compressImage(file, 720, 0.72);
            clearPending();
            pendingImageData = dataUrl;
            updatePreviewBar();
            chatInput?.focus();
        } catch (err) {
            showToast(err.message || "Gagal membaca gambar", "error");
        }
    });

    // Attach Product Picker
    document.getElementById("btn-attach-product")?.addEventListener("click", async () => {
        attachMenu?.classList.remove("show");
        const modal = document.getElementById("modal-pick-product");
        const listEl = document.getElementById("picker-product-list");
        modal?.classList.add("show");
        if (!cachedProducts.length && listEl) {
            listEl.innerHTML = '<div style="text-align:center; padding:24px; color:var(--text-muted); font-size:0.84rem;">Memuat daftar produk...</div>';
            try {
                const snap = await getDocs(collection(db, "products"));
                cachedProducts = [];
                snap.forEach(d => {
                    const data = d.data();
                    if (data.isActive !== false) cachedProducts.push({ id: d.id, ...data });
                });
            } catch {
                listEl.innerHTML = '<p style="text-align:center; padding:20px; color:var(--danger);">Gagal memuat produk.</p>';
                return;
            }
        }
        renderProductPicker(cachedProducts);
    });

    document.getElementById("picker-product-search")?.addEventListener("input", (e) => {
        const q = e.target.value.trim().toLowerCase();
        const filtered = q ? cachedProducts.filter(p => (p.name || '').toLowerCase().includes(q)) : cachedProducts;
        renderProductPicker(filtered);
    });

    function renderProductPicker(items) {
        const listEl = document.getElementById("picker-product-list");
        if (!listEl) return;
        if (!items.length) {
            listEl.innerHTML = '<p style="text-align:center; padding:24px; color:var(--text-muted); font-size:0.84rem;">Produk tidak ditemukan.</p>';
            return;
        }
        listEl.innerHTML = items.map(p => `
            <button type="button" class="picker-item" data-pid="${p.id}">
                <img src="${p.image || DEFAULT_PRODUCT_IMG}" alt="" onerror="this.src='${DEFAULT_PRODUCT_IMG}'">
                <div class="picker-item-info">
                    <div class="picker-item-title">${sanitize(p.name)}</div>
                    <div class="picker-item-sub">${formatRp(p.price)}</div>
                </div>
            </button>
        `).join('');
        listEl.querySelectorAll(".picker-item").forEach(btn => {
            btn.addEventListener("click", () => {
                const p = items.find(x => x.id === btn.dataset.pid);
                if (!p) return;
                clearPending();
                pendingProduct = { id: p.id, name: p.name, price: Number(p.price) || 0, image: p.image || '' };
                updatePreviewBar();
                document.getElementById("modal-pick-product")?.classList.remove("show");
                chatInput?.focus();
            });
        });
    }

    // Attach Order Picker
    document.getElementById("btn-attach-order")?.addEventListener("click", async () => {
        attachMenu?.classList.remove("show");
        if (!currentUser) {
            window.openAuthModal?.('login');
            return;
        }
        const modal = document.getElementById("modal-pick-order");
        const listEl = document.getElementById("picker-order-list");
        modal?.classList.add("show");
        if (listEl) {
            listEl.innerHTML = '<div style="text-align:center; padding:24px; color:var(--text-muted); font-size:0.84rem;">Memuat pesanan Anda...</div>';
        }
        try {
            const snap = await getDocs(query(collection(db, "orders"), where("userId", "==", currentUser.uid)));
            cachedOrders = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            cachedOrders.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
            if (!cachedOrders.length) {
                listEl.innerHTML = '<p style="text-align:center; padding:24px; color:var(--text-muted); font-size:0.84rem;">Anda belum memiliki pesanan.</p>';
                return;
            }
            listEl.innerHTML = cachedOrders.map(o => {
                const shortId = o.id.substring(0, 8).toUpperCase();
                return `
                    <button type="button" class="picker-item" data-oid="${o.id}">
                        <div class="picker-item-info">
                            <div class="picker-item-title">Pesanan #${shortId} &middot; ${sanitize(statusLabel(o.orderStatus))}</div>
                            <div class="picker-item-sub">${formatRp(o.total)} &middot; ${(o.items || []).length} produk</div>
                        </div>
                    </button>
                `;
            }).join('');
            listEl.querySelectorAll(".picker-item").forEach(btn => {
                btn.addEventListener("click", () => {
                    const o = cachedOrders.find(x => x.id === btn.dataset.oid);
                    if (!o) return;
                    clearPending();
                    pendingOrder = {
                        id: o.id,
                        shortId: o.id.substring(0, 8).toUpperCase(),
                        total: Number(o.total) || 0,
                        status: o.orderStatus || 'pending'
                    };
                    updatePreviewBar();
                    modal?.classList.remove("show");
                    chatInput?.focus();
                });
            });
        } catch {
            if (listEl) listEl.innerHTML = '<p style="text-align:center; padding:20px; color:var(--danger);">Gagal memuat pesanan.</p>';
        }
    });

    // Check URL param ?productId=...
    async function checkProductQueryParam() {
        const pid = new URLSearchParams(window.location.search).get('productId');
        if (!pid) return;
        try {
            const snap = await getDoc(doc(db, "products", pid));
            if (snap.exists()) {
                const p = snap.data();
                pendingProduct = { id: snap.id, name: p.name, price: Number(p.price) || 0, image: p.image || '' };
                updatePreviewBar();
            }
        } catch {}
    }

    // Auth state listener
    onAuthStateChanged(auth, async (user) => {
        if (isRealUser(user)) {
            currentUser = user;
            await loadUserProfile(user.uid);
            await checkProductQueryParam();
            loadMessages();
            markMessagesAsRead();
        } else {
            currentUser = null;
            if (chatBox) {
                chatBox.innerHTML = `
                    <div class="empty-state" style="margin:auto;">
                        <span class="material-symbols-outlined">chat_bubble_outline</span>
                        <h3>Chat Admin UmaDigi Store</h3>
                        <p>Silakan masuk ke akun Anda untuk memulai percakapan dengan tim Admin.</p>
                        <button type="button" class="btn btn-primary" onclick="window.openAuthModal('login')">Masuk / Daftar Akun</button>
                    </div>
                `;
            }
            window.openAuthModal?.('login');
        }
    });

    async function loadUserProfile(uid) {
        try {
            const userDoc = await getDoc(doc(db, "users", uid));
            if (userDoc.exists()) {
                currentUserName = userDoc.data().name || currentUser.displayName || "Pelanggan";
                currentUserEmail = userDoc.data().email || currentUser.email || "";
            } else {
                currentUserName = currentUser.displayName || currentUser.email?.split('@')[0] || "Pelanggan";
                currentUserEmail = currentUser.email || "";
            }
        } catch (error) {
            console.error("Error loading profile:", error);
        }
    }

    function loadMessages() {
        const q = query(collection(db, `chats/${currentUser.uid}/messages`), orderBy("createdAt", "asc"));
        onSnapshot(q, (snapshot) => {
            allMessages = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
            const term = searchInput?.value.trim().toLowerCase() || '';
            renderMessages(allMessages, true, term);
            markMessagesAsRead();
        }, (error) => {
            console.error("Error loading messages:", error);
        });
    }

    function renderMessages(messages, autoScroll = true, searchTerm = '') {
        if (!chatBox) return;
        const wasNearBottom = (chatBox.scrollHeight - chatBox.scrollTop - chatBox.clientHeight) < 180;

        if (!messages.length) {
            chatBox.innerHTML = `
                <div class="chat-welcome-card">
                    <img src="../assets/img/logo.png" alt="UmaDigi Store">
                    <h3>Layanan Pelanggan UmaDigi Store</h3>
                    <p>Tanyakan ketersediaan produk, varian, cara pembayaran, atau bantu cek status pesanan Anda. Tim admin siap membantu setiap hari.</p>
                </div>`;
            return;
        }

        let html = '';
        let lastDateKey = '';
        let matchCount = 0;

        messages.forEach(msg => {
            const dateKey = getDateKey(msg.createdAt);
            if (dateKey && dateKey !== lastDateKey) {
                lastDateKey = dateKey;
                html += `<div class="chat-date-divider">${formatDateLabel(msg.createdAt)}</div>`;
            }

            const isUser = msg.sender === currentUser.uid;
            const isMatch = searchTerm && (msg.text || '').toLowerCase().includes(searchTerm);
            if (isMatch) matchCount++;

            const replyHtml = msg.replyTo ? `
                <div class="msg-reply-quote">
                    <strong>${sanitize(msg.replyTo.senderName || 'Pesan')}</strong>
                    <span>${sanitize(msg.replyTo.text || '')}</span>
                </div>` : '';

            const productHtml = msg.product ? `
                <a href="product-detail.html?id=${sanitize(msg.product.id)}" class="msg-product-card">
                    <img src="${msg.product.image || DEFAULT_PRODUCT_IMG}" alt="" onerror="this.src='${DEFAULT_PRODUCT_IMG}'">
                    <div class="msg-product-meta">
                        <div class="msg-card-kicker">Produk</div>
                        <div class="msg-product-name">${sanitize(msg.product.name)}</div>
                        <div class="msg-product-price">${formatRp(msg.product.price)}</div>
                    </div>
                </a>` : '';

            const orderHtml = msg.order ? `
                <a href="orders.html" class="msg-order-card">
                    <div class="msg-card-kicker">Pesanan</div>
                    <div class="msg-order-head">
                        <span>#${sanitize(msg.order.shortId)}</span>
                        <span>${sanitize(statusLabel(msg.order.status))}</span>
                    </div>
                    <div class="msg-order-sub">Total ${formatRp(msg.order.total)}</div>
                </a>` : '';

            const imageHtml = msg.imageData ? `<img src="${msg.imageData}" alt="Lampiran gambar" class="msg-image" data-lightbox-src="${msg.imageData}">` : '';

            const hideRedundantText = (msg.imageData && msg.text === '[Lampiran gambar]') ||
                (msg.product && msg.text === `Tanya produk: ${msg.product.name}`) ||
                (msg.order && msg.text === `Tanya pesanan #${msg.order.shortId}`);

            html += `
                <div class="msg-row ${isUser ? 'user' : 'admin'}">
                    ${!isUser ? `<div class="msg-avatar"><img src="../assets/img/logo.png" alt="Admin"></div>` : ''}
                    <div class="message-bubble ${isUser ? 'user' : 'admin'} ${isMatch ? 'highlight' : ''}" data-msg-id="${msg.id}">
                        ${!isUser ? `<div class="msg-sender-name">Admin UmaDigi</div>` : ''}
                        ${replyHtml}
                        ${productHtml}
                        ${orderHtml}
                        ${imageHtml}
                        ${!hideRedundantText ? `<div class="message-text">${safeLinkify(msg.text || '')}</div>` : ''}
                        <div class="message-meta">
                            <span>${formatClock(msg.createdAt)}</span>
                            ${isUser ? `<span class="material-symbols-outlined">done_all</span>` : ''}
                        </div>
                    </div>
                    <div class="msg-actions">
                        <button type="button" class="msg-action-btn" data-action="reply" data-id="${msg.id}" title="Balas">
                            <span class="material-symbols-outlined">reply</span>
                        </button>
                        <button type="button" class="msg-action-btn" data-action="copy" data-id="${msg.id}" title="Salin">
                            <span class="material-symbols-outlined">content_copy</span>
                        </button>
                    </div>
                </div>`;
        });

        chatBox.innerHTML = html;

        if (searchCount) {
            searchCount.textContent = searchTerm ? `${matchCount} ditemukan` : '';
        }

        // Bind lightbox
        chatBox.querySelectorAll('[data-lightbox-src]').forEach(img => {
            img.addEventListener('click', () => openLightbox(img.dataset.lightboxSrc));
        });

        // Bind reply & copy
        chatBox.querySelectorAll('[data-action]').forEach(btn => {
            btn.addEventListener('click', () => {
                const msg = allMessages.find(m => m.id === btn.dataset.id);
                if (!msg) return;
                if (btn.dataset.action === 'copy') {
                    navigator.clipboard?.writeText(msg.text || '');
                    showToast('Pesan disalin', 'info');
                } else if (btn.dataset.action === 'reply') {
                    pendingReply = {
                        id: msg.id,
                        senderName: msg.sender === currentUser.uid ? 'Anda' : 'Admin UmaDigi',
                        text: (msg.text || '').substring(0, 120)
                    };
                    updatePreviewBar();
                    chatInput?.focus();
                }
            });
        });

        if (searchTerm && matchCount > 0) {
            chatBox.querySelector('.message-bubble.highlight')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else if (autoScroll && wasNearBottom) {
            chatBox.scrollTop = chatBox.scrollHeight;
        }
    }

    async function markMessagesAsRead() {
        if (!currentUser) return;
        try {
            await setDoc(doc(db, "chats", currentUser.uid), { unreadUser: 0 }, { merge: true });
        } catch {}
    }

    async function sendChatMessage(rawText) {
        if (!currentUser) {
            window.openAuthModal?.('login');
            return;
        }

        let text = (rawText || '').trim();
        let previewLabel = text;

        if (!text && pendingImageData) {
            text = '[Lampiran gambar]';
            previewLabel = 'Foto / lampiran gambar';
        } else if (!text && pendingProduct) {
            text = `Tanya produk: ${pendingProduct.name}`;
            previewLabel = `Produk: ${pendingProduct.name}`;
        } else if (!text && pendingOrder) {
            text = `Tanya pesanan #${pendingOrder.shortId}`;
            previewLabel = `Pesanan #${pendingOrder.shortId}`;
        }

        if (!text) return;
        if (text.length > 2000) {
            showToast("Pesan maksimal 2000 karakter", "warning");
            return;
        }

        const payload = {
            text,
            sender: currentUser.uid,
            senderName: currentUserName,
            createdAt: serverTimestamp()
        };
        if (pendingReply) payload.replyTo = pendingReply;
        if (pendingImageData) payload.imageData = pendingImageData;
        if (pendingProduct) payload.product = pendingProduct;
        if (pendingOrder) payload.order = pendingOrder;

        if (btnSend) btnSend.disabled = true;
        try {
            await addDoc(collection(db, `chats/${currentUser.uid}/messages`), payload);
            await setDoc(doc(db, "chats", currentUser.uid), {
                userName: currentUserName,
                userEmail: currentUserEmail,
                lastMessage: previewLabel.substring(0, 140),
                updatedAt: serverTimestamp(),
                typingUser: false,
                unreadAdmin: increment(1)
            }, { merge: true });
            clearPending();
        } catch (error) {
            console.error("Error sending message:", error);
            showToast("Gagal mengirim pesan", "error");
        } finally {
            if (btnSend) btnSend.disabled = false;
        }
    }

    chatForm?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const text = chatInput?.value || "";
        if (!text.trim() && !pendingImageData && !pendingProduct && !pendingOrder) return;
        if (chatInput) {
            chatInput.value = "";
            resizeTextarea();
            chatInput.focus();
        }
        await sendChatMessage(text);
    });

    quickBar?.querySelectorAll('.quick-msg-chip').forEach(btn => {
        btn.addEventListener('click', () => {
            const msg = btn.dataset.msg;
            if (msg) sendChatMessage(msg);
        });
    });
});