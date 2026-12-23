/* 읽어주기 모듈 — 기기 내장 음성(Web Speech)을 최대한 자연스럽게
   ① 좋은 음성 자동 선택(프리미엄/Neural/Google 등 우선, 오프라인이면 기기 음성만)
   ② 문장 단위로 끊어 읽고 문장 사이에 쉼
   ③ 대사(“ ”)는 톤을 높이고, 느낌표·물음표·말줄임표는 억양/속도를 다르게
   모든 수치는 config.js 의 tts 에서 조정 */
(() => {
  window.BookTTS = function ({ cfg, store }) {
    const ok = 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
    const norm = l => l.replace('_', '-').toLowerCase();
    const best = new RegExp(cfg.voiceHints.best), good = new RegExp(cfg.voiceHints.good), bad = new RegExp(cfg.voiceHints.bad);
    const voicesFor = lang => ok ? speechSynthesis.getVoices().filter(v => norm(v.lang).startsWith(norm(cfg.lang[lang]).slice(0, 2))) : [];
    const rate = () => Number(store.get('rate')) || cfg.rates[cfg.defaultRate];

    function score(v, lang) {
      const n = v.name.toLowerCase(); let s = 0;
      if (best.test(n)) s += 60; else if (good.test(n)) s += 25;
      if (bad.test(n)) s -= 200;
      if (norm(v.lang) === norm(cfg.lang[lang])) s += 5;
      if (!v.localService) s += navigator.onLine ? 8 : -500;   // 네트워크 음성은 보통 더 자연스럽지만 오프라인에선 못 씀
      return s;
    }
    function pick(lang, name = store.get('voice.' + lang)) {   // name 이 ''(자동)이면 점수가 가장 높은 음성
      const vs = voicesFor(lang);
      return vs.find(v => v.name === name) || vs.sort((a, b) => score(b, lang) - score(a, lang))[0] || null;
    }

    /* 글 → 읽을 조각 (문장 단위 + 억양 정보) */
    function chunks(text) {
      const out = []; let inQ = false;
      text.split(/\n+/).forEach((para, pi, paras) => {
        const parts = para.match(/[^.!?…]+(?:[.!?…]+["”’]?)*\s*/g) || [para];
        parts.forEach((raw, i) => {
          const open = raw.includes('“'), close = raw.includes('”'), quote = inQ || open;
          inQ = open && !close ? true : close && !open ? false : inQ;
          const body = raw.replace(/[“”"‘’]/g, '').trim();
          if (!/[0-9A-Za-z가-힣]/.test(body)) return;
          const m = raw.match(/([.!?…]+)["”’]?\s*$/), e = !m ? '' : /…|\.{2,}/.test(m[1]) ? '…' : m[1].slice(-1);
          out.push({ say: body.replace(/\.{2,}|…/g, ','), quote, e, para: i === parts.length - 1 && pi < paras.length - 1 });
        });
      });
      return out;
    }

    let token = 0;
    function speak(text, lang, over = {}) {
      if (!ok) return;
      window.CONFIG?.ensurePlayback?.();   // 무음 스위치가 켜져 있어도 소리 나게
      const my = ++token, list = chunks(text), voice = pick(lang, over.voiceName), base = over.rate || rate();
      if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
      let i = 0;
      (function next() {
        if (my !== token || i >= list.length) return;
        const c = list[i++], u = new SpeechSynthesisUtterance(c.say);
        u.lang = cfg.lang[lang]; if (voice) u.voice = voice;
        u.rate = base * (cfg.endRate[c.e] || 1);
        u.pitch = Math.min(2, Math.max(.5, cfg.pitch + (c.quote ? cfg.quotePitch : 0) + (cfg.endPitch[c.e] || 0)));
        u.onend = () => setTimeout(next, (cfg.gap[c.e] ?? cfg.gap['']) + (c.para ? cfg.gap.para : 0));
        u.onerror = () => {};
        speechSynthesis.speak(u);
      })();
    }
    const stop = () => { token++; if (ok) speechSynthesis.cancel(); };
    function prime() {  // iOS: 첫 터치 안에서 무음 발화를 한 번 해 두면 이후 페이지 넘김 때도 자동으로 읽힘
      if (!ok) return;
      window.CONFIG?.ensurePlayback?.();
      const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u);
    }

    /* 설정창 목록 채우기 / 저장 */
    function fillOptions(voiceSel, rateSel, lang, labels) {
      voiceSel.innerHTML = ''; voiceSel.add(new Option(labels.auto, ''));
      voicesFor(lang).forEach(v => voiceSel.add(new Option(v.name + (v.localService ? '' : ' ☁'), v.name)));
      voiceSel.value = store.get('voice.' + lang) || ''; if (voiceSel.selectedIndex < 0) voiceSel.value = '';
      rateSel.innerHTML = ''; Object.entries(cfg.rates).forEach(([k, v]) => rateSel.add(new Option(labels[k], v)));
      rateSel.value = String(rate()); if (rateSel.selectedIndex < 0) rateSel.value = String(cfg.rates[cfg.defaultRate]);
    }
    function save(lang, voiceName, r) { store.set('voice.' + lang, voiceName); store.set('rate', r); }

    return { ok, speak, stop, prime, fillOptions, save };
  };
})();
