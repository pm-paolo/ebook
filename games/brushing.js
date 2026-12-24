/* 양치 미니게임 모듈 — 밸런스 수치는 config.js 의 game, 몬스터 좌표는 data/book.json 의 game */
(() => {
  const CFG = window.CONFIG, K = CFG.game, $ = id => document.getElementById(id);
  const TAU = Math.PI * 2, rnd = (a, b) => a + Math.random() * (b - a);

  (window.BOOK_GAMES ||= {}).brushing = function ({ canvas: gcv, images: IMGS, gameConfig: GAME, ui: UI, getView, isSoundOn, onNext, onDirtyScreen: dropTex, onFirstTouch }) {
    const gctx = gcv.getContext('2d');
    const gcount = $('gcount'), gbanner = $('gbanner'), gmsg = $('gmsg'), gnext = $('gnext'), greset = $('greset');
    const G = { touched: false, live: false, mons: [], parts: [], shineT: 0, sweepT: 0, flashT: 0, raysT: 0, finishT: 0, timeline: [], scrubT: 0, bx: 0, by: 0, has: false, press: false, raf: 0, last: 0, done: false };

    /* ---------- 효과음 (Web Audio 합성 — 별도 파일 없음, 켜고 끄기는 헤더의 🔊/🔇 버튼) ---------- */
    const SND = K.sound;
    let ac = null, brush = null, level = 0, lastFoam = 0;
    function audio() {  // iOS는 터치 안에서 처음 만들고 resume 해야 소리가 남
      if (!isSoundOn()) return null;
      CFG.ensurePlayback?.();   // 무음 스위치가 켜져 있어도 효과음이 나게 — 엔진을 만들기 *전에* 먼저 설정해야 처음부터 소리가 남
      const A = window.AudioContext || window.webkitAudioContext;
      if (!ac && A) ac = new A();
      if (ac && ac.state !== 'running') ac.resume().catch(() => {});   // Safari는 suspended 말고 interrupted 상태도 있음
      return ac;
    }
    function unlock() {  // 터치 안에서 무음 한 프레임을 재생해 소리 엔진을 확실히 깨움 (iOS)
      const a = audio(); if (!a) return;
      const s = a.createBufferSource(); s.buffer = a.createBuffer(1, 1, 22050); s.connect(a.destination); s.start(0);
    }
    function tone(freq, dur, { type = 'sine', vol = 1, slide = 1, delay = 0 } = {}) {
      const a = audio(); if (!a) return;
      const t = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
      g.gain.setValueAtTime(SND.volume * vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur);
      o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + .02);
    }
    /* 칫솔질 소리: 끊기지 않는 솔 긁는 잡음을 계속 틀어 두고, 문지르는 세기(level)로 크기를, 움직이는 방향으로 음색을 바꿈 → 쓱-싹 */
    function brushNode(a) {
      if (brush) return brush;
      const B = SND.brush, buf = a.createBuffer(1, a.sampleRate * 1.5, a.sampleRate);
      buf.getChannelData(0).forEach((_, i, d) => d[i] = Math.random() * 2 - 1);
      const src = a.createBufferSource(), bp = a.createBiquadFilter(), hp = a.createBiquadFilter(), grain = a.createGain(), out = a.createGain();
      src.buffer = buf; src.loop = true;
      bp.type = 'bandpass'; bp.frequency.value = B.freq; bp.Q.value = B.q;
      hp.type = 'highpass'; hp.frequency.value = B.highpass;
      grain.gain.value = .65; out.gain.value = 0;
      const lfo = a.createOscillator(), depth = a.createGain();  // 솔이 하나하나 긁히는 듯한 거친 질감
      lfo.type = 'sawtooth'; lfo.frequency.value = B.grainHz; depth.gain.value = .35; lfo.connect(depth).connect(grain.gain);
      src.connect(bp).connect(hp).connect(grain).connect(out).connect(a.destination);
      src.start(); lfo.start();
      return brush = { bp, out };
    }
    function moveSfx(dx, d) {  // 누르고 움직이는 동안: 빠를수록 크게, 방향에 따라 음색 변화
      const a = audio(); if (!a) return;
      const B = SND.brush; brushNode(a);
      level = Math.min(1, Math.max(level, d / B.fullSpeedPx));
      brush.bp.frequency.setTargetAtTime(B.freq + Math.sign(dx) * B.sweep, a.currentTime, .03);
    }
    function tap() { const a = audio(); if (a) { brushNode(a); level = Math.max(level, .75); } }  // 솔이 닿는 순간의 사각 소리
    function updateBrushSound(dt) {
      if (!brush || !ac) return;
      level = Math.max(0, level - dt * SND.brush.decay);
      brush.out.gain.setTargetAtTime(isSoundOn() ? SND.volume * SND.brush.gain * level : 0, ac.currentTime, .04);
    }
    function foam() {  // 거품이 뽀글거리는 소리 (가끔)
      const now = performance.now(); if (now - lastFoam < 140 || Math.random() > .5) return; lastFoam = now;
      tone(rnd(900, 1900), .07, { vol: .22, slide: 1.6 });
    }
    const popSound = () => tone(520, .2, { type: 'triangle', slide: 2.2 });
    const boom = () => { tone(170, .24, { slide: .35 }); tone(rnd(1400, 2400), .28, { type: 'triangle', vol: .35, slide: 1.3, delay: .05 }); };
    const doneSound = () => {
      [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, .5, { type: 'triangle', vol: .8, delay: i * .1 }));
      [523, 659, 784, 1047].forEach(f => tone(f, 1.1, { vol: .45, delay: .7 }));
      for (let i = 0; i < 10; i++) tone(rnd(1500, 3000), .3, { type: 'triangle', vol: .3, slide: 1.2, delay: .4 + i * .17 });
    };

    const board = () => getView().layout.game;
    const mpos = m => { const g = board(); return { x: g.x + m.cx * g.w, y: g.y + m.cy * g.h, w: m.w * g.w, h: m.h * g.h }; };

    /* ---------- 상태 · HUD ---------- */
    function updateHud() {
      const t = UI[getView().lang], show = G.done && G.live;
      gcount.textContent = t.left.replace('{n}', G.mons.filter(m => !m.gone).length);
      gbanner.classList.toggle('show', show);
      if (show) { gmsg.textContent = t.done; gnext.textContent = t.next; greset.textContent = t.reset; }
    }
    function resetGame(silent) {
      G.mons = GAME.monsters.map((m, i) => ({ ...m, hp: 1, wob: i * K.monster.wobbleStep, shake: 0, pop: 0, gone: false }));
      Object.assign(G, { parts: [], shineT: 0, sweepT: 0, flashT: 0, raysT: 0, finishT: 0, timeline: [], done: false, has: false });
      if (!silent) updateHud();
    }
    resetGame(true);

    /* ---------- 그리기 ---------- */
    function drawMonster(c, m, t, animate) {
      const im = IMGS[m.key]; if (!im) return;
      const p = mpos(m), M = K.monster, alive = m.hp > 0;
      let rot = 0, ox = 0, oy = 0;
      if (animate) {
        rot = Math.sin(t * 2.1 + m.wob) * .035 + Math.sin(t * 38) * .14 * m.shake;
        ox = Math.sin(t * 41) * 4 * m.shake;
        oy = alive ? Math.sin(t * 1.7 + m.wob) * 2.5 : -m.pop * M.popRise;
      }
      const s = alive ? M.minScale + (1 - M.minScale) * m.hp : 1 + M.popScale * Math.min(1, m.pop);
      c.save(); c.globalAlpha = alive ? 1 : Math.max(0, 1 - m.pop);
      c.translate(p.x + ox, p.y + oy); c.rotate(rot); c.scale(s, s);
      c.drawImage(im, -p.w / 2, -p.h / 2, p.w, p.h); c.restore();
    }
    function drawStaticBoard(c) {  // 책 속 정지 화면 (배경 + 몬스터). 글자는 뷰어가 덧그림
      const g = board();
      if (IMGS.gbg) c.drawImage(IMGS.gbg, g.x, g.y, g.w, g.h);
      if (!G.live) G.mons.forEach(m => { if (!m.gone) drawMonster(c, m, 0, false); });
    }
    function drawStar(c, r) {
      c.beginPath();
      for (let i = 0; i < 8; i++) {
        const rad = i % 2 ? r * .2 : r, a = i * Math.PI / 4;
        c[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rad, Math.sin(a) * rad);
      }
      c.closePath();
    }
    function drawSweep(c, g) {
      if (G.sweepT <= 0) return;
      const prog = 1 - Math.min(1, G.sweepT / K.finish.sweepSec), bw = g.w * .34, cx = g.x - bw + (g.w + bw * 2) * prog;
      c.save(); c.beginPath(); c.rect(g.x, g.y, g.w, g.h); c.clip();
      const gr = c.createLinearGradient(cx - bw / 2, g.y, cx + bw / 2, g.y + g.h);
      gr.addColorStop(0, 'rgba(255,255,255,0)');
      gr.addColorStop(.5, `rgba(255,252,232,${.36 * (1 - prog * .5)})`);
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = gr; c.fillRect(g.x, g.y, g.w, g.h); c.restore();
    }
    function drawRays(c, W, H, t) {  // 회전하는 빛줄기
      if (G.raysT <= 0) return;
      const a = Math.min(1, G.raysT / K.finish.raysSec), R = Math.hypot(W, H), n = 14;
      c.save(); c.translate(W / 2, H * .36); c.rotate(t * .35);
      const gr = c.createRadialGradient(0, 0, 0, 0, 0, R * .85);
      gr.addColorStop(0, `rgba(255,226,120,${.5 * a})`); gr.addColorStop(1, 'rgba(255,226,120,0)');
      c.fillStyle = gr;
      for (let i = 0; i < n; i++) { c.rotate(TAU / n); c.beginPath(); c.moveTo(0, 0); c.lineTo(R * .85, -R * .04); c.lineTo(R * .85, R * .04); c.closePath(); c.fill(); }
      c.restore();
    }
    function drawFlash(c, W, H) {  // 완료 순간 번쩍
      if (G.flashT <= 0) return;
      c.fillStyle = `rgba(255,255,255,${.6 * G.flashT / K.finish.flashSec})`; c.fillRect(0, 0, W, H);
    }
    function drawHint(c, t, W, H) {  // 첫 터치 전: 화면 가운데에 가까운 몬스터 위에서 손가락이 좌우로 문지르는 안내
      const h = K.hint, m = G.mons.filter(m => !m.gone).map(mpos).sort((a, b) => Math.hypot(a.x - W / 2, a.y - H / 2) - Math.hypot(b.x - W / 2, b.y - H / 2))[0];
      if (!m) return;
      const ph = t * h.speed, x = m.x + Math.sin(ph) * m.w * h.amp, y = m.y + Math.cos(ph * .5) * m.h * .05;
      c.save(); c.beginPath(); c.arc(x, y, h.ring * (1 + .15 * Math.sin(ph * 2)), 0, TAU);
      c.fillStyle = 'rgba(255,255,255,.35)'; c.fill(); c.lineWidth = 4; c.strokeStyle = 'rgba(255,255,255,.95)'; c.stroke();
      c.font = h.size + 'px serif'; c.textAlign = 'center'; c.textBaseline = 'top'; c.fillText('👆', x, y - h.size * .12); c.restore();
    }
    function drawParts(c, t) {
      for (const p of G.parts) {
        const prog = p.life / p.max, pulse = .65 + .35 * Math.sin(t * 14 + p.phase);
        c.save(); c.globalAlpha = Math.max(0, p.k === 'c' ? Math.min(1, (1 - prog) * 4) : p.k === 'f' ? Math.pow(1 - prog, 1.3) : (1 - prog) * pulse);
        if (p.k === 'b') {          // 비눗방울
          c.beginPath(); c.arc(p.x, p.y, p.r, 0, TAU); c.fillStyle = 'rgba(255,255,255,.5)'; c.fill();
          c.lineWidth = 1.6; c.strokeStyle = 'rgba(120,175,230,.85)'; c.stroke();
          c.beginPath(); c.arc(p.x - p.r * .3, p.y - p.r * .3, p.r * .22, 0, TAU); c.fillStyle = 'rgba(255,255,255,.9)'; c.fill();
        } else if (p.k === 'g') {   // 빛 번짐
          const rad = p.r * (.7 + prog * 2.5), gr = c.createRadialGradient(p.x, p.y, rad * .05, p.x, p.y, rad);
          gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(.45, 'rgba(255,240,170,.48)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
          c.fillStyle = gr; c.beginPath(); c.arc(p.x, p.y, rad, 0, TAU); c.fill();
        } else if (p.k === 't') {   // 반짝 점
          c.fillStyle = '#fff'; c.shadowColor = '#ffe27a'; c.shadowBlur = 12;
          c.beginPath(); c.arc(p.x, p.y, p.r * (1 - prog * .35), 0, TAU); c.fill();
        } else if (p.k === 'f') {   // 불꽃놀이 불똥 (꼬리 포함)
          c.strokeStyle = p.hue; c.lineCap = 'round'; c.lineWidth = p.r * 1.4;
          c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - p.vx * .07, p.y - p.vy * .07); c.stroke();
          c.fillStyle = p.hue; c.beginPath(); c.arc(p.x, p.y, p.r * 1.1, 0, TAU); c.fill();
          c.fillStyle = '#fff'; c.beginPath(); c.arc(p.x, p.y, p.r * .55, 0, TAU); c.fill();
        } else if (p.k === 'c') {   // 색종이 (팔랑팔랑)
          c.translate(p.x, p.y); c.rotate(p.rot); c.scale(1, Math.cos(t * 7 + p.phase));
          c.fillStyle = p.hue; c.fillRect(-p.r, -p.r * .55, p.r * 2, p.r * 1.1);
        } else if (p.k === 'x') {   // 십자 반짝임
          const L = p.r * Math.sin(Math.PI * Math.min(1, prog));
          c.translate(p.x, p.y); c.lineCap = 'round';
          c.beginPath(); c.moveTo(-L, 0); c.lineTo(L, 0); c.moveTo(0, -L); c.lineTo(0, L);
          c.moveTo(-L * .5, -L * .5); c.lineTo(L * .5, L * .5); c.moveTo(-L * .5, L * .5); c.lineTo(L * .5, -L * .5);
          c.strokeStyle = p.hue; c.lineWidth = 5; c.stroke(); c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
        } else {                    // 별
          c.translate(p.x, p.y); c.rotate(p.rot); c.shadowColor = p.hue; c.shadowBlur = 15;
          drawStar(c, p.r * (.78 + pulse * .35)); c.fillStyle = p.hue; c.fill();
          c.lineWidth = 1.2; c.strokeStyle = 'rgba(255,255,255,.95)'; c.stroke();
        }
        c.restore();
      }
    }

    /* ---------- 파티클 ---------- */
    const bubble = (x, y, big) => G.parts.push({
      k: 'b', x, y, vx: rnd(-25, 25), vy: rnd(-70, -25), life: 0, max: rnd(.55, 1.05), r: big ? rnd(9, 23) : rnd(4, 11)
    });
    const sparkle = (x, y, r, vx, vy, k = 's') => G.parts.push({
      k, x, y, vx, vy, life: 0, max: k === 'g' ? .85 : rnd(1, 1.75), r, rot: rnd(0, Math.PI), phase: rnd(0, TAU),
      hue: Math.random() < .4 ? '#fff7c2' : Math.random() < .55 ? '#ffe066' : '#d8f6ff'
    });
    const PALETTE = ['#fff7c2', '#ffd84d', '#ff9ec7', '#9be7ff', '#b8ffcf', '#d9b8ff'];
    const BRIGHT = ['#ffb000', '#ff4f9a', '#2ec4ff', '#6be84f', '#b36bff', '#ff6b35'];  // 밝은 배경에서도 보이는 진한 색
    const pick = (pal = PALETTE) => pal[Math.random() * pal.length | 0];
    const glint = (x, y, r) => G.parts.push({ k: 'x', x, y, vx: 0, vy: 0, life: 0, max: rnd(.5, .9), r, rot: 0, phase: rnd(0, TAU), hue: pick(BRIGHT) });
    function firework(x, y, s = 1) {  // 빛 번짐 + 사방으로 퍼지는 불똥 + 별
      const F = K.finish, { W, H } = getView(), h1 = pick(BRIGHT), h2 = pick(BRIGHT), v = F.sparkSpeed * s * Math.max(.6, Math.min(1.3, Math.min(W, H) / 500));  // 작은 화면에선 작게
      G.parts.push({ k: 'g', x, y, vx: 0, vy: 0, life: 0, max: .7, r: 34 * s, phase: 0, rot: 0, hue: h1 });
      for (let i = 0; i < F.sparks; i++) {
        const a = TAU * i / F.sparks + rnd(-.05, .05), sp = rnd(.55, 1) * v;
        G.parts.push({ k: 'f', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: rnd(.9, 1.5), r: rnd(2.6, 4.4), phase: rnd(0, TAU), rot: 0, hue: i % 3 ? h1 : h2 });
      }
      for (let i = 0; i < 8; i++) { const a = TAU * i / 8; sparkle(x, y, rnd(12, 22) * s, Math.cos(a) * v * .35, Math.sin(a) * v * .35); }
      boom();
    }
    function confetti(n, W, H) {
      for (let i = 0; i < n; i++) {
        const vy = rnd(160, 300);
        G.parts.push({ k: 'c', x: rnd(0, W), y: rnd(-H * .15, -10), vx: 0, vy, life: 0, max: (H + 60) / vy, r: rnd(4, 8), rot: rnd(0, TAU), spin: rnd(-6, 6), phase: rnd(0, TAU), hue: pick(BRIGHT) });
      }
    }
    function startFinish() {  // 완료 연출: 번쩍 → 가운데 큰 불꽃 → 연속 불꽃놀이 + 색종이 2차례 + 빛줄기/스윕/반짝임
      const { W, H } = getView(), F = K.finish;
      Object.assign(G, { done: true, shineT: F.shineSec, sweepT: F.sweepSec, flashT: F.flashSec, raysT: F.raysSec, finishT: 0 });
      G.timeline = [{ at: F.confettiWave2Sec, run: () => confetti(F.confetti >> 1, W, H) }];
      for (let i = 0; i < F.fireworks; i++) G.timeline.push({ at: .15 + i * F.fireworkGapSec + rnd(0, .12), run: () => firework(rnd(.14, .86) * W, rnd(.12, .62) * H, rnd(.85, 1.15)) });
      G.timeline.sort((a, b) => a.at - b.at);
      firework(W / 2, H * .36, 1.4); confetti(F.confetti, W, H);
      doneSound(); navigator.vibrate?.([40, 30, 40, 30, 90]); updateHud();
    }

    /* ---------- 게임 로직 ---------- */
    function scrub(dist) {
      const S = K.scrub, rr = board().h * S.radiusRatio; let hit = false;
      for (const m of G.mons) {
        if (m.gone || m.hp <= 0) continue;
        const p = mpos(m), dx = (G.bx - p.x) / (p.w / 2 + rr), dy = (G.by - p.y) / (p.h / 2 + rr);
        if (dx * dx + dy * dy > 1) continue;
        hit = true; m.shake = 1; m.hp -= dist / (Math.max(p.w, p.h) * S.hpPerPx);
        if (Math.random() < Math.min(1, dist / S.bubbleDist)) bubble(G.bx + rnd(-10, 10), G.by + rnd(-10, 10));
        if (m.hp <= 0) {
          m.hp = 0; m.pop = 0; popSound();
          for (let i = 0; i < 9; i++) bubble(p.x, p.y, true);
          sparkle(p.x, p.y, rnd(16, 24), 0, -30);
        }
      }
      if (hit) { G.scrubT = .3; foam(); }
    }
    function frame(now) {
      if (!G.live) { G.raf = 0; return; }
      G.raf = requestAnimationFrame(frame);
      if (now - G.last < K.frameMs) return;
      const dt = Math.min(K.maxDt, (now - G.last) / 1000 || .016), t = now / 1000, M = K.monster;
      G.last = now; G.scrubT = Math.max(0, G.scrubT - dt); updateBrushSound(dt); G.sweepT = Math.max(0, G.sweepT - dt);

      const before = G.mons.filter(m => !m.gone).length;
      for (const m of G.mons) {
        m.shake = Math.max(0, m.shake - dt * M.shakeDecay);
        if (!m.gone && m.hp <= 0 && (m.pop += dt * M.popSpeed) >= 1) m.gone = true;
      }
      if (G.mons.filter(m => !m.gone).length !== before) updateHud();

      if (G.done) {
        const { W, H } = getView();
        G.finishT += dt; G.flashT = Math.max(0, G.flashT - dt); G.raysT = Math.max(0, G.raysT - dt);
        while (G.timeline.length && G.timeline[0].at <= G.finishT) G.timeline.shift().run();
        if (G.shineT > 0) {
          G.shineT = Math.max(0, G.shineT - dt);
          if (Math.random() < dt * 34) {
            const x = rnd(.08, .92) * W, y = rnd(.1, .85) * H, r = Math.random();
            r < .45 ? sparkle(x, y, rnd(9, 23), rnd(-12, 12), rnd(-44, -18)) : r < .7 ? sparkle(x, y, rnd(3, 8), rnd(-12, 12), rnd(-30, -10), 't') : glint(x, y, rnd(14, 30));
          }
        }
      }
      for (const p of G.parts) {
        p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.k === 'b') p.vy -= 10 * dt;
        else if (p.k === 'f') { p.vy += 170 * dt; p.vx *= 1 - 1.1 * dt; }                          // 중력 + 공기저항
        else if (p.k === 'c') { p.vx = Math.sin(p.life * 3 + p.phase) * 55; p.rot += p.spin * dt; }  // 좌우로 흔들리며 낙하
        else p.rot += dt * 2;
      }
      G.parts = G.parts.filter(p => p.life < p.max).slice(-K.maxParticles);

      if (!G.done && G.mons.every(m => m.gone)) {
        startFinish();
      }

      const { W, H, DPR } = getView(), c = gctx;
      c.setTransform(DPR, 0, 0, DPR, 0, 0); c.clearRect(0, 0, W, H);
      G.mons.forEach(m => { if (!m.gone) drawMonster(c, m, t, true); });
      if (K.hint?.show && !G.touched && !G.done) drawHint(c, t, W, H);
      drawRays(c, W, H, t); drawSweep(c, { x: 0, y: 0, w: W, h: H }); drawParts(c, t); drawFlash(c, W, H);
      if (!G.done && G.has) drawBrush(c, G.bx, G.by, Math.sin(t * 30) * K.brush.wiggle * Math.min(1, G.scrubT * 4) + K.brush.tilt, 1);
    }
    function drawBrush(c, x, y, rot, alpha) {
      if (!IMGS.brush) return;
      const b = GAME.brush, bh = board().h * K.brush.heightRatio, bw = bh * b.aspect;
      c.save(); c.globalAlpha = alpha; c.translate(x, y); c.rotate(rot);
      c.drawImage(IMGS.brush, -b.ax * bw, -b.ay * bh, bw, bh); c.restore();
    }

    /* ---------- 입력 ---------- */
    function point(e) {
      const r = gcv.getBoundingClientRect(), h = board().h, touch = e.pointerType === 'touch';
      return { x: e.clientX - r.left - (touch ? h * K.touchOffset.x : 0), y: e.clientY - r.top - (touch ? h * K.touchOffset.y : 0) };
    }
    gcv.addEventListener('pointerdown', e => {
      if (!G.live) return;
      e.preventDefault(); e.stopPropagation();
      unlock();
      if (G.done) return;
      if (!G.touched) { G.touched = true; onFirstTouch(); }
      try { gcv.setPointerCapture(e.pointerId); } catch (_) {}
      const p = point(e); G.press = G.has = true; G.bx = p.x; G.by = p.y;
      scrub(K.scrub.tapStrength); tap();
    });
    gcv.addEventListener('pointermove', e => {
      if (!G.live || G.done) return;
      e.stopPropagation();
      const p = point(e), d = Math.hypot(p.x - G.bx, p.y - G.by), mouse = e.pointerType === 'mouse';
      if (G.has && (G.press || mouse)) {
        if (d <= .5) return;
        const dx = p.x - G.bx;
        G.bx = p.x; G.by = p.y; scrub(Math.min(d, K.scrub.maxStep)); if (G.press) moveSfx(dx, d);
        if (G.press && d > 5 && Math.random() < .4) bubble(G.bx, G.by);
      } else if (!G.has || mouse) { G.bx = p.x; G.by = p.y; G.has = true; }
    });
    const release = () => { G.press = false; level = 0; unlock(); };
    gcv.addEventListener('touchend', unlock, { passive: true });
    gcv.addEventListener('pointerup', release); gcv.addEventListener('pointercancel', release);
    greset.addEventListener('click', () => { resetGame(); G.last = performance.now(); });
    gnext.addEventListener('click', onNext);

    /* ---------- 뷰어에 노출하는 인터페이스 ---------- */
    return {
      mount(si) {
        if (!G.live) {
          G.live = true; dropTex(si); G.last = performance.now();
          if (!G.raf) G.raf = requestAnimationFrame(frame);
        }
        updateHud();
      },
      unmount(si) {
        if (!G.live) return;
        G.live = false; G.touched = false; level = 0; updateBrushSound(0); updateHud();
        gctx.clearRect(0, 0, gcv.width, gcv.height); dropTex(si);
      },
      refresh: updateHud, unlock,
      drawStaticBoard,
      isLive: () => G.live,
      reset: resetGame
    };
  };
})();
