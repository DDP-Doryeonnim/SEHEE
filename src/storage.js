/**
 * localStorage 영구 저장 관리 모듈
 * - API 키, 모델명, 활성 캐릭터, 캐릭터별 의상/틴트/호감도/성격/음성설정
 * - 그래픽(블룸), 무드 조명, TTS ON/OFF, 핸즈프리, BGM 볼륨, 장기 기억
 */

import { APP_CONSTANTS, migrateLegacyAffectionPoints } from './config.js';
import { getCharacterById } from './characters.js';

const STORAGE_KEY = 'sehee3d_state_v1';
const AFFECTION_CURVE_VERSION = 2;

function createDefaultCharacterState(charId) {
  const char = getCharacterById(charId);
  return {
    outfit: char.defaultOutfit || 'mannequin',
    tint: char.defaultTint || 'default',
    personality: char.defaultPersonality || 'innocent',
    affection: 0,
    voice: {
      voiceName: '', // 비어 있으면 캐릭터 preferredNames 자동 매칭
      pitch: char.voice.pitch,
      rate: char.voice.rate,
      volume: char.voice.volume
    }
  };
}

function createDefaultState() {
  const defaultCharId = APP_CONSTANTS.DEFAULT_CHARACTER_ID;
  return {
    affectionCurveVersion: AFFECTION_CURVE_VERSION,
    apiKey: '',
    tavilyApiKey: APP_CONSTANTS.DEFAULT_TAVILY_KEY,
    searchWorkerUrl: APP_CONSTANTS.DEFAULT_SEARCH_WORKER_URL,
    model: APP_CONSTANTS.DEFAULT_MODEL,
    activeCharacterId: defaultCharId,
    ttsEnabled: true,
    handsFree: true,
    micEnabled: true,
    bloomEnabled: false,
    mood: 'day',
    bgmVolume: 0,
    lastBriefingDate: '',
    characters: {
      [defaultCharId]: createDefaultCharacterState(defaultCharId)
    },
    memory: {
      memos: [],
      todos: [],
      preferences: []
    }
  };
}

function safeParse(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

class StorageManager {
  constructor() {
    this.state = this._load();
  }

  _load() {
    const fallback = createDefaultState();
    try {
      const ls = globalThis?.localStorage;
      if (!ls) return fallback;
      const raw = ls.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = safeParse(raw);
      if (!parsed || typeof parsed !== 'object') return fallback;

      const merged = {
        ...fallback,
        ...parsed,
        characters: {
          ...fallback.characters,
          ...(parsed.characters || {})
        },
        memory: {
          memos: Array.isArray(parsed.memory?.memos) ? parsed.memory.memos : [],
          todos: Array.isArray(parsed.memory?.todos) ? parsed.memory.todos : [],
          preferences: Array.isArray(parsed.memory?.preferences) ? parsed.memory.preferences : []
        }
      };

      // 핸즈프리·마이크 기본값 활성화 (사용자가 명시적으로 false를 저장한 경우만 유지)
      merged.handsFree = typeof parsed.handsFree === 'boolean' ? parsed.handsFree : true;
      merged.micEnabled = typeof parsed.micEnabled === 'boolean' ? parsed.micEnabled : true;
      merged.ttsEnabled = typeof parsed.ttsEnabled === 'boolean' ? parsed.ttsEnabled : true;
      merged.bloomEnabled = Boolean(parsed.bloomEnabled);
      merged.bgmVolume = Number.isFinite(Number(parsed.bgmVolume))
        ? Math.max(0, Math.min(1, Number(parsed.bgmVolume)))
        : 0;

      // API 키는 오직 사용자가 옵션 모달에 입력한 값만 유지 (하드코딩 자동 주입 금지)
      merged.apiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '';
      merged.tavilyApiKey = typeof parsed.tavilyApiKey === 'string' ? parsed.tavilyApiKey.trim() : APP_CONSTANTS.DEFAULT_TAVILY_KEY;
      const rawWorkerUrl = typeof parsed.searchWorkerUrl === 'string' ? parsed.searchWorkerUrl.trim() : '';
      merged.searchWorkerUrl = /^https?:\/\//i.test(rawWorkerUrl)
        ? rawWorkerUrl
        : APP_CONSTANTS.DEFAULT_SEARCH_WORKER_URL;
      merged.model = (typeof parsed.model === 'string' && parsed.model.trim())
        ? parsed.model.trim()
        : APP_CONSTANTS.DEFAULT_MODEL;

      // 활성 캐릭터 슬롯 무결성 보정 (NaN/비정상 수치 방어)
      const cid = merged.activeCharacterId || APP_CONSTANTS.DEFAULT_CHARACTER_ID;
      merged.activeCharacterId = cid;
      if (!merged.characters[cid]) {
        merged.characters[cid] = createDefaultCharacterState(cid);
      } else {
        const def = createDefaultCharacterState(cid);
        const rawChar = merged.characters[cid] || {};
        const rawVoice = rawChar.voice || {};
        const clampNum = (v, lo, hi, fb) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : fb);
        merged.characters[cid] = {
          ...def,
          ...rawChar,
          affection: clampNum(rawChar.affection, 0, 1000000, 0),
          voice: {
            ...def.voice,
            ...rawVoice,
            voiceName: typeof rawVoice.voiceName === 'string' ? rawVoice.voiceName : '',
            pitch: clampNum(rawVoice.pitch, 0.5, 2.0, def.voice.pitch),
            rate: clampNum(rawVoice.rate, 0.5, 2.0, def.voice.rate),
            volume: clampNum(rawVoice.volume, 0, 1.0, def.voice.volume)
          }
        };
      }

      // 기존 v1 호감도 사용자 강등 방지 1회 마이그레이션 (affectionCurveVersion: 2)
      const needsMigration = parsed.affectionCurveVersion !== AFFECTION_CURVE_VERSION;
      if (needsMigration) {
        Object.keys(merged.characters).forEach(k => {
          const cObj = merged.characters[k];
          if (cObj && typeof cObj === 'object') {
            cObj.affection = migrateLegacyAffectionPoints(cObj.affection || 0);
          }
        });
        merged.affectionCurveVersion = AFFECTION_CURVE_VERSION;
        try {
          ls.setItem(STORAGE_KEY, JSON.stringify(merged));
        } catch {
          // 무시
        }
      }

      return merged;
    } catch {
      return fallback;
    }
  }

  _save() {
    try {
      globalThis?.localStorage?.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // 프라이빗 브라우징/할당량 초과 시 조용히 무시
    }
  }

  getState() {
    return this.state;
  }

  update(patch) {
    Object.assign(this.state, patch);
    this._save();
    return this.state;
  }

  getCharacterState(charId = this.state.activeCharacterId) {
    if (!this.state.characters[charId]) {
      this.state.characters[charId] = createDefaultCharacterState(charId);
      this._save();
    }
    return this.state.characters[charId];
  }

  updateCharacterState(patch, charId = this.state.activeCharacterId) {
    const cur = this.getCharacterState(charId);
    this.state.characters[charId] = {
      ...cur,
      ...patch,
      voice: patch.voice ? { ...cur.voice, ...patch.voice } : cur.voice
    };
    this._save();
    return this.state.characters[charId];
  }

  addAffection(delta, charId = this.state.activeCharacterId) {
    const cur = this.getCharacterState(charId);
    const nextPoints = Math.max(0, (cur.affection || 0) + delta);
    this.updateCharacterState({ affection: nextPoints }, charId);
    return nextPoints;
  }

  getMemory() {
    return this.state.memory;
  }

  saveMemory(memoryObj) {
    this.state.memory = {
      memos: Array.isArray(memoryObj.memos) ? memoryObj.memos : [],
      todos: Array.isArray(memoryObj.todos) ? memoryObj.todos : [],
      preferences: Array.isArray(memoryObj.preferences) ? memoryObj.preferences : []
    };
    this._save();
  }

  resetAll() {
    try {
      globalThis?.localStorage?.removeItem(STORAGE_KEY);
    } catch {
      // 무시
    }
    this.state = createDefaultState();
    this._save();
    return this.state;
  }
}

export const storage = new StorageManager();
