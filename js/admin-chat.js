import { auth, db } from "../js/firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { collection, doc, getDoc, setDoc, onSnapshot, addDoc, updateDoc, serverTimestamp, query, orderBy, increment } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { sanitize, showToast, formatTimeAgo } from "../js/utils.js";

const guardLoading = document.getElementById("admin-guard-loading");
const dashboardContent = document.getElementById("admin-dashboard-content");
const chatWrapper = document.getElementById("admin-chat-wrapper");

const chatList = document.getElementById("chat-list");
const chatBox = document.getElementById("chat-box");
const chatInputArea = document.getElementById("chat-input-area");
const chatPlaceholder = document.getElementById("chat-placeholder");
const activeChatHeader = document.getElementById("active-chat-header");
const activeChatName = document.getElementById("active-chat-name");
const activeChatEmail = document.getElementById("active-chat-email");
const activeChatAvatar = document.getElementById("active-chat-avatar");
const chatInput = document.getElementById("chat-input");
const btnSend = document.getElementById("btn-send");
const btnBackToList = document.getElementById("btn-back-to-list");

let activeUserId = null;
let unsubscribeMessages = null;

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

function loadChats() {
    onSnapshot(collection(db, "chats"), (snapshot) => {
        chatList.innerHTML = "";
        if (snapshot.empty) {
            chatList.innerHTML = "<p style='padding: 24px; text-align: center; color: var(--text-muted); font-size:0.84rem;'>Belum ada pesan dari pelanggan.</p>";
            return;
        }

        const chats = [];
        snapshot.forEach(docSnap => chats.push({ id: docSnap.id, ...docSnap.data() }));
        chats.sort((a, b) => (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0));

        chats.forEach(data => {
            const uid = data.id;
            const name = data.userName || 'Pelanggan';
            const timeAgo = formatTimeAgo(data.updatedAt);
            const unread = Number(data.unreadAdmin) > 0;
            const isActive = uid === activeUserId;

            const div = document.createElement("div");
            div.className = `chat-list-item ${isActive ? 'active' : ''} ${unread ? 'unread' : ''}`;
            div.innerHTML = `
                <div class="chat-avatar">${sanitize(name).charAt(0).toUpperCase()}</div>
                <div class="chat-item-info">
                    <div class="chat-item-header">
                        <h4>${sanitize(name)}</h4>
                        <span class="chat-time">${timeAgo}</span>
                    </div>
                    <p class="chat-preview">${sanitize(data.lastMessage || '')}</p>
                </div>
                ${unread ? '<div class="unread-badge"></div>' : ''}
            `;

            div.addEventListener("click", () => selectChat(uid, name, data.userEmail || ''));
            chatList.appendChild(div);
        });
    });
}

function selectChat(userId, userName, userEmail) {
    activeUserId = userId;
    chatWrapper?.classList.add("chat-open");

    chatPlaceholder.classList.add("hidden");
    activeChatHeader.classList.remove("hidden");
    chatBox.classList.remove("hidden");
    chatInputArea.classList.remove("hidden");

    activeChatName.textContent = userName || 'Pelanggan';
    if (activeChatEmail) activeChatEmail.textContent = userEmail || '';
    activeChatAvatar.textContent = (userName || 'U').charAt(0).toUpperCase();

    startListeningMessages(userId);
}

btnBackToList?.addEventListener("click", () => {
    chatWrapper?.classList.remove("chat-open");
});

function startListeningMessages(userId) {
    if (unsubscribeMessages) unsubscribeMessages();

    const q = query(collection(db, `chats/${userId}/messages`), orderBy("createdAt", "asc"));

    unsubscribeMessages = onSnapshot(q, (snapshot) => {
        chatBox.innerHTML = "";
        snapshot.forEach(docSnap => {
            const msg = docSnap.data();
            const isAdmin = msg.sender === 'admin';
            const div = document.createElement("div");
            div.className = `chat-message ${isAdmin ? 'admin' : 'customer'}`;
            div.innerHTML = `
                <div class="bubble">${sanitize(msg.text)}</div>
                <div class="time">${formatTimeAgo(msg.createdAt)}</div>
            `;
            chatBox.appendChild(div);
        });
        chatBox.scrollTop = chatBox.scrollHeight;

        updateDoc(doc(db, "chats", userId), { unreadAdmin: 0 }).catch(() => {});
    });
}

async function sendMessage() {
    const text = chatInput.value.trim();
    if (!text || !activeUserId) return;

    const targetUid = activeUserId;
    chatInput.value = "";
    chatInput.focus();

    try {
        await addDoc(collection(db, `chats/${targetUid}/messages`), {
            text: text,
            sender: 'admin',
            senderName: 'Admin UmaDigi',
            createdAt: serverTimestamp()
        });

        await setDoc(doc(db, "chats", targetUid), {
            lastMessage: text,
            updatedAt: serverTimestamp(),
            unreadUser: increment(1)
        }, { merge: true });
    } catch (e) {
        showToast("Gagal mengirim balasan", "error");
    }
}

btnSend.addEventListener("click", sendMessage);
chatInput.addEventListener("keypress", (e) => {
    if (e.key === "Enter") sendMessage();
});