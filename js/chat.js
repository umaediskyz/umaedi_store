import { auth, db, isRealUser } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { collection, doc, setDoc, addDoc, getDoc, onSnapshot, query, orderBy, serverTimestamp, increment } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { sanitize, showToast, formatTimeAgo } from "./utils.js";

let currentUser = null;
let currentUserName = "Pelanggan";
let currentUserEmail = "";

document.addEventListener("DOMContentLoaded", () => {
    const chatBox = document.getElementById("chat-box");
    const chatForm = document.getElementById("chat-form");
    const chatInput = document.getElementById("chat-input");
    const quickBar = document.getElementById("chat-quick-bar");

    onAuthStateChanged(auth, async (user) => {
        if (isRealUser(user)) {
            currentUser = user;
            await loadUserProfile(user.uid);
            loadMessages();
            markMessagesAsRead();
        } else {
            currentUser = null;
            if (chatBox) {
                chatBox.innerHTML = `
                    <div class="empty-state" style="margin:auto;">
                        <span class="material-symbols-outlined">chat</span>
                        <h3>Chat Admin UmaDigi Store</h3>
                        <p>Silakan login terlebih dahulu untuk mulai chat dengan Admin.</p>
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
        const messagesRef = collection(db, `chats/${currentUser.uid}/messages`);
        const q = query(messagesRef, orderBy("createdAt", "asc"));

        onSnapshot(q, (snapshot) => {
            if (snapshot.empty) {
                chatBox.innerHTML = `<div class="greeting-message">Halo! Selamat datang di UmaDigi Official Store. Ada yang bisa kami bantu? 😊</div>`;
                return;
            }

            chatBox.innerHTML = '';
            snapshot.forEach((docSnap) => {
                const msg = docSnap.data();
                const isUser = msg.sender === currentUser.uid;
                const msgDiv = document.createElement("div");
                msgDiv.className = `message-bubble ${isUser ? "user" : "admin"}`;
                const time = msg.createdAt ? formatTimeAgo(msg.createdAt) : "Baru saja";

                msgDiv.innerHTML = `
                    <div class="message-text">${sanitize(msg.text)}</div>
                    <div class="message-time">${time}</div>
                `;
                chatBox.appendChild(msgDiv);
            });

            chatBox.scrollTop = chatBox.scrollHeight;
            markMessagesAsRead();
        }, (error) => {
            console.error("Error loading messages:", error);
        });
    }

    async function markMessagesAsRead() {
        if (!currentUser) return;
        try {
            await setDoc(doc(db, "chats", currentUser.uid), {
                unreadUser: 0
            }, { merge: true });
        } catch {}
    }

    async function sendChatMessage(text) {
        if (!text || !currentUser) return;
        try {
            await addDoc(collection(db, `chats/${currentUser.uid}/messages`), {
                text: text,
                sender: currentUser.uid,
                senderName: currentUserName,
                createdAt: serverTimestamp()
            });

            await setDoc(doc(db, "chats", currentUser.uid), {
                userName: currentUserName,
                userEmail: currentUserEmail,
                lastMessage: text,
                updatedAt: serverTimestamp(),
                unreadAdmin: increment(1)
            }, { merge: true });
        } catch (error) {
            console.error("Error sending message:", error);
            showToast("Gagal mengirim pesan", "error");
        }
    }

    chatForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const text = chatInput.value.trim();
        if (!text) return;
        chatInput.value = "";
        chatInput.focus();
        await sendChatMessage(text);
    });

    quickBar?.querySelectorAll('.quick-msg-chip').forEach(btn => {
        btn.addEventListener('click', () => {
            const msg = btn.dataset.msg;
            if (msg) sendChatMessage(msg);
        });
    });
});