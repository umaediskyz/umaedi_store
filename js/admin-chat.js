import { auth, db } from "../js/firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import {
    collection,
    doc,
    getDoc,
    setDoc,
    onSnapshot,
    addDoc,
    updateDoc,
    serverTimestamp,
    query,
    orderBy,
    increment
} from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import {
    sanitize,
    showToast,
    formatTimeAgo,
    formatRp,
    compressImage,
    DEFAULT_PRODUCT_IMG
} from "../js/utils.js";

const guardLoading = document.getElementById("admin-guard-loading");
const dashboardContent = document.getElementById("admin-dashboard-content");
const chatWrapper = document.getElementById("admin-chat-wrapper");

const chatList = document.getElementById("chat-list");
const inboxSearch = document.getElementById("inbox-search");
const inboxTotalCount = document.getElementById("inbox-total-count");
const inboxUnreadCount = document.getElementById("inbox-unread-count");

const chatBox = document.getElementById("chat-box");
const chatInputArea = document.getElementById("chat-input-area");
const templatesBar = document.getElementById("admin-templates-bar");
const chatPlaceholder = document.getElementById("chat-placeholder");
const activeChatHeader = document.getElementById("active-chat-header");
const activeChatName = document.getElementById("active-chat-name");
const activeChatStatus = document.getElementById("active-chat-status");
const activeChatAvatar = document.getElementById("active-chat-avatar");
const chatInput = document.getElementById("chat-input");
const btnSend = document.getElementById("btn-send");
const btnBackToList = document.getElementById("btn-back-to-list");
const btnCopyEmail = document.getElementById("btn-copy-customer-email");
const btnAttachImage = document.getElementById("btn-admin-attach-image");
const imageFileInput = document.getElementById("admin-chat-image-file");

const previewBar = document.getElementById("admin-preview-bar");
const previewContent = document.getElementById("admin-preview-content");
const btnClearPreview = document.getElementById("btn-admin-clear-preview");

const lightbox = document.getElementById("admin-chat-lightbox");
const lightboxImg = document.getElementById("admin-lightbox-img");

let allChats = [];
let inboxFilter = 'all';
let activeUserId = null;
let activeCustomerEmail = '';
let activeMessages = [];
let unsubscribeMessages = null;

let pendingReply = null;
let pendingImageData = '';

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
    const map = { pending: 'Menunggu', processing: 'Diproses', shipped: 'Dikirim', completed: 'Selesai', cancelled: 'Dibatalkan' };
    return map[status] || status || 'Pending';
}

function openLightbox(src) {
    if (!src || !lightbox || !lightboxImg) return;
    lightboxImg.src = src;
    lightbox.classList.add("show");
}
document.getElementById("btn-admin-close-lightbox")?.addEventListener("click", () => lightbox?.classList.remove("show"));
lightbox?.addEventListener("click", (e) => {
    if (e.target === lightbox) lightbox.classList.remove("show");
});

onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.href = "login.html";
        return;
    }
    const userDoc = await getDoc(doc(db, "users", user.uid));
    const userData = userDoc.exists() ? userDoc.data() : {};
    if (userData.role === "admin" || userData.isAdmin === true) {
        guardLoading.classList.add("hidden");
        dashboardContent.classList.remove("hidden");
        loadChats();
    } else {
        window.location.href = "home.html";
    }
});

// Inbox search & filter tabs
inboxSearch?.addEventListener("input", renderChatList);
document.querySelectorAll("[data-inbox-filter]").forEach(btn => {
    btn.addEventListener("click", () => {
        document.querySelectorAll("[data-inbox-filter]").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        inboxFilter = btn.dataset.inboxFilter;
        renderChatList();
    });
});

function loadChats() {
    onSnapshot(collection(db, "chats"), (snapshot) => {
        allChats = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() }));
        allChats.sort((a, b) => (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0));

        const unreadTotal = allChats.filter(c => Number(c.unreadAdmin) > 0).length;
        if (inboxTotalCount) inboxTotalCount.textContent = `${allChats.length} chat`;
        if (inboxUnreadCount) {
            inboxUnreadCount.textContent = String(unreadTotal);
            inboxUnreadCount.style.display = unreadTotal > 0 ? 'inline-block' : 'none';
        }

        // Live typing indicator in active header
        if (activeUserId && activeChatStatus) {
            const activeMeta = allChats.find(c => c.id === activeUserId);
            if (activeMeta?.typingUser) {
                activeChatStatus.innerHTML = '<span class="chat-typing-label">Sedang mengetik...</span>';
            } else {
                activeChatStatus.textContent = activeCustomerEmail || 'Pelanggan UmaDigi';
            }
        }

        renderChatList();
    });
}

function renderChatList() {
    if (!chatList) return;
    const term = (inboxSearch?.value || '').trim().toLowerCase();

    const filtered = allChats.filter(c => {
        if (inboxFilter === 'unread' && !(Number(c.unreadAdmin) > 0)) return false;
        if (term) {
            const hay = `${c.userName || ''} ${c.userEmail || ''} ${c.lastMessage || ''}`.toLowerCase();
            return hay.includes(term);
        }
        return true;
    });

    if (!filtered.length) {
        chatList.innerHTML = `<p style="padding: 28px 16px; text-align: center; color: var(--text-muted); font-size:0.82rem;">Tidak ada percakapan ditemukan.</p>`;
        return;
    }

    chatList.innerHTML = '';
    filtered.forEach(data => {
        const uid = data.id;
        const name = data.userName || 'Pelanggan';
        const timeAgo = formatTimeAgo(data.updatedAt);
        const unreadNum = Number(data.unreadAdmin) || 0;
        const isActive = uid === activeUserId;

        const previewHtml = data.typingUser
            ? `<span class="chat-typing-label">Sedang mengetik...</span>`
            : sanitize(data.lastMessage || 'Mulai percakapan');

        const div = document.createElement("div");
        div.className = `chat-list-item ${isActive ? 'active' : ''} ${unreadNum > 0 ? 'unread' : ''}`;
        div.innerHTML = `
            <div class="chat-avatar">${sanitize(name).charAt(0).toUpperCase()}</div>
            <div class="chat-item-info">
                <div class="chat-item-header">
                    <h4>${sanitize(name)}</h4>
                    <span class="chat-time">${timeAgo}</span>
                </div>
                <div class="chat-item-footer">
                    <p class="chat-preview">${previewHtml}</p>
                    ${unreadNum > 0 ? `<span class="inbox-unread-pill">${unreadNum > 99 ? '99+' : unreadNum}</span>` : ''}
                </div>
            </div>
        `;
        div.addEventListener("click", () => selectChat(uid, name, data.userEmail || ''));
        chatList.appendChild(div);
    });
}

function selectChat(userId, userName, userEmail) {
    activeUserId = userId;
    activeCustomerEmail = userEmail || '';
    clearPending();
    chatWrapper?.classList.add("chat-open");

    chatPlaceholder.classList.add("hidden");
    activeChatHeader.classList.remove("hidden");
    chatBox.classList.remove("hidden");
    templatesBar?.classList.remove("hidden");
    chatInputArea.classList.remove("hidden");

    activeChatName.textContent = userName || 'Pelanggan';
    if (activeChatStatus) activeChatStatus.textContent = activeCustomerEmail || 'Pelanggan UmaDigi';
    activeChatAvatar.textContent = (userName || 'U').charAt(0).toUpperCase();

    renderChatList();
    startListeningMessages(userId);
}

btnBackToList?.addEventListener("click", () => {
    chatWrapper?.classList.remove("chat-open");
});

btnCopyEmail?.addEventListener("click", () => {
    if (!activeCustomerEmail) {
        showToast("Email pelanggan tidak tersedia", "info");
        return;
    }
    navigator.clipboard?.writeText(activeCustomerEmail);
    showToast(`Email disalin: ${activeCustomerEmail}`, "success");
});

// Preview Bar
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
    if (imageFileInput) imageFileInput.value = '';
    updatePreviewBar();
}
btnClearPreview?.addEventListener("click", clearPending);

// Image attach
btnAttachImage?.addEventListener("click", () => imageFileInput?.click());
imageFileInput?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
        showToast("Memproses gambar...", "info");
        const dataUrl = await compressImage(file, 720, 0.72);
        pendingImageData = dataUrl;
        updatePreviewBar();
        chatInput?.focus();
    } catch (err) {
        showToast(err.message || "Gagal membaca gambar", "error");
    }
});

// Quick Reply Templates
templatesBar?.querySelectorAll(".admin-template-chip").forEach(chip => {
    chip.addEventListener("click", () => {
        if (!chatInput) return;
        chatInput.value = chip.dataset.tpl || '';
        chatInput.focus();
        resizeAdminTextarea();
    });
});

function resizeAdminTextarea() {
    if (!chatInput) return;
    chatInput.style.height = 'auto';
    chatInput.style.height = `${Math.min(100, chatInput.scrollHeight)}px`;
}
chatInput?.addEventListener("input", resizeAdminTextarea);

function startListeningMessages(userId) {
    if (unsubscribeMessages) unsubscribeMessages();
    const q = query(collection(db, `chats/${userId}/messages`), orderBy("createdAt", "asc"));

    unsubscribeMessages = onSnapshot(q, (snapshot) => {
        activeMessages = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        renderActiveMessages();
        updateDoc(doc(db, "chats", userId), { unreadAdmin: 0 }).catch(() => {});
    });
}

function renderActiveMessages() {
    if (!chatBox) return;
    if (!activeMessages.length) {
        chatBox.innerHTML = `<div class="chat-date-divider">Belum ada pesan</div>`;
        return;
    }

    let html = '';
    let lastDateKey = '';

    activeMessages.forEach(msg => {
        const dk = getDateKey(msg.createdAt);
        if (dk && dk !== lastDateKey) {
            lastDateKey = dk;
            html += `<div class="chat-date-divider">${formatDateLabel(msg.createdAt)}</div>`;
        }

        const isAdmin = msg.sender === 'admin';
        const replyHtml = msg.replyTo ? `
            <div class="msg-reply-quote">
                <strong>${sanitize(msg.replyTo.senderName || 'Pesan')}</strong>
                <span>${sanitize(msg.replyTo.text || '')}</span>
            </div>` : '';

        const productHtml = msg.product ? `
            <a href="product-detail.html?id=${sanitize(msg.product.id)}" target="_blank" class="msg-product-card">
                <img src="${msg.product.image || DEFAULT_PRODUCT_IMG}" alt="" onerror="this.src='${DEFAULT_PRODUCT_IMG}'">
                <div class="msg-product-meta">
                    <div class="msg-card-kicker">Produk Ditanyakan</div>
                    <div class="msg-product-name">${sanitize(msg.product.name)}</div>
                    <div class="msg-product-price">${formatRp(msg.product.price)}</div>
                </div>
            </a>` : '';

        const orderHtml = msg.order ? `
            <div class="msg-order-card">
                <div class="msg-card-kicker">Pesanan Pelanggan</div>
                <div class="msg-order-head">
                    <span>#${sanitize(msg.order.shortId)}</span>
                    <span>${sanitize(statusLabel(msg.order.status))}</span>
                </div>
                <div class="msg-order-sub">Total ${formatRp(msg.order.total)}</div>
            </div>` : '';

        const imageHtml = msg.imageData ? `<img src="${msg.imageData}" alt="Lampiran gambar" class="msg-image" data-lightbox-src="${msg.imageData}">` : '';
        const hideRedundant = (msg.imageData && msg.text === '[Lampiran gambar]') ||
            (msg.product && msg.text === `Tanya produk: ${msg.product.name}`) ||
            (msg.order && msg.text === `Tanya pesanan #${msg.order.shortId}`);

        html += `
            <div class="msg-row ${isAdmin ? 'user' : 'admin'}">
                <div class="message-bubble ${isAdmin ? 'user' : 'admin'}">
                    ${replyHtml}
                    ${productHtml}
                    ${orderHtml}
                    ${imageHtml}
                    ${!hideRedundant ? `<div class="message-text">${safeLinkify(msg.text || '')}</div>` : ''}
                    <div class="message-meta">
                        <span>${formatClock(msg.createdAt)}</span>
                        ${isAdmin ? `<span class="material-symbols-outlined">done_all</span>` : ''}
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
    chatBox.scrollTop = chatBox.scrollHeight;

    chatBox.querySelectorAll('[data-lightbox-src]').forEach(img => {
        img.addEventListener('click', () => openLightbox(img.dataset.lightboxSrc));
    });
    chatBox.querySelectorAll('[data-action]').forEach(btn => {
        btn.addEventListener('click', () => {
            const msg = activeMessages.find(m => m.id === btn.dataset.id);
            if (!msg) return;
            if (btn.dataset.action === 'copy') {
                navigator.clipboard?.writeText(msg.text || '');
                showToast('Pesan disalin', 'info');
            } else if (btn.dataset.action === 'reply') {
                pendingReply = {
                    id: msg.id,
                    senderName: msg.sender === 'admin' ? 'Admin UmaDigi' : (activeChatName.textContent || 'Pelanggan'),
                    text: (msg.text || '').substring(0, 120)
                };
                updatePreviewBar();
                chatInput?.focus();
            }
        });
    });
}

async function sendMessage() {
    if (!activeUserId) return;
    let text = (chatInput?.value || '').trim();
    let previewLabel = text;

    if (!text && pendingImageData) {
        text = '[Lampiran gambar]';
        previewLabel = 'Anda: Foto / lampiran gambar';
    } else if (text) {
        previewLabel = `Anda: ${text}`;
    }

    if (!text) return;
    if (text.length > 2000) {
        showToast("Balasan maksimal 2000 karakter", "warning");
        return;
    }

    const targetUid = activeUserId;
    const payload = {
        text,
        sender: 'admin',
        senderName: 'Admin UmaDigi',
        createdAt: serverTimestamp()
    };
    if (pendingReply) payload.replyTo = pendingReply;
    if (pendingImageData) payload.imageData = pendingImageData;

    chatInput.value = "";
    resizeAdminTextarea();
    chatInput.focus();
    btnSend.disabled = true;

    try {
        await addDoc(collection(db, `chats/${targetUid}/messages`), payload);
        await setDoc(doc(db, "chats", targetUid), {
            lastMessage: previewLabel.substring(0, 140),
            updatedAt: serverTimestamp(),
            unreadUser: increment(1)
        }, { merge: true });
        clearPending();
    } catch (e) {
        showToast("Gagal mengirim balasan", "error");
    } finally {
        btnSend.disabled = false;
    }
}

btnSend?.addEventListener("click", sendMessage);
chatInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
    }
});