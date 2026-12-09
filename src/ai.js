/**
 * Gemini 무료 REST API 클라이언트 (텍스트 + 이미지 비전)
 * - [POSE:...][EXPR:...] 태그 파싱 및 자막 태그 제거
 * - 최근 6턴(3왕복) 컨텍스트 제한으로 무료 토큰 절약
 * - 8초 타임아웃, HTTP 429 60초 쿨다운, 400/401/403/오프라인/키 미입력 시 즉시 로컬 폴백
 */

import { APP_CONSTANTS, VALID_POSES, VALID_EXPRS } from './config.js';
import { buildCharacterSystemPrompt } from './characters.js';
import { pickFallbackDialogue } from './dialogues.js';
import { sanitizeCustomMotion } from './motions.js';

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
    // 닫히지 않은 불완전 JSON 블록은 자막 오염 방지를 위해 제거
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

  // 자막에서 모든 태그 및 마크다운 기호 정리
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

export class GeminiAIClient {
  constructor({ onStatusChange } = {}) {
    this.onStatusChange = onStatusChange || (() => {});
    this.history = []; // 최근 6턴 (최대 6개 message)
    this.cooldownUntil = 0;
    this._cooldownTicker = null;
  }

  clearHistory() {
    this.history = [];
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
    if (!apiKey || !apiKey.trim()) {
      this.onStatusChange({ state: 'no_key', label: '키 미설정', remainSec: 0 });
      return;
    }
    if (this.isInCooldown()) {
      const remainSec = this.getCooldownRemainingSec();
      this.onStatusChange({ state: 'resting', label: `휴식 모드 (로컬 ${remainSec}s)`, remainSec });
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
      isFallback: true,
      reason
    };
  }

  _pushHistory(role, text) {
    this.history.push({ role, parts: [{ text }] });
    // 최근 6턴(3왕복) 제한으로 무료 토큰 절약
    if (this.history.length > APP_CONSTANTS.MAX_HISTORY_TURNS) {
      this.history = this.history.slice(-APP_CONSTANTS.MAX_HISTORY_TURNS);
    }
  }

  /**
   * 텍스트 또는 이미지 비전 대화 요청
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

    // 1) 오프라인 감지
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return this._buildFallbackResult('offline', personality);
    }

    // 2) API 키 미입력 감지
    if (!cleanKey) {
      this.emitStatus('');
      return this._buildFallbackResult('no_key', personality);
    }

    // 3) 429 쿨다운 중이면 API 호출 없이 즉시 로컬 폴백
    if (this.isInCooldown()) {
      this.emitStatus(cleanKey);
      return this._buildFallbackResult('rate_limit', personality);
    }

    const systemPrompt = buildCharacterSystemPrompt(character, personality, memoryContext);
    const userParts = [];
    if (userText) {
      userParts.push({ text: userText });
    }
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

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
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
            maxOutputTokens: 560
          }
        })
      });

      clearTimeout(timer);

      if (res.status === 429) {
        this._startCooldown(cleanKey);
        return this._buildFallbackResult('rate_limit', personality);
      }

      if (res.status === 400 || res.status === 401 || res.status === 403) {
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

      // 히스토리에는 텍스트만 컴팩트하게 저장 (이미지 base64 누적 방지)
      const histUserText = imageBase64
        ? `${userText || '이 사진 봐줘'} (사진 첨부)`
        : userText;
      this._pushHistory('user', histUserText);
      this._pushHistory('model', parsed.text);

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

  /**
   * 옵션 모달용 API 연결 테스트
   */
  async testConnection(apiKey, model = APP_CONSTANTS.DEFAULT_MODEL) {
    const cleanKey = String(apiKey || '').trim();
    const cleanModel = String(model || APP_CONSTANTS.DEFAULT_MODEL).trim() || APP_CONSTANTS.DEFAULT_MODEL;
    if (!cleanKey) {
      return { ok: false, message: 'API 키를 먼저 입력해 주세요.' };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { ok: false, message: '현재 오프라인 상태입니다.' };
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), APP_CONSTANTS.AI_TIMEOUT_MS);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: '짧게 안녕이라고만 답해줘.' }] }],
          generationConfig: { maxOutputTokens: 20 }
        })
      });
      clearTimeout(timer);

      if (res.status === 429) {
        this._startCooldown(cleanKey);
        return { ok: false, message: '무료 한도 초과(429) 상태입니다. 60초 휴식 모드로 전환됩니다.' };
      }
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        return { ok: false, message: `인증 실패 (HTTP ${res.status}): API 키 또는 모델명을 확인해 주세요.` };
      }
      if (!res.ok) {
        return { ok: false, message: `연결 오류 (HTTP ${res.status})` };
      }
      this.resetCooldown(cleanKey);
      return { ok: true, message: `연결 성공! (${cleanModel})` };
    } catch (err) {
      clearTimeout(timer);
      return {
        ok: false,
        message: err?.name === 'AbortError' ? '응답 시간 초과 (8초)' : '네트워크 연결에 실패했습니다.'
      };
    }
  }
}
