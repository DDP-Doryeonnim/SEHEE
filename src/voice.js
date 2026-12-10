/**
 * 음성 입출력 (Web Speech API STT / TTS) · 립싱크 연동 · 핸즈프리 · 오디오 언락 · 선택 BGM
 */

import { APP_CONSTANTS, GEMINI_TTS_CONFIG } from './config.js';

/**
 * 파란 물결 타원 오브 60fps 유체 웨이브 렌더러 (ChatGPT / Gemini Live 스타일)
 * - 4가지 상태 실시간 연출: 'standby' | 'listening' | 'thinking' | 'speaking'
 * - 맑은 화이트-스카이블루-코발트블루 다층 블롭 + 겹치는 사인파 유체 물결
 */
export class VoiceOrbRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.state = 'standby'; // standby | listening | thinking | speaking
    this.level = 0;         // 실시간 오디오/파동 에너지 (0..1)
    this._smoothLevel = 0;
    this._rafId = null;
    this._startMs = performance.now();

    // 선택적 마이크 볼륨 분석기 (Web Audio AnalyserNode)
    this._audioCtx = null;
    this._analyser = null;
    this._micStream = null;
    this._freqData = null;

    if (this.canvas && this.ctx) {
      this._resize();
      this._startLoop();
    }
  }

  _resize() {
    if (!this.canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth || 96;
    const h = this.canvas.clientHeight || 58;
    this.w = w;
    this.h = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  setState(nextState) {
    const valid = new Set(['standby', 'listening', 'thinking', 'speaking']);
    const normalized = valid.has(nextState) ? nextState : 'standby';
    if (this.state === normalized) return;
    this.state = normalized;

    if (normalized === 'listening') {
      this._tryStartMicAnalyser();
    } else {
      this._stopMicAnalyser();
    }
  }

  async _tryStartMicAnalyser() {
    if (this._micStream) return;
    if (!navigator?.mediaDevices?.getUserMedia) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      if (this.state !== 'listening') {
        stream.getTracks().forEach(t => t.stop());
        return;
      }
      const ctx = new AudioCtx();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.78;
      src.connect(analyser);

      this._micStream = stream;
      this._audioCtx = ctx;
      this._analyser = analyser;
      this._freqData = new Uint8Array(analyser.frequencyBinCount);
    } catch {
      // 마이크 점유 충돌 또는 권한 미허용 시 자연스러운 합성 파동으로 무에러 폴백
      this._stopMicAnalyser();
    }
  }

  _stopMicAnalyser() {
    if (this._micStream) {
      this._micStream.getTracks().forEach(t => t.stop());
      this._micStream = null;
    }
    if (this._audioCtx) {
      this._audioCtx.close().catch(() => {});
      this._audioCtx = null;
    }
    this._analyser = null;
    this._freqData = null;
  }

  _sampleEnergy(t) {
    if (this.state === 'listening') {
      if (this._analyser && this._freqData) {
        this._analyser.getByteFrequencyData(this._freqData);
        let sum = 0;
        for (let i = 0; i < this._freqData.length; i++) sum += this._freqData[i];
        const avg = sum / (this._freqData.length * 255);
        return Math.min(1, 0.35 + avg * 2.2);
      }
      return 0.48 + Math.sin(t * 7.2) * 0.22 + Math.sin(t * 11.5) * 0.14;
    }
    if (this.state === 'speaking') {
      const pulse = Math.sin(t * 14.5) * 0.45 + Math.sin(t * 21.0 + 1.1) * 0.3 + Math.sin(t * 6.8) * 0.25;
      return Math.max(0.22, Math.min(1, 0.52 + pulse * 0.42));
    }
    if (this.state === 'thinking') {
      return 0.42 + Math.sin(t * 4.2) * 0.18;
    }
    // standby: 잔잔하고 우아한 파동
    return 0.14 + Math.sin(t * 1.4) * 0.05;
  }

  _startLoop() {
    const draw = now => {
      this._rafId = requestAnimationFrame(draw);
      const t = (now - this._startMs) * 0.001;
      const targetEnergy = this._sampleEnergy(t);
      this._smoothLevel += (targetEnergy - this._smoothLevel) * 0.14;
      this._renderFrame(t, this._smoothLevel);
    };
    this._rafId = requestAnimationFrame(draw);
  }

  _renderFrame(t, energy) {
    const ctx = this.ctx;
    const w = this.w || 96;
    const h = this.h || 58;
    ctx.clearRect(0, 0, w, h);

    // 상태별 속도 & 팔레트
    const isThink = this.state === 'thinking';
    const isListen = this.state === 'listening';
    const isSpeak = this.state === 'speaking';
    const speed = isSpeak ? 2.6 : (isListen ? 2.1 : (isThink ? 1.85 : 0.72));

    // 1) 베이스 깊은 코발트/스카이 그라데이션
    const baseGrad = ctx.createLinearGradient(0, 0, w, h);
    if (isThink) {
      baseGrad.addColorStop(0, '#312e81');
      baseGrad.addColorStop(0.5, '#2563eb');
      baseGrad.addColorStop(1, '#38bdf8');
    } else if (isListen) {
      baseGrad.addColorStop(0, '#0284c7');
      baseGrad.addColorStop(0.5, '#2563eb');
      baseGrad.addColorStop(1, '#06b6d4');
    } else {
      baseGrad.addColorStop(0, '#1d4ed8');
      baseGrad.addColorStop(0.52, '#3b82f6');
      baseGrad.addColorStop(1, '#60a5fa');
    }
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, w, h);

    // 2) 다층 유체 구름 블롭 (Radiant Fluid Blobs)
    const blobs = [
      {
        x: w * (0.30 + Math.sin(t * speed * 0.9) * 0.24),
        y: h * (0.42 + Math.cos(t * speed * 0.75) * 0.22),
        r: w * (0.44 + energy * 0.18),
        c0: isThink ? 'rgba(165, 180, 252, 0.92)' : 'rgba(238, 246, 255, 0.92)',
        c1: 'rgba(124, 196, 255, 0.0)'
      },
      {
        x: w * (0.72 + Math.cos(t * speed * 1.1) * 0.22),
        y: h * (0.58 + Math.sin(t * speed * 0.95) * 0.24),
        r: w * (0.48 + energy * 0.16),
        c0: isListen ? 'rgba(103, 232, 249, 0.88)' : 'rgba(124, 196, 255, 0.85)',
        c1: 'rgba(59, 130, 246, 0.0)'
      },
      {
        x: w * (0.50 + Math.sin(t * speed * 1.35 + 2.0) * 0.26),
        y: h * (0.28 + Math.cos(t * speed * 1.2 + 1.0) * 0.20),
        r: w * (0.38 + energy * 0.14),
        c0: isThink ? 'rgba(129, 140, 248, 0.85)' : 'rgba(255, 255, 255, 0.72)',
        c1: 'rgba(29, 78, 216, 0.0)'
      }
    ];

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (const b of blobs) {
      const g = ctx.createRadialGradient(b.x, b.y, b.r * 0.08, b.x, b.y, b.r);
      g.addColorStop(0, b.c0);
      g.addColorStop(1, b.c1);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 3) 3겹 사인파 유체 물결 (Fluid Wave Layers)
    const layers = [
      { amp: 4.5 + energy * 10.5, freq: 0.068, phase: t * speed * 2.2, yOff: h * 0.56, color: 'rgba(238, 246, 255, 0.42)' },
      { amp: 3.8 + energy * 8.5,  freq: 0.095, phase: -t * speed * 1.7 + 1.4, yOff: h * 0.62, color: 'rgba(124, 196, 255, 0.45)' },
      { amp: 3.0 + energy * 7.2,  freq: 0.055, phase: t * speed * 2.9 + 2.8, yOff: h * 0.68, color: 'rgba(29, 78, 216, 0.36)' }
    ];

    for (const l of layers) {
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 3) {
        const y = l.yOff + Math.sin(x * l.freq + l.phase) * l.amp + Math.cos(x * l.freq * 0.5 - l.phase * 0.7) * (l.amp * 0.35);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = l.color;
      ctx.fill();
    }

    // 4) 상단 부드러운 유리 광택 하이라이트 (구체·타원 입체감)
    const gloss = ctx.createRadialGradient(w * 0.36, h * 0.16, 2, w * 0.42, h * 0.24, w * 0.46);
    gloss.addColorStop(0, 'rgba(255, 255, 255, 0.56)');
    gloss.addColorStop(0.55, 'rgba(255, 255, 255, 0.10)');
    gloss.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = gloss;
    ctx.fillRect(0, 0, w, h);
  }
}

const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

function base64ToUint8Array(b64) {
  const bin = atob(b64);
  const len = bin.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function pcm16ToWavBlob(pcmBytes, sampleRate = 24000, numChannels = 1, bitsPerSample = 16) {
  const byteRate = sampleRate * numChannels * (bitsPerSample >> 3);
  const blockAlign = numChannels * (bitsPerSample >> 3);
  const dataSize = pcmBytes.byteLength;
  const wavBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(wavBuffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // Linear PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  new Uint8Array(wavBuffer, 44).set(pcmBytes);

  return new Blob([wavBuffer], { type: 'audio/wav' });
}

export class VoiceManager {
  constructor({ onTalkingChange, onListenStateChange, onTranscript, onSttError, onUnsupported, onVoicesLoaded, getApiKey } = {}) {
    this.onTalkingChange = onTalkingChange || (() => {});
    this.onListenStateChange = onListenStateChange || (() => {});
    this.onTranscript = onTranscript || (() => {});
    this.onSttError = onSttError || (() => {});
    this.onUnsupported = onUnsupported || (() => {});
    this.onVoicesLoaded = onVoicesLoaded || (() => {});
    this.getApiKey = getApiKey || (() => '');

    this.ttsEnabled = true;
    this.handsFree = false;
    this.isListening = false;
    this.isSpeaking = false;
    this.audioUnlocked = false;
    this._needsSessionReunlock = true;
    this._sessionAudioCtx = null;
    this._silentChannelTimer = null;
    this._userInitiatedVoice = false;
    this._micUnavailable = false;
    this.voices = [];
    this._safetyTimer = null;
    this._handsFreeTimer = null;
    this._speakSeq = 0;

    // 1순위 Gemini 2.5 Flash TTS 공용 HTMLAudioElement (iOS Safari 자동재생·무음 모드 우회 재사용)
    this.ttsAudio = null;
    this._ttsBlobUrl = null;
    this._geminiTtsAbort = null;
    this._geminiTtsCooldownUntil = 0;
    if (typeof Audio !== 'undefined') {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.playsInline = true;
      audio.setAttribute('playsinline', '');
      audio.setAttribute('webkit-playsinline', '');
      this.ttsAudio = audio;
    }

    // BGM (선택적 ./assets/audio/bgm.mp3)
    this.bgmAudio = null;
    this.bgmVolume = 0;
    this.bgmFailed = false;

    this._initTTS();
    this._initSTT();
  }

  _initTTS() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices() || [];
      if (list.length > 0) {
        this.voices = list;
        this.onVoicesLoaded(this.getAvailableVoices());
      }
    };
    loadVoices();
    if ('onvoiceschanged' in window.speechSynthesis) {
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
  }

  _initSTT() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      this.recognition = null;
      return;
    }

    const rec = new SpeechRec();
    rec.lang = 'ko-KR';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      this.isListening = true;
      this.onListenStateChange(true, '');
    };

    rec.onresult = event => {
      let interim = '';
      let finalText = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res[0]?.transcript || '';
        if (res.isFinal) {
          finalText += transcript;
        } else {
          interim += transcript;
        }
      }
      if (interim) {
        this.onListenStateChange(true, interim.trim());
      }
      if (finalText.trim()) {
        this.onTranscript(finalText.trim());
      }
    };

    rec.onerror = event => {
      this.isListening = false;
      this.onListenStateChange(false, '');
      const code = event?.error || 'unknown';
      // 침묵(no-speech) 및 중단(aborted)은 정상 대기 복귀로 처리 (에러·알림·자막·입력창 출력 금지)
      if (code === 'no-speech' || code === 'aborted') {
        return;
      }
      // 마이크 권한 거부·장치 없음 등도 UI/자막/입력창을 강제로 띄우지 않고 경고 로그만 기록
      if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture') {
        this._micUnavailable = true;
        clearTimeout(this._handsFreeTimer);
      }
      console.warn(`[SEHEE Voice] STT standby fallback (${code})`);
      this.onSttError(code);
    };

    rec.onend = () => {
      this.isListening = false;
      this.onListenStateChange(false, '');
    };

    this.recognition = rec;
  }

  isSttSupported() {
    return Boolean(this.recognition);
  }

  _isIOSDevice() {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent || '';
    const isClassicIOS = /iPad|iPhone|iPod/.test(ua);
    const isIPadOS = navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1;
    return isClassicIOS || isIPadOS;
  }

  markNeedsReunlock() {
    this._needsSessionReunlock = true;
  }

  _activateMediaAudioSession() {
    try {
      if (typeof navigator !== 'undefined' && navigator.audioSession) {
        navigator.audioSession.type = 'playback';
      }
    } catch {
      // iOS 17 미만 등 미지원 환경 무시
    }

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        if (!this._sessionAudioCtx || this._sessionAudioCtx.state === 'closed') {
          this._sessionAudioCtx = new AudioCtx();
        }
        const ctx = this._sessionAudioCtx;
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        const buf = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        src.start(0);
      }
    } catch {
      // 무시
    }
  }

  _pulseSilentWavChannel() {
    if (!this.ttsAudio) return;
    clearTimeout(this._silentChannelTimer);
    try {
      const seqSnap = this._speakSeq;
      this.ttsAudio.onplaying = null;
      this.ttsAudio.onended = null;
      this.ttsAudio.onerror = null;
      this.ttsAudio.muted = false;
      this.ttsAudio.volume = 1.0;
      this.ttsAudio.src = SILENT_WAV_DATA_URI;
      const p = this.ttsAudio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          this._silentChannelTimer = setTimeout(() => {
            if (this.ttsAudio && this._speakSeq === seqSnap && !this._ttsBlobUrl) {
              try {
                this.ttsAudio.pause();
                this.ttsAudio.currentTime = 0;
              } catch {}
            }
          }, 90);
        }).catch(() => {});
      }
    } catch {
      // 무시
    }
  }

  /**
   * 첫 사용자 터치 또는 백그라운드 복귀 후 인터랙션 시 모바일 Safari/Chrome 미디어 오디오 세션(무음 스위치 우회) & speechSynthesis 언락
   */
  unlockAudio(force = false) {
    if (this.audioUnlocked && !this._needsSessionReunlock && !force) return;
    this.audioUnlocked = true;
    this._needsSessionReunlock = false;

    this._activateMediaAudioSession();

    // 공용 HTMLAudioElement로 무음 WAV(언뮤트 상태) 재생 -> iOS 미디어(playback) 오디오 채널 고정
    if (this.ttsAudio && !this.isSpeaking) {
      this._pulseSilentWavChannel();
    }

    // 일부 iOS 기기에서 빈 발화로 speechSynthesis 초기화
    try {
      if ('speechSynthesis' in window && !window.speechSynthesis.speaking) {
        const u = new SpeechSynthesisUtterance('');
        u.volume = 0;
        window.speechSynthesis.speak(u);
      }
    } catch {
      // 무시
    }

    // BGM 볼륨이 켜져 있으면 재생 시도
    if (this.bgmVolume > 0) {
      this.setBgmVolume(this.bgmVolume);
    }
  }

  _isKoreanVoice(voice) {
    const lang = String(voice?.lang || '').trim().toLowerCase();
    return lang.startsWith('ko');
  }

  _getKoreanVoiceRank(voice) {
    const name = String(voice?.name || '').toLowerCase();
    if (/sunhi|natural|neural|online/.test(name)) return 0;
    if (/yuna|sora|enhanced|premium/.test(name)) return 1;
    if (name.includes('google') && (name.includes('한국') || name.includes('korean'))) return 2;
    return 3;
  }

  /**
   * 한국어(ko-KR/ko_KR) 음성 100% 필터링 · 중복 제거 · 고품질 우선순위 정렬
   */
  getAvailableVoices() {
    if ('speechSynthesis' in window && this.voices.length === 0) {
      this.voices = window.speechSynthesis.getVoices() || [];
    }
    const seen = new Set();
    return this.voices
      .filter(v => {
        if (!this._isKoreanVoice(v)) return false;
        const key = String(v.name || v.voiceURI || '').trim().toLowerCase();
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => {
        const ra = this._getKoreanVoiceRank(a);
        const rb = this._getKoreanVoiceRank(b);
        if (ra !== rb) return ra - rb;
        return (a.name || '').localeCompare(b.name || '');
      });
  }

  /**
   * 캐릭터별 최적 한국어 음성 선택 (저장된 외국어 음성/URI는 자동 무시 후 최우선 한국어 음성 대체)
   */
  resolveVoice(voiceProfile, preferredNames = []) {
    const koVoices = this.getAvailableVoices();
    if (koVoices.length === 0) return null;

    // 1. 사용자가 옵션에서 직접 지정한 한국어 목소리 (AI/시스템/외국어 URI는 자동 무시)
    const savedKey = voiceProfile?.voiceName || voiceProfile?.voiceURI || '';
    if (savedKey && !savedKey.startsWith('gemini-tts:') && savedKey !== 'system:auto' && savedKey !== '__neural__') {
      const exact = koVoices.find(v => v.name === savedKey || v.voiceURI === savedKey);
      if (exact) return exact;
    }

    // 2. 최고 품질 등급(SunHi/Natural > Yuna/Sora/Enhanced > Google 한국의 > 기타 ko) 우선 유지, 동급 내 preferredNames 매칭
    const topRank = this._getKoreanVoiceRank(koVoices[0]);
    const topTierVoices = koVoices.filter(v => this._getKoreanVoiceRank(v) === topRank);
    for (const kw of preferredNames) {
      const hit = topTierVoices.find(v => v.name.toLowerCase().includes(kw.toLowerCase()));
      if (hit) return hit;
    }
    return topTierVoices[0] || koVoices[0];
  }

  _sanitizeTtsText(rawText) {
    let txt = String(rawText || '');
    // 제어 태그·행동 지문·마크다운·이모지 제거
    txt = txt
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\([^)]{1,45}\)/g, ' ')
      .replace(/[*#_`~>|]/g, ' ')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE00-\uFE0F\u200D]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return txt;
  }

  _setTalking(talking) {
    const next = Boolean(talking);
    if (this.isSpeaking === next) return;
    this.isSpeaking = next;
    this.onTalkingChange(next);
  }

  _revokeTtsBlobUrl() {
    if (this._ttsBlobUrl) {
      try { URL.revokeObjectURL(this._ttsBlobUrl); } catch {}
      this._ttsBlobUrl = null;
    }
  }

  /**
   * 1순위: Gemini 2.5 Flash TTS REST API 호출 및 Raw PCM(24kHz 16-bit LE Mono) -> WAV Blob 변환
   * - API 키 없음 / 429(60초 쿨다운) / 오류 / 8초 타임아웃 시 콘솔 도배·팝업 없이 { blob: null, reason } 반환
   */
  async _synthesizeGeminiTtsBlob(cleanText, voiceName = 'Kore', apiKey = '', seq) {
    const key = String(apiKey || '').trim();
    if (!key) return { blob: null, reason: 'no_key' };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return { blob: null, reason: 'offline' };
    if (Date.now() < this._geminiTtsCooldownUntil) return { blob: null, reason: 'cooldown_429' };

    const controller = new AbortController();
    this._geminiTtsAbort = controller;
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      try { controller.abort(); } catch {}
    }, GEMINI_TTS_CONFIG.TIMEOUT_MS);

    try {
      const url = `${GEMINI_TTS_CONFIG.ENDPOINT}?key=${encodeURIComponent(key)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: cleanText }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: voiceName || 'Kore' }
              }
            }
          }
        })
      });

      if (seq !== this._speakSeq) return { blob: null, reason: 'aborted' };

      if (res.status === 429) {
        this._geminiTtsCooldownUntil = Date.now() + GEMINI_TTS_CONFIG.COOLDOWN_MS;
        return { blob: null, reason: 'quota_429' };
      }
      if (!res.ok) {
        return { blob: null, reason: `http_${res.status}` };
      }

      const data = await res.json();
      if (seq !== this._speakSeq) return { blob: null, reason: 'aborted' };

      const parts = data?.candidates?.[0]?.content?.parts || [];
      const audioPart = parts.find(p => p?.inlineData?.data);
      const inlineData = audioPart?.inlineData;
      if (!inlineData?.data) return { blob: null, reason: 'empty_audio' };

      const rawBytes = base64ToUint8Array(inlineData.data);
      if (!rawBytes || rawBytes.byteLength === 0) return { blob: null, reason: 'empty_audio' };

      const mime = String(inlineData.mimeType || 'audio/L16;codec=pcm;rate=24000').toLowerCase();
      if (mime.includes('wav') || mime.includes('mpeg') || mime.includes('mp3') || mime.includes('ogg')) {
        return { blob: new Blob([rawBytes], { type: mime }), reason: null };
      }

      const rateMatch = mime.match(/rate=(\d+)/);
      const sampleRate = rateMatch ? Math.max(8000, Math.min(96000, Number(rateMatch[1]) || 24000)) : 24000;
      return { blob: pcm16ToWavBlob(rawBytes, sampleRate, 1, 16), reason: null };
    } catch {
      return { blob: null, reason: timedOut ? 'timeout' : 'network_error' };
    } finally {
      clearTimeout(timeoutId);
      if (this._geminiTtsAbort === controller) {
        this._geminiTtsAbort = null;
      }
    }
  }

  async _playAudioBlob(blob, volume, seq, estTextLen) {
    if (!this.ttsAudio || !blob || seq !== this._speakSeq) return false;
    const audio = this.ttsAudio;
    this._revokeTtsBlobUrl();
    const blobUrl = URL.createObjectURL(blob);
    this._ttsBlobUrl = blobUrl;

    return new Promise(resolve => {
      let started = false;
      let cleaned = false;

      const cleanupHandlers = () => {
        audio.onplaying = null;
        audio.onended = null;
        audio.onerror = null;
      };

      const doneSuccess = () => {
        if (cleaned) return;
        cleaned = true;
        cleanupHandlers();
        clearTimeout(this._safetyTimer);
        this._revokeTtsBlobUrl();
        if (seq === this._speakSeq) {
          this._setTalking(false);
          this._scheduleHandsFreeRestart();
        }
      };

      const failPlay = () => {
        if (cleaned) return;
        cleaned = true;
        cleanupHandlers();
        clearTimeout(this._safetyTimer);
        this._revokeTtsBlobUrl();
        if (seq === this._speakSeq) {
          this._setTalking(false);
        }
        resolve(false);
      };

      audio.onplaying = () => {
        if (seq !== this._speakSeq) {
          audio.pause();
          return;
        }
        started = true;
        this._setTalking(true);
        resolve(true);
      };

      audio.onended = doneSuccess;
      audio.onerror = () => {
        if (started) doneSuccess();
        else failPlay();
      };

      this._activateMediaAudioSession();
      audio.muted = false;
      audio.volume = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 1.0));
      audio.src = blobUrl;

      const estMs = Math.max(2600, Math.min(25000, estTextLen * 230 + 2200));
      this._safetyTimer = setTimeout(() => {
        if (seq === this._speakSeq && this.isSpeaking && audio.paused) {
          doneSuccess();
        }
      }, estMs);

      const p = audio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          if (!started && seq === this._speakSeq && !cleaned) {
            started = true;
            this._setTalking(true);
            resolve(true);
          }
        }).catch(() => failPlay());
      }
    });
  }

  _playWebSpeech(cleanText, voiceProfile = {}, preferredNames = [], seq) {
    if (seq !== this._speakSeq) return;
    if (!('speechSynthesis' in window)) {
      this._scheduleHandsFreeRestart();
      return;
    }

    try {
      // iOS 무음·진동 스위치 우회: speechSynthesis 발화 직전 미디어 오디오 세션 활성화
      this._activateMediaAudioSession();
      this._pulseSilentWavChannel();

      const u = new SpeechSynthesisUtterance(cleanText);
      const isIOS = this._isIOSDevice();
      const selectedKey = String(voiceProfile?.voiceName || voiceProfile?.voiceURI || '').trim();
      const useIOSSystemDefault =
        isIOS && (
          !selectedKey ||
          selectedKey === 'system:auto' ||
          selectedKey === '__neural__' ||
          selectedKey.startsWith('gemini-tts:') ||
          /yuna|유나/i.test(selectedKey)
        );

      if (useIOSSystemDefault) {
        // iOS 기본 / 유나 선택 상태: voice 미할당 + ko-KR만 지정하여 iOS 시스템 '유나(프리미엄)' 연동
        u.voice = null;
        u.lang = 'ko-KR';
        const rawPitch = voiceProfile?.pitch;
        const rawRate = voiceProfile?.rate;
        const isDefaultPitch =
          !Number.isFinite(rawPitch) ||
          Math.abs(rawPitch - 1.06) < 0.001 ||
          Math.abs(rawPitch - 1.18) < 0.001;
        const isDefaultRate =
          !Number.isFinite(rawRate) ||
          Math.abs(rawRate - 0.96) < 0.001 ||
          Math.abs(rawRate - 0.98) < 0.001;
        u.pitch = isDefaultPitch ? 1.0 : rawPitch;
        u.rate = isDefaultRate ? 1.0 : rawRate;
        u.volume = Number.isFinite(voiceProfile.volume) ? voiceProfile.volume : 1.0;
      } else {
        const voice = this.resolveVoice(voiceProfile, preferredNames);
        if (voice) u.voice = voice;
        u.lang = (voice?.lang && this._isKoreanVoice(voice)) ? voice.lang : 'ko-KR';
        u.pitch = Number.isFinite(voiceProfile.pitch) ? voiceProfile.pitch : 1.06;
        u.rate = Number.isFinite(voiceProfile.rate) ? voiceProfile.rate : 0.96;
        u.volume = Number.isFinite(voiceProfile.volume) ? voiceProfile.volume : 1.0;
      }

      const finish = () => {
        clearTimeout(this._safetyTimer);
        if (seq !== this._speakSeq) return;
        this._setTalking(false);
        this._scheduleHandsFreeRestart();
      };

      u.onstart = () => {
        if (seq !== this._speakSeq) return;
        this._setTalking(true);
      };
      u.onend = finish;
      u.onerror = finish;

      // 일부 브라우저에서 onstart가 지연되거나 누락되는 경우 즉시 립싱크 보정
      this._setTalking(true);

      // 안전 타임아웃 (onend 누락 시 립싱크가 영구히 열려있는 버그 방지)
      const estMs = Math.max(2400, Math.min(22000, cleanText.length * 230 / Math.max(0.5, u.rate) + 1800));
      this._safetyTimer = setTimeout(() => {
        if (seq === this._speakSeq && this.isSpeaking && !window.speechSynthesis.speaking) {
          finish();
        }
      }, estMs);

      window.speechSynthesis.speak(u);
    } catch {
      if (seq === this._speakSeq) {
        this._setTalking(false);
      }
    }
  }

  /**
   * 2단계 하이브리드 한국어 TTS 발화 + 실시간 립싱크 구동
   * - 1순위: Gemini 2.5 Flash TTS (Kore / Aoede, API 키 미입력·429(60초 쿨다운)·오류 시 무음 즉시 폴백)
   * - 2순위: 한국어 내장 Web Speech API (iOS 유나(프리미엄) / PC·Android 한국어 음성)
   */
  async speak(text, voiceProfile = {}, preferredNames = []) {
    const seq = ++this._speakSeq;
    this._stopActiveAudioOnly();
    clearTimeout(this._handsFreeTimer);

    const cleanText = this._sanitizeTtsText(text);
    if (!cleanText) return { ok: false, engine: 'none', voiceLabel: '', fallbackReason: 'empty' };

    if (!this.ttsEnabled) {
      this._scheduleHandsFreeRestart();
      return { ok: false, engine: 'disabled', voiceLabel: '', fallbackReason: 'disabled' };
    }

    const selectedVoiceKey = String(voiceProfile?.voiceName || '').trim();
    const isSystemExplicit =
      selectedVoiceKey === 'system:auto' ||
      (selectedVoiceKey && !selectedVoiceKey.startsWith('gemini-tts:') && selectedVoiceKey !== '__neural__');

    let fallbackReason = null;

    if (!isSystemExplicit && this.ttsAudio) {
      const apiKey = String(voiceProfile?.apiKey ?? this.getApiKey() ?? '').trim();
      const geminiVoice = selectedVoiceKey === 'gemini-tts:Aoede' ? 'Aoede' : 'Kore';
      const synth = await this._synthesizeGeminiTtsBlob(cleanText, geminiVoice, apiKey, seq);
      if (seq !== this._speakSeq) return { ok: false, engine: 'aborted', voiceLabel: '', fallbackReason: 'aborted' };

      if (synth?.blob) {
        const played = await this._playAudioBlob(
          synth.blob,
          Number.isFinite(voiceProfile.volume) ? voiceProfile.volume : 1.0,
          seq,
          cleanText.length
        );
        if (seq !== this._speakSeq) return { ok: false, engine: 'aborted', voiceLabel: '', fallbackReason: 'aborted' };
        if (played) {
          return { ok: true, engine: 'gemini-tts', voiceLabel: `Gemini 2.5 TTS (${geminiVoice})`, fallbackReason: null };
        }
        fallbackReason = 'audio_play_blocked';
      } else {
        fallbackReason = synth?.reason || 'unknown';
      }
    }

    if (seq !== this._speakSeq) return { ok: false, engine: 'aborted', voiceLabel: '', fallbackReason: 'aborted' };
    this._playWebSpeech(cleanText, voiceProfile, preferredNames, seq);
    const resolved = this.resolveVoice(voiceProfile, preferredNames);
    const label = this._isIOSDevice() && (!isSystemExplicit || selectedVoiceKey === 'system:auto')
      ? 'iOS 시스템 한국어(유나)'
      : (resolved?.name || '기기 내장 한국어');
    return { ok: true, engine: 'webspeech', voiceLabel: label, fallbackReason };
  }

  _stopActiveAudioOnly() {
    clearTimeout(this._safetyTimer);
    clearTimeout(this._silentChannelTimer);
    if (this._geminiTtsAbort) {
      try { this._geminiTtsAbort.abort(); } catch {}
      this._geminiTtsAbort = null;
    }
    if (this.ttsAudio) {
      this.ttsAudio.onplaying = null;
      this.ttsAudio.onended = null;
      this.ttsAudio.onerror = null;
      try {
        this.ttsAudio.pause();
        this.ttsAudio.currentTime = 0;
      } catch {}
    }
    this._revokeTtsBlobUrl();
    try {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // 무시
    }
    this._setTalking(false);
  }

  stopSpeaking() {
    this._speakSeq++;
    clearTimeout(this._handsFreeTimer);
    this._stopActiveAudioOnly();
  }

  startListening() {
    this.unlockAudio();
    if (!this.recognition) {
      this._micUnavailable = true;
      console.warn('[SEHEE Voice] SpeechRecognition 미지원 환경입니다. standby 유지.');
      this.onListenStateChange(false, '');
      this.onUnsupported();
      return false;
    }

    if (this.isListening) {
      this.stopListening();
      return false;
    }

    this._userInitiatedVoice = true;
    this._micUnavailable = false;

    // 말하고 있던 중이면 중단 후 듣기 시작
    this.stopSpeaking();
    try {
      this.recognition.start();
      return true;
    } catch (err) {
      console.warn('[SEHEE Voice] STT 시작 실패, standby 유지:', err?.message || err);
      this.onListenStateChange(false, '');
      return false;
    }
  }

  stopListening() {
    clearTimeout(this._handsFreeTimer);
    if (!this.recognition) return;
    try {
      this.recognition.stop();
    } catch {
      // 무시
    }
    this.isListening = false;
    this.onListenStateChange(false, '');
  }

  setTtsEnabled(enabled) {
    this.ttsEnabled = Boolean(enabled);
    if (!this.ttsEnabled) this.stopSpeaking();
  }

  setHandsFree(enabled) {
    this.handsFree = Boolean(enabled);
    if (!this.handsFree) {
      clearTimeout(this._handsFreeTimer);
    }
  }

  _scheduleHandsFreeRestart() {
    // 부팅 시 자동 개시 및 마이크 불가 시 반복 재시도 차단 (사용자가 직접 음성을 개시한 세션에서만 작동)
    if (!this.handsFree || !this._userInitiatedVoice || this._micUnavailable || !this.recognition || this.isListening) {
      return;
    }
    clearTimeout(this._handsFreeTimer);
    this._handsFreeTimer = setTimeout(() => {
      if (this.handsFree && this._userInitiatedVoice && !this._micUnavailable && !this.isSpeaking && !this.isListening) {
        try {
          this.recognition.start();
        } catch {
          // 무시하고 standby 유지
        }
      }
    }, 650);
  }

  /**
   * 선택적 BGM 볼륨 제어 (./assets/audio/bgm.mp3 미존재 시 조용히 무시)
   */
  setBgmVolume(vol) {
    const v = Math.max(0, Math.min(1, Number(vol) || 0));
    this.bgmVolume = v;
    if (v === 0) {
      if (this.bgmAudio) {
        this.bgmAudio.volume = 0;
        this.bgmAudio.pause();
      }
      return;
    }

    if (this.bgmFailed) return;

    if (!this.bgmAudio) {
      const audio = new Audio(APP_CONSTANTS.BGM_URL);
      audio.loop = true;
      audio.volume = v;
      audio.addEventListener('error', () => {
        this.bgmFailed = true;
        this.bgmAudio = null;
      });
      this.bgmAudio = audio;
    }

    this.bgmAudio.volume = v;
    if (this.audioUnlocked) {
      this.bgmAudio.play().catch(() => {});
    }
  }
}
