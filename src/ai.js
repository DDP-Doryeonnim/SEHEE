/**
 * Gemini 무료 전용 REST API 클라이언트 (1·2·3순위 지능형 라우팅 + 모델별 개별 429 자동 순환)
 * - 무료 전용 화이트리스트(isAllowedFreeChatModel): 유료 전용·비대화 모델 원천 차단
 * - 3단계 API 키 유효성 검증 (형식 -> GET /v1beta/models 무료 모델 로드 -> 선택 모델 경량 핑)
 * - 2순위 경량 풀(LIGHT_POOL): 최근 4턴, maxOutputTokens: 160, [POSE][EXPR]만
 * - 3순위 심화 풀(DEEP_POOL): 복잡 질문·연속 심화·비전·미등록 자유모션, 최근 6턴 + 장기기억, maxOutputTokens: 560
 * - 모델별 개별 429/503 쿨다운(최소 60초, retryDelay 우선) 및 가용 모델 1회 순환 후 1순위 로컬 20종 폴백
 */

import {
  APP_CONSTANTS,
  VALID_POSES,
  VALID_EXPRS,
  isAllowedFreeChatModel,
  getFreeModelTier,
  partitionAndSortFreeModels
} from './config.js';
import { buildCharacterSystemPrompt, needsMotionSchema } from './characters.js';
import { pickFallbackDialogue } from './dialogues.js';
import { sanitizeCustomMotion } from './motions.js';

const BASE_API = 'https://generativelanguage.googleapis.com/v1beta';

/**
 * 상단 상태 뱃지용 짧은 모델 표시명 (예: gemini-2.5-flash-lite -> 2.5-flash-lite)
 */
export function shortModelLabel(modelId = '') {
  return String(modelId || '').replace(/^models\//, '').replace(/^gemini-/i, '');
}

/**
 * 자동 복잡도 판별기: 2순위(경량 풀) vs 3순위(심화 풀) 결정
 */
export function classifyConversationTier(text, { hasImage = false, lastTier = 2 } = {}) {
  const t = String(text || '').trim();
  if (hasImage) return 3;
  if (!t) return 2;

  // 미등록 창의적 자유 관절 모션 요청 -> 3순위
  if (needsMotionSchema(t)) return 3;

  // 입력 길이 35자 이상 또는 2문장 이상 복합 질문 -> 3순위
  const sentenceCount = t.split(/[.?!。\n]+/).filter(s => s.trim().length > 0).length;
  if (t.length >= 35 || sentenceCount >= 2) return 3;

  // 복잡·심화 질문 키워드 -> 3순위
  const deepKeywords =
    /(왜|어떻게|설명\s*해|분석|비교|추천|고민|조언|계획|정리|요약|번역|코드|프로그래밍|자바스크립트|파이썬|수학|역사|철학|과학|원리|원인|이유|차이점?|장단점|알려\s*줘|가르쳐|뉴스|비동기|알고리즘|해결\s*방법)/;
  if (deepKeywords.test(t)) return 3;

  // 직전 턴이 3순위 심화 대화였고 후속 질문으로 이어질 때 3순위 유지
  if (lastTier === 3 && /(더\s*자세히|예를\s*들면|예시|그럼|그래서|이어서|구체적으로|왜냐하면|또\s*다른|계속)/.test(t)) {
    return 3;
  }

  return 2;
}

/**
 * 실시간 외부 정보 검색(Google Search Grounding) 필요 여부 판별
 */
export function needsRealtimeSearch(text) {
  const t = String(text || '').trim();
  if (!t || t.length < 2) return false;
  const realtimePattern =
    /(날씨|기온|미세먼지|초미세먼지|강수|태풍|비\s*와|눈\s*와|뉴스|속보|헤드라인|최신\s*(소식|정보|이슈|트렌드|영화|노래|게임)|주가|주식|코스피|코스닥|나스닥|비트코인|코인\s*시세|환율|달러\s*얼마|금값|유가|경기\s*결과|야구|축구|프로야구|프리미어리그|순위|실시간|오늘\s*(이슈|사건|뉴스|날씨|환율|경기)|요즘\s*(인기|화제|유행|트렌드)|검색\s*해|찾아\s*봐|알아\s*봐\s*줘)/;
  return realtimePattern.test(t);
}

const SEARCH_FILLER_LINES = [
  '잠시만요, 최신 정보를 찾아보고 있어요.',
  '지금 바로 확인해 드릴게요, 조금만 기다려 주세요.',
  '어디 보자, 실시간 소식을 검색 중이에요.',
  '최신 날씨랑 정보를 확인하고 있어요, 금방 알려드릴게요.',
  '잠깐만요, 정확한 내용을 바로 찾아볼게요.',
  '지금 최신 자료를 살펴보고 있어요, 곧 말씀드릴게요.',
  '음, 최신 소식을 확인해 볼게요. 잠시만 기다려 줘요.',
  '바로 검색해 보고 있어요! 조금만 기다려 주세요.',
  '실시간 정보를 확인하는 중이에요, 금방 정리해서 알려드릴게요.',
  '어디 보자, 지금 막 올라온 최신 정보를 찾고 있어요.'
];
let _lastSearchFillerIdx = -1;

export function pickSearchFillerLine() {
  let idx = Math.floor(Math.random() * SEARCH_FILLER_LINES.length);
  if (idx === _lastSearchFillerIdx) {
    idx = (idx + 1) % SEARCH_FILLER_LINES.length;
  }
  _lastSearchFillerIdx = idx;
  return SEARCH_FILLER_LINES[idx];
}

export function sanitizeSpokenText(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\bwww\.\S+/gi, ' ')
    .replace(/\[\d+(?:\s*,\s*\d+)*\]/g, '')
    .replace(/\{[^{}]{0,500}"[^"]+"\s*:[^{}]{0,500}\}/g, ' ')
    .replace(/[*#_`~>|{}[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 응답 문자열에서 중첩 중괄호를 포함한 [MOTION:{...}] 블록을 안전하게 추출
 */
function extractMotionBlock(rawText) {
  const marker = rawText.search(/\[\s*MOTION\s*:\s*\{/i);
  if (marker === -1) return { motion: null, cleaned: rawText };

  const braceStart = rawText.indexOf('{', marker);
  if (braceStart === -1) return { motion: null, cleaned: rawText };

  let depth = 0;
  let inStr = false;
  let escaped = false;
  let braceEnd = -1;

  for (let i = braceStart; i < rawText.length; i++) {
    const ch = rawText[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inStr) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inStr = !inStr;
      continue;
    }
    if (!inStr) {
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          braceEnd = i;
          break;
        }
      }
    }
  }

  if (braceEnd === -1) {
    return { motion: null, cleaned: rawText.slice(0, marker).trim() };
  }

  const jsonStr = rawText.slice(braceStart, braceEnd + 1);
  let blockEnd = braceEnd + 1;
  while (blockEnd < rawText.length && /\s/.test(rawText[blockEnd])) blockEnd++;
  if (rawText[blockEnd] === ']') blockEnd++;

  const cleaned = (rawText.slice(0, marker) + ' ' + rawText.slice(blockEnd)).trim();
  try {
    const parsed = JSON.parse(jsonStr);
    const motion = sanitizeCustomMotion(parsed);
    return { motion, cleaned };
  } catch {
    return { motion: null, cleaned };
  }
}

/**
 * AI 응답에서 [POSE:...][EXPR:...][MOTION:{...}] 태그 추출 및 자막 본문 정제
 */
export function parseEmotionTags(rawText) {
  let pose = null;
  let expr = null;
  let { motion, cleaned: text } = extractMotionBlock(String(rawText || '').trim());

  const poseMatch = text.match(/\[\s*POSE\s*:\s*([A-Za-z0-9_]+)\s*\]/i);
  if (poseMatch) {
    const p = poseMatch[1].toLowerCase();
    if (VALID_POSES.has(p)) pose = p;
  }

  const exprMatch = text.match(/\[\s*EXPR\s*:\s*([A-Za-z0-9_]+)\s*\]/i);
  if (exprMatch) {
    const e = exprMatch[1].toLowerCase();
    if (VALID_EXPRS.has(e)) expr = e;
  }

  text = sanitizeSpokenText(
    text
      .replace(/\[\s*(?:POSE|EXPR)\s*:\s*[A-Za-z0-9_]+\s*\]/gi, '')
      .replace(/```(?:json)?[\s\S]*?```/gi, '')
      .replace(/^\s*[-*•]\s*/gm, '')
  );

  return {
    pose: pose || 'idle',
    expr: expr || 'smile',
    motion,
    text: text || '응, 잘 들었어!'
  };
}

/**
 * 1단계: API 키 형식 검증 (빈 값, 공백/제어문자 포함 차단)
 */
export function validateApiKeyFormat(rawKey) {
  const trimmed = String(rawKey || '').trim();
  if (!trimmed) {
    return { ok: false, badge: 'empty', message: 'API 키를 입력해 주세요.' };
  }
  if (/[\s\x00-\x1F\x7F]/.test(trimmed) || trimmed.length < 16) {
    return { ok: false, badge: 'invalid', message: 'API 키 형식이 올바르지 않습니다. (공백·제어문자 제거 후 확인)' };
  }
  return { ok: true, key: trimmed };
}

/**
 * 429/503 응답에서 retryDelay 또는 Retry-After 초 파싱 (최소 60초 보장)
 */
function parseRetryDelayMs(res, bodyText = '') {
  let sec = 0;
  try {
    const headerVal = res?.headers?.get?.('retry-after');
    if (headerVal && /^\d+(\.\d+)?$/.test(headerVal.trim())) {
      sec = Math.max(sec, parseFloat(headerVal.trim()));
    }
  } catch {
    // 무시
  }

  if (bodyText) {
    const m1 = bodyText.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
    if (m1) sec = Math.max(sec, parseFloat(m1[1]));
    const m2 = bodyText.match(/retry in\s+(\d+(?:\.\d+)?)s/i);
    if (m2) sec = Math.max(sec, parseFloat(m2[1]));
    // 일일 무료 한도(RPD) 소진 시 10분 백오프로 다른 가용 모델로 즉시 우회
    if (/PerDay|GenerateRequestsPerDay|daily/i.test(bodyText)) {
      sec = Math.max(sec, 600);
    }
  }

  return Math.max(APP_CONSTANTS.AI_COOLDOWN_MS, Math.ceil(sec * 1000));
}

export class GeminiAIClient {
  constructor({ onStatusChange } = {}) {
    this.onStatusChange = onStatusChange || (() => {});
    this.history = []; // 최근 최대 30턴 영구 기억 (localStorage sehee3d_memory_v1)
    this.memorySummary = { facts: [], topics: [], updatedAt: 0 };
    this.keyValidated = false;

    // 무료 허용 모델 동적 풀
    this.lightPool = [];      // 2순위 경량 풀 [{ id, displayName, tier: 'light' }]
    this.deepPool = [];       // 3순위 심화 풀 [{ id, displayName, tier: 'deep' }]
    this.availableModels = []; // 전체 무료 허용 모델 (lightPool + deepPool)

    // 모델별 개별 쿨다운 맵 (modelId -> cooldownUntilMs) 및 Google Search 미지원 모델 캐시
    this.modelCooldowns = new Map();
    this.searchUnsupportedModels = new Set();
    this._cooldownTicker = null;

    // 최근 사용 상태
    this.lastTier = 2;
    this.lastUsedModel = APP_CONSTANTS.DEFAULT_MODEL;

    this._loadPersistentMemory();
  }

  _loadPersistentMemory() {
    try {
      const raw = globalThis?.localStorage?.getItem(APP_CONSTANTS.CHAT_MEMORY_STORAGE_KEY || 'sehee3d_memory_v1');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.history)) {
        this.history = parsed.history
          .filter(item => item && (item.role === 'user' || item.role === 'model') && typeof item.text === 'string' && item.text.trim())
          .slice(-APP_CONSTANTS.MAX_HISTORY_TURNS)
          .map(item => ({
            role: item.role,
            text: item.text,
            ts: Number(item.ts) || Date.now(),
            parts: [{ text: item.text }]
          }));
      }
      if (parsed?.summary && typeof parsed.summary === 'object') {
        this.memorySummary = {
          facts: Array.isArray(parsed.summary.facts) ? parsed.summary.facts.slice(-12) : [],
          topics: Array.isArray(parsed.summary.topics) ? parsed.summary.topics.slice(-8) : [],
          updatedAt: Number(parsed.summary.updatedAt) || 0
        };
      }
    } catch {
      // 파싱 실패 시 빈 메모리로 안전 시작
    }
  }

  _savePersistentMemory() {
    try {
      const payload = {
        history: this.history.map(h => ({
          role: h.role,
          text: h.text || h.parts?.[0]?.text || '',
          ts: h.ts || Date.now()
        })),
        summary: this.memorySummary
      };
      globalThis?.localStorage?.setItem(
        APP_CONSTANTS.CHAT_MEMORY_STORAGE_KEY || 'sehee3d_memory_v1',
        JSON.stringify(payload)
      );
    } catch {
      // 스토리지 용량/프라이빗 모드 예외 무시
    }
  }

  _compressOldTurnsIntoSummary(droppedTurns) {
    if (!Array.isArray(droppedTurns) || droppedTurns.length === 0) return;
    const facts = new Set(this.memorySummary.facts || []);
    const topics = new Set(this.memorySummary.topics || []);

    for (const turn of droppedTurns) {
      if (turn.role !== 'user') continue;
      const txt = String(turn.text || turn.parts?.[0]?.text || '').trim();
      if (!txt) continue;

      // 사용자 이름/호칭/취향/약속/계획 등 핵심 사실 추출
      if (/(내\s*이름은|나는\s*.+야|불러\s*줘|좋아해|싫어해|취미는|직업은|약속|기억해|생일은|살고\s*있)/.test(txt)) {
        facts.add(txt.slice(0, 60));
      } else if (txt.length >= 10) {
        topics.add(txt.slice(0, 38));
      }
    }

    this.memorySummary = {
      facts: [...facts].slice(-12),
      topics: [...topics].slice(-8),
      updatedAt: Date.now()
    };
  }

  getCompressedMemoryPrompt() {
    const parts = [];
    if (this.memorySummary.facts?.length) {
      parts.push(`핵심 사용자 기억: ${this.memorySummary.facts.join(' / ')}`);
    }
    if (this.memorySummary.topics?.length) {
      parts.push(`이전 대화 주제: ${this.memorySummary.topics.join(', ')}`);
    }
    return parts.join('\n');
  }

  clearHistory() {
    this.history = [];
    this.lastTier = 2;
  }

  clearPersistentMemory() {
    this.history = [];
    this.memorySummary = { facts: [], topics: [], updatedAt: 0 };
    this.lastTier = 2;
    try {
      globalThis?.localStorage?.removeItem(APP_CONSTANTS.CHAT_MEMORY_STORAGE_KEY || 'sehee3d_memory_v1');
    } catch {
      // 무시
    }
  }

  setKeyValidated(valid, apiKey = '') {
    this.keyValidated = Boolean(valid);
    this.emitStatus(apiKey);
  }

  isModelInCooldown(modelId) {
    const until = this.modelCooldowns.get(modelId) || 0;
    if (until <= Date.now()) {
      this.modelCooldowns.delete(modelId);
      return false;
    }
    return true;
  }

  getModelCooldownRemainingSec(modelId) {
    const until = this.modelCooldowns.get(modelId) || 0;
    return Math.max(0, Math.ceil((until - Date.now()) / 1000));
  }

  setModelCooldown(modelId, durationMs = APP_CONSTANTS.AI_COOLDOWN_MS, apiKey = '') {
    const safeMs = Math.max(APP_CONSTANTS.AI_COOLDOWN_MS, Number(durationMs) || APP_CONSTANTS.AI_COOLDOWN_MS);
    this.modelCooldowns.set(modelId, Date.now() + safeMs);
    this._ensureCooldownTicker(apiKey);
  }

  _ensureCooldownTicker(apiKey = '') {
    if (this._cooldownTicker) return;
    this._cooldownTicker = setInterval(() => {
      const now = Date.now();
      let expiredAny = false;
      for (const [id, until] of this.modelCooldowns.entries()) {
        if (until <= now) {
          this.modelCooldowns.delete(id);
          expiredAny = true;
        }
      }
      if (this.modelCooldowns.size === 0) {
        clearInterval(this._cooldownTicker);
        this._cooldownTicker = null;
        if (apiKey) this.emitStatus(apiKey);
      } else if (expiredAny || this.areAllFreeModelsCoolingDown()) {
        if (apiKey) this.emitStatus(apiKey);
      }
    }, 1000);
  }

  areAllFreeModelsCoolingDown() {
    return this._buildCandidateQueue(2, this.lastUsedModel).length === 0;
  }

  getMinCooldownRemainingSec() {
    let minSec = Infinity;
    for (const id of this.modelCooldowns.keys()) {
      const rem = this.getModelCooldownRemainingSec(id);
      if (rem > 0 && rem < minSec) minSec = rem;
    }
    return minSec === Infinity ? 0 : minSec;
  }

  resetCooldown(apiKey = '') {
    this.modelCooldowns.clear();
    clearInterval(this._cooldownTicker);
    this._cooldownTicker = null;
    this.emitStatus(apiKey);
  }

  /**
   * 상단 좌측 AI 상태 뱃지 투명성 갱신
   */
  emitStatus(apiKey, override = null) {
    if (override) {
      this.onStatusChange(override);
      return;
    }

    const cleanKey = String(apiKey || '').trim();
    if (!cleanKey) {
      this.keyValidated = false;
      this.onStatusChange({ state: 'no_key', label: '키 미설정', remainSec: 0 });
      return;
    }
    if (!this.keyValidated) {
      this.onStatusChange({ state: 'no_key', label: '키 미검증', remainSec: 0 });
      return;
    }
    if (this.areAllFreeModelsCoolingDown()) {
      const remainSec = this.getMinCooldownRemainingSec();
      this.onStatusChange({ state: 'resting', label: `휴식 모드(로컬 ${remainSec}s)`, remainSec });
      return;
    }

    const activeId = this._pickDisplayReadyModel();
    const tierNum = getFreeModelTier(activeId) === 'deep' ? 3 : 2;
    this.onStatusChange({
      state: 'ready',
      label: `${tierNum}순위 ${shortModelLabel(activeId)}`,
      remainSec: 0
    });
  }

  _pickDisplayReadyModel() {
    if (this.lastUsedModel && isAllowedFreeChatModel(this.lastUsedModel) && !this.isModelInCooldown(this.lastUsedModel)) {
      return this.lastUsedModel;
    }
    const availLight = this.lightPool.find(m => !this.isModelInCooldown(m.id));
    if (availLight) return availLight.id;
    const availDeep = this.deepPool.find(m => !this.isModelInCooldown(m.id));
    if (availDeep) return availDeep.id;
    return APP_CONSTANTS.DEFAULT_MODEL;
  }

  _buildFallbackResult(reason, personality) {
    const picked = pickFallbackDialogue(reason, personality);
    return {
      text: picked.text,
      pose: picked.pose || 'idle',
      expr: picked.expr || 'smile',
      motion: null,
      tier: 1,
      modelUsed: null,
      isFallback: true,
      reason
    };
  }

  _pushHistory(role, text) {
    const clean = String(text || '').trim();
    if (!clean) return;
    this.history.push({ role, text: clean, ts: Date.now(), parts: [{ text: clean }] });
    if (this.history.length > APP_CONSTANTS.MAX_HISTORY_TURNS) {
      const overflow = this.history.length - APP_CONSTANTS.MAX_HISTORY_TURNS;
      const dropped = this.history.slice(0, overflow);
      this._compressOldTurnsIntoSummary(dropped);
      this.history = this.history.slice(overflow);
    }
    this._savePersistentMemory();
  }

  /**
   * 2단계: GET /v1beta/models 조회 후 무료 화이트리스트(LIGHT_POOL + DEEP_POOL)만 동적 구성
   */
  async fetchAvailableModels(rawApiKey) {
    const fmt = validateApiKeyFormat(rawApiKey);
    if (!fmt.ok) {
      return { ok: false, step: 1, badge: fmt.badge, message: fmt.message, models: [], lightPool: [], deepPool: [] };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { ok: false, step: 2, badge: 'network', message: '오프라인 상태입니다. 인터넷 연결을 확인해 주세요.', models: [], lightPool: [], deepPool: [] };
    }

    const cleanKey = fmt.key;
    const url = `${BASE_API}/models?key=${encodeURIComponent(cleanKey)}&pageSize=100`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), APP_CONSTANTS.AI_TIMEOUT_MS);

    try {
      const res = await fetch(url, { method: 'GET', signal: controller.signal });
      clearTimeout(timer);

      if (res.status === 429) {
        return { ok: false, step: 2, badge: 'quota', message: '할당량 초과(429) 상태입니다. 잠시 후 다시 시도해 주세요.', models: [], lightPool: [], deepPool: [] };
      }
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        this.keyValidated = false;
        this.emitStatus(cleanKey);
        return { ok: false, step: 2, badge: 'invalid', message: `잘못된 API 키이거나 접근 권한이 없습니다. (HTTP ${res.status})`, models: [], lightPool: [], deepPool: [] };
      }
      if (!res.ok) {
        return { ok: false, step: 2, badge: 'network', message: `모델 목록 조회 실패 (HTTP ${res.status})`, models: [], lightPool: [], deepPool: [] };
      }

      const json = await res.json();
      const rawList = Array.isArray(json?.models) ? json.models : [];

      const candidates = rawList
        .filter(m => {
          const methods = Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
          if (!methods.includes('generateContent')) return false;
          const id = String(m?.name || '').replace(/^models\//, '');
          return isAllowedFreeChatModel(id);
        })
        .map(m => ({
          id: String(m.name).replace(/^models\//, ''),
          displayName: String(m.displayName || '').trim()
        }));

      const partitioned = partitionAndSortFreeModels(candidates);
      this.lightPool = partitioned.light;
      this.deepPool = partitioned.deep;
      this.availableModels = partitioned.all;

      if (partitioned.all.length === 0) {
        return {
          ok: false,
          step: 2,
          badge: 'invalid',
          message: '이 키로 사용할 수 있는 무료 채팅 모델이 없습니다.',
          models: [],
          lightPool: [],
          deepPool: []
        };
      }

      return {
        ok: true,
        step: 2,
        badge: 'loaded',
        models: partitioned.all,
        lightPool: partitioned.light,
        deepPool: partitioned.deep,
        message: `무료 모델 ${partitioned.all.length}개 불러옴 (경량 ${partitioned.light.length} · 심화 ${partitioned.deep.length})`
      };
    } catch (err) {
      clearTimeout(timer);
      return {
        ok: false,
        step: 2,
        badge: 'network',
        message: err?.name === 'AbortError' ? '모델 목록 조회 시간 초과 (8초)' : '네트워크 오류로 모델 목록을 불러오지 못했습니다.',
        models: [],
        lightPool: [],
        deepPool: []
      };
    }
  }

  /**
   * 3단계: 선택된 무료 모델로 실제 경량 생성 핑 테스트 (maxOutputTokens: 8)
   * - 유료 전용 모델은 호출 자체를 원천 차단
   */
  async pingSelectedModel(rawApiKey, model = APP_CONSTANTS.DEFAULT_MODEL) {
    const fmt = validateApiKeyFormat(rawApiKey);
    if (!fmt.ok) {
      return { ok: false, step: 1, badge: fmt.badge, message: fmt.message };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { ok: false, step: 3, badge: 'network', message: '오프라인 상태입니다.' };
    }

    const cleanKey = fmt.key;
    const cleanModel = String(model || APP_CONSTANTS.DEFAULT_MODEL).trim() || APP_CONSTANTS.DEFAULT_MODEL;
    if (!isAllowedFreeChatModel(cleanModel)) {
      return {
        ok: false,
        step: 3,
        badge: 'invalid',
        message: `유료 전용 또는 비대화 모델('${cleanModel}')은 과금 방지를 위해 차단됩니다.`
      };
    }

    const url = `${BASE_API}/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), APP_CONSTANTS.AI_TIMEOUT_MS);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: 'ok' }] }],
          generationConfig: { maxOutputTokens: 8 }
        })
      });
      clearTimeout(timer);

      if (res.status === 429 || res.status === 503) {
        const bodyTxt = await res.text().catch(() => '');
        const delayMs = parseRetryDelayMs(res, bodyTxt);
        this.setModelCooldown(cleanModel, delayMs, cleanKey);
        return {
          ok: false,
          step: 3,
          badge: 'quota',
          message: `'${cleanModel}' 할당량 초과(429): ${Math.ceil(delayMs / 1000)}초 쿨다운 등록 (다른 무료 모델로 자동 순환 가능)`
        };
      }
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        this.keyValidated = false;
        this.emitStatus(cleanKey);
        return { ok: false, step: 3, badge: 'invalid', message: `잘못된 API 키 또는 권한 거부 (HTTP ${res.status})` };
      }
      if (res.status === 404) {
        return { ok: false, step: 3, badge: 'invalid', message: `모델 '${cleanModel}'을(를) 찾을 수 없습니다 (HTTP 404).` };
      }
      if (!res.ok) {
        return { ok: false, step: 3, badge: 'network', message: `생성 테스트 실패 (HTTP ${res.status})` };
      }

      this.keyValidated = true;
      this.modelCooldowns.delete(cleanModel);
      this.lastUsedModel = cleanModel;
      this.emitStatus(cleanKey);
      return {
        ok: true,
        step: 3,
        badge: 'valid',
        model: cleanModel,
        message: `연결 검증 완료 (${cleanModel})`
      };
    } catch (err) {
      clearTimeout(timer);
      return {
        ok: false,
        step: 3,
        badge: 'network',
        message: err?.name === 'AbortError' ? '응답 시간 초과 (8초)' : '네트워크 연결에 실패했습니다.'
      };
    }
  }

  /**
   * 3단계 통합 API 키 유효성 검증 + 무료 모델 전체 로드
   */
  async validateApiKeyAndLoadModels(apiKey, preferredModel = APP_CONSTANTS.DEFAULT_MODEL) {
    const fmt = validateApiKeyFormat(apiKey);
    if (!fmt.ok) {
      this.keyValidated = false;
      this.emitStatus('');
      return { ok: false, step: 1, badge: fmt.badge, models: [], selectedModel: APP_CONSTANTS.DEFAULT_MODEL, message: fmt.message };
    }

    const listRes = await this.fetchAvailableModels(fmt.key);
    if (!listRes.ok) {
      return {
        ok: false,
        step: listRes.step,
        badge: listRes.badge,
        models: [],
        selectedModel: APP_CONSTANTS.DEFAULT_MODEL,
        message: listRes.message
      };
    }

    const models = listRes.models;
    const defId = APP_CONSTANTS.DEFAULT_MODEL;
    let selectedModel = defId;
    if (preferredModel && isAllowedFreeChatModel(preferredModel) && models.some(m => m.id === preferredModel)) {
      selectedModel = preferredModel;
    } else if (models.some(m => m.id === defId)) {
      selectedModel = defId;
    } else {
      selectedModel = models[0].id;
    }

    const pingRes = await this.pingSelectedModel(fmt.key, selectedModel);
    if (!pingRes.ok) {
      return {
        ok: false,
        step: 3,
        badge: pingRes.badge,
        models,
        selectedModel,
        message: pingRes.message
      };
    }

    return {
      ok: true,
      step: 3,
      badge: 'valid',
      models,
      selectedModel,
      message: `유효함 (무료 모델 ${models.length}개 사용 가능 · ${selectedModel} 응답 확인)`
    };
  }

  _buildSearchFallbackResult(reason) {
    const remainSec = Math.max(10, this.getMinCooldownRemainingSec() || 60);
    let text = '실시간 검색 서버 응답이 지연돼서 정보를 못 가져왔어. 잠시 후 다시 물어봐 줄래?';
    if (reason === 'rate_limit') {
      text = `미안해, 지금 무료 검색 모델들의 사용량이 모두 다 차서 실시간 정보를 못 가져왔어. 약 ${remainSec}초 뒤에 다시 물어봐 줄래?`;
    } else if (reason === 'no_key') {
      text = '실시간 검색을 하려면 옵션에서 Google AI Studio API 키를 먼저 확인해 줘야 해.';
    } else if (reason === 'offline') {
      text = '지금 인터넷 연결이 끊겨 있어서 실시간 정보를 검색할 수 없어. 연결되면 바로 찾아줄게!';
    }
    return {
      text,
      pose: 'idle',
      expr: 'shy',
      motion: null,
      tier: 3,
      modelUsed: null,
      isFallback: true,
      reason
    };
  }

  /**
   * 실시간 Google Search Grounding 전용 전체 무료 Gemini 버전 순환 큐
   * - gemma-* 등 검색 미지원 모델 원천 제외
   * - deepPool -> lightPool -> 표준 무료 검색 지원 Gemini 버전 전체 순회 (429/미지원 시 다음 버전 자동 전환)
   */
  _buildSearchCandidateQueue(preferredModel) {
    const rawOrder = [
      ...this.deepPool.map(m => m.id),
      ...this.lightPool.map(m => m.id),
      'gemini-2.5-flash',
      'gemini-2.5-flash-lite',
      'gemini-2.0-flash'
    ];

    const pref = isAllowedFreeChatModel(preferredModel) ? preferredModel : null;
    if (pref && !pref.toLowerCase().startsWith('gemma-') && getFreeModelTier(pref) === 'deep') {
      rawOrder.unshift(pref);
    }

    const queue = [];
    const seen = new Set();
    for (const id of rawOrder) {
      if (!id) continue;
      const low = id.toLowerCase();
      // gemma 계열 및 이미 google_search 미지원 판명 모델 제외
      if (low.startsWith('gemma-')) continue;
      if (!isAllowedFreeChatModel(id)) continue;
      if (seen.has(low)) continue;
      if (this.searchUnsupportedModels.has(id)) continue;
      if (this.isModelInCooldown(id)) continue;
      seen.add(low);
      queue.push(id);
    }
    return queue;
  }

  /**
   * 2순위 / 3순위용 가용 무료 모델 전체 순환 큐 생성
   * - 최신/선택 모델이 429 한도 초과되더라도 사용 가능한 모든 무료 모델(flash-lite · flash · gemma-3/4)을 끝까지 순환
   */
  _buildCandidateQueue(tier, preferredModel) {
    const defaultLightFallbacks = [
      'gemini-2.5-flash-lite',
      'gemini-2.0-flash-lite',
      'gemma-3-27b-it',
      'gemma-3-12b-it',
      'gemma-3-4b-it'
    ];
    const defaultDeepFallbacks = [
      'gemini-2.5-flash',
      'gemini-2.0-flash'
    ];

    const lightIds = [
      ...this.lightPool.map(m => m.id),
      ...defaultLightFallbacks
    ];
    const deepIds = [
      ...this.deepPool.map(m => m.id),
      ...defaultDeepFallbacks
    ];

    const pref = isAllowedFreeChatModel(preferredModel) ? preferredModel : null;
    const prefTier = pref ? getFreeModelTier(pref) : null;

    const primary = tier === 3 ? deepIds.slice() : lightIds.slice();
    const secondary = tier === 3 ? lightIds.slice() : deepIds.slice();

    // 사용자가 선택한 무료 모델이 현재 티어에 속하고 쿨다운이 아니면 최우선 배치
    if (pref && !this.isModelInCooldown(pref) && ((tier === 2 && prefTier === 'light') || (tier === 3 && prefTier === 'deep'))) {
      const idx = primary.indexOf(pref);
      if (idx > 0) primary.splice(idx, 1);
      if (idx !== 0) primary.unshift(pref);
    }

    // 1차 풀 전체 + 2차(보조) 풀 전체 중 쿨다운이 아닌 모든 가용 무료 모델 순회
    const queue = [];
    const seen = new Set();
    for (const id of [...primary, ...secondary]) {
      if (!id) continue;
      const low = id.toLowerCase();
      if (!isAllowedFreeChatModel(id)) continue;
      if (seen.has(low)) continue;
      if (this.isModelInCooldown(id)) continue;
      seen.add(low);
      queue.push(id);
    }

    return queue;
  }

  /**
   * 단일 모델 생성 호출 (gemma-4의 system_instruction 호환 + Google Search Grounding 지원)
   */
  async _callSingleModel({ modelId, apiKey, systemPrompt, contents, maxOutputTokens, temperature, enableGoogleSearch = false }) {
    const url = `${BASE_API}/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const controller = new AbortController();
    const timeoutMs = enableGoogleSearch ? 16000 : APP_CONSTANTS.AI_TIMEOUT_MS;
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const isGemma = modelId.toLowerCase().startsWith('gemma-');
    let body;
    if (isGemma) {
      // gemma 계열: system_instruction 미지원 + user/model 엄격 교대(첫 턴 user) 보정
      const normalized = [];
      for (const c of contents) {
        if (!c || (c.role !== 'user' && c.role !== 'model')) continue;
        const txtParts = (c.parts || []).filter(p => typeof p?.text === 'string' && p.text.trim());
        if (txtParts.length === 0) continue;
        if (normalized.length === 0 && c.role !== 'user') continue;
        const prev = normalized[normalized.length - 1];
        if (prev && prev.role === c.role) {
          prev.parts = [...prev.parts, ...txtParts];
        } else {
          normalized.push({ role: c.role, parts: txtParts.slice() });
        }
      }
      if (normalized.length > 0) {
        const last = normalized[normalized.length - 1];
        if (last.role === 'user') {
          last.parts = [{ text: `[지침]\n${systemPrompt}\n\n[대화]\n` }, ...last.parts];
        }
      }
      body = {
        contents: normalized.length > 0 ? normalized : contents,
        generationConfig: { temperature, maxOutputTokens }
      };
    } else {
      body = {
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: { temperature, maxOutputTokens }
      };
      if (enableGoogleSearch) {
        body.tools = [{ google_search: {} }];
      }
    }

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify(body)
      });
      clearTimeout(timer);

      if (res.status === 429 || res.status === 503) {
        const bodyTxt = await res.text().catch(() => '');
        return { kind: 'cooldown', status: res.status, delayMs: parseRetryDelayMs(res, bodyTxt) };
      }
      if (res.status === 404) {
        return { kind: 'not_found', status: 404 };
      }
      if (res.status === 401 || res.status === 403) {
        return { kind: 'auth_error', status: res.status };
      }
      if (res.status === 400) {
        const errTxt = await res.text().catch(() => '');
        if (/API_KEY_INVALID|API key not valid/i.test(errTxt)) {
          return { kind: 'auth_error', status: 400 };
        }
        if (enableGoogleSearch) {
          // 해당 모델이 google_search 도구를 지원하지 않거나 파라미터 불일치 -> 다음 버전으로 순환
          return { kind: 'search_unsupported', status: 400, detail: errTxt.slice(0, 160) };
        }
        return { kind: 'bad_request', status: 400, detail: errTxt.slice(0, 160) };
      }
      if (!res.ok) {
        return { kind: 'cooldown', status: res.status, delayMs: APP_CONSTANTS.AI_COOLDOWN_MS };
      }

      const json = await res.json();
      const cand = json?.candidates?.[0];
      const parts = Array.isArray(cand?.content?.parts) ? cand.content.parts : [];
      // thinking 모델의 내부 추론(thought: true) 파트는 제외하고 실제 답변 텍스트만 추출
      const rawText = parts
        .filter(p => p && !p.thought && typeof p.text === 'string')
        .map(p => p.text)
        .join(' ')
        .trim();
      if (!rawText) {
        return { kind: 'empty', status: 200 };
      }
      const gm = cand?.groundingMetadata;
      const grounded = Boolean(gm?.webSearchQueries?.length || gm?.groundingChunks?.length);
      return { kind: 'ok', rawText, grounded };
    } catch (err) {
      clearTimeout(timer);
      if (err && err.name === 'AbortError') return { kind: 'timeout' };
      return { kind: 'network' };
    }
  }

  /**
   * 2순위(경량 풀) / 3순위(심화 풀) 지능형 대화 및 비전 호출 + 모델별 429 자동 순환
   */
  async sendMessage({
    userText,
    imageBase64 = null,
    imageMimeType = 'image/jpeg',
    apiKey = '',
    model = APP_CONSTANTS.DEFAULT_MODEL,
    character,
    personality = 'innocent',
    memoryContext = '',
    forceTier = null,
    enableGoogleSearch = false
  }) {
    const cleanKey = String(apiKey || '').trim();

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return enableGoogleSearch
        ? this._buildSearchFallbackResult('offline')
        : this._buildFallbackResult('offline', personality);
    }
    if (!cleanKey) {
      this.emitStatus('');
      return enableGoogleSearch
        ? this._buildSearchFallbackResult('no_key')
        : this._buildFallbackResult('no_key', personality);
    }

    // 2순위 vs 3순위 자동 판별 (실시간 검색 요청 시 자동 3순위 + Google Search Grounding)
    const useSearch = Boolean(enableGoogleSearch) && !imageBase64;
    const tier = useSearch
      ? 3
      : (forceTier || classifyConversationTier(userText, {
        hasImage: Boolean(imageBase64),
        lastTier: this.lastTier
      }));

    const includeMotionSchema = tier === 3 && !imageBase64 && !useSearch && needsMotionSchema(userText);
    const compressedMem = this.getCompressedMemoryPrompt();
    const combinedMemory = [memoryContext, compressedMem].filter(Boolean).join('\n');
    const nowStr = new Date().toLocaleString('ko-KR', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
    const searchDirective = useSearch
      ? `\n[실시간 검색 필수 지침]\n- 현재 시각: ${nowStr}\n- 반드시 Google 검색 도구를 사용해 실제 최신 사실을 확인한 뒤 대답해.\n- 확인된 핵심 정보(날씨 수치, 주요 뉴스 헤드라인, 최신 시세/경기 결과 등)를 정확하고 명확하게 2~4문장의 한국어 구어체로 알려줘.\n- URL, 마크다운 기호, 출처 번호([1] 등)는 절대 넣지 말고, 검색되지 않은 내용을 지어내거나 엉뚱한 잡담으로 넘기지 마.`
      : `\n[현재 시각] ${nowStr}`;

    const systemPrompt = buildCharacterSystemPrompt(
      character,
      personality,
      combinedMemory,
      { tier, includeMotionSchema }
    ) + searchDirective;

    // 실시간 검색 시 불필요한 긴 과거 잡담이 검색 정확도를 방해하지 않도록 최근 6턴만 전달
    const historyLimit = useSearch
      ? 6
      : (tier === 3 ? APP_CONSTANTS.MAX_HISTORY_TURNS : APP_CONSTANTS.LIGHT_HISTORY_TURNS);
    const recentHistory = this.history.slice(-historyLimit).map(h => ({
      role: h.role,
      parts: h.parts || [{ text: h.text || '' }]
    }));

    const userParts = [];
    if (userText) userParts.push({ text: userText });
    if (imageBase64) {
      userParts.push({
        inline_data: {
          mime_type: imageMimeType,
          data: imageBase64
        }
      });
    }

    const contents = [
      ...recentHistory,
      { role: 'user', parts: userParts }
    ];

    const maxOutputTokens = useSearch ? 1024 : (tier === 3 ? 560 : 160);
    const temperature = useSearch ? 0.35 : (tier === 3 ? 0.8 : 0.78);
    const candidates = useSearch
      ? this._buildSearchCandidateQueue(model)
      : this._buildCandidateQueue(tier, model);

    // 모든 무료 모델이 쿨다운 상태 -> 검색이면 정직한 안내, 일반 대화면 1순위 로컬 20종 폴백
    if (candidates.length === 0) {
      this.emitStatus(cleanKey);
      return useSearch
        ? this._buildSearchFallbackResult('rate_limit')
        : this._buildFallbackResult('rate_limit', personality);
    }

    let lastFailReason = 'rate_limit';

    // 가용 모델 목록 순회 (429/503 또는 google_search 미지원 400 시 다음 무료 Gemini 버전으로 자동 전환)
    for (const modelId of candidates) {
      const attempt = await this._callSingleModel({
        modelId,
        apiKey: cleanKey,
        systemPrompt,
        contents,
        maxOutputTokens,
        temperature,
        enableGoogleSearch: useSearch
      });

      if (attempt.kind === 'ok') {
        const parsed = parseEmotionTags(attempt.rawText);
        const histUserText = imageBase64
          ? `${userText || '이 사진 봐줘'} (사진 첨부)`
          : userText;
        this._pushHistory('user', histUserText);
        this._pushHistory('model', parsed.text);

        this.keyValidated = true;
        // 실시간 검색이나 심화 턴 성공 후에도 다음 간단한 질문이 3순위에 고정되지 않도록 실제 사용 모델 티어로 갱신
        const actualTier = getFreeModelTier(modelId) === 'deep' ? 3 : 2;
        this.lastTier = useSearch ? 2 : actualTier;
        this.lastUsedModel = modelId;
        this.emitStatus(cleanKey, {
          state: 'ready',
          label: useSearch
            ? `검색 ${shortModelLabel(modelId)}`
            : `${actualTier}순위 ${shortModelLabel(modelId)}`,
          remainSec: 0
        });

        return {
          text: parsed.text,
          pose: parsed.pose,
          expr: parsed.expr,
          motion: parsed.motion || null,
          tier,
          modelUsed: modelId,
          grounded: Boolean(attempt.grounded),
          isFallback: false,
          reason: null
        };
      }

      if (attempt.kind === 'cooldown') {
        this.setModelCooldown(modelId, attempt.delayMs, cleanKey);
        lastFailReason = 'rate_limit';
        continue;
      }

      if (attempt.kind === 'search_unsupported') {
        // 이 모델 버전은 google_search 미지원 -> 도구 없이 엉뚱한 대답하지 말고 즉시 다음 Gemini 버전으로 순환
        this.searchUnsupportedModels.add(modelId);
        lastFailReason = 'timeout';
        continue;
      }

      if (attempt.kind === 'bad_request' || attempt.kind === 'empty') {
        lastFailReason = 'timeout';
        continue;
      }

      if (attempt.kind === 'not_found') {
        // 미지원 모델은 5분간 제외하고 다음 후보로 이동
        this.setModelCooldown(modelId, 300000, cleanKey);
        lastFailReason = 'rate_limit';
        continue;
      }

      if (attempt.kind === 'auth_error') {
        this.keyValidated = false;
        this.emitStatus(cleanKey);
        return useSearch
          ? this._buildSearchFallbackResult('no_key')
          : this._buildFallbackResult('no_key', personality);
      }

      if (attempt.kind === 'timeout') {
        lastFailReason = 'timeout';
        continue;
      }

      if (attempt.kind === 'network') {
        lastFailReason = (typeof navigator !== 'undefined' && navigator.onLine === false) ? 'offline' : 'timeout';
        break;
      }
    }

    // 모든 후보 소진 -> 검색 요청은 잡담 대신 정직한 검색 한도/실패 안내, 일반 대화는 1순위 로컬 20종 폴백
    this.emitStatus(cleanKey);
    return useSearch
      ? this._buildSearchFallbackResult(lastFailReason)
      : this._buildFallbackResult(lastFailReason, personality);
  }

  /**
   * 2중 실시간 검색(Tavily 1순위 -> Cloudflare 2순위) 결과의 세희 구어체 내부 요약 브리핑
   * - 원본 JSON/HTML/코드/URL 직접 발화 원천 차단
   * - 무료 Gemini 전 모델 순환으로 세희 페르소나 자연어 요약 생성
   * - Gemini 전 모델 소진/키 미입력 시에도 정제된 핵심 팩트만 구어체로 안전 폴백
   */
  async summarizeSearchResults({
    userText,
    searchResult,
    apiKey = '',
    model = APP_CONSTANTS.DEFAULT_MODEL,
    character,
    personality = 'innocent',
    memoryContext = ''
  }) {
    if (!searchResult || !searchResult.ok || !searchResult.factContext) {
      const reason = searchResult?.reason === 'offline' ? 'offline' : 'search_failed';
      const msg = reason === 'offline'
        ? '지금 인터넷 연결이 끊겨 있어서 최신 정보를 찾아볼 수 없어. 연결되면 바로 알려줄게!'
        : '미안해, 지금 실시간 검색에서 정확한 정보를 가져오지 못했어. 잠시 뒤에 다시 물어봐 줄래?';
      return {
        text: msg,
        pose: 'idle',
        expr: 'shy',
        motion: null,
        tier: 2,
        modelUsed: null,
        searchSource: null,
        isFallback: true,
        reason
      };
    }

    const sourceTag = searchResult.source === 'tavily' ? 'Tavily' : 'CF';
    const cleanKey = String(apiKey || '').trim();
    const fallbackFactText = sanitizeSpokenText(searchResult.cleanFallbackSummary || searchResult.answer || '');

    const buildSafeFactFallback = () => {
      const body = fallbackFactText
        ? `찾아본 핵심 내용이야. ${fallbackFactText}`
        : '최신 정보를 찾긴 했는데, 지금 정리가 조금 어렵네. 잠시 후에 다시 물어봐 줄래?';
      return {
        text: sanitizeSpokenText(body),
        pose: 'idle',
        expr: 'smile',
        motion: null,
        tier: 2,
        modelUsed: null,
        searchSource: searchResult.source,
        isFallback: true,
        reason: 'summary_local_fallback'
      };
    };

    if (!cleanKey || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      return buildSafeFactFallback();
    }

    const nowStr = new Date().toLocaleString('ko-KR', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
    const compressedMem = this.getCompressedMemoryPrompt();
    const combinedMemory = [memoryContext, compressedMem].filter(Boolean).join('\n');

    const summaryDirective =
      `\n[실시간 검색 요약 지침]\n` +
      `- 현재 시각: ${nowStr}\n` +
      `- 아래 [실시간 검색 팩트]만 근거로 사용자 질문에 정확하고 친절하게 대답해.\n` +
      `- 음성으로 듣기 자연스러운 세희 특유의 한국어 구어체(2~4문장)로 핵심 수치·날짜·사실만 깔끔하게 요약해.\n` +
      `- URL, JSON, 코드블록, HTML, 마크다운 기호, 출처 번호([1] 등)는 절대 출력하지 마.\n` +
      `- 팩트에 없는 내용을 지어내지 말고, 확인된 내용 중심으로 정확히 말해.\n` +
      `\n[실시간 검색 팩트 (${sourceTag})]\n${searchResult.factContext}`;

    const systemPrompt = buildCharacterSystemPrompt(
      character,
      personality,
      combinedMemory,
      { tier: 2, includeMotionSchema: false }
    ) + summaryDirective;

    const recentHistory = this.history.slice(-4).map(h => ({
      role: h.role,
      parts: h.parts || [{ text: h.text || '' }]
    }));
    const contents = [
      ...recentHistory,
      { role: 'user', parts: [{ text: userText }] }
    ];

    // 가용한 모든 무료 Gemini 모델 순환 (2순위 경량 -> 3순위 심화 -> Gemma-3/4까지 끝까지 시도)
    const candidates = this._buildCandidateQueue(2, model);
    for (const modelId of candidates) {
      const attempt = await this._callSingleModel({
        modelId,
        apiKey: cleanKey,
        systemPrompt,
        contents,
        maxOutputTokens: 480,
        temperature: 0.4,
        enableGoogleSearch: false
      });

      if (attempt.kind === 'ok') {
        const parsed = parseEmotionTags(attempt.rawText);
        const safeText = sanitizeSpokenText(parsed.text);
        if (!safeText) continue;

        this._pushHistory('user', userText);
        this._pushHistory('model', safeText);

        this.keyValidated = true;
        this.lastTier = 2;
        this.lastUsedModel = modelId;
        this.emitStatus(cleanKey, {
          state: 'ready',
          label: `검색(${sourceTag}) ${shortModelLabel(modelId)}`,
          remainSec: 0
        });

        return {
          text: safeText,
          pose: parsed.pose,
          expr: parsed.expr,
          motion: null,
          tier: 2,
          modelUsed: modelId,
          searchSource: searchResult.source,
          isFallback: false,
          reason: null
        };
      }

      if (attempt.kind === 'cooldown') {
        this.setModelCooldown(modelId, attempt.delayMs, cleanKey);
        continue;
      }
      if (attempt.kind === 'not_found') {
        this.setModelCooldown(modelId, 300000, cleanKey);
        continue;
      }
      if (attempt.kind === 'auth_error') {
        this.keyValidated = false;
        this.emitStatus(cleanKey);
        return buildSafeFactFallback();
      }
      if (attempt.kind === 'network') {
        break;
      }
    }

    this.emitStatus(cleanKey);
    return buildSafeFactFallback();
  }

  chat(params) {
    return this.sendMessage(params);
  }

  analyzeImage(params) {
    return this.sendMessage({ ...params, forceTier: 3 });
  }
}
