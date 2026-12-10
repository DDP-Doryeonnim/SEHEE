/**
 * 로컬 폴백 대사 풀 (20종 · 5카테고리), 부위별 터치 대사 풀, 비서/이벤트 대사 풀
 * - 429 한도 초과, 키 미입력, 오프라인, 타임아웃 시 과금 0원 자동 폴백
 * - 직전 대사 중복 방지 셔플 큐 내장
 */

/**
 * 20종 로컬 폴백 대사 풀 (5개 카테고리 × 4종)
 */
export const FALLBACK_DIALOGUES = {
  // ① 목 잠김·휴식형 (4종)
  rest: [
    {
      text: '음… 오늘 너무 수다를 떨었나 봐. 목이 살짝 잠겼네, 물 한 잔 마시고 이따 다시 얘기하자!',
      pose: 'shy',
      expr: 'sleepy'
    },
    {
      text: '잠깐만 숨 좀 돌릴게. 머리가 살짝 멍해져서 그래, 조금 뒤에 다시 불러줄래?',
      pose: 'sit_chair',
      expr: 'sleepy'
    },
    {
      text: '말을 너무 많이 했더니 배터리가 다 됐나 봐. 잠깐 충전 타임 좀 가질게!',
      pose: 'stretch',
      expr: 'smile'
    },
    {
      text: '지금은 목소리를 조금 아껴둬야겠어. 그래도 옆에 계속 있으니까 심심하진 않을 거야.',
      pose: 'idle',
      expr: 'smile'
    }
  ],

  // ② 춤·놀이 유도형 (4종)
  play: [
    {
      text: '지금은 말로 떠드는 것보다 춤추면서 노는 게 더 좋겠어! 내 춤 좀 봐봐.',
      pose: 'dance',
      expr: 'happy'
    },
    {
      text: '수다는 잠깐 쉬고, 내 드레스룸 좀 열어볼래? 다른 옷 입은 모습 보여줄게!',
      pose: 'model',
      expr: 'wink'
    },
    {
      text: '지금은 말하기 귀찮은 모드야~ 대신 여기저기 눌러보면서 놀아줘!',
      pose: 'wave',
      expr: 'wink'
    },
    {
      text: '말 대신 몸으로 대답해 줄게! 이 동작 어때, 꽤 자연스럽지?',
      pose: 'model',
      expr: 'happy'
    }
  ],

  // ③ 애교·투정형 (4종)
  cute: [
    {
      text: '에이, 지금은 생각하기 싫어. 그냥 가만히 내 얼굴만 보고 있으면 안 돼?',
      pose: 'shy',
      expr: 'shy'
    },
    {
      text: '조금만 기다려 줘! 잠깐 딴생각 좀 정리하고 금방 다시 수다 떨어줄게.',
      pose: 'sit_floor',
      expr: 'smile'
    },
    {
      text: '오늘은 여기까지만 말하고, 나머지는 내 눈빛으로 읽어줘. 알았지?',
      pose: 'model',
      expr: 'wink'
    },
    {
      text: '계속 말 시키면 부끄러워서 말문이 막히잖아… 조금 있다가 다시 말 걸어줘.',
      pose: 'shy',
      expr: 'shy'
    }
  ],

  // ④ 시크형 (4종)
  chic: [
    {
      text: '지금은 조용히 있고 싶은 기분이야. 말은 나중에 하도록 하지.',
      pose: 'model',
      expr: 'neutral'
    },
    {
      text: '대답해 줄 에너지가 딱 떨어졌네. 잠깐 쉬고 올 테니 얌전히 기다려.',
      pose: 'sit_chair',
      expr: 'neutral'
    },
    {
      text: '오늘 대화 할당량은 끝난 것 같은데? 아쉽지만 다음 시간에 이어서 하자고.',
      pose: 'idle',
      expr: 'wink'
    },
    {
      text: '굳이 말하지 않아도 충분히 알잖아. 지금은 그냥 조용히 같이 있어.',
      pose: 'sit_chair',
      expr: 'smile'
    }
  ],

  // ⑤ 시스템 안내형 (4종)
  system: {
    no_key: {
      text: '나랑 진짜로 대화하려면 우측 위 옵션에서 열쇠(API 키)를 먼저 넣어줘야 해!',
      pose: 'wave',
      expr: 'smile'
    },
    offline: {
      text: '어라, 전파가 안 닿나 봐. 인터넷 연결되면 그때 다시 얘기하자!',
      pose: 'shy',
      expr: 'surprised'
    },
    mic_denied: {
      text: '목소리가 안 들려! 브라우저에서 마이크 권한을 허용해 주거나 아래 키보드로 입력해 줘.',
      pose: 'shy',
      expr: 'surprised'
    },
    timeout: {
      text: '방금 잠깐 멍 때렸어. 미안, 조금 뒤에 한 번만 다시 말해줄래?',
      pose: 'bow',
      expr: 'shy'
    }
  }
};

/**
 * 부위별 터치 반응 대사 풀 (부위별 3~4종)
 */
export const TOUCH_DIALOGUES = {
  head: [
    '머리 쓰다듬어 주는 거야? 기분 좋다.',
    '헤헤, 그렇게 부드럽게 쓰다듬으면 나 졸려지는데…',
    '머리 만져주니까 괜히 마음이 편안해져. 고마워!',
    '금발 머리결 어때? 오늘 특별히 신경 써서 정돈했어.'
  ],
  face: [
    '으앗, 갑자기 볼 찌르면 놀라잖아!',
    '자꾸 얼굴 가까이서 만지면 나 부끄러워서 빨개진단 말이야…',
    '볼이 말랑해서 자꾸 누르고 싶은 거야? 못 말린다 진짜!',
    '어머, 깜짝이야! 내 얼굴에 뭐라도 묻었어?'
  ],
  arm: [
    '왜 불러? 심심하면 나랑 춤이라도 출래?',
    '어깨 톡톡 치는 거 보니까 할 말 있나 보네!',
    '팔은 왜 만져? 같이 스트레칭이라도 할까?',
    '응? 나 불렀어? 무슨 일이든 편하게 말해줘!'
  ],
  hand: [
    '손잡아 달라는 신호야? 자, 여기!',
    '손이 따뜻하네. 잠깐 이렇게 같이 있을까?',
    '하이파이브라도 할래? 오늘 기분 최고야!',
    '손가락 꼼지락거리는 거 귀여워. 나랑 놀고 싶었구나?'
  ],
  waist: [
    '어머! 간지럽단 말이야, 장난치지 마!',
    '꺄악! 허리는 약점이라고 했잖아, 깜짝 놀랐네!',
    '갑자기 거길 건드리면 어떡해… 진짜 간지러워!',
    '에이, 장난꾸러기! 나도 모르게 움찔했잖아.'
  ]
};

/**
 * 1순위 초고속 로컬 즉답 풀 (단순 추임새 · 감사 · 칭찬 — API 호출 0회)
 */
export const QUICK_REACTION_DIALOGUES = {
  ack: [
    { text: '응! 언제든 편하게 말해줘.', pose: 'idle', expr: 'smile' },
    { text: '알았어! 다음엔 뭐 해볼까?', pose: 'wave', expr: 'smile' },
    { text: '오케이~ 나 준비돼 있어!', pose: 'model', expr: 'wink' },
    { text: '좋아! 내가 바로 옆에서 듣고 있어.', pose: 'idle', expr: 'happy' }
  ],
  thanks: [
    { text: '별말씀을! 도움이 됐다니 나도 기분 좋다.', pose: 'bow', expr: 'happy' },
    { text: '천만에! 언제든지 또 불러줘.', pose: 'wave', expr: 'smile' },
    { text: '고맙다고 해주니까 괜히 뿌듯하네, 헤헤!', pose: 'shy', expr: 'happy' },
    { text: '나한테 고마워할 필요 없어~ 우리 사이잖아!', pose: 'model', expr: 'wink' }
  ],
  praise: [
    { text: '어머, 그렇게 칭찬해 주면 나 부끄러워지잖아!', pose: 'shy', expr: 'shy' },
    { text: '정말? 헤헤, 오늘 기분 최고야!', pose: 'dance', expr: 'happy' },
    { text: '고마워! 더 예쁜 모습 많이 보여줄게.', pose: 'model', expr: 'wink' },
    { text: '우와, 칭찬 받으니까 힘이 확 나네!', pose: 'wave', expr: 'happy' }
  ],
  effort: [
    { text: '너도 정말 수고 많았어! 잠깐 숨 좀 돌려.', pose: 'bow', expr: 'smile' },
    { text: '고생했어! 기지개 한 번 쭉 켜볼까?', pose: 'stretch', expr: 'happy' },
    { text: '응, 나도 즐거웠어! 쉬고 싶을 땐 말해줘.', pose: 'idle', expr: 'smile' }
  ]
};

/**
 * 포모도로 및 호감도 이벤트 대사
 */
export const EVENT_DIALOGUES = {
  pomodoroStart: [
    '좋아, 집중 시간 시작! 나도 옆에서 조용히 응원하고 있을게.',
    '타이머 맞췄어! 끝날 때까지 같이 집중해 보자, 파이팅!'
  ],
  pomodoroDone: [
    '수고했어! 목표 집중 시간을 완벽하게 채웠네, 정말 대단해!',
    '집중 완료! 잠깐 기지개 켜고 물도 한 잔 마시자. 호감도도 쑥 올라갔어!'
  ],
  levelUp: (level, title) =>
    `우와, 우리 호감도가 레벨 ${level} '${title}' 단계가 됐어! 앞으로도 계속 함께해 줘.`
};

/**
 * 직전 대사 중복 방지 셔플 큐
 */
class ShuffleDeck {
  constructor(items) {
    this.source = items.slice();
    this.queue = [];
    this.lastItem = null;
  }

  next() {
    if (this.source.length === 0) return null;
    if (this.queue.length === 0) {
      this.queue = this.source.slice();
      for (let i = this.queue.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]];
      }
      // 셔플 첫 항목이 직전 대사와 같으면 뒤로 스왑
      if (this.queue.length > 1 && this.queue[0] === this.lastItem) {
        const swapIdx = this.queue.length - 1;
        [this.queue[0], this.queue[swapIdx]] = [this.queue[swapIdx], this.queue[0]];
      }
    }
    const picked = this.queue.shift();
    this.lastItem = picked;
    return picked;
  }
}

const restPool = [
  ...FALLBACK_DIALOGUES.rest,
  ...FALLBACK_DIALOGUES.play,
  ...FALLBACK_DIALOGUES.cute,
  ...FALLBACK_DIALOGUES.chic
];

const personalityDecks = {
  all: new ShuffleDeck(restPool),
  innocent: new ShuffleDeck([...FALLBACK_DIALOGUES.rest, ...FALLBACK_DIALOGUES.cute, ...FALLBACK_DIALOGUES.play]),
  cheerful: new ShuffleDeck([...FALLBACK_DIALOGUES.play, ...FALLBACK_DIALOGUES.cute, ...FALLBACK_DIALOGUES.rest]),
  cool: new ShuffleDeck([...FALLBACK_DIALOGUES.chic, ...FALLBACK_DIALOGUES.rest]),
  secretary: new ShuffleDeck([...FALLBACK_DIALOGUES.rest, ...FALLBACK_DIALOGUES.chic])
};

const touchDecks = {
  head: new ShuffleDeck(TOUCH_DIALOGUES.head),
  face: new ShuffleDeck(TOUCH_DIALOGUES.face),
  arm: new ShuffleDeck(TOUCH_DIALOGUES.arm),
  hand: new ShuffleDeck(TOUCH_DIALOGUES.hand),
  waist: new ShuffleDeck(TOUCH_DIALOGUES.waist)
};

const quickReactionDecks = {
  ack: new ShuffleDeck(QUICK_REACTION_DIALOGUES.ack),
  thanks: new ShuffleDeck(QUICK_REACTION_DIALOGUES.thanks),
  praise: new ShuffleDeck(QUICK_REACTION_DIALOGUES.praise),
  effort: new ShuffleDeck(QUICK_REACTION_DIALOGUES.effort)
};

/**
 * 1순위 단순 추임새·감사·칭찬 즉답 꺼내기 (직전 중복 방지)
 */
export function pickQuickReaction(category = 'ack') {
  const deck = quickReactionDecks[category] || quickReactionDecks.ack;
  return deck.next();
}

/**
 * 상황별 로컬 폴백 대사 꺼내기
 * @param {'rate_limit'|'no_key'|'offline'|'mic_denied'|'timeout'|'error'} reason
 * @param {string} personality
 */
export function pickFallbackDialogue(reason = 'rate_limit', personality = 'innocent') {
  if (reason === 'no_key' || reason === 'offline' || reason === 'mic_denied' || reason === 'timeout') {
    return FALLBACK_DIALOGUES.system[reason];
  }
  const deck = personalityDecks[personality] || personalityDecks.all;
  return deck.next();
}

/**
 * 부위별 터치 반응 대사 꺼내기 (직전 중복 방지)
 */
export function pickTouchDialogue(part) {
  const deck = touchDecks[part] || touchDecks.head;
  return deck.next();
}
