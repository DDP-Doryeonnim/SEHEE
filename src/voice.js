/**
 * 음성 입출력 (Web Speech API STT / TTS) · 립싱크 연동 · 핸즈프리 · 오디오 언락 · 선택 BGM
 */

import { APP_CONSTANTS } from './config.js';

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
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        this.onSttError('mic_denied');
      } else if (code !== 'no-speech' && code !== 'aborted') {
        this.onSttError(code);
      }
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
      this.onUnsupported();
      return false;
    }

    if (this.isListening) {
      this.stopListening();
      return false;
    }

    // 말하고 있던 중이면 중단 후 듣기 시작
    this.stopSpeaking();
    try {
      this.recognition.start();
      return true;
    } catch {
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
    if (!this.handsFree || !this.recognition || this.isListening) return;
    clearTimeout(this._handsFreeTimer);
    this._handsFreeTimer = setTimeout(() => {
      if (this.handsFree && !this.isSpeaking && !this.isListening) {
        try {
          this.recognition.start();
        } catch {
          // 무시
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
