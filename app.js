const WA_NUMBER = "201555838228";

const SUPABASE_URL = "https://fbwmroicojmevuuwlntz.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZid21yb2ljb2ptZXZ1dXdsbnR6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg0MDIzNDIsImV4cCI6MjExMzk3ODM0Mn0.pyHOi_rFUECpOMmlR9GPQoXyuAF_Onxx0Uqj_7T5q8I";
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let products = [];
let optionsData = { bike: [], cat: [], brand: [] };
let cart = JSON.parse(localStorage.getItem("kero_cart") || "[]");
let filters = { bike: "الكل", cat: "الكل", brand: "الكل" };
let currentDetailId = null;
let selectedModalId = null;

let WHOLESALE_MIN_QTY = 10; // قيمة افتراضية لحين التحميل من الأدمن

const MAX_QTY = 1000; // أقصى كمية للمنتج الواحد (عدّل الرقم لو حابب)

function clampQty(v, notify = true) {
    const n = parseInt(v, 10);
    if (!Number.isFinite(n) || n < 1) return 1;
    if (n > MAX_QTY) {
        if (notify) showToast(`الحد الأقصى للطلب هو ${MAX_QTY} قطعة للمنتج الواحد`);
        return MAX_QTY;
    }
    return n;
}

function getUnitPrice(p, qty) {
    if (!p) return 0;
    const small = Number(p.priceSmall ?? p.price ?? 0);
    const large = Number(p.priceLarge ?? small);
    return (qty >= WHOLESALE_MIN_QTY && large > 0) ? large : small;
}
const CACHE_KEY = "kero_store_cache_v1";
const CACHE_TTL = 10 * 60 * 1000; // 10 دقائق (تقدر تغيّر الـ 10 لأي رقم دقائق)

function getStatusFromStock(stock, fallbackStatus) {
    if (typeof stock === "number" && !Number.isNaN(stock)) {
        if (stock <= 0) return "out";
        if (stock <= 5) return "low";
        return "available";
    }
    return fallbackStatus || "available";
}

function setAnnouncement(text) {
    const annBar = document.getElementById("announcementBar");
    if (!annBar) return;

    if (text && text.trim()) {
        annBar.innerHTML = "";

        const textEl = document.createElement("div");
        textEl.className = "announcement-text";
        textEl.textContent = text;

        const alertEl = document.createElement("div");
        alertEl.className = "announcement-alert";
        alertEl.innerHTML = '<span class="bell-icon">🔔</span>';

        // النص الأول ثم الجرس عشان يظهر الجرس على شمال الصفحة (RTL)
        annBar.appendChild(textEl);
        annBar.appendChild(alertEl);
        annBar.style.display = "flex";
    } else {
        annBar.style.display = "none";
    }
}

async function loadFromSupabase() {
    const grid = document.getElementById("grid");
    if (grid && !products.length) {
        grid.innerHTML = `<p style="padding:20px;grid-column:1/-1;text-align:center;color:#666">جاري تحميل المنتجات...</p>`;
    }
    // 1. محاولة القراءة من الكاش أولاً
    try {
        const rawCache = localStorage.getItem(CACHE_KEY);
        if (rawCache) {
            const cached = JSON.parse(rawCache);
            if (cached && cached.ts && (Date.now() - cached.ts < CACHE_TTL) && Array.isArray(cached.products)) {
                products = cached.products;
                optionsData = cached.optionsData || { bike: [], cat: [], brand: [] };
                const annBar = document.getElementById("announcementBar");

                setAnnouncement(cached.announcement);

                if (cached.wholesaleMinQty) WHOLESALE_MIN_QTY = Number(cached.wholesaleMinQty);

                renderFilterChips();
                render();
                checkInvoiceFromURL();
                return;
            }
        }
    } catch (e) {
        localStorage.removeItem(CACHE_KEY);
    }
    let prods = [];
    let pErr = null;
    let from = 0;
    const batchSize = 1000;

    while (true) {
        const { data, error } = await sb
            .from("products")
            .select("*")
            .order("id", { ascending: false })
            .range(from, from + batchSize - 1);

        if (error) {
            pErr = error;
            break;
        }
        if (!data || data.length === 0) break;
        prods = prods.concat(data);
        if (data.length < batchSize) break;
        from += batchSize;
    }

    const { data: opts, error: oErr } = await sb.from("options").select("*");

    if (pErr) {
        console.error("خطأ في تحميل المنتجات:", pErr);
        showToast("تعذر تحميل المنتجات من السيرفر");
        if (grid) grid.innerHTML = `<p style="padding:20px;grid-column:1/-1;text-align:center;color:#dc2626">تأكد من الاتصال بالإنترنت وأعد تحميل الصفحة</p>`;
        return;
    }
    products = (prods || []).map(p => {
        const stock = Number(p.stock ?? 0);
        const priceSmall = Number(p.price_small ?? 0);
        const priceLarge = Number(p.price_large ?? priceSmall);
        return {
            id: p.id,
            code: p.code || "",
            name: p.name || "",
            cat: p.cat || "",
            bike: p.bike || "",
            brand: p.brand || "",
            price: priceSmall,
            priceSmall,
            priceLarge,
            stock,
            status: getStatusFromStock(stock),
            rating: Number(p.rating ?? 4.8),
            reviews: Number(p.reviews ?? 0),
            material: p.material || "",
            origin: p.origin || "",
            fits: p.fits || "",
            desc: p.description || "",
            imgs: Array.isArray(p.imgs) && p.imgs.length
                ? p.imgs
                : ["https://placehold.co/500x400/f3f4f6/6b7280?text=No+Image"]
        };
    });

    if (!oErr && opts) {
        optionsData.bike = opts.filter(o => o.type === "bike").map(o => o.value);
        optionsData.cat = opts.filter(o => o.type === "cat").map(o => o.value);
        optionsData.brand = opts.filter(o => o.type === "brand").map(o => o.value);

        const ann = opts.find(o => o.type === "announcement");
        const annBar = document.getElementById("announcementBar");

        setAnnouncement(ann ? ann.value : "");

        const wsOpt = opts.find(o => o.type === "wholesale_min_qty");
        if (wsOpt && Number(wsOpt.value) >= 1) {
            WHOLESALE_MIN_QTY = Number(wsOpt.value);
        }
    }
    // 2. حفظ البيانات الجديدة في الكاش
    try {
        const annObj = (!oErr && opts) ? opts.find(o => o.type === "announcement") : null;
        localStorage.setItem(CACHE_KEY, JSON.stringify({
            ts: Date.now(),
            products,
            optionsData,
            announcement: annObj ? annObj.value : "",
            wholesaleMinQty: WHOLESALE_MIN_QTY
        }));

    } catch (e) {
        console.warn("تعذر حفظ الكاش (قد تكون المساحة ممتلئة):", e);
    }


    renderFilterChips();
    render();
    checkInvoiceFromURL();
}


function normalize(text) {
    return (text || "")
        .replace(/[أإآ]/g, "ا")
        .replace(/ة/g, "ه")
        .replace(/ى/g, "ي")
        .replace(/[ًٌٍَُِّْ]/g, "")
        .toLowerCase()
        .trim();
}

function showToast(msg) {
    const t = document.getElementById("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(window._toastTimer);
    window._toastTimer = setTimeout(() => t.classList.remove("show"), 2000);
}

/* ===== حفظ وتحميل بيانات العميل ===== */
function saveCustomer() {
    const data = {
        name: document.getElementById("name").value,
        phone: document.getElementById("phone").value,
        address: document.getElementById("address").value
    };
    localStorage.setItem("kero_customer", JSON.stringify(data));
}

function loadCustomer() {
    const data = JSON.parse(localStorage.getItem("kero_customer") || "{}");
    document.getElementById("name").value = data.name || "";
    document.getElementById("phone").value = data.phone || "";
    document.getElementById("address").value = data.address || "";
    document.getElementById("savedMsg").style.display = (data.name || data.phone) ? "block" : "none";
}

function openAccountModal() {
    const data = JSON.parse(localStorage.getItem("kero_customer") || "{}");
    document.getElementById("accName").value = data.name || "";
    document.getElementById("accPhone").value = data.phone || "";
    document.getElementById("accAddress").value = data.address || "";
    const reorderBtn = document.getElementById("reorderBtnAcc");
    if (reorderBtn) {
        reorderBtn.style.display = localStorage.getItem("kero_last_order") ? "block" : "none";
    }
    document.getElementById("accountModal").classList.add("open");

    if (history.state?.view !== "account") {
        history.pushState({ view: "account" }, "");
    }
}

function closeAccountModal(fromHistory = false) {
    document.getElementById("accountModal").classList.remove("open");

    if (!fromHistory && history.state?.view === "account") {
        history.back();
    }
}

function saveAccountFromModal() {
    const data = {
        name: document.getElementById("accName").value.trim(),
        phone: document.getElementById("accPhone").value.trim(),
        address: document.getElementById("accAddress").value.trim()
    };
    localStorage.setItem("kero_customer", JSON.stringify(data));
    loadCustomer();
    closeAccountModal();
    showToast("تم حفظ بياناتك بنجاح ✅");
}

/* ===== السلة ===== */
function saveCart() {
    localStorage.setItem("kero_cart", JSON.stringify(cart));
    updateBadges();
}

function updateBadges() {
    const count = cart.reduce((a, c) => a + (Number(c.qty) || 0), 0);
    const label = count > 99 ? "99+" : count;
    document.getElementById("cartBadge").textContent = label;
    document.getElementById("cartBadgeDetail").textContent = label;
    const pageBadge = document.getElementById("cartBadgePage");
    if (pageBadge) pageBadge.textContent = label;
}

function addToCart(productId, qty = 1) {
    const p = products.find(x => x.id === productId);
    if (!p || p.status === "out") return;
    qty = clampQty(qty);
    const ex = cart.find(x => x.id === productId);
    if (ex) {
        if (clampQty(ex.qty, false) + qty > MAX_QTY) {
            showToast(`الحد الأقصى في السلة هو ${MAX_QTY} قطعة من هذا المنتج`);
            return;
        }
        ex.qty += qty;
        ex.priceSmall = p.priceSmall;
        ex.priceLarge = p.priceLarge;
        ex.price = getUnitPrice(p, ex.qty);
    } else {
        cart.push({
            id: p.id,
            code: p.code,
            name: p.name,
            priceSmall: p.priceSmall,
            priceLarge: p.priceLarge,
            price: getUnitPrice(p, qty),
            qty,
            img: p.imgs[0],
            fits: p.fits,
            brand: p.brand
        });
    }
    saveCart();
    showToast(`اتضاف ${p.name} × ${qty} للسلة 🛒`);
}

function splitValues(val) {
    if (!val) return [];
    return String(val).split(",").map(s => s.trim()).filter(Boolean);

}
/* ===== الفلاتر ===== */
function renderFilterChips() {
    const bikes = ["الكل", ...new Set([...optionsData.bike, ...products.flatMap(p => splitValues(p.bike))].filter(Boolean))];
    const cats = ["الكل", ...new Set([...optionsData.cat, ...products.flatMap(p => splitValues(p.cat))].filter(Boolean))];
    const brands = ["الكل", ...new Set([...optionsData.brand, ...products.map(p => p.brand)].filter(Boolean))];

    document.getElementById("bikeChips").innerHTML = bikes.map(v =>
        `<button class="chip ${filters.bike === v ? 'active-dark' : ''}" onclick="setFilter('bike','${v.replace(/'/g, "\\'")}')">${v}</button>`
    ).join("");

    document.getElementById("catChips").innerHTML = cats.map(v =>
        `<button class="chip ${filters.cat === v ? 'active-green' : ''}" onclick="setFilter('cat','${v.replace(/'/g, "\\'")}')">${v}</button>`
    ).join("");

    document.getElementById("brandChips").innerHTML = brands.map(v =>
        `<button class="chip ${filters.brand === v ? 'active-dark' : ''}" onclick="setFilter('brand','${v.replace(/'/g, "\\'")}')">${v}</button>`
    ).join("");
}

function setFilter(type, value) {
    filters[type] = value;
    renderFilterChips();
    render();
}

function resetFilters() {
    filters = { bike: "الكل", cat: "الكل", brand: "الكل" };
    const searchEl = document.getElementById("search");
    if (searchEl) searchEl.value = "";
    renderFilterChips();
    render();
    closeProductDetail();
    closeCart();
}

/* ===== عرض المنتجات ===== */
function getStatusMeta(status) {
    if (status === "low") return { text: "كمية قليلة !", cls: "status-low", pill: "low" };
    if (status === "out") return { text: "✕ غير متوفر", cls: "status-out", pill: "out" };
    return { text: "متوفر ✓", cls: "status-available", pill: "" };
}

let filteredList = [];
let renderedCount = 0;
const PAGE_SIZE = 24;
let scrollBound = false;
function buildProductCard(p) {
    const st = getStatusMeta(p.status);
    const isOut = p.status === "out";
    return `
    <article class="product-card">
        <div class="card-top" onclick="openProductDetail(${p.id})">
            <div class="card-img-wrap">
                <span class="status-badge ${st.cls}">${st.text}</span>
                <img src="${p.imgs[0]}" alt="${p.name}" loading="lazy" decoding="async">
            </div>
            <div class="card-info">
                <h3>${p.name}</h3>
                <span class="card-code">كود: ${p.code}</span>
                <div class="card-price">${p.priceLarge} ج.م</div>
            </div>
        </div>
        <button class="card-add-btn" ${isOut ? "disabled" : ""} onclick="openQtyModal(${p.id})">
            ${isOut ? "غير متوفر" : "أضف للسلة 🛒"}
        </button>
    </article>`;
}
function renderMore() {
    const grid = document.getElementById("grid");
    if (!grid || renderedCount >= filteredList.length) return;

    const nextBatch = filteredList.slice(renderedCount, renderedCount + PAGE_SIZE);
    grid.insertAdjacentHTML("beforeend", nextBatch.map(buildProductCard).join(""));
    renderedCount += nextBatch.length;
}

function clearSearch() {
    const input = document.getElementById("search");
    if (input) {
        input.value = "";
        input.focus();
    }
    render();
}

function render() {
    const q = normalize(document.getElementById("search").value);
    const sort = document.getElementById("sortSelect").value;
    const clearBtn = document.getElementById("clearSearchBtn");
    if (clearBtn) {
        clearBtn.style.display = document.getElementById("search").value.trim() ? "flex" : "none";
    }

    filteredList = products.filter(p => {
        const matchBike = filters.bike === "الكل" || splitValues(p.bike).includes(filters.bike);
        const matchCat = filters.cat === "الكل" || splitValues(p.cat).includes(filters.cat);
        const matchBrand = filters.brand === "الكل" || p.brand === filters.brand;
        const matchSearch = !q ||
            normalize(p.name).includes(q) ||
            normalize(p.code).includes(q) ||
            normalize(p.cat).includes(q) ||
            normalize(p.bike).includes(q) ||
            normalize(p.brand).includes(q);
        return matchBike && matchCat && matchBrand && matchSearch;
    });

    if (sort === "price_asc") filteredList.sort((a, b) => a.price - b.price);
    if (sort === "price_desc") filteredList.sort((a, b) => b.price - a.price);

    document.getElementById("productCount").textContent = `${filteredList.length} منتجات`;

    const grid = document.getElementById("grid");
    renderedCount = 0;

    if (!filteredList.length) {
        grid.innerHTML = `<p style="padding:20px;grid-column:1/-1;text-align:center;color:#666">مفيش منتجات مطابقة حالياً</p>`;
        return;
    }

    grid.innerHTML = "";
    renderMore();

    if (!scrollBound) {
        scrollBound = true;
        window.addEventListener("scroll", () => {
            if (grid.offsetParent === null) return;
            if (window.innerHeight + window.scrollY >= document.body.offsetHeight - 600) {
                renderMore();
            }
        });
    }
}
/* ===== شاشة تفاصيل المنتج ===== */
function openProductDetail(id) {
    const p = products.find(x => x.id === id);
    if (!p) return;
    currentDetailId = id;

    document.getElementById("pdBreadcrumb").textContent = `الرئيسية ‹ ${p.bike} ‹ ${p.cat} ‹ ${p.name}`;
    document.getElementById("pdName").textContent = p.name;
    document.getElementById("pdCode").textContent = p.code;
    document.getElementById("pdBrand").textContent = p.brand;
    const st = getStatusMeta(p.status);
    const pill = document.getElementById("pdStockPill");
    pill.textContent = st.text;
    pill.className = "stock-pill " + st.pill;

    const wholesalePrice = p.priceLarge || p.priceSmall;
    document.getElementById("pdPriceNow").textContent = `${wholesalePrice} ج.م`;
    document.getElementById("pdPriceOld").style.display = "none";
    const saveEl = document.getElementById("pdSavePill");
    if (p.priceSmall && p.priceSmall !== wholesalePrice) {
        saveEl.textContent = `سعر القطاعي: ${p.priceSmall} ج.م`;
        saveEl.style.display = "inline";
    } else {
        saveEl.style.display = "none";
    }

    const pdHint = document.getElementById("pdWholesaleHint");
    if (pdHint) {
        if (p.priceLarge && p.priceLarge < p.priceSmall) {
            pdHint.textContent = `💡 اطلب ${WHOLESALE_MIN_QTY} قطع أو أكتر للحصول على سعر الجملة (${p.priceLarge} ج.م)`;
            pdHint.style.display = "block";
        } else {
            pdHint.style.display = "none";
        }
    }

    document.getElementById("pdDiscount").style.display = "none";

    setMainImage(p.imgs[0], 0, p.imgs.length);
    document.getElementById("pdThumbs").innerHTML = p.imgs.map((src, i) =>
        `<img src="${src}" class="${i === 0 ? 'active' : ''}" onclick="setMainImage('${src}', ${i}, ${p.imgs.length})">`
    ).join("");

    document.getElementById("pdSpecs").innerHTML = `
        <div class="spec-row"><span>مناسب لـ</span><b>${p.fits || "-"}</b></div>
        <div class="spec-row"><span>سعر الجملة</span><b>${wholesalePrice} ج.م</b></div>
        <div class="spec-row"><span>سعر القطاعي</span><b>${p.priceSmall} ج.م</b></div>
        <div class="spec-row"><span>الخامة</span><b>${p.material || "-"}</b></div>
        <div class="spec-row"><span>بلد الصنع</span><b>${p.origin || "-"}</b></div>
    `;

    document.getElementById("pdQty").value = 1;
    const addBtn = document.getElementById("pdAddBtn");
    if (p.status === "out") {
        addBtn.disabled = true;
        addBtn.textContent = "غير متوفر حالياً";
    } else {
        addBtn.disabled = false;
        addBtn.textContent = "🛒 أضف للسلة";
    }

    const descEl = document.getElementById("pdDesc");
    descEl.textContent = p.desc || "لا يوجد وصف إضافي.";
    descEl.classList.add("clamped");
    document.getElementById("readMoreBtn").textContent = "اقرأ المزيد ⌄";

    document.getElementById("homeView").classList.remove("active");
    document.getElementById("productView").classList.add("active");
    window.scrollTo({ top: 0, behavior: "instant" });
    if (history.state?.view !== "product") {
        history.pushState({ view: "product" }, "");
    }
}

function closeProductDetail(fromHistory = false) {
    document.getElementById("productView").classList.remove("active");
    document.getElementById("homeView").classList.add("active");

    if (!fromHistory && history.state?.view === "product") {
        history.back();
    }
}

function setMainImage(src, index, total) {
    document.getElementById("pdMainImg").src = src;
    document.getElementById("pdCounter").textContent = `${index + 1} / ${total}`;
    document.querySelectorAll("#pdThumbs img").forEach((img, i) => {
        img.classList.toggle("active", i === index);
    });
}

function copyCode() {
    const code = document.getElementById("pdCode").textContent;
    if (navigator.clipboard) navigator.clipboard.writeText(code);
    showToast(`تم نسخ الكود: ${code}`);
}

function changeDetailQty(delta) {
    const input = document.getElementById("pdQty");
    input.value = clampQty((parseInt(input.value, 10) || 1) + delta);
}

function setDetailQty(v) {
    document.getElementById("pdQty").value = clampQty(v);
}

function addFromDetail() {
    const input = document.getElementById("pdQty");
    const qty = clampQty(input.value);
    input.value = qty;
    addToCart(currentDetailId, qty);
}

function toggleDesc() {
    const descEl = document.getElementById("pdDesc");
    const btn = document.getElementById("readMoreBtn");
    const isClamped = descEl.classList.toggle("clamped");
    btn.textContent = isClamped ? "اقرأ المزيد ⌄" : "إخفاء ⌃";
}

/* ===== السلة والواتساب ===== */
function openCart() {
    loadCustomer();
    renderCartItems();
    updateCartSummary();

    const days = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
    document.getElementById("cartLastUpdate").textContent = `يوم ${days[new Date().getDay()]}`;

    document.getElementById("homeView").classList.remove("active");
    document.getElementById("productView").classList.remove("active");
    document.getElementById("cartView").classList.add("active");
    window.scrollTo({ top: 0, behavior: "instant" });

    if (history.state?.view !== "cart") {
        history.pushState({ view: "cart" }, "");
    }
}

function closeCart(fromHistory = false) {
    document.getElementById("cartView").classList.remove("active");
    document.getElementById("homeView").classList.add("active");

    if (!fromHistory && history.state?.view === "cart") {
        history.back();
    }
}

window.addEventListener("popstate", () => {
    const accountModal = document.getElementById("accountModal");
    if (accountModal && accountModal.classList.contains("open")) {
        closeAccountModal(true);
        return;
    }

    const cartView = document.getElementById("cartView");
    if (cartView && cartView.classList.contains("active")) {
        closeCart(true);
        return;
    }

    const productView = document.getElementById("productView");
    if (productView && productView.classList.contains("active")) {
        closeProductDetail(true);
    }
});

function renderCartItems() {
    const box = document.getElementById("cartItems");
    if (cart.length === 0) {
        const hasLast = !!localStorage.getItem("kero_last_order");
        box.innerHTML = `
            <div class="cart-empty-box">
                <div style="font-size:40px">🛒</div>
                <p>سلة المشتريات فاضية حالياً</p>
                <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
                    <button class="btn-dark" onclick="closeCart()">تصفح المنتجات</button>
                    ${hasLast ? `<button class="btn-soft" onclick="reorderLastOrder()">🔄 إعادة آخر طلب</button>` : ""}
                </div>
            </div>
        `;
        return;
    }

    box.innerHTML = cart.map((c, i) => {
        const p = products.find(x => x.id === c.id) || {};
        const img = c.img || (p.imgs ? p.imgs[0] : "");
        const fits = c.fits || p.fits || `كود: ${c.code}`;
        const brand = c.brand || p.brand || "قطع غيار أصلية";
        return `
        <div class="cart-item-card">
            <div class="ci-main">
                <img class="ci-img" src="${img}" alt="${c.name}">
                <div class="ci-info">
                    <div>
                        <h4>${c.name}</h4>
                        <div class="ci-sub">${fits}</div>
                        <div class="ci-brand">🏍️ ${brand}</div>
                    </div>
                    <div class="ci-unit-price">${c.price.toLocaleString("en-US")} ج.م</div>
                </div>
            </div>
            <div class="ci-actions">
                <button class="ci-trash" onclick="removeCartItem(${i})" aria-label="حذف">🗑️</button>
                <div class="ci-stepper">
                    <button onclick="changeCartQty(${i}, 1)">+</button>
                    <span>${c.qty}</span>
                    <button class="minus" onclick="changeCartQty(${i}, -1)">−</button>
                </div>
                <div class="ci-line-total">${(c.qty * c.price).toLocaleString("en-US")} ج.م</div>
            </div>
        </div>
        `;
    }).join("");
}

function updateCartSummary() {
    const count = cart.reduce((a, c) => a + c.qty, 0);
    const subtotal = cart.reduce((a, c) => a + c.qty * c.price, 0);
    const coupon = document.getElementById("coupon").value.trim().toUpperCase();
    let discount = 0;
    if (coupon === "KERO10") discount = Math.round(subtotal * 0.1);
    const total = subtotal - discount;

    document.getElementById("sumCount").textContent = `${count} ${count === 1 ? "قطعة" : "قطع"}`;
    document.getElementById("sumSubtotal").textContent = `${subtotal.toLocaleString("en-US")} ج.م`;

    const discRow = document.getElementById("discountRow");
    if (discount > 0) {
        discRow.style.display = "flex";
        document.getElementById("sumDiscount").textContent = `-${discount.toLocaleString("en-US")} ج.م`;
    } else {
        discRow.style.display = "none";
    }

    document.getElementById("total").textContent = `${total.toLocaleString("en-US")} ج.م`;
}

function changeCartQty(i, d) {
    const next = (parseInt(cart[i].qty, 10) || 1) + d;
    if (next <= 0) {
        cart.splice(i, 1);
    } else {
        if (next > MAX_QTY) {
            showToast(`الحد الأقصى هو ${MAX_QTY} قطعة للمنتج الواحد`);
            return;
        }
        cart[i].qty = next;
        const p = products.find(x => x.id === cart[i].id) || cart[i];
        cart[i].price = getUnitPrice(p, cart[i].qty);
    }
    saveCart();
    renderCartItems();
    updateCartSummary();
}

function removeCartItem(i) {
    cart.splice(i, 1);
    saveCart();
    renderCartItems();
    updateCartSummary();
}

function clearCart() {
    if (cart.length === 0) return;
    cart = [];
    saveCart();
    renderCartItems();
    updateCartSummary();
}

function openCartOrWhats() {
    if (cart.length > 0) {
        openCart();
    } else {
        const msg = "السلام عليكم، أريد الاستفسار عن قطع غيار موتوسيكلات.";
        window.open("https://wa.me/" + WA_NUMBER + "?text=" + encodeURIComponent(msg), "_blank");
    }
}

function buildInvoiceLink(data) {
    const baseUrl = window.location.origin + window.location.pathname;
    const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(data))));
    return `${baseUrl}?invoice=${encodeURIComponent(encoded)}`;
}

function sendWhats() {
    if (cart.length === 0) return showToast("السلة فاضية!");

    const nameInput = document.getElementById("name");
    const name = nameInput.value.trim();
    if (!name) {
        nameInput.focus();
        return showToast("من فضلك اكتب اسم الورشة / المحل أولاً");
    }

    saveCustomer();
    const phone = document.getElementById("phone").value.trim() || "غير مسجل";
    const address = document.getElementById("address").value.trim() || "يتم الاتفاق عبر واتساب";
    const subtotal = cart.reduce((a, c) => a + c.qty * c.price, 0);
    const coupon = document.getElementById("coupon").value.trim().toUpperCase();
    const discount = coupon === "KERO10" ? Math.round(subtotal * 0.1) : 0;
    const total = subtotal - discount;

    const invoiceData = {
        n: name,
        p: phone,
        a: address,
        d: discount,
        dt: new Date().toLocaleDateString("ar-EG"),
        i: cart.map(item => [item.id, item.qty])
    };
    const invoiceUrl = buildInvoiceLink(invoiceData);

    let msg = "طلب جديد من متجر كيرو 🏍️\n\n";
    msg += `اسم الورشة / المحل: ${name}\n`;
    msg += `رقم الموبايل: ${phone}\n`;
    msg += `العنوان: ${address}\n`;
    msg += "----------------\nالمنتجات:\n\n";
    cart.forEach(item => {
        msg += `الكود: ${item.code || item.id}\n`;
        msg += `المنتج: ${item.name} × ${item.qty} = ${item.qty * item.price} ج.م\n\n`;
    });
    if (discount > 0) msg += `الخصم (KERO10): -${discount} ج.م\n\n`;
    msg += `الإجمالي النهائي: ${total} ج.م\n`;
    msg += "الشحن: يتم الاتفاق عبر واتساب\n\n";
    msg += "----------------\n";
    msg += `📄 رابط تحميل فاتورة PDF:\n${invoiceUrl}\n\n`;
    msg += "شكراً ليك ❤️";

    window.open("https://wa.me/" + WA_NUMBER + "?text=" + encodeURIComponent(msg), "_blank");

    // تفريغ السلة والكوبون تلقائياً بعد فتح الواتساب
    localStorage.setItem("kero_last_order", JSON.stringify(cart.map(item => ({ id: item.id, qty: item.qty }))));
    clearCart();
    const couponInput = document.getElementById("coupon");
    if (couponInput) couponInput.value = "";
    showToast("تم فتح الواتساب وتفريغ السلة تلقائياً ✅");
}

function reorderLastOrder() {
    const raw = localStorage.getItem("kero_last_order");
    if (!raw) return showToast("لا يوجد طلب سابق محفوظ");

    try {
        const lastItems = JSON.parse(raw);
        if (!Array.isArray(lastItems) || !lastItems.length) {
            return showToast("لا يوجد طلب سابق محفوظ");
        }

        let added = 0;
        lastItems.forEach(item => {
            const p = products.find(x => x.id === item.id);
            if (p && p.status !== "out") {
                const ex = cart.find(x => x.id === p.id);
                if (ex) {
                    ex.qty += item.qty;
                    ex.priceSmall = p.priceSmall;
                    ex.priceLarge = p.priceLarge;
                    ex.price = getUnitPrice(p, ex.qty);
                } else {
                    cart.push({
                        id: p.id,
                        code: p.code,
                        name: p.name,
                        priceSmall: p.priceSmall,
                        priceLarge: p.priceLarge,
                        price: getUnitPrice(p, item.qty),
                        qty: item.qty,
                        img: p.imgs[0],
                        fits: p.fits,
                        brand: p.brand
                    });
                }
                added++;
            }
        });

        saveCart();
        closeAccountModal(true);
        if (added > 0) {
            showToast(`تمت إضافة ${added} منتجات من آخر طلب للسلة 🛒`);
            openCart();
        } else {
            showToast("منتجات الطلب السابق غير متوفرة حالياً");
        }
    } catch (e) {
        showToast("تعذر قراءة آخر طلب");
    }
}

/* ===== نافذة اختيار العدد ===== */
function openQtyModal(id) {
    const p = products.find(x => x.id === id);
    if (!p || p.status === "out") return;
    selectedModalId = id;

    document.getElementById("qmImg").src = p.imgs[0];
    document.getElementById("qmName").textContent = p.name;
    document.getElementById("qmPrice").textContent = `${p.price} ج.م للقطعة`;
    document.getElementById("qmQty").value = 1;
    updateModalSubtotal();

    document.getElementById("qtyModal").classList.add("open");
    setTimeout(() => document.getElementById("qmQty").select(), 100);
}

function closeQtyModal() {
    document.getElementById("qtyModal").classList.remove("open");
}

function changeModalQty(delta) {
    const input = document.getElementById("qmQty");
    input.value = clampQty((parseInt(input.value, 10) || 1) + delta);
    updateModalSubtotal();
}

function setModalQty(v) {
    document.getElementById("qmQty").value = clampQty(v);
    updateModalSubtotal();
}

function updateModalSubtotal() {
    const p = products.find(x => x.id === selectedModalId);
    if (!p) return;
    const input = document.getElementById("qmQty");
    const qty = clampQty(input.value, true);
    if (input.value !== "" && Number(input.value) > MAX_QTY) {
        input.value = MAX_QTY;
    }
    const unitPrice = getUnitPrice(p, qty);
    const isWholesale = qty >= WHOLESALE_MIN_QTY && p.priceLarge < p.priceSmall;

    document.getElementById("qmPrice").textContent = `${unitPrice} ج.م للقطعة${isWholesale ? " (سعر جملة)" : ""}`;
    document.getElementById("qmSubtotal").textContent = `${qty * unitPrice} ج.م`;
    const qmHint = document.getElementById("qmWholesaleHint");
    if (qmHint) {
        if (p.priceLarge && p.priceLarge < p.priceSmall) {
            qmHint.textContent = isWholesale
                ? `✅ تم تطبيق سعر الجملة (${p.priceLarge} ج.م)`
                : `💡 اطلب ${WHOLESALE_MIN_QTY} قطع أو أكتر لسعر الجملة (${p.priceLarge} ج.م)`;
            qmHint.style.display = "block";
        } else {
            qmHint.style.display = "none";
        }
    }
}

function confirmAddFromModal() {
    const qty = Math.max(1, parseInt(document.getElementById("qmQty").value) || 1);
    addToCart(selectedModalId, qty);
    closeQtyModal();
}

let html2pdfPromise = null;

/* ===== تحميل قائمة المنتجات PDF ===== */
function downloadProductsPDF() {
    if (typeof html2pdf === "undefined") {
        return showToast("مكتبة الـ PDF لم تتحمل — تأكد من الإنترنت وأعد تحميل الصفحة");
    }
    if (!products.length) {
        return showToast("لا توجد منتجات لتحميلها حالياً");
    }

    showToast("جاري تجهيز ملف الـ PDF...");

    const sortedProducts = [...products].sort((a, b) =>
        (a.name || "").localeCompare(b.name || "", "ar")
    );

    const rows = sortedProducts.map((p, i) => `
        <tr style="background:${i % 2 === 0 ? "#ffffff" : "#f8fafc"};break-inside:avoid;">
            <td style="padding:10px 8px;border:1px solid #cbd5e1;text-align:center;font-weight:bold;">${p.code}</td>
            <td style="padding:10px 8px;border:1px solid #cbd5e1;text-align:right;font-weight:600;">${p.name}</td>
            <td style="padding:10px 8px;border:1px solid #cbd5e1;text-align:center;font-weight:bold;color:#002147;">${p.priceLarge ?? p.priceSmall ?? 0} ج.م </td>
        </tr>
    `).join("");

    const now = new Date();
    const today = now.toLocaleDateString("ar-EG");
    const pad = (n) => String(n).padStart(2, "0");
    const fileStamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}`;
    const fileName = `kero-moto-prices-${fileStamp}.pdf`;

    const wrapper = document.createElement("div");
    wrapper.dir = "rtl";
    wrapper.style.cssText = "width:100%;max-width:750px;margin:0 auto;padding:18px;background:#ffffff;font-family:Tahoma,Arial,sans-serif;color:#14171a;";
    wrapper.innerHTML = `
        <div style="text-align:center;margin-bottom:14px;border-bottom:2px solid #2563eb;padding-bottom:10px;">
            <h2 style="margin:0;color:#002147;font-size:20px;">متجر كيرو MOTO لقطع غيار الموتوسيكلات</h2>
            <p style="margin:5px 0 0;color:#64748b;font-size:14px;">قائمة أسعار الجملة • تاريخ التحديث: ${today}</p>
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:15px;">
            <thead>
                <tr style="background:#002147;color:#ffffff;">
                    <th style="padding:10px 8px;border:1px solid #002147;width:20%;">الكود</th>
                    <th style="padding:10px 8px;border:1px solid #002147;width:58%;">الاسم</th>
                    <th style="padding:10px 8px;border:1px solid #002147;width:22%;">سعر الجملة</th>
                </tr>
            </thead>
            <tbody>${rows}</tbody>
        </table>
    `;

    const holder = document.createElement("div");
    holder.style.cssText = "position:fixed;inset:0;background:#ffffff;z-index:99999;overflow:auto;";
    holder.appendChild(wrapper);
    document.body.appendChild(holder);

    html2pdf().set({
        margin: 10,
        filename: fileName,
        image: { type: "jpeg", quality: 0.95 },
        html2canvas: { scale: 2, useCORS: true, scrollX: 0, scrollY: 0 },
        jsPDF: { unit: "mm", format: "a4", orientation: "portrait" }
    })
        .from(wrapper)
        .save()
        .then(() => {
            holder.remove();
            showToast("تم تحميل ملف PDF بنجاح ✅");
        })
        .catch((err) => {
            holder.remove();
            console.error("PDF error:", err);
            showToast("حصل خطأ أثناء إنشاء الـ PDF");
        });
}

/* ===== تحميل فاتورة PDF من الرابط ===== */
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function downloadInvoicePDF(inv) {
    if (typeof html2pdf === "undefined") {
        return showToast("تأكد من الاتصال بالإنترنت لتحميل مكتبة PDF");
    }

    const items = (inv.i || []).map(([id, qty]) => {
        const p = products.find(x => x.id === id);
        return p ? { code: p.code, name: p.name, qty } : null;
    }).filter(Boolean);

    const rows = items.map((c, idx) => `
        <tr style="background:${idx % 2 === 0 ? "#fff" : "#f8f9fa"};break-inside:avoid;">
            <td style="padding:9px;border:1px solid #ddd;text-align:center;font-weight:bold;">${c.code}</td>
            <td style="padding:9px;border:1px solid #ddd;text-align:right;">${c.name}</td>
            <td style="padding:9px;border:1px solid #ddd;text-align:center;font-weight:bold;">${esc(c.qty)}</td>
        </tr>
    `).join("");

    const wrapper = document.createElement("div");
    wrapper.dir = "rtl";
    wrapper.style.cssText = "padding:20px;font-family:Tahoma,Arial,sans-serif;color:#14171a;";
    wrapper.innerHTML = `
        <div style="text-align:center;border-bottom:2px solid #22b14c;padding-bottom:10px;margin-bottom:14px;">
            <h2 style="margin:0;">فاتورة طلب - متجر كيرو</h2>
            <p style="margin:4px 0 0;color:#666;font-size:13px;">التاريخ: ${esc(inv.dt || new Date().toLocaleDateString("ar-EG"))}</p>
        </div>
        <div style="margin-bottom:14px;font-size:13px;line-height:1.8;background:#f8f9fa;padding:10px;border-radius:8px;">
            <div><b>اسم الورشة / المحل:</b> ${esc(inv.n)}</div>
            <div><b>رقم الموبايل:</b> ${esc(inv.p)}</div>
            <div><b>العنوان:</b> ${esc(inv.a)}</div>
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:13px;">
            <thead>
                <tr style="background:#1f2328;color:#fff;">
                    <th style="padding:9px;border:1px solid #1f2328;width:22%;">الكود</th>
                    <th style="padding:9px;border:1px solid #1f2328;width:58%;">المنتج</th>
                    <th style="padding:9px;border:1px solid #1f2328;width:20%;">الكمية</th>
                </tr>
            </thead>
            <tbody>${rows}</tbody>
        </table>
    `;
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const fileStamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}`;
    const fileName = `kero-moto-prices-${fileStamp}.pdf`;

    html2pdf().set({
        margin: 10,
        filename: `invoice-${inv.n || "kero"}.pdf`,
        image: { type: "jpeg", quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true },
        jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
        pagebreak: { mode: ["avoid-all", "css", "legacy"] }
    }).from(wrapper).save();
}

let invoiceChecked = false;
function checkInvoiceFromURL() {
    if (invoiceChecked) return;
    const params = new URLSearchParams(window.location.search);
    const raw = params.get("invoice");
    if (!raw) return;
    invoiceChecked = true;

    try {
        const inv = JSON.parse(decodeURIComponent(escape(atob(decodeURIComponent(raw)))));
        showToast("جاري تجهيز فاتورة PDF...");
        setTimeout(() => downloadInvoicePDF(inv), 500);
    } catch (e) {
        showToast("تعذر قراءة بيانات الفاتورة من الرابط");
    }
}

function goTab(tab, el) {
    document.querySelectorAll(".nav-item").forEach(b => b.classList.remove("active"));
    if (el) el.classList.add("active");

    document.getElementById("productView")?.classList.remove("active");
    document.getElementById("cartView")?.classList.remove("active");
    document.getElementById("accountModal")?.classList.remove("open");
    document.getElementById("qtyModal")?.classList.remove("open");

    document.getElementById("homeView")?.classList.add("active");
    window.scrollTo({ top: 0, behavior: "smooth" });
}

window.addEventListener("scroll", () => {
    const btn = document.getElementById("scrollTopBtn");
    const homeActive = document.getElementById("homeView")?.classList.contains("active");
    if (!btn) return;
    if (homeActive && window.scrollY > 400) {
        btn.classList.add("show");
    } else {
        btn.classList.remove("show");
    }
});

/* ===== التشغيل الأولي ===== */
updateBadges();
loadCustomer();
loadFromSupabase();

