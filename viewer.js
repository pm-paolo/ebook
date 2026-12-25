/* 이북 뷰어 — 동작 설정은 config.js, 글/이미지는 data/book.json 에서만 바꾸세요. */
(() => {
  const C = window.CONFIG, TH = C.theme, $ = id => document.getElementById(id);
  const app = $('app'), cv = $('cv'), gcv = $('gcv'), msg = $('msg');

  function showMsg(s, fatal) { msg.style.display = 'flex'; if (fatal) msg.dataset.err = '1'; msg.textContent = s; }
  addEventListener('error', e => showMsg(C.text.viewerError + '\n(' + (e.message || '오류') + ')'));
  addEventListener('unhandledrejection', e => showMsg(C.text.viewerError + '\n(' + (e.reason?.message || e.reason || '오류') + ')'));

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function withRetry(fn) {  // 실패하면 0.8s, 1.6s, 3.2s … 간격으로 다시 시도 (config.js 의 retry)
    for (let i = 0; ; i++) {
      try { return await fn(); }
      catch (e) { if (i >= C.retry.max) throw e; await sleep(C.retry.baseMs * 2 ** i); }
    }
  }

  (async () => {
    try {
      start(await withRetry(async () => {
        const res = await fetch(C.dataUrl + '?v=' + C.version, { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      }));
    } catch (err) { showMsg(C.text.loadError + '\n(' + (err.message || '오류') + ')', true); }
  })();

  function start(BOOK) {
    const { assets: ASSET, game: GAME, ui: UI, spreads } = BOOK;

    /* ===== 1. 데이터 · 개인화 (이름 + 한국어 조사) ===== */
    const jong = n => { const c = n.trim().slice(-1).charCodeAt(0) - 0xAC00; return c >= 0 && c < 11172 ? c % 28 : -1; };
    const josa = (n, pair) => { const j = jong(n), [a, b] = pair.split('/'); return j > 0 && !(pair === '으로/로' && j === 8) ? a : b; };
    const call = BOOK.child.call || (jong(BOOK.child.ko) > 0 ? BOOK.child.ko + '이' : BOOK.child.ko);  // 호칭: 받침이 있으면 '이'를 붙임
    const fill = (t, lang) => !t ? '' : t.replace(/\{n(?::([^}]+))?\}/g, (_, j) => lang === 'ko' ? call + (j ? josa(call, j) : '') : BOOK.child.en);

    const PAGES = BOOK.pages.map(p => ({ ...p, ko: fill(p.ko, 'ko'), en: fill(p.en, 'en') }));
    const PAGE_BY_ID = Object.fromEntries(PAGES.map(p => [p.id, p]));
    const SPREAD_BY_ID = Object.fromEntries(spreads.map(s => [s.id, s]));
    const STORY = PAGES.filter(p => p.type === 'story');
    const STORY_NO = Object.fromEntries(STORY.map((p, i) => [p.id, i + 1]));

    /* ===== 2. 상태 ===== */
    const sr = $('sr'), prev = $('prev'), next = $('next');
    const savedPage = C.store.get('page'), savedLang = C.store.get('lang');
    let curId = PAGE_BY_ID[savedPage] ? savedPage : PAGES[0].id, mode = UI.labels[savedLang] ? savedLang : C.defaultLang, showUI = true, W = 0, H = 0, DPR = 1, SAFE = [0, 0];
    let LO = null, SCREENS = [], cur = 0, busy = false, drag = null, moved = false, down = false, pending = [], GM, stale = false, introOff = false;
    const IMGS = {}, texCache = new Map();
    const pageText = p => p[mode];

    /* ===== 3. 레이아웃 (1쪽 / 2쪽 펼침 / 게임 배경) ===== */
    function gameFocusX() {  // 세로 화면에서 배경의 어느 가로 위치를 중앙에 둘지 (0~1)
      if (C.game.focusX !== 'monsters') return C.game.focusX;
      const xs = GAME.monsters.flatMap(m => [m.cx - m.w / 2, m.cx + m.w / 2]);
      return (Math.min(...xs) + Math.max(...xs)) / 2;
    }
    function computeLayout() {
      const ratio = k => IMGS[k] ? IMGS[k].naturalWidth / IMGS[k].naturalHeight : 0;
      const two = W >= C.layout.twoPageMinWidth && W / H >= C.layout.twoPageMinRatio;
      const ga = ratio('gbg') || GAME.bgAspect;
      let gw = W, gh = W / ga; if (gh < H) { gh = H; gw = H * ga; }
      const gx = Math.max(W - gw, Math.min(0, W / 2 - gameFocusX() * gw));  // 화면을 덮는 범위 안에서 몬스터 쪽으로 이동
      // 1쪽(세로) 모드: 화면 전체를 채우고 좌우를 크롭 / 2쪽(가로) 모드: 한 장짜리 세로 페이지는 비율을 지켜 가운데에 배치
      const ca = ratio('cover') || C.layout.coverAspect, fitW = H * ca > W, cw = fitW ? W : H * ca, ch = fitW ? W / ca : H;
      const center = two ? { x: (W - cw) / 2, y: (H - ch) / 2, w: cw, h: ch } : { x: 0, y: 0, w: W, h: H };
      return {
        two, center,
        game: { x: gx, y: (H - gh) / 2, w: gw, h: gh },
        left: two ? { x: 0, y: 0, w: W / 2, h: H } : center,
        right: two ? { x: W / 2, y: 0, w: W / 2, h: H } : center
      };
    }

    /* ===== 4. 내비게이션 모델 (페이지 → 화면 1장 또는 펼침 1장) ===== */
    function buildScreens(two) {
      const out = [], seen = new Set();
      for (const p of PAGES) {
        if (seen.has(p.id)) continue;
        const ids = two && p.spread ? SPREAD_BY_ID[p.spread].pages : [p.id];
        ids.forEach(i => seen.add(i));
        out.push({ ids, kind: p.type === 'game' ? 'game' : ids.length > 1 ? 'spread' : 'single' });
      }
      return out;
    }
    function pageLabel(s) {
      const ps = s.ids.map(i => PAGE_BY_ID[i]);
      if (ps[0].type !== 'story') return UI.labels[mode][ps[0].label] || '';
      const n = ps.map(p => STORY_NO[p.id]);
      return (n.length > 1 ? n[0] + '–' + n[1] : n[0]) + ' / ' + STORY.length;
    }

    /* ===== 5. 페이지 렌더러 (화면 1장을 캔버스에 그림) ===== */
    function wrap(ctx, text, maxW) {
      const out = [];
      text.split('\n').forEach(par => {
        let line = '';
        par.split(' ').forEach(w => {
          const t = line ? line + ' ' + w : w;
          if (!line || ctx.measureText(t).width <= maxW) line = t; else { out.push(line); line = w; }
        });
        out.push(line);
      });
      return out;
    }
    function rr(ctx, x, y, w, h, r) {
      ctx.beginPath(); ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
    }
    function glow(ctx, s, x, y) { ctx.shadowColor = C.page.glow.color; ctx.shadowBlur = C.page.glow.blur; ctx.fillText(s, x, y); ctx.shadowBlur = 0; }
    function coverFit(ctx, im, r, fx, fy, sx0 = 0, sw0 = im.naturalWidth) {
      const ih = im.naturalHeight, k = Math.max(r.w / sw0, r.h / ih), sw = r.w / k, sh = r.h / k;
      ctx.drawImage(im, sx0 + (sw0 - sw) * fx, (ih - sh) * fy, sw, sh, r.x, r.y, r.w, r.h);
    }
    let blurCv;
    function blurFill(ctx, im, sx, sw) {  // 그림 여백을 같은 그림의 흐린 확대본으로 채움 (ctx.filter 미지원 Safari 대비: 축소 후 확대)
      const B = C.page.backdrop; blurCv ||= document.createElement('canvas');
      blurCv.width = B.size; blurCv.height = Math.max(1, Math.round(B.size * H / W));
      blurCv.getContext('2d').drawImage(im, sx, 0, sw, im.naturalHeight, 0, 0, blurCv.width, blurCv.height);
      ctx.imageSmoothingQuality = 'high'; ctx.drawImage(blurCv, 0, 0, W, H);
      ctx.fillStyle = B.veil; ctx.fillRect(0, 0, W, H);
    }
    function drawPageArt(ctx, p, r) {
      const A = C.page.art, story = p.type === 'story', im = IMGS[story ? SPREAD_BY_ID[p.spread].image : p.image];
      if (im && !LO.two) {
        const half = story ? im.naturalWidth / 2 : im.naturalWidth;
        blurFill(ctx, im, story && p.position !== 'left' ? half : 0, half);
      }
      ctx.save(); ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
      if (!im) { ctx.fillStyle = TH.paper; ctx.fillRect(r.x, r.y, r.w, r.h); }
      else if (!story) coverFit(ctx, im, r, .5, A.focusY);
      else {
        const left = p.position === 'left', iw = im.naturalWidth, ih = im.naturalHeight;
        if (LO.two) {
          const k = Math.max(W / iw, H / ih), sw = W / k, sh = H / k;
          ctx.drawImage(im, (iw - sw) / 2 + (left ? 0 : sw / 2), (ih - sh) * A.focusY, sw / 2, sh, r.x, r.y, r.w, r.h);
        } else coverFit(ctx, im, r, left ? A.focusXLeft : A.focusXRight, A.focusY, left ? 0 : iw / 2, iw / 2);
      }
      ctx.restore();
    }
    const CARDS = {};  // 페이지 id → 글 카드 영역(터치하면 읽어주기)
    function drawPageText(ctx, p, r) {
      const t = showUI && pageText(p); if (!t) { delete CARDS[p.id]; return; }
      const cvr = C.page.cover, S = C.page.story;
      ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = TH.ink;
      if (p.type === 'cover') {
        const fs = Math.max(cvr.minFont, Math.min(cvr.maxFont, r.w / cvr.widthDiv)) * (mode === 'ko' ? 1 : cvr.enScale);
        ctx.font = '600 ' + fs + 'px ' + TH.fontStack;
        let y = r.y + SAFE[0] + cvr.top + fs;
        const cl = wrap(ctx, t, r.w - cvr.sidePad);
        cl.forEach(l => { glow(ctx, l, r.x + r.w / 2, y); y += fs * cvr.lineHeight; });
        CARDS[p.id] = { x: r.x, y: r.y + SAFE[0] + cvr.top, w: r.w, h: cl.length * fs * cvr.lineHeight };
        return;
      }
      const fs = Math.max(S.minFont, Math.min(S.maxFont, r.w / S.widthDiv)), lh = fs * S.lineHeight;
      ctx.font = '600 ' + fs + 'px ' + TH.fontStack;
      const m = Math.max(S.marginMin, r.w * S.marginRatio), lines = wrap(ctx, t, r.w - 2 * m - S.innerPad);
      const ch = lines.length * lh + S.boxPadY;
      const cy = r.y + r.h - (LO.two ? m + S.bottomGapTwo : S.bottomGapOne + SAFE[1]) - ch;
      ctx.save(); ctx.shadowColor = S.shadow; ctx.shadowBlur = S.shadowBlur; ctx.shadowOffsetY = S.shadowY;
      ctx.fillStyle = S.bg; rr(ctx, r.x + m, cy, r.w - 2 * m, ch, S.radius); ctx.fill(); ctx.restore();
      ctx.fillStyle = TH.ink;
      lines.forEach((l, k) => glow(ctx, l, r.x + r.w / 2, cy + S.textTop + k * lh + lh * S.baseline));
      CARDS[p.id] = { x: r.x + m, y: cy, w: r.w - 2 * m, h: ch };
      if (soundOn && TTS.ok && p.type === 'story') {  // 터치하면 읽어준다는 작은 스피커 표시
        ctx.save(); ctx.font = '14px sans-serif'; ctx.textAlign = 'right'; ctx.globalAlpha = .55; ctx.fillText(C.icons.read, r.x + r.w - m - 10, cy + 20); ctx.restore();
      }
    }
    function drawGameScreen(ctx, page) {
      game().drawStaticBoard(ctx);
      if (introOff) return;  // 첫 터치 후엔 안내 글자 카드를 치워서 몬스터를 가리지 않게
      const cw = Math.min(W, C.game.textMaxW);
      drawPageText(ctx, page, { x: (W - cw) / 2, y: 0, w: cw, h: H });
    }
    const sideProbe = Object.assign(document.createElement('canvas'), { width: 1, height: 8 });
    function fillSides(ctx, im, r) {  // 가로 화면에서 한 장짜리 세로 페이지의 양옆을 그림 가장자리 색으로 채움
      if (!im || r.x < 1) return;
      const x = sideProbe.getContext('2d', { willReadFrequently: true }), sw = Math.max(1, im.naturalWidth * C.layout.edgeSample);
      [[0, 0, r.x], [im.naturalWidth - sw, r.x + r.w, W - r.x - r.w]].forEach(([sx, dx, dw]) => {
        x.clearRect(0, 0, 1, 8); x.drawImage(im, sx, 0, sw, im.naturalHeight, 0, 0, 1, 8);
        const d = x.getImageData(0, 0, 1, 8).data, g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
        for (let i = 0; i < 8; i++) g.addColorStop((i + .5) / 8, `rgb(${d[i * 4]},${d[i * 4 + 1]},${d[i * 4 + 2]})`);
        ctx.fillStyle = g; ctx.fillRect(dx, 0, dw, H);
      });
    }
    function drawScreen(si) {
      const s = SCREENS[si], c = document.createElement('canvas'), ps = s.ids.map(i => PAGE_BY_ID[i]);
      c.width = Math.round(W * DPR); c.height = Math.round(H * DPR);
      const ctx = c.getContext('2d'); ctx.scale(DPR, DPR);
      ctx.fillStyle = TH.paper; ctx.fillRect(0, 0, W, H);
      if (s.kind === 'game') drawGameScreen(ctx, ps[0]);
      else if (LO.two && s.kind === 'spread') {
        const sp = C.page.spine, w = sp.width;
        drawPageArt(ctx, ps[0], LO.left); drawPageArt(ctx, ps[1], LO.right);
        [[W / 2 - w, W / 2, 0, sp.alphaLeft], [W / 2, W / 2 + w, sp.alphaRight, 0]].forEach(([x0, x1, a0, a1]) => {
          const g = ctx.createLinearGradient(x0, 0, x1, 0);
          g.addColorStop(0, `rgba(${sp.rgb},${a0})`); g.addColorStop(1, `rgba(${sp.rgb},${a1})`);
          ctx.fillStyle = g; ctx.fillRect(x0, 0, w, H);
        });
        drawPageText(ctx, ps[0], LO.left); drawPageText(ctx, ps[1], LO.right);
      } else {
        if (LO.two) try { fillSides(ctx, IMGS[ps[0].image], LO.center); } catch (_) {}
        drawPageArt(ctx, ps[0], LO.center); drawPageText(ctx, ps[0], LO.center);
      }
      return c;
    }

    /* ===== 6. WebGL 페이지 컬 ===== */

    const gl = cv.getContext('webgl', { alpha: false, antialias: false, preserveDrawingBuffer: true });
    const U = {}; let glOK = false, ctx2 = null;
    const VS = 'attribute vec2 a;varying vec2 v;void main(){v=vec2((a.x+1.)*.5,(1.-a.y)*.5);gl_Position=vec4(a,0.,1.);}';
    const FS = `precision highp float;
    uniform sampler2D uA,uB;uniform vec2 uSize,uN,uP;uniform vec4 uLeaf;uniform float uF,uR,uMode,uFlip,uProg;varying vec2 v;
    const float PI=3.14159265;
    vec3 tx(sampler2D t,vec2 q){vec2 u=q/uSize;if(uFlip>.5)u.x=1.-u.x;return texture2D(t,u).rgb;}
    float rd(vec2 p){return min(min(p.x-uLeaf.x,uLeaf.z-p.x),min(p.y-uLeaf.y,uLeaf.w-p.y));}
    void main(){
     vec2 q=v*uSize;if(uFlip>.5)q.x=uSize.x-q.x;
     vec2 n=uN;float s=dot(q-uP,n),R=max(uR,.001),f=uF;
     float env=sin(PI*uProg);
     bool inLeaf=q.x>=uLeaf.x&&q.x<=uLeaf.z&&q.y>=uLeaf.y&&q.y<=uLeaf.w;
     vec3 col;
     if(inLeaf)col=(s<f)?tx(uA,q):tx(uB,q);
     else col=mix(tx(uA,q),tx(uB,q),uMode>.5?0.:uProg);
     if(s>=f&&s<=f+R){
      float x=clamp((s-f)/R,0.,1.),th=asin(x),so=f+R*th;vec2 qo=q+(so-s)*n;
      float a1=clamp(rd(qo)+.5,0.,1.)*clamp(f+R-s+.5,0.,1.);
      col=mix(col,tx(uA,qo)*(1.-.2*x*x),a1);}
     float a=0.,shade=1.,so2=0.;bool has=false;
     if(s>=f){if(s<=f+R){float th=PI-asin(clamp((s-f)/R,0.,1.));so2=f+R*th;vec2 nn=vec2(sin(th),-cos(th));float lit=clamp(dot(nn,normalize(vec2(-.5,.85))),0.,1.);shade=mix(1.,.78+.1*lit,sqrt(env));has=true;}}
     else{so2=2.*f+PI*R-s;shade=1.-.12*env;has=true;}
     if(has){vec2 qo=q+(so2-s)*n;a=clamp(rd(qo)+.5,0.,1.);if(s>=f)a*=clamp(f+R-s+.5,0.,1.);
      vec2 qm=(uMode>.5)?vec2(2.*uLeaf.x-qo.x,qo.y):vec2(uLeaf.x+uLeaf.z-qo.x,qo.y);
      vec3 verso=mix(tx(uB,qm),vec3(.93,.90,.84),.2);
      col=mix(col,verso*shade,a);}
     gl_FragColor=vec4(col,1.);
    }`;
    function sh(t, src) {
      const o = gl.createShader(t); gl.shaderSource(o, src); gl.compileShader(o);
      if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw gl.getShaderInfoLog(o);
      return o;
    }
    if (gl) {
      try {
        const pr = gl.createProgram();
        gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
        gl.linkProgram(pr); gl.useProgram(pr);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        const al = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(al); gl.vertexAttribPointer(al, 2, gl.FLOAT, false, 0, 0);
        ['uA', 'uB', 'uSize', 'uN', 'uP', 'uLeaf', 'uF', 'uR', 'uMode', 'uFlip', 'uProg'].forEach(k => U[k] = gl.getUniformLocation(pr, k));
        glOK = true;
      } catch (e) { console.error(e); }
    }
    if (!glOK) ctx2 = cv.getContext('2d');  // WebGL 불가 시 단순 페이드

    function dropTex(si) {
      const o = texCache.get(si); if (!o) return;
      if (glOK) gl.deleteTexture(o.t);
      texCache.delete(si);
    }
    function clearTex() { [...texCache.keys()].forEach(dropTex); stale = false; }
    function tex(si) {
      si = Math.max(0, Math.min(SCREENS.length - 1, si));
      if (texCache.has(si)) return texCache.get(si);
      const c = drawScreen(si); let t = { c };
      if (glOK) {
        const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
        [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]
          .forEach(a => gl.texParameteri(gl.TEXTURE_2D, a[0], a[1]));
        t = { t: x, c };
      }
      texCache.set(si, t);
      while (texCache.size > C.turn.cache) dropTex(texCache.keys().next().value);
      return t;
    }
    function makeTransition(from, to) {
      const X = SCREENS[from], Y = SCREENS[to], nextDir = to > from;
      const spreadMode = LO.two && X.kind === 'spread' && Y.kind === 'spread';
      let leaf;
      if (!LO.two || X.kind === 'game') leaf = { x: 0, y: 0, w: W, h: H };
      else if (spreadMode || X.kind === 'spread') leaf = nextDir ? LO.right : LO.left;
      else leaf = LO.center;
      const flip = !nextDir;
      if (flip) leaf = { ...leaf, x: W - leaf.x - leaf.w };
      return { from, to, flip, spreadMode, leaf };
    }
    function renderT(T, p) {
      const A = tex(T.from), B = tex(T.to), lf = T.leaf, K = C.turn.curl;
      if (!glOK) {
        ctx2.clearRect(0, 0, cv.width, cv.height);
        ctx2.globalAlpha = 1; ctx2.drawImage(A.c, 0, 0, cv.width, cv.height);
        ctx2.globalAlpha = p; ctx2.drawImage(B.c, 0, 0, cv.width, cv.height);
        ctx2.globalAlpha = 1; return;
      }
      gl.viewport(0, 0, cv.width, cv.height);
      const env = Math.sin(Math.PI * p), a0 = K.deg * Math.PI / 180; let al, f, R;
      if (T.spreadMode) {
        al = a0 * (1 - p); R = lf.w * K.spreadRadius * Math.pow(env, .8);
        f = (lf.w * Math.cos(al) + lf.h / 2 * Math.sin(al)) * (1 - p);
      } else {
        al = a0; R = lf.w * (K.flatRadius + K.flatRadiusGrow * env);
        const f0 = lf.w * Math.cos(al) + lf.h / 2 * Math.sin(al);
        const f1 = -(lf.x + lf.h / 2 * Math.sin(al) + lf.w * .15 + K.exitGap);
        f = f0 + (f1 - f0) * p;
      }
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, A.t); gl.uniform1i(U.uA, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, B.t); gl.uniform1i(U.uB, 1);
      gl.uniform2f(U.uSize, W, H); gl.uniform2f(U.uN, Math.cos(al), Math.sin(al)); gl.uniform2f(U.uP, lf.x, lf.y + lf.h / 2);
      gl.uniform4f(U.uLeaf, lf.x, lf.y, lf.x + lf.w, lf.y + lf.h); gl.uniform1f(U.uF, f); gl.uniform1f(U.uR, R);
      gl.uniform1f(U.uMode, T.spreadMode ? 1 : 0); gl.uniform1f(U.uFlip, T.flip ? 1 : 0); gl.uniform1f(U.uProg, p);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    const renderStatic = () => renderT(makeTransition(cur, Math.min(cur + 1, SCREENS.length - 1)), 0);

    /* ===== 7. 컨트롤러 (정착 · 넘김 · 드래그 · 언어 · 리사이즈) ===== */
    function settle() {
      if (stale) clearTex();
      const s = SCREENS[cur], p0 = PAGE_BY_ID[s.ids[0]]; curId = p0.id;
      C.store.set('page', cur === SCREENS.length - 1 ? PAGES[0].id : curId);  // 끝까지 읽었으면 다음엔 표지부터
      prefetch();
      $('label').textContent = pageLabel(s);
      $('bar').firstElementChild.style.width = (SCREENS.length > 1 ? cur / (SCREENS.length - 1) * 100 : 0) + '%';
      app.classList.toggle('is-cover', p0.type === 'cover'); app.classList.remove('busy');
      prev.disabled = cur === 0; next.disabled = cur === SCREENS.length - 1;
      if (!msg.dataset.err) msg.style.display = 'none';
      sr.textContent = s.ids.map(i => pageText(PAGE_BY_ID[i])).join('\n');
      p0.type === 'game' ? enterGame() : leaveGame();
      renderStatic(); tint();
    }
    /* 브라우저 상태바/도구막대 영역(페이지가 못 그리는 곳)을 현재 그림의 위·아래 가장자리 색으로 맞춤 */
    const probe = document.createElement('canvas'); probe.width = probe.height = 1;
    function tint() {
      try {
        const c = tex(cur).c, h = Math.max(1, Math.round(c.height * C.layout.edgeSample)), x = probe.getContext('2d', { willReadFrequently: true });
        const avg = y => { x.drawImage(c, 0, y, c.width, h, 0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data; return `rgb(${d[0]},${d[1]},${d[2]})`; };
        const top = avg(0), bottom = avg(c.height - h);
        const r = document.documentElement.style;  // 위쪽 절반은 위 색, 그 아래(화면 밖으로 남는 영역 포함)는 모두 아래 색
        r.backgroundColor = bottom; r.backgroundImage = `linear-gradient(${top},${top})`; r.backgroundSize = '100% 50%'; r.backgroundRepeat = 'no-repeat'; document.body.style.background = 'none';
        r.setProperty('--edge-bottom', bottom);  // 하단 블러 페이드의 끝 색
        document.querySelector('meta[name=theme-color]').content = top;
      } catch (_) {}
    }
    function anim(T, from, to, done) {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches || from === to) { renderT(T, to); done(); return; }
      const dur = C.turn.ms * Math.abs(to - from), t0 = performance.now(); busy = true;
      (function step(now) {
        const u = Math.min(1, (now - t0) / dur);
        renderT(T, from + (to - from) * (1 - Math.cos(Math.PI * u)) / 2);
        if (u < 1) requestAnimationFrame(step); else { busy = false; done(); }
      })(t0);
    }
    function beginTurn(to) {  // 넘김/드래그 공통 준비
      TTS.stop();
      if (stale) clearTex();
      if (GM?.isLive()) leaveGame();
      if (to > cur && SCREENS[to].kind === 'game') GM?.reset(true);
      app.classList.add('busy'); tex(cur); tex(to);
      return makeTransition(cur, to);
    }
    function turn(dir) {
      if (drag) return;
      if (busy) { if (pending.length < C.turn.queueMax) pending.push(dir); return; }
      const to = cur + (dir === 'next' ? 1 : -1); if (to < 0 || to >= SCREENS.length) return;
      anim(beginTurn(to), 0, 1, () => { cur = to; settle(); if (pending.length) turn(pending.shift()); });
    }
    function setMode(m) {
      mode = m; document.documentElement.lang = m; C.store.set('lang', m);
      document.querySelectorAll('[data-m]').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === m));
      applyUiText(); TTS.stop(); GM?.refresh(); redraw();
    }
    function applyUiText() { document.querySelectorAll('[data-t]').forEach(el => { el.textContent = UI.settings[mode][el.dataset.t]; }); renderSound(); }
    function redraw() { clearTex(); if (!busy && !drag && SCREENS.length) settle(); }
    function relayout() {
      W = app.clientWidth; H = app.clientHeight;
      DPR = Math.min(C.layout.maxDpr, devicePixelRatio || 1);
      if (W * H * DPR * DPR > C.layout.maxPixels) DPR = Math.sqrt(C.layout.maxPixels / (W * H));
      cv.width = gcv.width = Math.round(W * DPR); cv.height = gcv.height = Math.round(H * DPR);
      const d = document.body.appendChild(document.createElement('div'));
      d.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)';
      const cs = getComputedStyle(d); SAFE = [parseFloat(cs.paddingTop) || 0, parseFloat(cs.paddingBottom) || 0]; d.remove();
      clearTex(); LO = computeLayout(); SCREENS = buildScreens(LO.two);
      cur = Math.max(0, SCREENS.findIndex(s => s.ids.includes(curId)));
      if (!busy && !drag) settle();
    }

    const isUI = t => t === gcv || t.closest('button,.clang,#ghud,#gbanner,#settingsDlg,#navDlg');
    document.addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (b) setMode(b.dataset.m); });
    prev.onclick = () => turn('prev'); next.onclick = () => turn('next');
    addEventListener('keydown', e => {
      if (e.target.closest?.('input')) return;  // 이름 입력 중엔 페이지 넘김 방지
      if (e.key === 'ArrowRight') turn('next'); if (e.key === 'ArrowLeft') turn('prev');
    });
    app.addEventListener('click', e => {
      if (moved) { moved = false; return; }
      if (busy || isUI(e.target) || GM?.isLive()) return;
      const rc = app.getBoundingClientRect(), px = e.clientX - rc.left, py = e.clientY - rc.top;
      const hit = SCREENS[cur].ids.find(id => { const k = CARDS[id]; return k && px >= k.x && px <= k.x + k.w && py >= k.y && py <= k.y + k.h; });
      if (hit) { readPage(hit); return; }
      app.classList.toggle('ui-off'); showUI = !app.classList.contains('ui-off'); clearTex(); renderStatic();
    });

    let x0 = 0, y0 = 0, t0d = 0;
    app.addEventListener('pointerdown', e => {
      if (busy || isUI(e.target)) return;
      down = true; x0 = e.clientX; y0 = e.clientY; t0d = performance.now(); moved = false;
    });
    app.addEventListener('pointermove', e => {
      if (!down || busy) return;
      const dx = e.clientX - x0, dy = e.clientY - y0;
      if (!drag) {
        if (Math.abs(dx) < C.turn.dragStartPx || Math.abs(dx) < Math.abs(dy)) return;
        const to = cur + (dx < 0 ? 1 : -1);
        if (to < 0 || to >= SCREENS.length) { down = false; return; }
        drag = { T: beginTurn(to), to, p: 0 }; moved = true;
        try { app.setPointerCapture(e.pointerId); } catch (_) {}
      }
      drag.p = Math.max(0, Math.min(1, Math.abs(dx) / (drag.T.leaf.w * .9)));
      drag.v = Math.abs(dx) / Math.max(1, performance.now() - t0d);
      renderT(drag.T, drag.p);
    });
    function endDrag() {
      if (!down) return; down = false; if (!drag) return;
      const d = drag, complete = d.p > C.turn.dragCompleteP || d.v > C.turn.dragCompleteV; drag = null;
      anim(d.T, d.p, complete ? 1 : 0, () => { if (complete) cur = d.to; settle(); });
    }
    app.addEventListener('pointerup', endDrag); app.addEventListener('pointercancel', endDrag);
    let resizeTimer;  // 주소창/도구막대가 접힐 때 연속으로 오는 크기 이벤트는 마지막 한 번만, 크기가 실제로 바뀐 경우에만 처리
    const onResize = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (app.clientWidth !== W || app.clientHeight !== H) relayout(); }, C.layout.resizeDebounceMs); };
    ['resize', 'orientationchange'].forEach(ev => addEventListener(ev, onResize));
    visualViewport?.addEventListener('resize', onResize);

    /* ===== 7a. 이름 입력 / 읽어주기 ===== */
    const dlg = $('settingsDlg'), ttsVoice = $('ttsVoice'), ttsRate = $('ttsRate'), navDlg = $('navDlg'), navGrid = $('navGrid');
    const TTS = window.BookTTS({ cfg: C.tts, store: C.store });
    const closeSettings = () => { dlg.hidden = true; };
    function openSettings() { if (TTS.ok) TTS.fillOptions(ttsVoice, ttsRate, mode, UI.settings[mode]); dlg.hidden = false; }
    function saveVoice() { TTS.save(mode, ttsVoice.value, ttsRate.value); }  // 바꾸면 바로 저장
    $('ttsSec').hidden = !TTS.ok;
    $('settingsOpen').onclick = $('settingsBtn').onclick = openSettings;
    $('settingsClose').onclick = closeSettings;
    dlg.addEventListener('keydown', e => { if (e.key === 'Escape') closeSettings(); });
    dlg.addEventListener('click', e => { if (e.target === dlg) closeSettings(); });
    if (TTS.ok) {
      ttsVoice.onchange = ttsRate.onchange = saveVoice;
      $('ttsTest').onclick = () => TTS.speak(UI.settings[mode].sample, mode, { voiceName: ttsVoice.value, rate: Number(ttsRate.value) });  // 터치 안에서 바로 재생 (iOS 필수)
    }

    /* 페이지 이동: 좌상단 페이지 표시를 누르면 썸네일 목록에서 바로 이동 */
    function goTo(si) { if (busy || drag || si === cur) return; pending.length = 0; anim(beginTurn(si), 0, 1, () => { cur = si; settle(); }); }
    function openNav() {  // 페이지 번호만 나열 (표지/속표지/게임은 이름)
      navGrid.innerHTML = '';
      SCREENS.forEach((sc, si) => {
        const p0 = PAGE_BY_ID[sc.ids[0]], b = document.createElement('button');
        b.textContent = p0.type === 'story' ? sc.ids.map(i => STORY_NO[i]).join('–') : UI.labels[mode][p0.label] || '';
        if (si === cur) b.setAttribute('aria-current', 'true');
        b.onclick = () => { navDlg.hidden = true; goTo(si); };
        navGrid.append(b);
      });
      navDlg.hidden = false;
    }
    $('label').onclick = openNav; $('navClose').onclick = () => { navDlg.hidden = true; };
    navDlg.addEventListener('click', e => { if (e.target === navDlg) navDlg.hidden = true; });
    navDlg.addEventListener('keydown', e => { if (e.key === 'Escape') navDlg.hidden = true; });

    /* 소리(옵션창): 게임 효과음 + 읽어주기 공통 스위치. 읽어주기는 자동이 아니라 글 카드를 터치했을 때만 */
    const soundBtn = $('sound');
    let soundOn = (C.store.get('sound') ?? (C.audio.defaultOn ? '1' : '0')) === '1', readingId = '';
    function renderSound() { soundBtn.textContent = ((soundOn ? C.icons.soundOn : C.icons.soundOff) + ' ') + UI.settings[mode][soundOn ? 'soundOn' : 'soundOff']; soundBtn.setAttribute('aria-pressed', soundOn); }
    function readPage(id) {  // 글 카드 터치 → 그 페이지 읽기, 읽는 중에 다시 터치하면 멈춤
      if (!soundOn || !TTS.ok) return;
      if (TTS.speaking() && readingId === id) { TTS.stop(); return; }
      readingId = id; C.ensurePlayback(); TTS.speak(pageText(PAGE_BY_ID[id]), mode);
    }
    soundBtn.onclick = () => { soundOn = !soundOn; C.store.set('sound', soundOn ? '1' : '0'); soundOn ? C.ensurePlayback() : TTS.stop(); renderSound(); redraw(); };
    document.addEventListener('visibilitychange', () => { if (document.hidden) TTS.stop(); });
    ['pointerup', 'touchend', 'click'].forEach(ev => addEventListener(ev, () => {  // 게임 화면(또는 바로 앞 페이지)에서 누른 터치로 효과음 엔진을 미리 깨움 → 게임 첫 터치부터 소리가 남
      if (soundOn && [cur, cur + 1].some(i => SCREENS[i]?.kind === 'game')) game().unlock();
    }, true));

    /* ===== 7b. 미니게임 연결 (모듈은 games/*.js, window.BOOK_GAMES 에 등록) ===== */
    function game() {
      return GM ||= window.BOOK_GAMES[C.game.module]({
        canvas: gcv, images: IMGS, gameConfig: GAME, ui: UI.game,
        getView: () => ({ W, H, DPR, layout: LO, lang: mode }), isSoundOn: () => soundOn,
        onNext: () => turn('next'), onDirtyScreen: dropTex,
        onFirstTouch: () => { introOff = true; dropTex(cur); renderStatic(); }
      });
    }
    /* 게임 중 좌우 스와이프로 브라우저 '뒤로가기'가 되는 것을 막음: 기록을 한 칸 쌓아 두고, 뒤로가기가 오면 다시 쌓아 제자리에 머묾 */
    let backTrap = false, skipPop = false;
    addEventListener('popstate', () => {
      if (skipPop) { skipPop = false; return; }
      if (GM?.isLive()) history.pushState(null, ''); else backTrap = false;  // 게임 밖에서 기록이 소진되면 다음 게임 진입 때 다시 쌓음
    });
    function enterGame() {
      if (!backTrap) { history.pushState(null, ''); backTrap = true; }
      app.classList.remove('ui-off'); app.classList.add('game-live');
      game().mount(cur);
      if (!showUI) dropTex(cur);
    }
    function leaveGame() {
      if (backTrap) { backTrap = false; skipPop = true; history.back(); }  // 쌓아 둔 기록 정리
      app.classList.remove('game-live'); app.classList.toggle('ui-off', !showUI); introOff = false;
      GM?.unmount(cur);
    }

    /* ===== 8. 부팅 (이미지·폰트 로드 후 시작) ===== */
    if (BOOK.title?.en) document.title = fill(BOOK.title.en, 'en');
    setMode(mode);
    if ('serviceWorker' in navigator && C.version !== 'dev') navigator.serviceWorker.register('sw.js?v=' + C.version).catch(() => {});

    /* 이미지: 시작에 필요한 것만 먼저 받고, 나머지는 보는 위치 앞쪽부터 이어서 받음 */
    const pageKeys = p => p.type === 'story' ? [SPREAD_BY_ID[p.spread].image] : p.type === 'game' ? ['gbg', 'brush', ...GAME.monsters.map(m => m.key)] : [p.image];
    const screenKeys = si => SCREENS[si] ? SCREENS[si].ids.flatMap(i => pageKeys(PAGE_BY_ID[i])) : [];
    const loading = {};
    const loadAsset = k => loading[k] ||= withRetry(() => new Promise((ok, fail) => {
      const im = new Image();
      im.onload = () => { IMGS[k] = im; onAsset(k); ok(); }; im.onerror = () => fail(new Error(k));
      im.src = ASSET[k] + '?v=' + C.version;
    })).catch(() => { delete loading[k]; });  // 끝내 실패하면 기록을 지워서 나중에(페이지 이동/온라인 복귀 시) 다시 시도
    function onAsset(k) {  // 늦게 도착한 이미지가 지금/이웃 화면에 쓰이면 다시 그림
      if (!SCREENS.length) return;
      if ([cur - 1, cur, cur + 1].some(i => screenKeys(i).includes(k))) stale = true;
      if (stale && screenKeys(cur).includes(k) && !busy && !drag) settle();
    }
    function prefetch() { for (let i = cur - 1; i <= cur + 2; i++) screenKeys(i).forEach(loadAsset); }
    const at = Math.max(0, PAGES.findIndex(p => p.id === curId));
    const critical = Promise.race([  // 시작용 이미지가 늦어도 일정 시간 뒤엔 책을 먼저 열고, 도착하는 대로 채움
      Promise.all(PAGES.slice(at, at + C.layout.preloadPages).flatMap(pageKeys).map(loadAsset)), sleep(C.retry.startWaitMs)]);
    addEventListener('online', () => Object.keys(ASSET).filter(k => !IMGS[k]).forEach(loadAsset));
    const loadRest = async () => { const q = Object.keys(ASSET); await Promise.all([0, 1].map(async () => { while (q.length) await loadAsset(q.shift()); })); };

    /* 폰트: fonts/ 폴더의 파일을 쓰므로 빠름. 준비된 뒤 처음 그리고, 늦으면 도착 후 다시 그림 */
    const fontText = PAGES.map(p => p.ko + p.en).join('') + JSON.stringify(UI) + '0123456789/–·';
    const loadFonts = () => Promise.all(['400', '700'].map(w => document.fonts.load(`${w} 24px "${TH.fontName}"`, fontText))).catch(() => {});
    const fontReady = document.fonts ? Promise.race([loadFonts(), new Promise(r => setTimeout(r, TH.fontTimeoutMs))]) : Promise.resolve();
    document.fonts?.addEventListener('loadingdone', () => SCREENS.length && redraw());
    Promise.all([critical, fontReady]).then(() => { relayout(); loadRest(); });
  }
})();
