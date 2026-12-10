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

  text = text
    .replace(/\[\s*(?:POSE|EXPR)\s*:\s*[A-Za-z0-9_]+\s*\]/gi, '')
    .replace(/```(?:json)?[\s\S]*?```/gi, '')
    .replace(/\*\*/g, '')
    .replace(/^\s*[-*•]\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim();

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
  }

  return Math.max(APP_CONSTANTS.AI_COOLDOWN_MS, Math.ceil(sec * 1000));
}

export class GeminiAIClient {
  constructor({ onStatusChange } = {}) {
    this.onStatusChange = onStatusChange || (() => {});
    this.history = []; // 최대 6턴 저장 (2순위=최근 4턴, 3순위=최근 6턴 슬라이스)
    this.keyValidated = false;

    // 무료 허용 모델 동적 풀
    this.lightPool = [];      // 2순위 경량 풀 [{ id, displayName, tier: 'light' }]
    this.deepPool = [];       // 3순위 심화 풀 [{ id, displayName, tier: 'deep' }]
    this.availableModels = []; // 전체 무료 허용 모델 (lightPool + deepPool)

    // 모델별 개별 쿨다운 맵 (modelId -> cooldownUntilMs)
    this.modelCooldowns = new Map();
    this._cooldownTicker = null;

    // 최근 사용 상태
    this.lastTier = 2;
    this.lastUsedModel = APP_CONSTANTS.DEFAULT_MODEL;
  }

  clearHistory() {
    this.history = [];
    this.lastTier = 2;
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
    const allIds = this.availableModels.length > 0
      ? this.availableModels.map(m => m.id)
      : [APP_CONSTANTS.DEFAULT_MODEL];
    return allIds.length > 0 && allIds.every(id => this.isModelInCooldown(id));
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
    this.history.push({ role, parts: [{ text }] });
    if (this.history.length > APP_CONSTANTS.MAX_HISTORY_TURNS) {
      this.history = this.history.slice(-APP_CONSTANTS.MAX_HISTORY_TURNS);
    }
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

  /**
   * 2순위 / 3순위용 가용 무료 모델 순환 큐 생성 (1회 순회, 무한 루프 방지)
   */
  _buildCandidateQueue(tier, preferredModel) {
    const lightIds = this.lightPool.length > 0
      ? this.lightPool.map(m => m.id)
      : [APP_CONSTANTS.DEFAULT_MODEL];
    const deepIds = this.deepPool.length > 0
      ? this.deepPool.map(m => m.id)
      : [];

    const pref = isAllowedFreeChatModel(preferredModel) ? preferredModel : null;
    const prefTier = pref ? getFreeModelTier(pref) : null;

    const primary = tier === 3
      ? (deepIds.length > 0 ? deepIds.slice() : lightIds.slice())
      : lightIds.slice();
    const secondary = tier === 3
      ? (deepIds.length > 0 ? lightIds.slice() : [])
      : deepIds.slice();

    // 사용자가 선택한 무료 모델이 현재 티어에 속하면 최우선 배치
    if (pref && ((tier === 2 && prefTier === 'light') || (tier === 3 && prefTier === 'deep'))) {
      const idx = primary.indexOf(pref);
      if (idx > 0) primary.splice(idx, 1);
      if (idx !== 0) primary.unshift(pref);
    }

    // 1차 풀의 비쿨다운 모델 전체 + 모두 소진 시 보조 풀 가용 모델 1개만 시도
    const queue = [];
    const seen = new Set();
    for (const id of primary) {
      if (!seen.has(id) && !this.isModelInCooldown(id)) {
        seen.add(id);
        queue.push(id);
      }
    }
    const fallbackOne = secondary.find(id => !seen.has(id) && !this.isModelInCooldown(id));
    if (fallbackOne) {
      seen.add(fallbackOne);
      queue.push(fallbackOne);
    }

    return queue;
  }

  /**
   * 단일 모델 생성 호출 (gemma-4의 system_instruction 호환 처리 포함)
   */
  async _callSingleModel({ modelId, apiKey, systemPrompt, contents, maxOutputTokens, temperature }) {
    const url = `${BASE_API}/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), APP_CONSTANTS.AI_TIMEOUT_MS);

    const isGemma = modelId.toLowerCase().startsWith('gemma-');
    let body;
    if (isGemma) {
      // gemma 계열은 system_instruction 미지원 환경에 대비해 첫 user 메시지에 지침을 인라인 결합
      const mergedContents = contents.map((c, idx) => {
        if (idx === contents.length - 1 && c.role === 'user') {
          return {
            role: 'user',
            parts: [{ text: `[지침]\n${systemPrompt}\n\n[대화]\n` }, ...c.parts]
          };
        }
        return c;
      });
      body = {
        contents: mergedContents,
        generationConfig: { temperature, maxOutputTokens }
      };
    } else {
      body = {
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: { temperature, maxOutputTokens }
      };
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
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        return { kind: 'auth_error', status: res.status };
      }
      if (!res.ok) {
        return { kind: 'cooldown', status: res.status, delayMs: APP_CONSTANTS.AI_COOLDOWN_MS };
      }

      const json = await res.json();
      const rawText = json?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join(' ').trim();
      if (!rawText) {
        return { kind: 'empty', status: 200 };
      }
      return { kind: 'ok', rawText };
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
    forceTier = null
  }) {
    const cleanKey = String(apiKey || '').trim();

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return this._buildFallbackResult('offline', personality);
    }
    if (!cleanKey) {
      this.emitStatus('');
      return this._buildFallbackResult('no_key', personality);
    }

    // 2순위 vs 3순위 자동 판별
    const tier = forceTier || classifyConversationTier(userText, {
      hasImage: Boolean(imageBase64),
      lastTier: this.lastTier
    });

    const includeMotionSchema = tier === 3 && !imageBase64 && needsMotionSchema(userText);
    const systemPrompt = buildCharacterSystemPrompt(
      character,
      personality,
      tier === 3 ? memoryContext : '',
      { tier, includeMotionSchema }
    );

    const historyLimit = tier === 3 ? APP_CONSTANTS.MAX_HISTORY_TURNS : APP_CONSTANTS.LIGHT_HISTORY_TURNS;
    const recentHistory = this.history.slice(-historyLimit);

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

    const maxOutputTokens = tier === 3 ? 560 : 160;
    const temperature = tier === 3 ? 0.8 : 0.78;
    const candidates = this._buildCandidateQueue(tier, model);

    // 모든 무료 모델이 쿨다운 상태 -> 즉시 1순위 로컬 20종 폴백
    if (candidates.length === 0) {
      this.emitStatus(cleanKey);
      return this._buildFallbackResult('rate_limit', personality);
    }

    let lastFailReason = 'rate_limit';

    // 가용 모델 목록 정확히 1회 순회 (429/503 시 해당 모델만 쿨다운 등록 후 다음 모델로 자동 전환)
    for (const modelId of candidates) {
      const attempt = await this._callSingleModel({
        modelId,
        apiKey: cleanKey,
        systemPrompt,
        contents,
        maxOutputTokens,
        temperature
      });

      if (attempt.kind === 'ok') {
        const parsed = parseEmotionTags(attempt.rawText);
        const histUserText = imageBase64
          ? `${userText || '이 사진 봐줘'} (사진 첨부)`
          : userText;
        this._pushHistory('user', histUserText);
        this._pushHistory('model', parsed.text);

        this.keyValidated = true;
        this.lastTier = tier;
        this.lastUsedModel = modelId;
        this.emitStatus(cleanKey, {
          state: 'ready',
          label: `${tier}순위 ${shortModelLabel(modelId)}`,
          remainSec: 0
        });

        return {
          text: parsed.text,
          pose: parsed.pose,
          expr: parsed.expr,
          motion: parsed.motion || null,
          tier,
          modelUsed: modelId,
          isFallback: false,
          reason: null
        };
      }

      if (attempt.kind === 'cooldown') {
        this.setModelCooldown(modelId, attempt.delayMs, cleanKey);
        lastFailReason = 'rate_limit';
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
        return this._buildFallbackResult('no_key', personality);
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

    // 모든 후보 소진 -> 1순위 로컬 20종 대사로 안전 폴백
    this.emitStatus(cleanKey);
    return this._buildFallbackResult(lastFailReason, personality);
  }

  chat(params) {
    return this.sendMessage(params);
  }

  analyzeImage(params) {
    return this.sendMessage({ ...params, forceTier: 3 });
  }
}
