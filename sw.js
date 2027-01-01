const CACHE_NAME = "kero-moto-v15";
const IMG_CACHE_NAME = "kero-moto-images-v1";
const STATIC_ASSETS = [
    "./",
    "./index.html",
    "./style.css",
    "./app.js?v=5",
    "./manifest.json",
    "./icon-192.png",
    "./icon-512.png"
];

self.addEventListener("install", (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS))
    );
    self.skipWaiting();
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(
                keys
                    .filter((k) => k !== CACHE_NAME && k !== IMG_CACHE_NAME)
                    .map((k) => caches.delete(k))
            )
        )
    );
    self.clients.claim();
});

self.addEventListener("fetch", (event) => {
    const url = event.request.url;
    if (event.request.method !== "GET") {
        return;
    }

    // حفظ صور Supabase على جهاز العميل (تتحمّل مرة واحدة فقط لتوفير الباقة)
    if (url.includes("supabase.co/storage/v1/object/public/")) {
        event.respondWith(
            caches.open(IMG_CACHE_NAME).then((cache) =>
                cache.match(event.request).then((cached) => {
                    if (cached) return cached;
                    return fetch(event.request).then((response) => {
                        if (response && response.status === 200) {
                            cache.put(event.request, response.clone());
                        }
                        return response;
                    });
                })
            )
        );
        return;
    }

    // تجاهل باقي طلبات Supabase (الأسعار والبيانات) عشان تفضل محدثة
    if (url.includes("supabase.co")) {
        return;
    }

    event.respondWith(
        fetch(event.request)
            .then((response) => {
                if (response && response.status === 200) {
                    const clone = response.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
                }
                return response;
            })
            .catch(() => caches.match(event.request))
    );
});