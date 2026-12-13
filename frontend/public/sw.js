const CACHE = "transitgo-shell-v6";
self.addEventListener("install", (event) =>
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        cache.addAll(["/", "/manifest.webmanifest", "/icon.svg"]),
      ),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)),
        ),
      ),
  ),
);
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // No caching GPS, precise location requests, or third-party map tiles.
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    (!url.pathname.startsWith("/assets/") && !["/", "/manifest.webmanifest", "/icon.svg"].includes(url.pathname)) ||
    event.request.method !== "GET"
  )
    return;
  const key = url.pathname === "/" ? "/" : event.request;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(key, copy));
        }
        return response;
      })
      .catch(
        async () =>
          (await caches.match(key)) ||
          (event.request.mode === "navigate"
            ? await caches.match("/")
            : Response.error()),
      ),
  );
});
