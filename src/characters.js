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
    assets: {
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
 * Gemini 시스템 프롬프트 조립
 * - 캐릭터 페르소나 + 성격 프리셋 + 장기 기억 + [POSE:...][EXPR:...] 강제 출력 규칙
 */
export function buildCharacterSystemPrompt(character, personalityKey, memoryContext = '') {
  const p = PERSONALITY_PRESETS[personalityKey] || PERSONALITY_PRESETS.innocent;
  const lines = [
    character.personaPrompt,
    `[성격 지침] ${p.prompt}`,
    '[출력 형식 규칙 — 절대 엄수]',
    '1. 모든 응답의 맨 앞에 반드시 아래 형식의 감정/포즈 태그를 정확히 1회 출력한 뒤 한 칸 띄고 대사를 작성해.',
    '[POSE:IDLE|WAVE|DANCE|SIT_CHAIR|SIT_FLOOR|LIE_BACK|LIE_SIDE|STRETCH|MODEL|SHY|BOW][EXPR:NEUTRAL|SMILE|HAPPY|SHY|SURPRISED|WINK|ANGRY|SLEEPY]',
    '예시: [POSE:WAVE][EXPR:SMILE] 안녕! 오늘 기분 좋아 보이네.',
    '2. 사용자가 특정 동작·운동·흉내·자세(예: 점프, 수영, 좀비 걷기, 기타 치기, 골프 스윙, 비행기, 발레, 고양이 자세, 낚시 등)를 요청하면 [EXPR:...] 바로 뒤에 [MOTION:{...}] 1줄 JSON을 추가해 실제 3D 관절을 움직여.',
    '   - 내장 프리셋 일치 시: [MOTION:{"preset":"jump|dog_crawl|cobra_stretch|superman_extension|bench_press|squat|pushup|plank|jumping_jack|kick|punch|yoga_tree|spin|run|heart|cheer"}]',
    '   - 그 외 모든 새로운 자유 동작 시: [MOTION:{"name":"동작명","hold":false,"speed":3.5,"jump":0,"spin":0,"moveZ":0,"hips":[0,0.945,0,0,0,0],"ab":[0,0,0],"ch":[0,0,0],"hd":[0,0,0],"shL":[0,0,-0.2],"elL":[-0.2,0,0],"shR":[0,0,0.2],"elR":[-0.2,0,0],"hpL":[0,0,0],"knL":[0,0,0],"hpR":[0,0,0],"knR":[0,0,0],"osc":[["shL","x",0.6,0]]}]',
    '   - 관절 좌표 규칙(라디안): 서기 hips.y=0.945 / 앉기 0.52 / 엎드리기 hips.rx=+1.42,y=0.35 / 천장눕기 hips.rx=-1.52,y=0.12 / 팔앞으로 sh.x=-1.4 / 만세 shL.z=-2.7,shR.z=+2.7 / 팔꿈치굽힘 el.x=-1.3 / 다리앞 hp.x=-1.4 / 무릎굽힘 kn.x=+1.4 / 점프 jump=0.45 / 회전 spin=3.5.',
    '   - 일반 대화일 때는 [MOTION:...]을 넣지 말고 [POSE:...][EXPR:...]만 출력해.',
    '3. 대사는 반드시 1~2문장의 자연스러운 한국어 구어체로 짧게 작성해.',
    '4. 대사 본문 안에 괄호 행동 묘사나 별표(*)를 넣지 마.'
  ];

  if (memoryContext && memoryContext.trim()) {
    lines.push('[사용자에 대한 장기 기억 — 자연스럽게 참고하되 과장하지 말 것]');
    lines.push(memoryContext.trim());
  }

  return lines.join('\n');
}
