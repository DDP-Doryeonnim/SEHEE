/**
 * 음성 입출력 (Web Speech API STT / TTS) · 립싱크 연동 · 핸즈프리 · 오디오 언락 · 선택 BGM
 */

import { APP_CONSTANTS } from './config.js';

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
    // 반복 getUserMedia() 호출로 인한 마이크 권한 팝업 및 iOS 오디오 세션 충돌 방지:
    // SpeechRecognition 전용 마이크 점유를 보장하고 오브는 부드러운 합성 파동으로 렌더링
    return;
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
      this._rafId = null;
      if (typeof document !== 'undefined' && document.hidden) return;
      const t = (now - this._startMs) * 0.001;
      const targetEnergy = this._sampleEnergy(t);
      this._smoothLevel += (targetEnergy - this._smoothLevel) * 0.14;
      this._renderFrame(t, this._smoothLevel);
      this._rafId = requestAnimationFrame(draw);
    };
    this._drawTick = draw;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          if (this._rafId != null) {
            cancelAnimationFrame(this._rafId);
            this._rafId = null;
          }
        } else if (this._rafId == null) {
          this._rafId = requestAnimationFrame(this._drawTick);
        }
      });
    }
    if (typeof document === 'undefined' || !document.hidden) {
      this._rafId = requestAnimationFrame(draw);
    }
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

export class VoiceManager {
  constructor({ onTalkingChange, onListenStateChange, onTranscript, onSttError, onUnsupported, onVoicesLoaded } = {}) {
    this.onTalkingChange = onTalkingChange || (() => {});
    this.onListenStateChange = onListenStateChange || (() => {});
    this.onTranscript = onTranscript || (() => {});
    this.onSttError = onSttError || (() => {});
    this.onUnsupported = onUnsupported || (() => {});
    this.onVoicesLoaded = onVoicesLoaded || (() => {});

    this.ttsEnabled = true;
    this.handsFree = true;
    this.suppressHandsFree = false;
    this.micEnabled = true;
    this.isListening = false;
    this.isSpeaking = false;
    this.audioUnlocked = false;
    this._needsSessionReunlock = true;
    this._sessionAudioCtx = null;
    this._silentChannelTimer = null;
    this._userInitiatedVoice = false;
    this._pendingAutoMic = false;
    this._micUnavailable = false;
    this.voices = [];
    this._safetyTimer = null;
    this._ttsStartWatchdog = null;
    this._handsFreeTimer = null;
    this._speakSeq = 0;
    this._recognitionEndResolvers = [];
    this._queuedSpeech = null;
    this._onCurrentSpeechEnd = null;

    // Gemini Live 스타일 검색 대기 앰비언트 펄스/차임 상태 (Web Audio API 합성)
    this._searchSoundActive = false;
    this._searchSoundTimer = null;
    this._searchSoundCleanupTimer = null;
    this._pendingSoundCleanup = null;
    this._searchSoundMasterGain = null;
    this._searchSoundNodes = new Set();
    this._searchSoundStep = 0;

    // iOS Safari 무음 스위치 우회 및 미디어(playback) 오디오 세션 고정용 공용 HTMLAudioElement
    this.ttsAudio = null;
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
    if (typeof window === 'undefined') {
      this.recognition = null;
      return;
    }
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
      if (this._recognitionEndResolvers.length > 0) {
        const list = this._recognitionEndResolvers.splice(0);
        list.forEach(fn => { try { fn(); } catch {} });
      }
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
      const AudioCtx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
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
    // 최종 TTS 안전 필터: 코드블록·JSON·HTML·URL·출처번호·행동지문·마크다운·이모지 완전 제거
    txt = txt
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/`[^`]*`/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
      .replace(/https?:\/\/\S+/gi, ' ')
      .replace(/\bwww\.\S+/gi, ' ')
      .replace(/\{[^{}]{0,500}"[^"]+"\s*:[^{}]{0,500}\}/g, ' ')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\([^)]{1,45}\)/g, ' ')
      .replace(/[*#_`~>|{}[\]]/g, ' ')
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

  /**
   * 부팅 시 마이크 권한 확인 및 자동 활성화 (허용 상태면 즉시 시작, 차단/미결정 시 첫 제스처에서 자동 개시)
   */
  async tryAutoStartMicrophone({ micEnabled = true } = {}) {
    this.micEnabled = Boolean(micEnabled);
    if (!this.micEnabled || !this.recognition || this._micUnavailable || this.isListening || this.isSpeaking) {
      return false;
    }

    let permState = 'unknown';
    try {
      if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
        const status = await navigator.permissions.query({ name: 'microphone' });
        permState = status?.state || 'unknown';
      }
    } catch {
      // iOS Safari 등 permissions.query('microphone') 미지원 환경 무시
    }

    if (permState === 'denied') {
      this._micUnavailable = true;
      this._pendingAutoMic = false;
      return false;
    }

    if (permState === 'granted') {
      this._userInitiatedVoice = true;
      this._pendingAutoMic = false;
      try {
        this.recognition.start();
        return true;
      } catch {
        this._pendingAutoMic = true;
        return false;
      }
    }

    // 최초 로드에서 제스처 없이 마이크 시작이 제한되는 브라우저/iOS는 첫 터치 시 자동 개시
    this._pendingAutoMic = true;
    return false;
  }

  /**
   * 화면 첫 터치·클릭 시 보류된 자동 마이크 활성화 실행
   */
  tryStartPendingAutoMic() {
    if (!this._pendingAutoMic || !this.micEnabled || !this.recognition || this._micUnavailable) {
      return false;
    }
    this._pendingAutoMic = false;
    if (this.isListening || this.isSpeaking) return false;
    this._userInitiatedVoice = true;
    try {
      this.recognition.start();
      return true;
    } catch {
      return false;
    }
  }

  /**
   * TTS 발화 전 음성 인식(SpeechRecognition)을 먼저 종료하고 오디오 세션 해제를 대기(최대 150ms)
   */
  _ensureRecognitionStoppedBeforeTts() {
    if (!this.recognition || !this.isListening) {
      return Promise.resolve();
    }
    return new Promise(resolve => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(finish, 150);
      this._recognitionEndResolvers.push(finish);
      try {
        if (typeof this.recognition.abort === 'function') {
          this.recognition.abort();
        } else {
          this.recognition.stop();
        }
      } catch {
        finish();
      }
    });
  }

  _playWebSpeech(cleanText, voiceProfile = {}, preferredNames = [], seq, retried = false) {
    if (seq !== this._speakSeq) return;
    if (!('speechSynthesis' in window)) {
      this._drainQueueOrRestartHandsFree(seq);
      return;
    }

    try {
      clearTimeout(this._ttsStartWatchdog);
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

      let started = false;
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(this._safetyTimer);
        clearTimeout(this._ttsStartWatchdog);
        if (seq !== this._speakSeq) return;
        if (this._queuedSpeech) {
          this._drainQueueOrRestartHandsFree(seq);
          return;
        }
        this._setTalking(false);
        this._drainQueueOrRestartHandsFree(seq);
      };

      u.onstart = () => {
        if (seq !== this._speakSeq) return;
        started = true;
        clearTimeout(this._ttsStartWatchdog);
        this._setTalking(true);
      };
      u.onend = finish;
      u.onerror = finish;

      // 일부 브라우저에서 onstart가 지연되는 경우 즉시 립싱크 보정
      this._setTalking(true);

      // WebKit TTS 큐 정지 워치독: 600ms 내 onstart 미발생 시 cancel -> resume -> 미디어 세션 재활성화 후 1회 재시도
      if (!retried) {
        this._ttsStartWatchdog = setTimeout(() => {
          if (seq !== this._speakSeq || started || finished) return;
          try {
            window.speechSynthesis.cancel();
            if (typeof window.speechSynthesis.resume === 'function') {
              window.speechSynthesis.resume();
            }
          } catch {}
          this._activateMediaAudioSession();
          this._pulseSilentWavChannel();
          this._playWebSpeech(cleanText, voiceProfile, preferredNames, seq, true);
        }, 600);
      }

      // 안전 타임아웃 (onend 누락 시 립싱크가 영구히 열려있는 버그 방지)
      const estMs = Math.max(2600, Math.min(24000, cleanText.length * 230 / Math.max(0.5, u.rate) + 1800));
      this._safetyTimer = setTimeout(() => {
        if (seq === this._speakSeq && this.isSpeaking && !window.speechSynthesis.speaking) {
          finish();
        }
      }, estMs);

      if (typeof window.speechSynthesis.resume === 'function') {
        try { window.speechSynthesis.resume(); } catch {}
      }
      window.speechSynthesis.speak(u);
    } catch {
      if (seq === this._speakSeq) {
        this._setTalking(false);
      }
    }
  }

  /**
   * Gemini Live 스타일 실시간 검색 대기 앰비언트 차임/펄스 루프 시작 (Web Audio API)
   * - 외부 mp3 없이 OscillatorNode(sine) + BiquadFilterNode(lowpass) + GainNode로 은은한 1.45초 맥동 생성
   */
  startSearchWaitingSound() {
    if (!this.ttsEnabled || this._searchSoundActive) return;
    try {
      this._activateMediaAudioSession();
      const ctx = this._sessionAudioCtx;
      if (!ctx || ctx.state === 'closed') return;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      clearTimeout(this._searchSoundCleanupTimer);
      this._searchSoundCleanupTimer = null;
      if (this._pendingSoundCleanup) {
        try { this._pendingSoundCleanup(); } catch {}
        this._pendingSoundCleanup = null;
      }
      this._searchSoundActive = true;
      this._searchSoundStep = 0;

      const master = ctx.createGain();
      const now = ctx.currentTime;
      master.gain.setValueAtTime(0.0001, now);
      master.gain.linearRampToValueAtTime(1.0, now + 0.18);
      master.connect(ctx.destination);
      this._searchSoundMasterGain = master;

      // 따뜻한 Major-9th 공명 하모닉 패턴 (저음량 · 로우패스 필터 적용)
      const chords = [
        [523.25, 659.25], // C5 + E5
        [587.33, 783.99], // D5 + G5
        [493.88, 739.99], // B4 + F#5
        [523.25, 783.99]  // C5 + G5
      ];

      const triggerPulse = () => {
        if (!this._searchSoundActive || !this._searchSoundMasterGain || !this._sessionAudioCtx) return;
        const c = this._sessionAudioCtx;
        if (c.state === 'suspended') {
          c.resume().catch(() => {});
        }
        const pair = chords[this._searchSoundStep % chords.length];
        this._searchSoundStep++;

        const t0 = c.currentTime + 0.02;
        const filter = c.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(920, t0);
        filter.Q.setValueAtTime(0.7, t0);
        filter.connect(this._searchSoundMasterGain);

        pair.forEach((freq, idx) => {
          const osc = c.createOscillator();
          const gain = c.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, t0);

          const peak = idx === 0 ? 0.024 : 0.015;
          const startAt = t0 + idx * 0.08;
          gain.gain.setValueAtTime(0.0001, startAt);
          gain.gain.linearRampToValueAtTime(peak, startAt + 0.28);
          gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 1.18);

          osc.connect(gain);
          gain.connect(filter);
          this._searchSoundNodes.add(osc);
          osc.onended = () => {
            this._searchSoundNodes.delete(osc);
            try { osc.disconnect(); gain.disconnect(); } catch {}
          };
          osc.start(startAt);
          osc.stop(startAt + 1.22);
        });
      };

      triggerPulse();
      this._searchSoundTimer = setInterval(triggerPulse, 1450);
    } catch {
      this.stopSearchWaitingSound(0);
    }
  }

  /**
   * 검색 대기 앰비언트 효과음 부드러운 페이드아웃 종료 (기본 0.2초, 멱등 안전)
   */
  stopSearchWaitingSound(fadeSec = 0.2) {
    this._searchSoundActive = false;
    clearInterval(this._searchSoundTimer);
    this._searchSoundTimer = null;
    clearTimeout(this._searchSoundCleanupTimer);

    const master = this._searchSoundMasterGain;
    const ctx = this._sessionAudioCtx;
    this._searchSoundMasterGain = null;

    const cleanupNodes = () => {
      if (this._pendingSoundCleanup === cleanupNodes) {
        this._pendingSoundCleanup = null;
      }
      for (const osc of this._searchSoundNodes) {
        try { osc.stop(); osc.disconnect(); } catch {}
      }
      this._searchSoundNodes.clear();
      if (master) {
        try { master.disconnect(); } catch {}
      }
    };

    if (master && ctx && ctx.state !== 'closed' && fadeSec > 0) {
      try {
        const now = ctx.currentTime;
        const curVal = Math.max(0.0001, master.gain.value || 1.0);
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(curVal, now);
        master.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
        this._pendingSoundCleanup = cleanupNodes;
        this._searchSoundCleanupTimer = setTimeout(cleanupNodes, Math.round(fadeSec * 1000) + 45);
        return;
      } catch {
        // 폴백 즉시 정리
      }
    }
    cleanupNodes();
  }

  _drainQueueOrRestartHandsFree(seq) {
    if (seq !== this._speakSeq) return;
    if (this._queuedSpeech) {
      const next = this._queuedSpeech;
      this._queuedSpeech = null;
      this._onCurrentSpeechEnd = null;
      this.stopSearchWaitingSound(0.2);
      try { next.onStart?.(); } catch {}
      // 선행 대기 멘트에서 최종 답변으로 무음·깜빡임 없이 직결 전환
      const nextSeq = ++this._speakSeq;
      clearTimeout(this._safetyTimer);
      clearTimeout(this._ttsStartWatchdog);
      clearTimeout(this._handsFreeTimer);
      this._playWebSpeech(next.text, next.voiceProfile, next.preferredNames, nextSeq, false);
      return;
    }
    // 선행 대기 멘트 종료 시점 콜백 실행 (백그라운드 검색 진행 중이면 대기 효과음 시작)
    if (this._onCurrentSpeechEnd) {
      const cb = this._onCurrentSpeechEnd;
      this._onCurrentSpeechEnd = null;
      try { cb(); } catch {}
    }
    // TTS 종료 후 300ms 뒤에 handsFree 음성 인식 재개 (발화/녹음 겹침 완전 차단)
    this._scheduleHandsFreeRestart(300);
  }

  /**
   * 한국어 내장 TTS 발화 + 실시간 립싱크 구동
   * - STT 녹음 세션 선종료(150ms/onend) + WebKit 600ms 워치독 재시도 + 대기 멘트 큐잉 지원
   */
  async speak(text, voiceProfile = {}, preferredNames = [], { queueAfterCurrent = false, onStart = null, onComplete = null } = {}) {
    const cleanText = this._sanitizeTtsText(text);
    if (!cleanText) return { ok: false, engine: 'none', voiceLabel: '' };

    if (!this.ttsEnabled) {
      this._scheduleHandsFreeRestart(300);
      return { ok: false, engine: 'disabled', voiceLabel: '' };
    }

    // 선행 대기 멘트가 아직 발화 중이고 queueAfterCurrent가 true면 자연스럽게 이어서 발화
    if (queueAfterCurrent && this.isSpeaking) {
      this._onCurrentSpeechEnd = null;
      this.stopSearchWaitingSound(0.2);
      this._queuedSpeech = { text: cleanText, voiceProfile, preferredNames, onStart };
      return { ok: true, engine: 'queued', voiceLabel: '' };
    }

    this._queuedSpeech = null;
    this._onCurrentSpeechEnd = typeof onComplete === 'function' ? onComplete : null;
    this.stopSearchWaitingSound(0.2);
    const seq = ++this._speakSeq;
    this._stopActiveAudioOnly();
    clearTimeout(this._handsFreeTimer);

    // 마이크 녹음 세션과 오디오 세션 충돌 방지: SpeechRecognition 먼저 종료 대기
    await this._ensureRecognitionStoppedBeforeTts();
    if (seq !== this._speakSeq) return { ok: false, engine: 'aborted', voiceLabel: '' };

    this._playWebSpeech(cleanText, voiceProfile, preferredNames, seq, false);
    const resolved = this.resolveVoice(voiceProfile, preferredNames);
    const label = this._isIOSDevice()
      ? 'iOS 시스템 한국어(유나)'
      : (resolved?.name || '기기 내장 한국어');
    return { ok: true, engine: 'webspeech', voiceLabel: label };
  }

  _stopActiveAudioOnly() {
    clearTimeout(this._safetyTimer);
    clearTimeout(this._ttsStartWatchdog);
    clearTimeout(this._silentChannelTimer);
    if (this.ttsAudio) {
      this.ttsAudio.onplaying = null;
      this.ttsAudio.onended = null;
      this.ttsAudio.onerror = null;
      try {
        this.ttsAudio.pause();
        this.ttsAudio.currentTime = 0;
      } catch {}
    }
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
    this._queuedSpeech = null;
    this._onCurrentSpeechEnd = null;
    this.stopSearchWaitingSound(0.18);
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

  setSuppressHandsFree(suppress) {
    this.suppressHandsFree = Boolean(suppress);
    if (this.suppressHandsFree) {
      clearTimeout(this._handsFreeTimer);
    }
  }

  _scheduleHandsFreeRestart(delayMs = 300) {
    // 백그라운드 검색/AI 대기 중(suppressHandsFree)에는 마이크를 조기 재개하지 않아 발화 충돌 차단
    if (this.suppressHandsFree || !this.handsFree || !this.micEnabled || !this._userInitiatedVoice || this._micUnavailable || !this.recognition || this.isListening) {
      return;
    }
    clearTimeout(this._handsFreeTimer);
    this._handsFreeTimer = setTimeout(() => {
      if (!this.suppressHandsFree && this.handsFree && this.micEnabled && this._userInitiatedVoice && !this._micUnavailable && !this.isSpeaking && !this.isListening) {
        try {
          this.recognition.start();
        } catch {
          // 무시하고 standby 유지
        }
      }
    }, delayMs);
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
