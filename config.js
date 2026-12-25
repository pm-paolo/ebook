/* =========================================================================
   config.js — 모든 조정값은 여기서만 관리해요 (색·폰트·레이아웃·애니메이션·게임 밸런스)
   글/이미지/몬스터 좌표는 data/book.json, 이 파일은 "동작 설정"만 담당합니다.
   ========================================================================= */
window.CONFIG = {
  version: 'dev',                // 배포 시 build.sh 가 자동으로 바꿔요 (캐시 무효화용)
  dataUrl: 'data/book.json',
  defaultLang: 'ko',

  /* 읽던 페이지·언어·소리·음성 설정을 브라우저에 저장 */
  store: {
    prefix: 'toothTown.',
    get(k) { try { return localStorage.getItem(this.prefix + k); } catch (_) { return null; } },
    set(k, v) { try { localStorage.setItem(this.prefix + k, v); } catch (_) {} }
  },

  /* 화면에 직접 보이는 시스템 문구 (책 본문/게임 문구는 book.json의 ui) */
  text: {
    loadError: 'data/book.json을 불러오지 못했어요. 로컬 서버 또는 뷰어로 열어 주세요.',
    viewerError: '뷰어를 불러오지 못했어요.\nSafari에서 링크로 다시 열어 주세요.'
  },

  /* 색상/폰트 — CSS 변수로 자동 적용됨 (index.html에서 var(--paper) 등으로 사용) */
  theme: {
    paper: '#F3EBDC',
    ink: '#3E3A34',
    sage: '#A8BCA0',
    mute: '#5f5a4f',
    glass: '251,245,234',        // 버튼/라벨 배경 RGB (투명도는 CSS에서 지정)
    shadow: '60,50,30',          // 그림자 RGB
    fontTimeoutMs: 3000,         // 폰트가 이 시간 안에 안 오면 일단 시작 (도착하면 자동으로 다시 그림)
    fontName: 'Gowun Batang',    // index.html 의 @font-face 이름과 맞춰 주세요 (fonts/ 폴더에 직접 포함)
    fontStack: '"Gowun Batang","Noto Serif KR","Nanum Myeongjo","AppleMyungjo","Batang",serif'
  },

  /* 레이아웃 / 렌더링 */
  layout: {
    twoPageMinWidth: 640,        // 이 폭 이상 + 가로형이면 2쪽 펼침
    twoPageMinRatio: 1,          // 가로/세로 비율 기준
    edgeSample: 0.03,            // 브라우저 바 색 맞춤용: 그림 위·아래 몇 %를 평균낼지
    coverAspect: 0.75,           // 표지 이미지 로드 전 기본 비율 (가로/세로)
    maxDpr: 2,
    maxPixels: 3.5e6,            // 캔버스 최대 픽셀 수 (넘으면 DPR 자동 하향)
    resizeDebounceMs: 150,       // 주소창/도구막대 변화로 크기 이벤트가 연속될 때 마지막 한 번만 다시 그림
    preloadPages: 3              // 시작 때 먼저 받는 페이지 수 (나머지 이미지는 뒤에서 이어 받음)
  },

  /* 페이지 그림/글자 카드 */
  page: {
    backdrop: { size: 24, veil: 'rgba(243,235,220,.22)' },  // 1쪽 모드에서 그림 위아래 여백을 채우는 흐린 배경
    art: { focusY: 0.4, focusXLeft: 0.8, focusXRight: 0.2 },
    spine: { width: 26, rgb: '40,28,12', alphaLeft: 0.13, alphaRight: 0.15 },
    cover: { minFont: 26, maxFont: 46, widthDiv: 12, enScale: 0.8, lineHeight: 1.35, top: 44, sidePad: 40 },
    story: {
      minFont: 18, maxFont: 26, widthDiv: 21, lineHeight: 1.65,
      marginMin: 12, marginRatio: 0.03, innerPad: 36, boxPadY: 32, textTop: 16, baseline: 0.72,
      bottomGapTwo: 8, bottomGapOne: 76, radius: 20,
      bg: 'rgba(246,238,224,.82)', shadow: 'rgba(60,50,30,.18)', shadowBlur: 18, shadowY: 4
    },
    glow: { color: 'rgba(251,245,234,.9)', blur: 3 }
  },

  /* 페이지 넘김 */
  turn: {
    ms: 600,                     // 한 장 넘김 시간
    queueMax: 12,                // 연타 시 대기열 최대 개수
    cache: 6,                    // 화면 텍스처 캐시 개수
    dragStartPx: 10,
    dragCompleteP: 0.3,          // 이 비율 이상 끌면 넘어감
    dragCompleteV: 0.5,          // 또는 이 속도 이상
    curl: { deg: 14, spreadRadius: 0.2, flatRadius: 0.085, flatRadiusGrow: 0.05, exitGap: 10 }
  },

  /* 불러오기 실패 시 자동 재시도 (간격은 baseMs × 2^횟수) */
  retry: { max: 3, baseMs: 800, startWaitMs: 8000 },   // startWaitMs: 시작용 이미지 대기 한도 (넘으면 일단 책부터 열기)

  /* 소리: iPhone 무음(벨소리) 스위치가 켜져 있어도 효과음·읽어주기가 나오게 함 (끄려면 false) */
  audio: {
    defaultOn: true,             // 처음 열 때 소리(읽어주기 + 게임 효과음)를 켤지 — 헤더의 🔊/🔇 버튼 하나로 둘 다 켜고 끔
    ignoreSilentSwitch: true
  },

  /* 화면에 쓰는 아이콘 (이모지) — 한 곳에서 바꿈 */
  icons: { read: '📖', soundOn: '🔊', soundOff: '🔇' },   // read: 글 카드에 표시되는 '터치하면 읽어줘요' 표시

  /* 읽어주기 (기기 내장 음성) */
  tts: {
    lang: { ko: 'ko-KR', en: 'en-US' },
    rates: { slow: 0.72, normal: 0.85, fast: 1.0 }, defaultRate: 'normal',
    pitch: 1.05, quotePitch: 0.12,                       // 대사(“ ”)는 톤을 살짝 높여서 읽기
    endRate: { '!': 1.05, '…': 0.92 },                   // 문장 끝 기호별 속도 배율
    endPitch: { '!': 0.06, '?': 0.1, '…': -0.06 },       // 문장 끝 기호별 톤 보정
    gap: { '.': 300, '!': 350, '?': 380, '…': 500, '': 200, para: 300 },   // 문장 사이 쉼(ms), para=줄바꿈 추가 쉼
    voiceHints: {                                        // 자동 음성 선택 점수표 (이름에 포함된 단어, 소문자)
      best: 'premium|enhanced|neural|natural|sunhi|yuna',
      good: 'google|siri|injoon|heami|samantha|ava|allison|jenny|aria|zoe',
      bad: 'compact|novelty|eloquence|whisper|zarvox|trinoids|fred|albert|bells|boing|bubbles|cellos|deranged|hysterical|organ|superstar|wobble'
    }
  },

  /* 양치 미니게임 */
  game: {
    module: 'brushing',
    focusX: 'monsters',          // 세로 화면 배경 가로 기준: 'monsters'(몬스터 중심) | 0.5(가운데) 등 0~1 값
    textMaxW: 680,               // 게임 화면 글자 카드 최대 폭 (첫 터치 후 사라짐)
    sound: {
      volume: 0.22,
      brush: { gain: 3.0, freq: 3400, sweep: 900, q: 0.8, highpass: 1100, grainHz: 24, decay: 7, fullSpeedPx: 26 }   // 칫솔질 소리: 음색(freq/sweep), 거친 정도(grainHz), 잦아드는 속도(decay)
    },   // 효과음(브라우저에서 합성, 파일 없음)
    frameMs: 30,                 // 최소 프레임 간격
    maxDt: 0.05,
    maxParticles: 900,
    monster: { minScale: 0.62, popScale: 0.3, popSpeed: 2.4, popRise: 34, shakeDecay: 3.5, wobbleStep: 1.7 },
    scrub: { radiusRatio: 0.03, hpPerPx: 1.15, tapStrength: 26, maxStep: 70, bubbleDist: 12 },
    brush: { heightRatio: 0.36, tilt: -0.12, wiggle: 0.09 },
    hint: { show: true, size: 46, amp: 0.28, speed: 4.5, ring: 26 },   // 첫 터치 전 '문질러 보세요' 손가락 안내
    touchOffset: { x: 0.02, y: 0.09 },   // 손가락에 칫솔이 가리지 않도록 (보드 높이 비율)
    finish: {                    // 완료 연출 (숫자를 키우면 더 화려해져요)
      shineSec: 4.5,             // 마무리 반짝임 지속 시간
      sweepSec: 1.4,             // 화면을 가로지르는 빛 훑기
      flashSec: 0.35,            // 번쩍
      raysSec: 2.6,              // 회전하는 빛줄기
      fireworks: 8,              // 연속 불꽃놀이 횟수
      fireworkGapSec: 0.3,       // 불꽃 사이 간격
      sparks: 48,                // 불꽃 1개의 불똥 수
      sparkSpeed: 320,           // 불똥 퍼지는 속도(px/초)
      confetti: 110,             // 색종이 수 (1.3초 뒤 절반이 한 번 더)
      confettiWave2Sec: 1.3
    }
  }
};

/* 테마를 CSS 변수로 반영 */
(function (t) {
  const s = document.documentElement.style;
  s.setProperty('--paper', t.paper); s.setProperty('--ink', t.ink); s.setProperty('--sage', t.sage);
  s.setProperty('--mute', t.mute); s.setProperty('--glass', t.glass); s.setProperty('--shadow', t.shadow);
  s.setProperty('--font', t.fontStack);
})(window.CONFIG.theme);


/* 소리를 내기 직전에 호출: 오디오 세션을 '재생(playback)'으로 바꿔 무음 스위치를 무시
   (Safari 16.4+ 는 audioSession API, 그 이전 iOS는 무음 오디오를 반복 재생하는 방식) */
(function (C) {
  const SILENT = 'data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSADAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==';
  let el;
  C.ensurePlayback = function () {
    if (!C.audio.ignoreSilentSwitch) return;
    try { if (navigator.audioSession) { navigator.audioSession.type = 'playback'; return; } } catch (_) {}
    if (!el) { el = new Audio(SILENT); el.loop = true; el.setAttribute('playsinline', ''); }
    if (el.paused) el.play().catch(() => {});
  };
})(window.CONFIG);
