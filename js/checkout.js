import { auth, db, isRealUser } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { collection, doc, getDoc, getDocs, setDoc, addDoc, writeBatch, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import {
    formatRp,
    sanitize,
    showToast,
    compressImage,
    formatVariantsText,
    normalizeCustomFormsData,
    DEFAULT_PRODUCT_IMG
} from "./utils.js";

let currentUser = null;
let userData = null;
let cartItems = [];
let orderTotal = 0;
let compressedProofDataUrl = '';

const loadingState = document.getElementById('checkout-loading');
const checkoutForm = document.getElementById('checkout-form');
const orderItemsContainer = document.getElementById('order-items');
const paymentMethodSelect = document.getElementById('payment-method');
const paymentInstruction = document.getElementById('payment-instruction');
const paymentProofInput = document.getElementById('payment-proof');
const paymentPreview = document.getElementById('payment-preview');
const uploadPlaceholder = document.getElementById('upload-placeholder');
const btnSubmitOrder = document.getElementById('btn-submit-order');

const REKENING_INFO = {
    "DANA": { number: "0812-3456-7890", holder: "UMAEDI" },
    "GoPay": { number: "0812-3456-7890", holder: "UMAEDI" },
    "OVO": { number: "0812-3456-7890", holder: "UMAEDI" },
    "SeaBank": { number: "9012-3456-7890", holder: "UMAEDI" },
    "BRI": { number: "1234-01-000000-50-0", holder: "UMAEDI" },
    "Bank Jago": { number: "1011-2233-4455", holder: "UMAEDI" }
};

onAuthStateChanged(auth, async (user) => {
    if (isRealUser(user)) {
        currentUser = user;
        await prepareCheckoutData(user.uid);
    } else {
        window.openAuthModal?.('login');
    }
});

async function prepareCheckoutData(uid) {
    try {
        // 1. Fetch User Profile
        const userDoc = await getDoc(doc(db, 'users', uid));
        if (userDoc.exists()) {
            userData = userDoc.data();
            document.getElementById('customer-name').value = userData.name || currentUser.displayName || '';
            document.getElementById('customer-email').value = userData.email || currentUser.email || '';
            if (userData.phone) {
                document.getElementById('customer-phone').value = userData.phone;
            }
        } else {
            userData = {
                name: currentUser.displayName || currentUser.email?.split('@')[0] || 'Pelanggan',
                email: currentUser.email || ''
            };
            document.getElementById('customer-name').value = userData.name;
            document.getElementById('customer-email').value = userData.email;
        }

        // 2. Fetch Cart Items
        const cartSnapshot = await getDocs(collection(db, `cart/${uid}/items`));
        if (cartSnapshot.empty) {
            showToast('Keranjang belanja Anda masih kosong', 'warning');
            setTimeout(() => window.location.href = 'cart.html', 1200);
            return;
        }

        cartItems = [];
        orderTotal = 0;

        cartSnapshot.forEach((docSnap) => {
            const item = { id: docSnap.id, ...docSnap.data() };
            cartItems.push(item);
            orderTotal += (Number(item.price) || 0) * (Number(item.quantity) || 1);
        });

        renderOrderItems();

        const formattedTotal = formatRp(orderTotal);
        document.getElementById('subtotal-display').textContent = formattedTotal;
        document.getElementById('order-total-display').textContent = formattedTotal;
        document.getElementById('bottom-total-display').textContent = formattedTotal;

        updatePaymentInstruction();

        loadingState.classList.add('hidden');
        checkoutForm.classList.remove('hidden');
    } catch (error) {
        console.error("Error preparing checkout:", error);
        showToast('Gagal memuat data checkout', 'error');
    }
}

function renderOrderItems() {
    orderItemsContainer.innerHTML = '';
    cartItems.forEach(item => {
        const variantsStr = formatVariantsText(item.selectedVariants);
        const formsArr = normalizeCustomFormsData(item.customForms);

        const el = document.createElement('div');
        el.className = 'checkout-item';
        el.innerHTML = `
            <img src="${item.image || DEFAULT_PRODUCT_IMG}" alt="${sanitize(item.name)}" class="checkout-item-img" onerror="this.src='${DEFAULT_PRODUCT_IMG}'">
            <div class="checkout-item-info">
                <div class="checkout-item-name">${sanitize(item.name)}</div>
                ${variantsStr ? `<div class="checkout-item-variants">Varian: ${sanitize(variantsStr)}</div>` : ''}
                ${formsArr.length > 0 ? `<div class="checkout-item-forms">${formsArr.map(f => `${sanitize(f.label)}: ${sanitize(f.value)}`).join(' · ')}</div>` : ''}
                <div class="checkout-item-qty-price">${item.quantity} x ${formatRp(item.price)}</div>
            </div>
            <div class="checkout-item-subtotal">${formatRp((Number(item.price) || 0) * (Number(item.quantity) || 1))}</div>
        `;
        orderItemsContainer.appendChild(el);
    });
}

function updatePaymentInstruction() {
    const method = paymentMethodSelect.value;
    if (!method) {
        paymentInstruction.classList.add('hidden');
        return;
    }

    paymentInstruction.classList.remove('hidden');

    if (method === 'QRIS') {
        paymentInstruction.innerHTML = `
            <div class="text-center">
                <p style="font-weight:600; margin-bottom:8px;">Scan QRIS Resmi UmaDigi Store</p>
                <img src="../assets/img/qris.png" alt="QRIS UmaDigi Store" style="max-width:210px; margin:0 auto 8px; border-radius:8px; border:1px solid var(--border);" onerror="this.style.display='none'">
                <p style="font-size:0.8rem; color:var(--text-secondary);">Nominal Transfer: <strong style="color:var(--primary); font-size:0.95rem;">${formatRp(orderTotal)}</strong></p>
                <p style="font-size:0.75rem; color:var(--text-muted);">a.n <strong>UMAEDI / UmaDigi Store</strong></p>
            </div>
        `;
    } else if (REKENING_INFO[method]) {
        const info = REKENING_INFO[method];
        paymentInstruction.innerHTML = `
            <div>
                <p style="font-size:0.82rem; color:var(--text-secondary);">Silakan transfer tepat sebesar <strong style="color:var(--primary);">${formatRp(orderTotal)}</strong> ke ${sanitize(method)}:</p>
                <div class="rekening-box">
                    <div>
                        <div class="rekening-number" id="rek-num-text">${sanitize(info.number)}</div>
                        <div style="font-size:0.75rem; color:var(--text-muted);">a.n <strong>${sanitize(info.holder)}</strong></div>
                    </div>
                    <button type="button" class="btn btn-outline btn-sm" id="btn-copy-rek">Salin</button>
                </div>
            </div>
        `;
        document.getElementById('btn-copy-rek')?.addEventListener('click', () => {
            navigator.clipboard?.writeText(info.number.replace(/-/g, ''));
            showToast('Nomor tujuan berhasil disalin!', 'success');
        });
    }
}

paymentMethodSelect.addEventListener('change', updatePaymentInstruction);

// Compress Payment Proof Image automatically using Canvas
paymentProofInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    try {
        uploadPlaceholder.innerHTML = `
            <div class="loading-spinner" style="width:24px;height:24px;"></div>
            <span>Memproses gambar bukti...</span>
        `;
        compressedProofDataUrl = await compressImage(file, 900, 0.78);
        paymentPreview.src = compressedProofDataUrl;
        paymentPreview.classList.remove('hidden');
        uploadPlaceholder.classList.add('hidden');
        showToast('Bukti pembayaran siap diunggah', 'info');
    } catch (err) {
        console.error(err);
        showToast(err.message || 'Gagal membaca file gambar', 'error');
        paymentProofInput.value = '';
        compressedProofDataUrl = '';
    }
});

checkoutForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentUser) return;

    const customerName = document.getElementById('customer-name').value.trim();
    const customerPhone = document.getElementById('customer-phone').value.trim();
    const method = paymentMethodSelect.value;
    const notes = document.getElementById('order-notes').value.trim();

    if (!customerName || !customerPhone || !method) {
        showToast('Mohon lengkapi nama, nomor WhatsApp, dan metode pembayaran', 'warning');
        return;
    }

    if (!compressedProofDataUrl) {
        showToast('Mohon upload foto/screenshot bukti pembayaran terlebih dahulu', 'warning');
        return;
    }

    btnSubmitOrder.disabled = true;
    btnSubmitOrder.textContent = 'Memproses...';

    try {
        // Save updated phone/name to user profile so Admin always sees complete customer info
        try {
            await setDoc(doc(db, 'users', currentUser.uid), {
                name: customerName,
                phone: customerPhone,
                updatedAt: serverTimestamp()
            }, { merge: true });
        } catch {}

        // Build complete Order document (immediately visible in Admin Dashboard!)
        const orderData = {
            userId: currentUser.uid,
            customerName: customerName,
            customerEmail: userData?.email || currentUser.email || '',
            customerPhone: customerPhone,
            paymentMethod: method,
            paymentProof: compressedProofDataUrl,
            total: Number(orderTotal) || 0,
            orderStatus: 'pending',
            items: cartItems.map(item => ({
                productId: item.productId || '',
                name: item.name || 'Produk',
                price: Number(item.price) || 0,
                image: item.image || '',
                quantity: Number(item.quantity) || 1,
                selectedVariants: item.selectedVariants || null,
                customForms: item.customForms || null
            })),
            notes: notes,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
        };

        const orderDocRef = await addDoc(collection(db, 'orders'), orderData);

        // Create in-app notification for customer
        try {
            await addDoc(collection(db, `notifications/${currentUser.uid}/items`), {
                title: 'Pesanan Berhasil Dibuat 🎉',
                message: `Pesanan #${orderDocRef.id.substring(0, 8).toUpperCase()} sebesar ${formatRp(orderTotal)} sedang diverifikasi oleh Admin.`,
                type: 'order',
                link: 'orders.html',
                isRead: false,
                createdAt: serverTimestamp()
            });
        } catch {}

        // Clear Cart Batch
        const batch = writeBatch(db);
        cartItems.forEach(item => {
            batch.delete(doc(db, `cart/${currentUser.uid}/items`, item.id));
        });
        await batch.commit();

        showToast('Pesanan berhasil dibuat! Mengalihkan ke Pesanan Saya...', 'success');
        setTimeout(() => {
            window.location.href = 'orders.html';
        }, 1200);
    } catch (error) {
        console.error("Error submitting order:", error);
        showToast('Gagal membuat pesanan: ' + (error.message || 'Coba lagi'), 'error');
        btnSubmitOrder.disabled = false;
        btnSubmitOrder.textContent = 'Buat Pesanan';
    }
});