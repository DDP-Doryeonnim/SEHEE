/**
 * [비서 확장] 무료 Open-Meteo 실시간 날씨 조회 + 2중 실시간 인터넷 검색(Tavily 1순위 -> Cloudflare Workers 2순위)
 * - API 키 하드코딩 금지 (Tavily 키 미입력 또는 429/432/오류 시 즉시 Cloudflare 프록시 자동 폴백)
 * - 원본 JSON/HTML/코드/URL 직접 발화 원천 차단 (정제·압축된 핵심 팩트만 반환)
 */

import { APP_CONSTANTS } from './config.js';

const DEFAULT_COORDS = { lat: 37.5665, lon: 126.9780, city: '서울 (기본)' };

const WMO_LABELS = {
  0: '맑음',
  1: '대체로 맑음',
  2: '구름 조금',
  3: '흐림',
  45: '안개',
  48: '짙은 안개',
  51: '가벼운 이슬비',
  53: '이슬비',
  55: '강한 이슬비',
  61: '약한 비',
  63: '비',
  65: '강한 비',
  71: '약한 눈',
  73: '눈',
  75: '폭설',
  80: '소나기',
  81: '강한 소나기',
  95: '천둥번개'
};

function getCurrentCoords(timeoutMs = 3200) {
  return new Promise(resolve => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve(DEFAULT_COORDS);
      return;
    }

    let settled = false;
    const done = val => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const timer = setTimeout(() => done(DEFAULT_COORDS), timeoutMs);
    navigator.geolocation.getCurrentPosition(
      pos => {
        clearTimeout(timer);
        done({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          city: '현재 위치'
        });
      },
      () => {
        clearTimeout(timer);
        done(DEFAULT_COORDS);
      },
      { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 600000 }
    );
  });
}

/**
 * 실시간 날씨 조회 (실패 시 로컬 폴백 반환)
 */
export async function fetchWeather() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      city: '오프라인',
      temp: null,
      condition: '오프라인 상태라 날씨를 불러오지 못했어요',
      summary: '현재 오프라인 상태라 실시간 날씨는 확인하지 못했지만, 오늘도 기분 좋게 출발해 봐요!'
    };
  }

  const coords = await getCurrentCoords();
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat.toFixed(4)}` +
    `&longitude=${coords.lon.toFixed(4)}&current=temperature_2m,relative_humidity_2m,weather_code&timezone=auto`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const cur = data?.current;
    if (!cur) throw new Error('Empty weather');

    const temp = Math.round(cur.temperature_2m);
    const humidity = Math.round(cur.relative_humidity_2m ?? 50);
    const condition = WMO_LABELS[cur.weather_code] || '무난한 날씨';

    return {
      ok: true,
      city: coords.city,
      temp,
      humidity,
      condition,
      summary: `${coords.city} 기준 기온은 ${temp}도, 날씨는 ${condition}이에요.`
    };
  } catch {
    clearTimeout(timer);
    return {
      ok: false,
      city: coords.city,
      temp: null,
      condition: '날씨 정보 일시 지연',
      summary: '실시간 날씨 서버가 잠깐 바쁜가 봐요. 창밖 날씨를 한 번 확인하고 옷 따뜻하게 챙겨요!'
    };
  }
}

// ================= 2중 실시간 인터넷 검색 (Tavily 1순위 -> Cloudflare Workers 2순위) =================

let _tavilyCooldownUntil = 0;
let _tavilyCooldownKey = '';

/**
 * 검색 텍스트 정제기: 코드블록·HTML·JSON 조각·URL·마크다운 기호를 모두 제거하고 길이 제한
 */
export function sanitizeSearchText(raw, maxLen = 280) {
  let s = String(raw || '');
  if (!s) return '';
  s = s
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\bwww\.\S+/gi, ' ')
    .replace(/\[\d+(?:\s*,\s*\d+)*\]/g, '')
    .replace(/\{[^{}]{0,400}"[^"]+"\s*:[^{}]{0,400}\}/g, ' ')
    .replace(/[*#_~>|`{}[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (maxLen > 0 && s.length > maxLen) {
    s = s.slice(0, maxLen).trim();
  }
  return s;
}

function extractSearchPayload(rawData, source) {
  if (!rawData) return { ok: false, source };

  // 문자열 응답 처리 (HTML 에러 페이지나 순수 JSON 문자열 차단)
  if (typeof rawData === 'string') {
    const trimmed = rawData.trim();
    if (!trimmed || /^<!doctype\s+html|^<html/i.test(trimmed)) {
      return { ok: false, source };
    }
    const clean = sanitizeSearchText(trimmed, 900);
    if (clean.length < 8) return { ok: false, source };
    return {
      ok: true,
      source,
      answer: clean.slice(0, 380),
      items: [],
      factContext: `핵심 요약: ${clean.slice(0, 900)}`,
      cleanFallbackSummary: clean.slice(0, 220)
    };
  }

  // 배열/객체 다형성 추출 (Tavily 및 Cloudflare Worker 응답 규격 폭넓게 호환)
  const answerRaw =
    rawData.answer ||
    rawData.summary ||
    rawData.abstract ||
    rawData.AbstractText ||
    rawData.text ||
    '';
  const answer = sanitizeSearchText(answerRaw, 420);

  const listCandidates =
    (Array.isArray(rawData) && rawData) ||
    (Array.isArray(rawData.results) && rawData.results) ||
    (Array.isArray(rawData.items) && rawData.items) ||
    (Array.isArray(rawData.organic) && rawData.organic) ||
    (Array.isArray(rawData.data) && rawData.data) ||
    (Array.isArray(rawData.web?.results) && rawData.web.results) ||
    (Array.isArray(rawData.RelatedTopics) && rawData.RelatedTopics) ||
    [];

  const items = [];
  const seen = new Set();
  for (const row of listCandidates) {
    if (!row || typeof row !== 'object') continue;
    const title = sanitizeSearchText(row.title || row.name || row.heading || '', 90);
    const content = sanitizeSearchText(
      row.content || row.snippet || row.description || row.body || row.text || row.Text || '',
      240
    );
    if (!title && !content) continue;
    const dedupeKey = (title || content).slice(0, 40).toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    items.push({ title, content });
    if (items.length >= 4) break;
  }

  if (!answer && items.length === 0) {
    return { ok: false, source };
  }

  // 무료 Gemini 토큰 절약용 압축 팩트 컨텍스트 (최대 ~1300자)
  const factLines = [];
  if (answer) {
    factLines.push(`- 요약 답변: ${answer}`);
  }
  items.forEach((it, idx) => {
    const line = it.title && it.content
      ? `- 자료 ${idx + 1}: ${it.title} — ${it.content}`
      : `- 자료 ${idx + 1}: ${it.content || it.title}`;
    factLines.push(line);
  });
  const factContext = factLines.join('\n').slice(0, 1350);

  // 모든 무료 Gemini 모델이 429 소진된 비상 시에도 원본 JSON/코드 없이 정제된 한국어/핵심 팩트만 전달
  const primaryFact = answer || (items[0] ? `${items[0].title ? items[0].title + '. ' : ''}${items[0].content}` : '');
  const cleanFallbackSummary = sanitizeSearchText(primaryFact, 200);

  return {
    ok: true,
    source,
    answer,
    items,
    factContext,
    cleanFallbackSummary
  };
}

async function searchViaTavily(query, apiKey, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        api_key: apiKey,
        query,
        search_depth: 'basic',
        max_results: 4,
        include_answer: true
      })
    });
    clearTimeout(timer);

    if (res.status === 429 || res.status === 432) {
      _tavilyCooldownKey = apiKey;
      _tavilyCooldownUntil = Date.now() + 180000; // 월/분 한도 초과 시 3분간 즉시 Cloudflare 우회
      return { ok: false, source: 'tavily', reason: 'quota' };
    }
    if (res.status === 401 || res.status === 403) {
      return { ok: false, source: 'tavily', reason: 'auth' };
    }
    if (!res.ok) {
      return { ok: false, source: 'tavily', reason: `http_${res.status}` };
    }

    const json = await res.json().catch(() => null);
    return extractSearchPayload(json, 'tavily');
  } catch {
    clearTimeout(timer);
    return { ok: false, source: 'tavily', reason: 'network_or_timeout' };
  }
}

async function searchViaCloudflare(query, workerUrl, timeoutMs) {
  const base = String(workerUrl || APP_CONSTANTS.DEFAULT_SEARCH_WORKER_URL).trim() || APP_CONSTANTS.DEFAULT_SEARCH_WORKER_URL;
  if (!/^https?:\/\//i.test(base)) {
    return { ok: false, source: 'cloudflare', reason: 'invalid_url' };
  }

  const sep = base.includes('?') ? '&' : '?';
  const reqUrl = `${base}${sep}q=${encodeURIComponent(query)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(reqUrl, {
      method: 'GET',
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!res.ok) {
      return { ok: false, source: 'cloudflare', reason: `http_${res.status}` };
    }

    const rawText = await res.text();
    if (!rawText || !rawText.trim()) {
      return { ok: false, source: 'cloudflare', reason: 'empty' };
    }

    let parsed = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = rawText;
    }

    return extractSearchPayload(parsed, 'cloudflare');
  } catch {
    clearTimeout(timer);
    return { ok: false, source: 'cloudflare', reason: 'network_or_timeout' };
  }
}

/**
 * 2중 실시간 인터넷 검색 실행기
 * - 1순위: Tavily API (키 입력 및 비쿨다운 시)
 * - 2순위: Cloudflare Workers 프록시 (Tavily 미입력·429/432·401·타임아웃·빈 결과 시 즉시 자동 폴백)
 */
export async function performDualRealtimeSearch(query, { tavilyApiKey = '', workerUrl = '' } = {}) {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) return { ok: false, reason: 'empty_query' };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, reason: 'offline' };
  }

  const timeoutMs = APP_CONSTANTS.SEARCH_TIMEOUT_MS || 8000;
  const cleanTavilyKey = String(tavilyApiKey || '').trim();

  // 사용자가 Tavily 키를 새로 변경했으면 이전 쿨다운 즉시 해제
  if (cleanTavilyKey && cleanTavilyKey !== _tavilyCooldownKey) {
    _tavilyCooldownUntil = 0;
  }

  // 1순위: Tavily API
  if (cleanTavilyKey && Date.now() >= _tavilyCooldownUntil) {
    const tavilyRes = await searchViaTavily(cleanQuery, cleanTavilyKey, timeoutMs);
    if (tavilyRes.ok) {
      return tavilyRes;
    }
  }

  // 2순위: Cloudflare Workers 프록시 자동 폴백
  const cfRes = await searchViaCloudflare(cleanQuery, workerUrl, Math.max(9000, timeoutMs));
  if (cfRes.ok) {
    return cfRes;
  }

  return { ok: false, reason: 'all_failed' };
}
