/* 서비스워커: 한 번 열면 오프라인에서도 읽을 수 있게 캐시. 버전(?v=)이 바뀌면 옛 캐시는 자동 삭제 */
const V = new URL(self.location.href).searchParams.get('v') || 'dev';
const CACHE = 'tooth-town-' + V;
const CORE = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/apple-touch-icon.png']
  .concat(['config.js', 'viewer.js', 'tts.js', 'games/brushing.js', 'data/book.json', 'fonts/GowunBatang-Regular.woff2', 'fonts/GowunBatang-Bold.woff2'].map(u => `${u}?v=${V}`));

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => Promise.all(CORE.map(u => c.add(new Request(u, { cache: 'reload' }))))).then(() => self.skipWaiting())));  // 브라우저 HTTP 캐시를 건너뛰고 최신 파일로 저장
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('tooth-town-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || req.headers.has('range')) return;
  const heavy = /\.(webp|png|woff2)$/.test(url.pathname);  // 그림·폰트는 캐시 우선(빠름), 코드·글·화면은 네트워크 우선(항상 최신, 오프라인이면 캐시)
  e.respondWith(heavy
    ? caches.match(req).then(hit => hit || fetch(req).then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(req, c)); } return r; }))
    : fetch(req, { cache: 'no-cache' }).then(r => { const c = r.clone(); if (r.ok) caches.open(CACHE).then(x => x.put(req, c)); return r; })
        .catch(() => caches.match(req).then(r => r || (req.mode === 'navigate' ? caches.match('index.html') : undefined))));
});
