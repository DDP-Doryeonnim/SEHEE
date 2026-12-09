/**
 * Gemini 무료 REST API 클라이언트 (텍스트 + 이미지 비전 + 3단계 키 검증 + 초경량 Tier B 응답)
 * - 1단계: API 키 형식 검증 (trim, 빈 값/공백/제어문자 차단)
 * - 2단계: GET /v1beta/models 로 generateContent 지원 gemini-* 전체 모델 로드
 * - 3단계: 선택 모델 실제 경량 생성 핑 테스트 (maxOutputTokens: 8)
 * - Tier B 초경량 2차 대답: 히스토리 0턴 · 장기기억 미전송 · 18관절 스키마 미전송 · maxOutputTokens: 64
 * - Tier C 풀 대화: 창의 동작 키워드가 없으면 18관절 스키마 제외로 입력 토큰 절감
 * - HTTP 429 60초 쿨다운 + 20종 로컬 대사 자동 폴백
 */

import { APP_CONSTANTS, VALID_POSES, VALID_EXPRS, PERSONALITY_PRESETS } from './config.js';
import { buildCharacterSystemPrompt, needsMotionSchema } from './characters.js';
import { pickFallbackDialogue } from './dialogues.js';
import { sanitizeCustomMotion } from './motions.js';

const BASE_API = 'https://generativelanguage.googleapis.com/v1beta';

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
    text: text || '짠! 이렇게 하면 될까?'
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
    return { ok: false, badge: 'invalid', message: 'API 키 형식이 올바르지 않습니다. (공백·특수 제어문자 제거 후 확인)' };
  }
  return { ok: true, key: trimmed };
}

export class GeminiAIClient {
  constructor({ onStatusChange } = {}) {
    this.onStatusChange = onStatusChange || (() => {});
    this.history = []; // 최근 6턴 (최대 6개 message)
    this.cooldownUntil = 0;
    this._cooldownTicker = null;
    this.keyValidated = false;
    this.availableModels = [];
  }

  clearHistory() {
    this.history = [];
  }

  setKeyValidated(valid, apiKey = '') {
    this.keyValidated = Boolean(valid);
    this.emitStatus(apiKey);
  }

  isInCooldown() {
    return Date.now() < this.cooldownUntil;
  }

  getCooldownRemainingSec() {
    return Math.max(0, Math.ceil((this.cooldownUntil - Date.now()) / 1000));
  }

  resetCooldown(apiKey = '') {
    this.cooldownUntil = 0;
    clearInterval(this._cooldownTicker);
    this._cooldownTicker = null;
    this.emitStatus(apiKey);
  }

  _startCooldown(apiKey) {
    this.cooldownUntil = Date.now() + APP_CONSTANTS.AI_COOLDOWN_MS;
    this.emitStatus(apiKey);
    clearInterval(this._cooldownTicker);
    this._cooldownTicker = setInterval(() => {
      if (!this.isInCooldown()) {
        clearInterval(this._cooldownTicker);
        this._cooldownTicker = null;
      }
      this.emitStatus(apiKey);
    }, 1000);
  }

  emitStatus(apiKey) {
    const cleanKey = String(apiKey || '').trim();
    if (!cleanKey) {
      this.keyValidated = false;
      this.onStatusChange({ state: 'no_key', label: '키 미설정', remainSec: 0 });
      return;
    }
    if (this.isInCooldown()) {
      const remainSec = this.getCooldownRemainingSec();
      this.onStatusChange({ state: 'resting', label: `휴식 모드 (로컬 ${remainSec}s)`, remainSec });
      return;
    }
    if (!this.keyValidated) {
      this.onStatusChange({ state: 'no_key', label: '키 미검증', remainSec: 0 });
      return;
    }
    this.onStatusChange({ state: 'ready', label: 'AI 대화 가능', remainSec: 0 });
  }

  _buildFallbackResult(reason, personality) {
    const picked = pickFallbackDialogue(reason, personality);
    return {
      text: picked.text,
      pose: picked.pose || 'idle',
      expr: picked.expr || 'smile',
      motion: null,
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
   * 2단계 단독 호출: 사용 가능한 Gemini 모델 전체 목록 조회 (토큰 소모 0)
   * - 앱 부팅 시 조용히 콤보박스를 채울 때와 3단계 통합 검증 내부에서 공용 사용
   */
  async fetchAvailableModels(rawApiKey) {
    const fmt = validateApiKeyFormat(rawApiKey);
    if (!fmt.ok) {
      return { ok: false, step: 1, badge: fmt.badge, message: fmt.message, models: [] };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { ok: false, step: 2, badge: 'network', message: '오프라인 상태입니다. 인터넷 연결을 확인해 주세요.', models: [] };
    }

    const cleanKey = fmt.key;
    const url = `${BASE_API}/models?key=${encodeURIComponent(cleanKey)}&pageSize=100`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), APP_CONSTANTS.AI_TIMEOUT_MS);

    try {
      const res = await fetch(url, { method: 'GET', signal: controller.signal });
      clearTimeout(timer);

      if (res.status === 429) {
        this._startCooldown(cleanKey);
        return { ok: false, step: 2, badge: 'quota', message: '할당량 초과(429) 상태입니다. 잠시 후 다시 시도해 주세요.', models: [] };
      }
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        this.keyValidated = false;
        this.emitStatus(cleanKey);
        return { ok: false, step: 2, badge: 'invalid', message: `잘못된 API 키이거나 접근 권한이 없습니다. (HTTP ${res.status})`, models: [] };
      }
      if (!res.ok) {
        return { ok: false, step: 2, badge: 'network', message: `모델 목록 조회 실패 (HTTP ${res.status})`, models: [] };
      }

      const json = await res.json();
      const rawList = Array.isArray(json?.models) ? json.models : [];

      const filtered = rawList
        .filter(m => {
          const methods = Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
          if (!methods.includes('generateContent')) return false;
          const id = String(m?.name || '').replace(/^models\//, '');
          if (!id.startsWith('gemini-')) return false;
          if (id.includes('embedding') || id.includes('aqa')) return false;
          return true;
        })
        .map(m => {
          const id = String(m.name).replace(/^models\//, '');
          return {
            id,
            displayName: String(m.displayName || id).trim()
          };
        });

      // 중복 제거 및 기본 권장 모델(gemini-2.5-flash-lite) 최상단 정렬
      const dedup = [];
      const seen = new Set();
      for (const item of filtered) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        dedup.push(item);
      }

      const defId = APP_CONSTANTS.DEFAULT_MODEL;
      dedup.sort((a, b) => {
        if (a.id === defId) return -1;
        if (b.id === defId) return 1;
        return a.id.localeCompare(b.id);
      });

      this.availableModels = dedup;
      if (dedup.length === 0) {
        return { ok: false, step: 2, badge: 'invalid', message: '이 키로 사용할 수 있는 대화용 Gemini 모델이 없습니다.', models: [] };
      }

      return { ok: true, step: 2, badge: 'loaded', models: dedup, message: `모델 ${dedup.length}개 불러옴` };
    } catch (err) {
      clearTimeout(timer);
      return {
        ok: false,
        step: 2,
        badge: 'network',
        message: err?.name === 'AbortError' ? '모델 목록 조회 시간 초과 (8초)' : '네트워크 오류로 모델 목록을 불러오지 못했습니다.',
        models: []
      };
    }
  }

  /**
   * 3단계 단독 호출: 선택된 모델로 실제 경량 생성 핑 테스트 (maxOutputTokens: 8)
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

      if (res.status === 429) {
        this._startCooldown(cleanKey);
        return { ok: false, step: 3, badge: 'quota', message: '할당량 초과(429): 60초 휴식 모드로 전환됩니다.' };
      }
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        this.keyValidated = false;
        this.emitStatus(cleanKey);
        return { ok: false, step: 3, badge: 'invalid', message: `잘못된 API 키 또는 권한 거부 (HTTP ${res.status})` };
      }
      if (res.status === 404) {
        this.keyValidated = false;
        this.emitStatus(cleanKey);
        return { ok: false, step: 3, badge: 'invalid', message: `모델 '${cleanModel}'을(를) 찾을 수 없거나 지원하지 않습니다 (HTTP 404).` };
      }
      if (!res.ok) {
        return { ok: false, step: 3, badge: 'network', message: `생성 테스트 실패 (HTTP ${res.status})` };
      }

      this.keyValidated = true;
      this.resetCooldown(cleanKey);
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
   * 철저한 3단계 API 키 유효성 검증 + 사용 가능한 모델 전체 로드
   */
  async validateApiKeyAndLoadModels(apiKey, preferredModel = APP_CONSTANTS.DEFAULT_MODEL) {
    // 1단계: 형식 검증
    const fmt = validateApiKeyFormat(apiKey);
    if (!fmt.ok) {
      this.keyValidated = false;
      this.emitStatus('');
      return { ok: false, step: 1, badge: fmt.badge, models: [], selectedModel: APP_CONSTANTS.DEFAULT_MODEL, message: fmt.message };
    }

    // 2단계: 모델 목록 조회 및 필터링
    const listRes = await this.fetchAvailableModels(fmt.key);
    if (!listRes.ok) {
      return {
        ok: false,
        step: listRes.step,
        badge: listRes.badge,
        models: [],
        selectedModel: preferredModel || APP_CONSTANTS.DEFAULT_MODEL,
        message: listRes.message
      };
    }

    const models = listRes.models;
    const defId = APP_CONSTANTS.DEFAULT_MODEL;
    let selectedModel = defId;
    if (preferredModel && models.some(m => m.id === preferredModel)) {
      selectedModel = preferredModel;
    } else if (models.some(m => m.id === defId)) {
      selectedModel = defId;
    } else {
      selectedModel = models[0].id;
    }

    // 3단계: 선택 모델 실제 경량 생성 호출 핑 테스트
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
      message: `유효함 (모델 ${models.length}개 사용 가능 · ${selectedModel} 응답 확인)`
    };
  }

  /**
   * 하위 호환용 연결 테스트 별칭
   */
  async testConnection(apiKey, model = APP_CONSTANTS.DEFAULT_MODEL) {
    return this.pingSelectedModel(apiKey, model);
  }

  /**
   * [Tier B] 1차 로컬 실행 후 대답만 생성하는 초경량 Gemini API 호출
   * - 히스토리 0턴 / 장기기억 미전송 / 18관절 스키마 미전송 / maxOutputTokens: 64
   * - 실패/미검증/429/오프라인 시 null 반환 -> 호출부에서 로컬 대사로 즉시 폴백
   */
  async generateShortActionReply({
    userInput,
    actionSummary,
    apiKey = '',
    model = APP_CONSTANTS.DEFAULT_MODEL,
    character,
    personality = 'innocent'
  }) {
    const cleanKey = String(apiKey || '').trim();
    if (!cleanKey || !this.keyValidated || this.isInCooldown()) return null;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

    const cleanModel = String(model || APP_CONSTANTS.DEFAULT_MODEL).trim() || APP_CONSTANTS.DEFAULT_MODEL;
    const p = PERSONALITY_PRESETS[personality] || PERSONALITY_PRESETS.innocent;
    const sysOneLine = `너는 ${character?.name || '세희'}(${character?.englishName || 'Sehee'})야. ${p.prompt}`;
    const userPrompt =
      `사용자 요청: ${userInput}\n` +
      `방금 완료한 동작/기능: ${actionSummary}\n` +
      `이미 실행을 마쳤으니 캐릭터 말투로 자연스럽게 1문장(30자 이내)만 짧게 대답하라. 태그나 설명 금지.`;

    const url = `${BASE_API}/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          system_instruction: { parts: [{ text: sysOneLine }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: {
            maxOutputTokens: 64,
            temperature: 0.7
          }
        })
      });
      clearTimeout(timer);

      if (res.status === 429) {
        this._startCooldown(cleanKey);
        return null;
      }
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        this.keyValidated = false;
        this.emitStatus(cleanKey);
        return null;
      }
      if (!res.ok) return null;

      const json = await res.json();
      const raw = json?.candidates?.[0]?.content?.parts?.map(part => part.text || '').join(' ').trim();
      if (!raw) return null;

      const cleaned = raw
        .replace(/\[\s*(?:POSE|EXPR|MOTION)[^\]]*\]/gi, '')
        .replace(/[*`#]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      return cleaned || null;
    } catch {
      clearTimeout(timer);
      return null;
    }
  }

  /**
   * [Tier C] 풀 Gemini 대화 / 이미지 비전 요청
   * - 창의적 행동 키워드가 없는 일반 대화는 18관절 JSON 스키마를 제외해 입력 토큰 절감
   */
  async sendMessage({
    userText,
    imageBase64 = null,
    imageMimeType = 'image/jpeg',
    apiKey = '',
    model = APP_CONSTANTS.DEFAULT_MODEL,
    character,
    personality = 'innocent',
    memoryContext = ''
  }) {
    const cleanKey = String(apiKey || '').trim();
    const cleanModel = String(model || APP_CONSTANTS.DEFAULT_MODEL).trim() || APP_CONSTANTS.DEFAULT_MODEL;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return this._buildFallbackResult('offline', personality);
    }

    if (!cleanKey) {
      this.emitStatus('');
      return this._buildFallbackResult('no_key', personality);
    }

    if (this.isInCooldown()) {
      this.emitStatus(cleanKey);
      return this._buildFallbackResult('rate_limit', personality);
    }

    const includeMotionSchema = !imageBase64 && needsMotionSchema(userText);
    const systemPrompt = buildCharacterSystemPrompt(character, personality, memoryContext, { includeMotionSchema });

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
      ...this.history,
      { role: 'user', parts: userParts }
    ];

    const url = `${BASE_API}/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), APP_CONSTANTS.AI_TIMEOUT_MS);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: {
            temperature: 0.85,
            maxOutputTokens: includeMotionSchema ? 560 : 220
          }
        })
      });

      clearTimeout(timer);

      if (res.status === 429) {
        this._startCooldown(cleanKey);
        return this._buildFallbackResult('rate_limit', personality);
      }

      if (res.status === 400 || res.status === 401 || res.status === 403) {
        this.keyValidated = false;
        this.emitStatus(cleanKey);
        return this._buildFallbackResult('no_key', personality);
      }

      if (!res.ok) {
        return this._buildFallbackResult('rate_limit', personality);
      }

      const json = await res.json();
      const rawText = json?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join(' ').trim();
      if (!rawText) {
        return this._buildFallbackResult('timeout', personality);
      }

      const parsed = parseEmotionTags(rawText);
      const histUserText = imageBase64
        ? `${userText || '이 사진 봐줘'} (사진 첨부)`
        : userText;
      this._pushHistory('user', histUserText);
      this._pushHistory('model', parsed.text);

      this.keyValidated = true;
      this.emitStatus(cleanKey);
      return {
        text: parsed.text,
        pose: parsed.pose,
        expr: parsed.expr,
        motion: parsed.motion || null,
        isFallback: false,
        reason: null
      };
    } catch (err) {
      clearTimeout(timer);
      if (err && err.name === 'AbortError') {
        return this._buildFallbackResult('timeout', personality);
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return this._buildFallbackResult('offline', personality);
      }
      return this._buildFallbackResult('timeout', personality);
    }
  }

  chat(params) {
    return this.sendMessage(params);
  }

  analyzeImage(params) {
    return this.sendMessage(params);
  }
}
