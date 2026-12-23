/* 서비스워커: 한 번 열면 오프라인에서도 읽을 수 있게 캐시. 버전(?v=)이 바뀌면 옛 캐시는 자동 삭제 */
const V = new URL(self.location.href).searchParams.get('v') || 'dev';
const CACHE = 'tooth-town-' + V;
const CORE = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/apple-touch-icon.png']
  .concat(['config.js', 'viewer.js', 'tts.js', 'games/brushing.js', 'data/book.json', 'fonts/GowunBatang-Regular.woff2', 'fonts/GowunBatang-Bold.woff2'].map(u => `${u}?v=${V}`));

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('tooth-town-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || req.headers.has('range')) return;
  const isPage = req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('index.html');
  e.respondWith(isPage
    ? fetch(req).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(req, c)); return r; }).catch(() => caches.match(req).then(r => r || caches.match('index.html')))  // 화면은 네트워크 우선
    : caches.match(req).then(hit => hit || fetch(req).then(r => {                                                                                                          // 나머지는 캐시 우선 (주소에 버전이 있어 안전)
        if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(req, c)); }
        return r;
      })));
});
