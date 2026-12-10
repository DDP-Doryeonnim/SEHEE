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

export class VoiceManager {
  constructor({ onTalkingChange, onListenStateChange, onTranscript, onSttError, onUnsupported, onVoicesLoaded } = {}) {
    this.onTalkingChange = onTalkingChange || (() => {});
    this.onListenStateChange = onListenStateChange || (() => {});
    this.onTranscript = onTranscript || (() => {});
    this.onSttError = onSttError || (() => {});
    this.onUnsupported = onUnsupported || (() => {});
    this.onVoicesLoaded = onVoicesLoaded || (() => {});

    this.ttsEnabled = true;
    this.handsFree = false;
    this.isListening = false;
    this.isSpeaking = false;
    this.audioUnlocked = false;
    this._userInitiatedVoice = false;
    this._micUnavailable = false;
    this.voices = [];
    this._safetyTimer = null;
    this._handsFreeTimer = null;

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

  /**
   * 첫 사용자 터치 시 모바일 Safari/Chrome 오디오 & speechSynthesis 언락
   */
  unlockAudio() {
    if (this.audioUnlocked) return;
    this.audioUnlocked = true;

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        const buf = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        src.start(0);
      }
    } catch {
      // 무시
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

  getAvailableVoices() {
    if ('speechSynthesis' in window && this.voices.length === 0) {
      this.voices = window.speechSynthesis.getVoices() || [];
    }
    // 한국어 음성 우선 정렬
    return this.voices.slice().sort((a, b) => {
      const aKo = a.lang?.toLowerCase().startsWith('ko') ? 0 : 1;
      const bKo = b.lang?.toLowerCase().startsWith('ko') ? 0 : 1;
      if (aKo !== bKo) return aKo - bKo;
      return (a.name || '').localeCompare(b.name || '');
    });
  }

  /**
   * 캐릭터별 최적 음성 선택
   */
  resolveVoice(voiceProfile, preferredNames = []) {
    const all = this.getAvailableVoices();
    if (all.length === 0) return null;

    // 1. 사용자가 옵션에서 직접 지정한 목소리
    if (voiceProfile?.voiceName) {
      const exact = all.find(v => v.name === voiceProfile.voiceName);
      if (exact) return exact;
    }

    // 2. 캐릭터 기본 여성 우선 매칭 리스트
    for (const kw of preferredNames) {
      const hit = all.find(v => v.name.toLowerCase().includes(kw.toLowerCase()));
      if (hit) return hit;
    }

    // 3. 한국어 음성 중 아무거나
    const ko = all.find(v => (v.lang || '').toLowerCase().startsWith('ko'));
    return ko || all[0];
  }

  /**
   * TTS 발화 + 실시간 립싱크 구동
   */
  speak(text, voiceProfile = {}, preferredNames = []) {
    this.stopSpeaking();
    clearTimeout(this._handsFreeTimer);

    const cleanText = String(text || '').trim();
    if (!cleanText) return;

    if (!this.ttsEnabled || !('speechSynthesis' in window)) {
      this._scheduleHandsFreeRestart();
      return;
    }

    try {
      const u = new SpeechSynthesisUtterance(cleanText);
      const voice = this.resolveVoice(voiceProfile, preferredNames);
      if (voice) u.voice = voice;
      u.lang = voiceProfile.lang || 'ko-KR';
      u.pitch = Number.isFinite(voiceProfile.pitch) ? voiceProfile.pitch : 1.18;
      u.rate = Number.isFinite(voiceProfile.rate) ? voiceProfile.rate : 0.98;
      u.volume = Number.isFinite(voiceProfile.volume) ? voiceProfile.volume : 1.0;

      const finish = () => {
        clearTimeout(this._safetyTimer);
        if (this.isSpeaking) {
          this.isSpeaking = false;
          this.onTalkingChange(false);
        }
        this._scheduleHandsFreeRestart();
      };

      u.onstart = () => {
        this.isSpeaking = true;
        this.onTalkingChange(true);
      };
      u.onend = finish;
      u.onerror = finish;

      // 일부 브라우저에서 onstart가 지연되거나 누락되는 경우 즉시 립싱크 보정
      this.isSpeaking = true;
      this.onTalkingChange(true);

      // 안전 타임아웃 (onend 누락 시 립싱크가 영구히 열려있는 버그 방지)
      const estMs = Math.max(2400, Math.min(22000, cleanText.length * 230 / Math.max(0.5, u.rate) + 1800));
      this._safetyTimer = setTimeout(() => {
        if (this.isSpeaking && !window.speechSynthesis.speaking) {
          finish();
        }
      }, estMs);

      window.speechSynthesis.speak(u);
    } catch {
      this.isSpeaking = false;
      this.onTalkingChange(false);
    }
  }

  stopSpeaking() {
    clearTimeout(this._safetyTimer);
    clearTimeout(this._handsFreeTimer);
    try {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // 무시
    }
    if (this.isSpeaking) {
      this.isSpeaking = false;
      this.onTalkingChange(false);
    }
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
