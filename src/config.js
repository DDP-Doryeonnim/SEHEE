/**
 * SEHEE-3D 전역 설정 상수, 프리셋 테이블
 * - API 키 하드코딩 절대 금지 (DEFAULT_API_KEY는 항상 빈 문자열 유지)
 * - 카메라 프리셋, 실사 무드 10종, 의상 5종 + 컬러 틴트 6색
 * - 11종 포즈, 8종 표정, 터치 부위 매핑, 호감도 레벨(Lv.1~10), 성격 프리셋 4종
 */

export const APP_CONSTANTS = {
  DEFAULT_API_KEY: '',
  DEFAULT_MODEL: 'gemini-2.5-flash-lite',
  DEFAULT_CHARACTER_ID: 'char_01',
  AI_TIMEOUT_MS: 8000,
  AI_COOLDOWN_MS: 60000, // 모델별 429 한도 초과 시 최소 60초 백오프
  LIGHT_HISTORY_TURNS: 4, // 2순위 경량 풀 최근 4턴(2왕복)
  MAX_HISTORY_TURNS: 6,   // 3순위 심화 풀 최근 6턴(3왕복)
  TOUCH_COOLDOWN_MS: 1500,
  TOUCH_DRAG_THRESHOLD_PX: 8,
  SUBTITLE_FADE_MS: 5000,
  BGM_URL: './assets/audio/bgm.mp3'
};

export const GEMINI_TTS_CONFIG = {
  MODEL: 'gemini-2.5-flash-preview-tts',
  ENDPOINT: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent',
  TIMEOUT_MS: 8000,
  COOLDOWN_MS: 60000,
  DEFAULT_VOICE_KEY: 'gemini-tts:Kore',
  VOICES: [
    { key: 'gemini-tts:Kore', voiceName: 'Kore', label: '[AI 성우] 세희 - 차분·다정 (Gemini 2.5 TTS)' },
    { key: 'gemini-tts:Aoede', voiceName: 'Aoede', label: '[AI 성우] 세희 - 밝고 상냥 (Gemini 2.5 TTS)' }
  ]
};

/**
 * 무료 전용 모델 정책 (유료 전용·비대화 모델 원천 차단 + 2순위 경량 / 3순위 심화 분류)
 */
export const FREE_MODEL_POLICY = {
  BLOCKED_PAID_KEYWORDS: ['neon', 'carbon', 'argon', 'pro', 'ultra'],
  BLOCKED_SPECIAL_KEYWORDS: [
    '-image', '-tts', 'computer-use', 'customtools',
    'embedding', 'aqa', 'robotics', 'veo', 'imagen', 'lyria', 'live'
  ],
  LIGHT_PRIORITY: [
    'gemini-2.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-3.1-flash-lite-preview',
    'gemini-3.5-flash-lite'
  ],
  DEEP_PRIORITY: [
    'gemini-2.5-flash',
    'gemini-3-flash-preview',
    'gemini-3.5-flash',
    'gemini-3.6-flash',
    'gemini-3.8-flash',
    'gemini-4-hydrogen'
  ]
};

/**
 * 무료 전용 채팅 모델 여부 판별 (이중 필터: 유료·특수 모델 원천 차단 + 허용 계열 검증)
 */
export function isAllowedFreeChatModel(rawModelId = '') {
  const id = String(rawModelId || '').replace(/^models\//, '').trim().toLowerCase();
  if (!id) return false;

  // 1) 유료 전용 키워드 원천 차단 (토큰 경계 또는 포함 검사)
  for (const kw of FREE_MODEL_POLICY.BLOCKED_PAID_KEYWORDS) {
    const re = new RegExp(`(?:^|[-_.])${kw}(?:$|[-_.0-9])`, 'i');
    if (re.test(id)) return false;
  }

  // 2) 비대화·특수 모델 원천 차단
  for (const kw of FREE_MODEL_POLICY.BLOCKED_SPECIAL_KEYWORDS) {
    if (id.includes(kw)) return false;
  }

  // 3) 허용 무료 계열: flash-lite / gemma-4 / 무료 표준 flash / gemini-4-hydrogen
  const isLight = id.includes('flash-lite') || id.startsWith('gemma-4');
  const isDeep = (!id.includes('flash-lite') && id.includes('flash')) || id === 'gemini-4-hydrogen' || id.startsWith('gemini-4-hydrogen-');
  return isLight || isDeep;
}

/**
 * 무료 허용 모델을 2순위 경량 풀('light') / 3순위 심화 풀('deep')로 분류
 */
export function getFreeModelTier(rawModelId = '') {
  const id = String(rawModelId || '').replace(/^models\//, '').trim().toLowerCase();
  if (!isAllowedFreeChatModel(id)) return null;
  if (id.includes('flash-lite') || id.startsWith('gemma-4')) return 'light';
  return 'deep';
}

/**
 * 무료 허용 모델 풀 정렬 (2순위 경량 풀 & 3순위 심화 풀 우선순위 적용)
 */
export function partitionAndSortFreeModels(models = []) {
  const light = [];
  const deep = [];
  const seen = new Set();

  for (const item of models) {
    const id = String(item?.id || item || '').replace(/^models\//, '').trim();
    const low = id.toLowerCase();
    if (!id || seen.has(low)) continue;
    const tier = getFreeModelTier(id);
    if (!tier) continue;
    seen.add(low);

    const entry = {
      id,
      displayName: String(item?.displayName || id).trim(),
      tier
    };
    if (tier === 'light') light.push(entry);
    else deep.push(entry);
  }

  const lightOrder = FREE_MODEL_POLICY.LIGHT_PRIORITY;
  light.sort((a, b) => {
    const ia = lightOrder.indexOf(a.id.toLowerCase());
    const ib = lightOrder.indexOf(b.id.toLowerCase());
    const ga = a.id.toLowerCase().startsWith('gemma-4') ? 1 : 0;
    const gb = b.id.toLowerCase().startsWith('gemma-4') ? 1 : 0;
    if (ia !== -1 || ib !== -1) {
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    }
    if (ga !== gb) return ga - gb;
    return a.id.localeCompare(b.id);
  });

  const deepOrder = FREE_MODEL_POLICY.DEEP_PRIORITY;
  deep.sort((a, b) => {
    const ia = deepOrder.indexOf(a.id.toLowerCase());
    const ib = deepOrder.indexOf(b.id.toLowerCase());
    if (ia !== -1 || ib !== -1) {
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    }
    return a.id.localeCompare(b.id);
  });

  return { light, deep, all: [...light, ...deep] };
}

export const CAMERA_PRESETS = [
  { id: 'full', label: '전신' },
  { id: 'upper', label: '상반신' },
  { id: 'face', label: '얼굴' }
];

/**
 * 화면 비율(모바일 세로 vs PC 가로)별 반응형 카메라 전신 프레이밍 상수
 * - 모바일 세로(aspect < 0.85, 예: 390×844)에서 정수리 위 상단 HUD 여유 및 발광 링 아래 하단 오브 여유 확보
 */
export const CAMERA_FRAMING = {
  PORTRAIT_ASPECT_THRESHOLD: 0.85,
  DESKTOP_FULL: { pos: [0.24, 1.06, 4.22], target: [0, 0.78, 0] },
  PORTRAIT_FULL_MAX: { pos: [0.14, 1.04, 4.38], target: [0, 0.81, 0] },
  PORTRAIT_FULL_MIN: { pos: [0.22, 1.08, 4.10], target: [0, 0.80, 0] }
};

export const OUTFIT_LIST = [
  { id: 'mannequin', label: '기본 의상', desc: '세희 기본 스타일', vrm: './assets/models/sehee.vrm' },
  { id: 'casual', label: '캐주얼', desc: '편안하고 세련된 캐주얼 룩', vrm: './assets/models/sehee_casual.vrm' },
  { id: 'dress', label: '드레스', desc: '엘레강트 드레스 룩', vrm: './assets/models/sehee_dress.vrm' },
  { id: 'office', label: '오피스룩', desc: '단정하고 세련된 오피스 스타일', vrm: './assets/models/sehee_office.vrm' },
  { id: 'bikini', label: '비키니', desc: '썸머 리조트 비키니 스타일', vrm: './assets/models/sehee_bikini.vrm' }
];

export const OUTFIT_TINTS = [
  { id: 'default', label: '기본', hex: null, swatch: 'linear-gradient(135deg,#f59e0b,#ef4444)' },
  { id: 'white', label: '화이트', hex: 0xf4f5f7, swatch: '#f4f5f7' },
  { id: 'black', label: '블랙', hex: 0x1c1e26, swatch: '#1c1e26' },
  { id: 'rose', label: '로즈핑크', hex: 0xe86b92, swatch: '#e86b92' },
  { id: 'sky', label: '스카이블루', hex: 0x4ea8de, swatch: '#4ea8de' },
  { id: 'emerald', label: '에메랄드', hex: 0x10b981, swatch: '#10b981' }
];

export const POSE_LIST = [
  { id: 'idle', label: '대기' },
  { id: 'wave', label: '손 흔들기' },
  { id: 'dance', label: '댄스' },
  { id: 'sit_chair', label: '앉기' },
  { id: 'sit_floor', label: '바닥 앉기' },
  { id: 'lie_back', label: '천장 눕기' },
  { id: 'lie_side', label: '옆으로 눕기' },
  { id: 'stretch', label: '기지개' },
  { id: 'model', label: '모델 포즈' },
  { id: 'shy', label: '수줍음' },
  { id: 'bow', label: '인사' }
];

export const EXPR_LIST = [
  { id: 'neutral', label: '기본' },
  { id: 'smile', label: '미소' },
  { id: 'happy', label: '활짝 웃음' },
  { id: 'shy', label: '수줍음' },
  { id: 'surprised', label: '놀람' },
  { id: 'wink', label: '윙크' },
  { id: 'angry', label: '삐짐' },
  { id: 'sleepy', label: '졸림' }
];

export const EXTENDED_EXPR_IDS = [
  'bliss',
  'flustered',
  'ticklish',
  'playful',
  'pout',
  'affectionate',
  'teasing',
  'relaxed'
];

export const VALID_POSES = new Set(POSE_LIST.map(p => p.id));
export const VALID_EXPRS = new Set([...EXPR_LIST.map(e => e.id), ...EXTENDED_EXPR_IDS]);

/**
 * 실사 모드 무드 10종 프리셋
 * - 기본 'day'는 sample.html 원본 스튜디오 조명 수치를 100% 유지
 * - 나머지 9종은 360° 고해상도 실사 파노라마 배경 + 시네마틱 3점 조명 + 바닥 톤/발광 링 연동
 */
export const MOOD_PRESETS = {
  day: {
    id: 'day',
    label: '스튜디오 낮',
    bg: 0x0f1014,
    fogDensity: 0.12,
    envIntensity: 0.42,
    exposure: 1.04,
    keyColor: 0xfff2e3,
    keyIntensity: 2.3,
    fillColor: 0xc7d7f5,
    fillIntensity: 0.65,
    rimColor: 0xffcf87,
    rimIntensity: 1.3,
    ringLightColor: 0xff9b3d,
    ringLightBase: 0.82,
    ringColor: [2.4, 1.55, 0.72],
    haloColor: 0xffb45a,
    floorTint: 0xffffff,
    panorama: null // sample.html 원본 다크 스튜디오 유지
  },
  white_studio: {
    id: 'white_studio',
    label: '화이트 화보 스튜디오',
    bg: 0xdce2ea,
    fogDensity: 0.045,
    envIntensity: 0.78,
    exposure: 1.12,
    keyColor: 0xffffff,
    keyIntensity: 2.4,
    fillColor: 0xe6eefc,
    fillIntensity: 1.15,
    rimColor: 0xfff8eb,
    rimIntensity: 1.1,
    ringLightColor: 0xdbeafe,
    ringLightBase: 0.45,
    ringColor: [1.8, 1.9, 2.2],
    haloColor: 0xbfdbfe,
    floorTint: 0xe8edf5,
    panorama: 'white_studio'
  },
  sunset: {
    id: 'sunset',
    label: '골든아워 노을',
    bg: 0x24131c,
    fogDensity: 0.065,
    envIntensity: 0.56,
    exposure: 1.06,
    keyColor: 0xffa064,
    keyIntensity: 2.55,
    fillColor: 0x9b6ba8,
    fillIntensity: 0.68,
    rimColor: 0xff6b81,
    rimIntensity: 1.75,
    ringLightColor: 0xff7847,
    ringLightBase: 0.95,
    ringColor: [2.5, 1.12, 0.58],
    haloColor: 0xff7847,
    floorTint: 0xd6b4a8,
    panorama: 'sunset'
  },
  beach: {
    id: 'beach',
    label: '산토리니 해변',
    bg: 0x4ca6db,
    fogDensity: 0.04,
    envIntensity: 0.72,
    exposure: 1.10,
    keyColor: 0xfff7e6,
    keyIntensity: 2.65,
    fillColor: 0x87cefa,
    fillIntensity: 1.05,
    rimColor: 0xc2f0ff,
    rimIntensity: 1.35,
    ringLightColor: 0x38bdf8,
    ringLightBase: 0.65,
    ringColor: [1.2, 2.1, 2.5],
    haloColor: 0x7dd3fc,
    floorTint: 0xe3d5c0,
    panorama: 'beach'
  },
  cherry_blossom: {
    id: 'cherry_blossom',
    label: '봄 벚꽃 공원',
    bg: 0x33222c,
    fogDensity: 0.055,
    envIntensity: 0.65,
    exposure: 1.08,
    keyColor: 0xffeef4,
    keyIntensity: 2.35,
    fillColor: 0xffb7d5,
    fillIntensity: 0.92,
    rimColor: 0xffd1e8,
    rimIntensity: 1.45,
    ringLightColor: 0xf472b6,
    ringLightBase: 0.78,
    ringColor: [2.4, 1.35, 1.85],
    haloColor: 0xf9a8d4,
    floorTint: 0xe6d3dc,
    panorama: 'cherry_blossom'
  },
  forest: {
    id: 'forest',
    label: '아침 숲속 햇살',
    bg: 0x102119,
    fogDensity: 0.06,
    envIntensity: 0.58,
    exposure: 1.05,
    keyColor: 0xfff3c4,
    keyIntensity: 2.45,
    fillColor: 0x6ee7b7,
    fillIntensity: 0.74,
    rimColor: 0xd9f99d,
    rimIntensity: 1.50,
    ringLightColor: 0x34d399,
    ringLightBase: 0.75,
    ringColor: [1.25, 2.3, 1.45],
    haloColor: 0x6ee7b7,
    floorTint: 0xb8ccb9,
    panorama: 'forest'
  },
  cafe: {
    id: 'cafe',
    label: '파리 감성 카페',
    bg: 0x1e1510,
    fogDensity: 0.075,
    envIntensity: 0.52,
    exposure: 1.04,
    keyColor: 0xffd7a3,
    keyIntensity: 2.25,
    fillColor: 0xb88b68,
    fillIntensity: 0.66,
    rimColor: 0xffb86b,
    rimIntensity: 1.45,
    ringLightColor: 0xf59e0b,
    ringLightBase: 0.88,
    ringColor: [2.45, 1.62, 0.72],
    haloColor: 0xfbbf24,
    floorTint: 0xc9b099,
    panorama: 'cafe'
  },
  penthouse: {
    id: 'penthouse',
    label: '럭셔리 펜트하우스',
    bg: 0x17131e,
    fogDensity: 0.065,
    envIntensity: 0.55,
    exposure: 1.05,
    keyColor: 0xffe4bc,
    keyIntensity: 2.35,
    fillColor: 0x9ca3dc,
    fillIntensity: 0.70,
    rimColor: 0xfbbf24,
    rimIntensity: 1.65,
    ringLightColor: 0xf59e0b,
    ringLightBase: 0.92,
    ringColor: [2.5, 1.85, 0.85],
    haloColor: 0xfcd34d,
    floorTint: 0xc8c0cf,
    panorama: 'penthouse'
  },
  night: {
    id: 'night',
    label: '서울 야경 루프탑',
    bg: 0x070b18,
    fogDensity: 0.075,
    envIntensity: 0.40,
    exposure: 0.99,
    keyColor: 0xb4d0ff,
    keyIntensity: 1.95,
    fillColor: 0x3b5998,
    fillIntensity: 0.62,
    rimColor: 0x7dd3fc,
    rimIntensity: 1.60,
    ringLightColor: 0x38bdf8,
    ringLightBase: 0.90,
    ringColor: [0.85, 1.8, 2.55],
    haloColor: 0x38bdf8,
    floorTint: 0x9fb4cc,
    panorama: 'night'
  },
  neon: {
    id: 'neon',
    label: '도쿄 네온 시티',
    bg: 0x0e061a,
    fogDensity: 0.075,
    envIntensity: 0.48,
    exposure: 1.07,
    keyColor: 0xff77d9,
    keyIntensity: 2.25,
    fillColor: 0x22d3ee,
    fillIntensity: 0.98,
    rimColor: 0xc084fc,
    rimIntensity: 1.95,
    ringLightColor: 0xe879f9,
    ringLightBase: 1.08,
    ringColor: [2.35, 0.72, 2.55],
    haloColor: 0xe879f9,
    floorTint: 0xbba8d4,
    panorama: 'neon'
  }
};

export const MOOD_ORDER = Object.keys(MOOD_PRESETS);

/**
 * Raycaster 부위별 터치 매핑 테이블 (부위별 다양한 포즈·표정 변주 포함)
 */
export const TOUCH_PART_META = {
  head: {
    label: '머리',
    pose: 'idle',
    expr: 'happy',
    variants: [
      { pose: 'idle', expr: 'happy', headNod: true },
      { pose: 'shy', expr: 'smile', headNod: true },
      { pose: 'stretch', expr: 'happy', headNod: false },
      { pose: 'idle', expr: 'sleepy', headNod: true }
    ],
    headNod: true,
    affectionDelta: 1
  },
  face: {
    label: '얼굴/볼',
    pose: 'shy',
    expr: 'shy',
    variants: [
      { pose: 'shy', expr: 'surprised', followUpExpr: 'shy' },
      { pose: 'shy', expr: 'shy' },
      { pose: 'wave', expr: 'wink' },
      { pose: 'model', expr: 'angry', followUpExpr: 'smile' }
    ],
    headNod: false,
    affectionDelta: 1
  },
  arm: {
    label: '어깨/팔',
    pose: 'wave',
    expr: 'smile',
    variants: [
      { pose: 'wave', expr: 'smile' },
      { pose: 'dance', expr: 'happy' },
      { pose: 'model', expr: 'wink' },
      { pose: 'stretch', expr: 'smile' }
    ],
    headNod: false,
    affectionDelta: 1
  },
  hand: {
    label: '손',
    pose: 'wave',
    expr: 'happy',
    variants: [
      { pose: 'wave', expr: 'happy' },
      { pose: 'bow', expr: 'smile' },
      { pose: 'shy', expr: 'smile' },
      { pose: 'dance', expr: 'wink' }
    ],
    headNod: false,
    affectionDelta: 1
  },
  waist: {
    label: '허리/상체',
    pose: 'shy',
    expr: 'surprised',
    followUpExpr: 'shy',
    followUpDelayMs: 850,
    variants: [
      { pose: 'shy', expr: 'surprised', followUpExpr: 'shy' },
      { pose: 'dance', expr: 'surprised', followUpExpr: 'happy' },
      { pose: 'wave', expr: 'angry', followUpExpr: 'shy' },
      { pose: 'shy', expr: 'shy' }
    ],
    headNod: false,
    affectionDelta: 1
  },
  legs: {
    label: '다리',
    pose: 'shy',
    expr: 'surprised',
    followUpExpr: 'ticklish',
    followUpDelayMs: 820,
    variants: [
      { pose: 'shy', expr: 'surprised', followUpExpr: 'ticklish' },
      { pose: 'model', expr: 'playful' },
      { pose: 'shy', expr: 'flustered', followUpExpr: 'shy' },
      { pose: 'idle', expr: 'teasing' }
    ],
    headNod: false,
    affectionDelta: 1
  }
};

/**
 * 성격 프리셋 4종
 */
export const PERSONALITY_PRESETS = {
  innocent: {
    id: 'innocent',
    label: '청순·다정',
    prompt: '차분하고 다정하며 살짝 수줍음이 많은 청순한 말투로 대답해. 상대를 진심으로 아끼고 부드럽게 챙겨줘.'
  },
  cheerful: {
    id: 'cheerful',
    label: '발랄·애교',
    prompt: '에너지가 넘치고 발랄하며 애교 섞인 친근한 반말로 대답해. 밝은 리액션과 장난기를 살짝 섞어줘.'
  },
  cool: {
    id: 'cool',
    label: '쿨·시크',
    prompt: '차분하고 도도하지만 은근히 상대를 챙겨주는 쿨하고 시크한 말투로 짧고 담백하게 대답해.'
  },
  secretary: {
    id: 'secretary',
    label: '비서 모드',
    prompt: '유능하고 친절한 개인 AI 비서처럼 깔끔하고 신뢰감 있는 정중한 해요체로 핵심을 명료하게 안내해.'
  }
};

/**
 * 이전 호감도 레벨 테이블 (v1 -> v2 마이그레이션 강등 방지용)
 */
export const LEGACY_AFFECTION_LEVELS = [
  { level: 1, minPoints: 0 },
  { level: 2, minPoints: 10 },
  { level: 3, minPoints: 25 },
  { level: 4, minPoints: 45 },
  { level: 5, minPoints: 70 },
  { level: 6, minPoints: 100 },
  { level: 7, minPoints: 140 },
  { level: 8, minPoints: 190 },
  { level: 9, minPoints: 250 },
  { level: 10, minPoints: 320 }
];

/**
 * 호감도 레벨 테이블 (Lv.1 ~ Lv.10, 상위 레벨 점진적 난이도 상승 곡선 v2)
 */
export const AFFECTION_LEVELS = [
  { level: 1, minPoints: 0, title: '첫 만남' },
  { level: 2, minPoints: 20, title: '조금 친해진 사이' },
  { level: 3, minPoints: 60, title: '편안한 친구' },
  { level: 4, minPoints: 130, title: '자주 찾는 파트너' },
  { level: 5, minPoints: 240, title: '다정한 단짝' },
  { level: 6, minPoints: 400, title: '특별한 존재' },
  { level: 7, minPoints: 630, title: '마음이 통하는 사이' },
  { level: 8, minPoints: 950, title: '깊은 신뢰' },
  { level: 9, minPoints: 1400, title: '소중한 동반자' },
  { level: 10, minPoints: 2000, title: '영원한 소울메이트' }
];

/**
 * 기존 v1 누적 포인트를 v2 곡선으로 강등 없이 보정 마이그레이션
 */
export function migrateLegacyAffectionPoints(oldPoints = 0) {
  const pts = Math.max(0, Number(oldPoints) || 0);
  let legacyLevel = 1;
  for (const row of LEGACY_AFFECTION_LEVELS) {
    if (pts >= row.minPoints) legacyLevel = row.level;
  }
  const targetRow = AFFECTION_LEVELS.find(r => r.level === legacyLevel) || AFFECTION_LEVELS[0];
  return Math.max(pts, targetRow.minPoints);
}

/**
 * 포인트로 호감도 레벨 정보 계산
 */
export function getAffectionLevelInfo(points = 0) {
  let current = AFFECTION_LEVELS[0];
  let next = AFFECTION_LEVELS[1] || null;
  for (let i = 0; i < AFFECTION_LEVELS.length; i++) {
    if (points >= AFFECTION_LEVELS[i].minPoints) {
      current = AFFECTION_LEVELS[i];
      next = AFFECTION_LEVELS[i + 1] || null;
    }
  }
  const progress = next
    ? Math.min(1, (points - current.minPoints) / Math.max(1, next.minPoints - current.minPoints))
    : 1;
  return {
    level: current.level,
    title: current.title,
    points,
    nextPoints: next ? next.minPoints : current.minPoints,
    progress
  };
}

/**
 * 호감도 파밍 차단 규칙 상수 (출처별 쿨다운 · 보상 포인트)
 */
export const AFFECTION_RULES = {
  TOUCH_COOLDOWN_MS: 30000,       // Lv.1~4 터치 호감도 30초 쿨다운 (+1)
  TOUCH_HIGH_LV_THRESHOLD: 5,     // Lv.5 이상부터 터치 쿨다운 60초 적용
  TOUCH_HIGH_LV_COOLDOWN_MS: 60000,
  PET_COOLDOWN_MS: 25000,         // 쓰담쓰담 전용 25초 쿨다운 (단순 터치와 별도 관리)
  PET_DELTA: 2,                   // 쓰담쓰담 기본 +2
  PET_HIGH_LV_DELTA: 1,           // Lv.5 이상 +1
  CHAT_COOLDOWN_MS: 20000,        // 일반/심화 대화·비전 20초 쿨다운
  TOUCH_DELTA: 1,
  CHAT_LIGHT_DELTA: 1,
  CHAT_DEEP_DELTA: 2,
  VISION_DELTA: 2,
  BRIEFING_DAILY_DELTA: 3,
  POMO_TEST_DELTA: 1,             // 1분 테스트 완주
  POMO_SHORT_DELTA: 4,            // 5분 이상 완주
  POMO_FULL_DELTA: 8              // 25분 이상 완주
};

/**
 * 로컬 달력 기준 날짜 키(YYYY-MM-DD) 반환
 */
export function getLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 출처·쿨다운·중복 입력·일일 제한을 판별해 실제 부여할 호감도 포인트 계산
 */
export function evaluateAffectionGain({
  source,
  meta = {},
  currentLevel = 1,
  now = Date.now(),
  cooldowns = { touch: 0, pet: 0, chat: 0 },
  lastChatText = '',
  lastBriefingDate = '',
  todayStr = getLocalDateKey(new Date(now))
} = {}) {
  switch (source) {
    case 'touch': {
      const cd = currentLevel >= AFFECTION_RULES.TOUCH_HIGH_LV_THRESHOLD
        ? AFFECTION_RULES.TOUCH_HIGH_LV_COOLDOWN_MS
        : AFFECTION_RULES.TOUCH_COOLDOWN_MS;
      if (cooldowns.touch > 0 && (now - cooldowns.touch) < cd) {
        return { delta: 0, reason: 'touch_cooldown' };
      }
      return { delta: AFFECTION_RULES.TOUCH_DELTA, reason: 'ok', nextTouchAt: now };
    }
    case 'pet': {
      if (cooldowns.pet > 0 && (now - cooldowns.pet) < AFFECTION_RULES.PET_COOLDOWN_MS) {
        return { delta: 0, reason: 'pet_cooldown' };
      }
      const delta = currentLevel >= AFFECTION_RULES.TOUCH_HIGH_LV_THRESHOLD
        ? AFFECTION_RULES.PET_HIGH_LV_DELTA
        : AFFECTION_RULES.PET_DELTA;
      return { delta, reason: 'ok', nextPetAt: now };
    }
    case 'local_cmd':
      return { delta: 0, reason: 'local_cmd_no_gain' };
    case 'chat_light':
    case 'chat_deep': {
      const normalized = String(meta.text || '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (!normalized || normalized === lastChatText) {
        return { delta: 0, reason: 'duplicate_chat' };
      }
      if (cooldowns.chat > 0 && (now - cooldowns.chat) < AFFECTION_RULES.CHAT_COOLDOWN_MS) {
        return { delta: 0, reason: 'chat_cooldown' };
      }
      const delta = source === 'chat_deep'
        ? AFFECTION_RULES.CHAT_DEEP_DELTA
        : AFFECTION_RULES.CHAT_LIGHT_DELTA;
      return { delta, reason: 'ok', nextChatAt: now, nextLastChatText: normalized };
    }
    case 'vision': {
      if (cooldowns.chat > 0 && (now - cooldowns.chat) < AFFECTION_RULES.CHAT_COOLDOWN_MS) {
        return { delta: 0, reason: 'vision_cooldown' };
      }
      return { delta: AFFECTION_RULES.VISION_DELTA, reason: 'ok', nextChatAt: now };
    }
    case 'briefing': {
      if (lastBriefingDate && lastBriefingDate === todayStr) {
        return { delta: 0, reason: 'briefing_daily_limit' };
      }
      return { delta: AFFECTION_RULES.BRIEFING_DAILY_DELTA, reason: 'ok', nextBriefingDate: todayStr };
    }
    case 'pomodoro': {
      const mins = Number(meta.minutes) || 0;
      const delta = mins >= 25
        ? AFFECTION_RULES.POMO_FULL_DELTA
        : (mins >= 5 ? AFFECTION_RULES.POMO_SHORT_DELTA : AFFECTION_RULES.POMO_TEST_DELTA);
      return { delta, reason: 'ok' };
    }
    default:
      return { delta: 0, reason: 'unknown_source' };
  }
}
