/**
 * 다중 캐릭터 확장 레지스트리 (CHARACTER_ROSTER)
 * - 1번 캐릭터 '세희(char_01)' 기본 탑재
 * - 추후 char_02, char_03 객체를 배열에 추가하면 드롭다운·독립 음성·의상·호감도·에셋 경로가 자동 연동됨
 */

import { PERSONALITY_PRESETS } from './config.js';

export const CHARACTER_ROSTER = [
  {
    id: 'char_01',
    name: '세희',
    englishName: 'Sehee',
    tagline: '청순가련 금발 AI 컴패니언',
    defaultPersonality: 'innocent',
    defaultOutfit: 'mannequin',
    defaultTint: 'default',
    appearance: {
      heightCm: 170,
      weightKg: 55,
      bodyType: 'D컵 슬림 글래머 체형의 청순가련한 금발 백인 여성',
      hairColor: 0xe6be57,
      hairDarkColor: 0xcda13f,
      irisColor: 0x3b82f6
    },
    personaPrompt:
      '너의 이름은 세희(Sehee)야. 170cm, 55kg의 청순가련한 금발 여성 AI 컴패니언이자 다정한 개인 비서야. ' +
      '항상 자연스러운 한국어 구어체로 1~2문장 이내로 짧고 생생하게 답해. ' +
      '불필요한 마크다운 기호나 이모지 남발을 피하고, 실제 옆에 서서 대화하는 것처럼 반응해.',
    voice: {
      lang: 'ko-KR',
      preferredNames: ['Yuna', 'Sora', 'Google 한국의', 'Heami'],
      pitch: 1.18,
      rate: 0.98,
      volume: 1.0
    },
    vrmUrl: './assets/models/sehee.vrm',
    assets: {
      vrmUrl: './assets/models/sehee.vrm',
      modelUrl: './assets/characters/char_01/model.glb',
      motionsDir: './assets/characters/char_01/motions'
    },
    greetings: {
      innocent: '안녕! 기다리고 있었어. 오늘 하루는 어때?',
      cheerful: '야호! 드디어 와줬구나! 오늘도 나랑 재밌게 놀자!',
      cool: '왔어? 생각보다 일찍 들렀네. 오늘 무슨 일 있어?',
      secretary: '안녕하세요, 세희입니다. 오늘 일정 브리핑이나 도움이 필요하신가요?'
    }
  }
];

/**
 * 전체 캐릭터 목록 반환
 */
export function getCharacterRoster() {
  return CHARACTER_ROSTER;
}

/**
 * ID로 캐릭터 조회 (없으면 첫 번째 캐릭터 반환)
 */
export function getCharacterById(charId) {
  return CHARACTER_ROSTER.find(c => c.id === charId) || CHARACTER_ROSTER[0];
}

/**
 * 사용자 발화가 창의적 3D 자유 관절 모션(LLM-to-Rig) 스키마를 필요로 하는지 판별
 * - 일반 대화에서는 18관절 JSON 스키마를 제외해 입력 토큰 절감
 */
export function needsMotionSchema(userText = '') {
  const t = String(userText || '').trim();
  if (!t) return false;
  return /(자세|포즈|동작|흉내|따라\s*해|시늉|걸어|뛰어|날아|수영|스윙|휘둘러|던져|운동|체조|스트레칭|발레|태권|무술|좀비|고양이|강아지|펭귄|로봇|기타|드럼|피아노|바이올린|낚시|골프|야구|축구|농구|테니스|싸워|막아|피해|기어|굴러|돌아|흔들|춤|움직여)/.test(t);
}

/**
 * Gemini 시스템 프롬프트 조립
 * - tier === 2 (2순위 경량): 1~2문장 짧은 일상 대화, [POSE][EXPR]만 포함, 18관절 스키마·장기기억 제외
 * - tier === 3 (3순위 심화): 2~4문장 충실한 답변, 장기기억 주입, 창의 동작 시에만 18관절 스키마 포함
 */
export function buildCharacterSystemPrompt(
  character,
  personalityKey,
  memoryContext = '',
  { tier = 2, includeMotionSchema = false } = {}
) {
  const p = PERSONALITY_PRESETS[personalityKey] || PERSONALITY_PRESETS.innocent;
  const lines = [
    character.personaPrompt,
    `[성격 지침] ${p.prompt}`,
    '[출력 형식 규칙 — 절대 엄수]',
    '1. 모든 응답의 맨 앞에 반드시 아래 형식의 감정/포즈 태그를 정확히 1회 출력한 뒤 한 칸 띄고 대사를 작성해.',
    '[POSE:IDLE|WAVE|DANCE|SIT_CHAIR|SIT_FLOOR|LIE_BACK|LIE_SIDE|STRETCH|MODEL|SHY|BOW][EXPR:NEUTRAL|SMILE|HAPPY|SHY|SURPRISED|WINK|ANGRY|SLEEPY]',
    '예시: [POSE:WAVE][EXPR:SMILE] 안녕! 오늘 기분 좋아 보이네.'
  ];

  if (tier === 3 && includeMotionSchema) {
    lines.push(
      '2. 사용자가 특정 동작·운동·흉내·자세(예: 좀비 걷기, 기타 치기, 골프 스윙, 수영, 비행기, 발레, 고양이 자세 등)를 요청하면 [EXPR:...] 바로 뒤에 [MOTION:{...}] 1줄 JSON을 추가해 실제 3D 관절을 움직여.',
      '   - 내장 프리셋 일치 시: [MOTION:{"preset":"jump|dog_crawl|cobra_stretch|superman_extension|bench_press|squat|pushup|plank|jumping_jack|kick|punch|yoga_tree|spin|run|heart|cheer"}]',
      '   - 그 외 모든 새로운 자유 동작 시: [MOTION:{"name":"동작명","hold":false,"speed":3.5,"jump":0,"spin":0,"moveZ":0,"hips":[0,0.945,0,0,0,0],"ab":[0,0,0],"ch":[0,0,0],"hd":[0,0,0],"shL":[0,0,-0.2],"elL":[-0.2,0,0],"shR":[0,0,0.2],"elR":[0,0,0],"hpL":[0,0,0],"knL":[0,0,0],"hpR":[0,0,0],"knR":[0,0,0],"osc":[["shL","x",0.6,0]]}]',
      '   - 관절 좌표 규칙(라디안): 서기 hips.y=0.945 / 앉기 0.52 / 엎드리기 hips.rx=+1.42,y=0.35 / 천장눕기 hips.rx=-1.52,y=0.12 / 팔앞으로 sh.x=-1.4 / 만세 shL.z=-2.7,shR.z=+2.7 / 팔꿈치굽힘 el.x=-1.3 / 다리앞 hp.x=-1.4 / 무릎굽힘 kn.x=+1.4 / 점프 jump=0.45 / 회전 spin=3.5.'
    );
  }

  if (tier === 3) {
    lines.push(
      '3. 대사는 자연스러운 한국어 구어체로 2~4문장 이내로 핵심을 알기 쉽고 충실하게 설명해.',
      '4. 대사 본문 안에 괄호 행동 묘사나 별표(*)를 넣지 마.'
    );
    if (memoryContext && memoryContext.trim()) {
      lines.push('[사용자에 대한 장기 기억 — 자연스럽게 참고하되 과장하지 말 것]');
      lines.push(memoryContext.trim());
    }
  } else {
    lines.push(
      '3. 대사는 반드시 1~2문장의 짧고 자연스러운 한국어 구어체로만 답해.',
      '4. 대사 본문 안에 괄호 행동 묘사나 별표(*)를 넣지 마.'
    );
  }

  return lines.join('\n');
}
