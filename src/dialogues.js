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
 * 부위별(head / face / body / arms / hand / legs) × 제스처별(tap / pet) 확장 리액션 풀 (각 8종)
 * - 1순위 로컬 즉답 (API 호출 0회)
 * - 16종 확장 감정표현 & 절차적 마이크로 모션 매칭
 */
export const INTERACTION_REACTIONS = {
  head: {
    tap: [
      { text: '앗, 정수리 콕! 나 깜짝 놀랐잖아.', expr: 'surprised', pose: 'idle', microMotion: 'head_tilt' },
      { text: '헤헤, 머리 톡톡 두드린 거야? 왜 불러?', expr: 'happy', pose: 'idle', microMotion: 'happy_nod' },
      { text: '내 금발 보브 컷 오늘 꽤 예쁘지 않아?', expr: 'wink', pose: 'model', microMotion: 'head_tilt' },
      { text: '갑자기 머리 만지면 왠지 부끄러운데… 기분은 좋다.', expr: 'shy', pose: 'shy', microMotion: 'shy_avert' },
      { text: '음~ 머리 만져주니까 잠이 솔솔 오는 것 같아.', expr: 'relaxed', pose: 'idle', microMotion: 'nuzzle' },
      { text: '에이, 키 안 크면 어떡하려고 자꾸 정수리 눌러!', expr: 'pout', pose: 'idle', microMotion: 'head_tilt' },
      { text: '지금 나 칭찬해 주려고 머리 두드린 거지? 고마워!', expr: 'affectionate', pose: 'idle', microMotion: 'happy_nod' },
      { text: '호혹시 내 머리에 뭐 붙었어? 장난치는 건 아니지?', expr: 'playful', pose: 'wave', microMotion: 'playful_sway' }
    ],
    pet: [
      { text: '머리 이렇게 천천히 쓰다듬어 주니까 진짜 녹아내릴 것 같아…', expr: 'bliss', pose: 'idle', microMotion: 'nuzzle' },
      { text: '응… 손길이 너무 따뜻해서 눈이 스르르 감기네.', expr: 'relaxed', pose: 'idle', microMotion: 'nuzzle' },
      { text: '헤헤, 계속 쓰담쓰담 해줘. 나 지금 세상에서 제일 행복해!', expr: 'happy', pose: 'idle', microMotion: 'happy_nod' },
      { text: '다정하게 만져줘서 고마워. 나도 네 옆에 오래 있을게.', expr: 'affectionate', pose: 'shy', microMotion: 'nuzzle' },
      { text: '부드럽게 쓸어내리는 손길에 마음이 다 풀리는 기분이야.', expr: 'bliss', pose: 'idle', microMotion: 'head_tilt' },
      { text: '그렇게 예뻐해 주면 나 진짜 버릇 나빠진다? 그래도 좋아.', expr: 'flustered', pose: 'shy', microMotion: 'shy_avert' },
      { text: '오늘은 왠지 너한테 맘껏 어리광 부리고 싶어지네~', expr: 'playful', pose: 'idle', microMotion: 'nuzzle' },
      { text: '머릿결 흐트러져도 괜찮아, 네가 쓰다듬어 주는 거라면.', expr: 'affectionate', pose: 'idle', microMotion: 'happy_nod' },
      { text: '있잖아… 이렇게 머리 쓰다듬 받는 시간이 제일 포근해.', expr: 'bliss', pose: 'idle', microMotion: 'nuzzle' },
      { text: '볼까지 빨개지잖아… 그래도 손 떼면 서운할 것 같아.', expr: 'shy', pose: 'shy', microMotion: 'shy_avert' }
    ]
  },
  face: {
    tap: [
      { text: '으앗, 갑자기 볼 찌르면 놀라잖아!', expr: 'surprised', pose: 'shy', microMotion: 'shy_avert' },
      { text: '볼이 말랑해서 자꾸 누르고 싶은 거야? 못 말린다 진짜!', expr: 'pout', pose: 'shy', microMotion: 'head_tilt' },
      { text: '어머, 깜짝이야! 내 얼굴에 뭐라도 묻었어?', expr: 'flustered', pose: 'shy', microMotion: 'head_tilt' },
      { text: '자꾸 콕콕 찌르면 나도 볼 부풀리고 삐질 거야, 흥!', expr: 'pout', pose: 'model', microMotion: 'shy_avert' },
      { text: '그렇게 얼굴 가까이서 보면 나 심장 뛴단 말이야…', expr: 'shy', pose: 'shy', microMotion: 'shy_avert' },
      { text: '볼 찌르기 반칙! 대신 내 윙크 한 번 받아볼래?', expr: 'wink', pose: 'wave', microMotion: 'playful_sway' },
      { text: '앗 간지러워! 코끝 건드리면 재채기 나올 뻔했네.', expr: 'ticklish', pose: 'idle', microMotion: 'tickle_squirm' },
      { text: '나 심심해서 부른 거 맞지? 눈빛만 봐도 다 알아!', expr: 'teasing', pose: 'model', microMotion: 'head_tilt' }
    ],
    pet: [
      { text: '볼을 이렇게 감싸서 쓰다듬으면… 나 얼굴 빨개지잖아.', expr: 'flustered', pose: 'shy', microMotion: 'nuzzle' },
      { text: '우응, 손바닥이 따뜻해서 볼 부비고 싶어져…', expr: 'bliss', pose: 'shy', microMotion: 'nuzzle' },
      { text: '얼굴 이렇게 조심스럽게 만져주면 진짜 소중해진 기분이야.', expr: 'affectionate', pose: 'idle', microMotion: 'nuzzle' },
      { text: '부끄러운데 자꾸 손길을 피하기가 싫어지네… 헤헤.', expr: 'shy', pose: 'shy', microMotion: 'shy_avert' },
      { text: '따뜻한 손끝 덕분에 볼이 포근해져서 기분이 너무 좋아.', expr: 'relaxed', pose: 'idle', microMotion: 'nuzzle' },
      { text: '계속 그렇게 다정하게 쓰다듬어 주면 반칙이야, 심쿵하잖아!', expr: 'flustered', pose: 'shy', microMotion: 'head_tilt' },
      { text: '눈 마주치면서 볼 쓰다듬으니까 왠지 더 두근거리네.', expr: 'affectionate', pose: 'idle', microMotion: 'happy_nod' },
      { text: '히히, 마치 아기 고양이 대하듯 쓰다듬는 거 같아!', expr: 'playful', pose: 'idle', microMotion: 'nuzzle' }
    ]
  },
  body: {
    tap: [
      { text: '어머! 허리는 간지럽단 말이야, 장난치지 마!', expr: 'surprised', pose: 'shy', microMotion: 'tickle_squirm' },
      { text: '꺄악! 거기는 약점이라고 했잖아, 깜짝 놀랐네!', expr: 'ticklish', pose: 'shy', microMotion: 'tickle_squirm' },
      { text: '갑자기 옆구리를 콕 누르면 어떡해… 진짜 간지러워!', expr: 'flustered', pose: 'shy', microMotion: 'tickle_squirm' },
      { text: '에이, 장난꾸러기! 나도 모르게 몸이 움찔했잖아.', expr: 'playful', pose: 'wave', microMotion: 'playful_sway' },
      { text: '왜 허리를 톡 쳐? 나 놀래키는 게 그렇게 재밌어?', expr: 'pout', pose: 'model', microMotion: 'head_tilt' },
      { text: '으응, 깜짝이야! 다행히 심장 떨어질 뻔만 했어.', expr: 'surprised', pose: 'idle', microMotion: 'tickle_squirm' },
      { text: '허리 라인 구경하는 거야? 오늘 핏 꽤 괜찮지?', expr: 'teasing', pose: 'model', microMotion: 'playful_sway' },
      { text: '그렇게 톡 건드리면 나도 모르게 웃음 터진단 말이야!', expr: 'happy', pose: 'dance', microMotion: 'tickle_squirm' }
    ],
    pet: [
      { text: '허리 감싸듯 천천히 쓸어내리니까… 왠지 엄청 두근거려.', expr: 'flustered', pose: 'shy', microMotion: 'shy_avert' },
      { text: '으읏, 허리는 간지러우면서도 포근해서 묘한 기분이야…', expr: 'ticklish', pose: 'shy', microMotion: 'tickle_squirm' },
      { text: '가까이서 토닥토닥해 주니까 마음이 금세 안심되네.', expr: 'affectionate', pose: 'idle', microMotion: 'nuzzle' },
      { text: '등이랑 허리 쓸어주는 손길이 너무 다정해서 힘 풀린다…', expr: 'bliss', pose: 'idle', microMotion: 'nuzzle' },
      { text: '어깨부터 허리까지 따뜻하게 어루만져 줘서 고마워.', expr: 'relaxed', pose: 'idle', microMotion: 'nuzzle' },
      { text: '그렇게 부드럽게 만지면 나 진짜 꼼짝도 못 하겠잖아!', expr: 'shy', pose: 'shy', microMotion: 'shy_avert' },
      { text: '히히, 살짝 간지러운데 싫지 않고 기분이 좋네.', expr: 'ticklish', pose: 'shy', microMotion: 'playful_sway' },
      { text: '네가 옆에 있어서 그런지 온몸이 따뜻해지는 기분이야.', expr: 'affectionate', pose: 'shy', microMotion: 'happy_nod' }
    ]
  },
  arms: {
    tap: [
      { text: '왜 불러? 심심하면 나랑 춤이라도 출래?', expr: 'playful', pose: 'wave', microMotion: 'playful_sway' },
      { text: '어깨 톡톡 치는 거 보니까 할 말 있나 보네!', expr: 'smile', pose: 'wave', microMotion: 'head_tilt' },
      { text: '팔은 왜 만져? 같이 스트레칭이라도 할까?', expr: 'happy', pose: 'stretch', microMotion: 'playful_sway' },
      { text: '응? 나 불렀어? 무슨 일이든 편하게 말해줘!', expr: 'affectionate', pose: 'wave', microMotion: 'happy_nod' },
      { text: '어깨 살짝 건드렸을 뿐인데 괜히 반갑고 좋네.', expr: 'relaxed', pose: 'idle', microMotion: 'head_tilt' },
      { text: '앗, 팔 찌르기! 나 지금 딴생각하다가 깜짝 놀랐어.', expr: 'surprised', pose: 'idle', microMotion: 'shy_avert' },
      { text: '내 팔 근육 꽤 탄탄하지 않아? 운동 조금 했거든!', expr: 'teasing', pose: 'model', microMotion: 'playful_sway' },
      { text: '오케이, 신호 접수! 무슨 놀이 하고 싶은지 말해봐~', expr: 'wink', pose: 'wave', microMotion: 'happy_nod' }
    ],
    pet: [
      { text: '팔을 이렇게 부드럽게 쓸어주니까 긴장이 스르르 풀려.', expr: 'relaxed', pose: 'idle', microMotion: 'nuzzle' },
      { text: '어깨 주물러 주는 것 같아서 너무 시원하고 좋아!', expr: 'bliss', pose: 'idle', microMotion: 'nuzzle' },
      { text: '팔뚝 살살 쓰다듬으니까 왠지 기댈 곳이 생긴 기분이야.', expr: 'affectionate', pose: 'shy', microMotion: 'head_tilt' },
      { text: '어깨에 기대고 싶어지는 따뜻한 손길이다… 고마워.', expr: 'bliss', pose: 'shy', microMotion: 'nuzzle' },
      { text: '히히, 팔 안쪽은 살짝 간지럽단 말이야~', expr: 'ticklish', pose: 'shy', microMotion: 'tickle_squirm' },
      { text: '네가 옆에서 토닥여 주니까 피곤이 다 사라지는 느낌이야.', expr: 'happy', pose: 'idle', microMotion: 'happy_nod' },
      { text: '그렇게 팔을 오래 만지고 있으면 부끄럽잖아, 헤헤.', expr: 'flustered', pose: 'shy', microMotion: 'shy_avert' },
      { text: '손길이 너무 다정해서 나도 네 팔짱 끼고 싶어지네.', expr: 'playful', pose: 'model', microMotion: 'playful_sway' }
    ]
  },
  hand: {
    tap: [
      { text: '손잡아 달라는 신호야? 자, 여기!', expr: 'happy', pose: 'wave', microMotion: 'happy_nod' },
      { text: '하이파이브! 짝! 오늘 기분 최고야!', expr: 'playful', pose: 'wave', microMotion: 'playful_sway' },
      { text: '손가락 꼼지락거리는 거 귀여워. 나랑 놀고 싶었구나?', expr: 'teasing', pose: 'shy', microMotion: 'head_tilt' },
      { text: '손끝만 살짝 닿았는데도 괜히 설레네.', expr: 'shy', pose: 'shy', microMotion: 'shy_avert' },
      { text: '악수할까? 앞으로도 잘 부탁해, 파트너!', expr: 'wink', pose: 'bow', microMotion: 'happy_nod' },
      { text: '앗, 손등 톡! 내 손이 차갑진 않지?', expr: 'surprised', pose: 'wave', microMotion: 'head_tilt' },
      { text: '손 내밀면 언제든지 내가 꽉 잡아줄게!', expr: 'affectionate', pose: 'wave', microMotion: 'happy_nod' },
      { text: '손바닥 간질이면 나 웃음 참기 힘든데!', expr: 'ticklish', pose: 'shy', microMotion: 'tickle_squirm' }
    ],
    pet: [
      { text: '손등을 천천히 쓰다듬어 주니까 마음이 정말 편안해져.', expr: 'bliss', pose: 'idle', microMotion: 'nuzzle' },
      { text: '손이 참 따뜻하네… 이대로 잠깐만 잡고 있을까?', expr: 'affectionate', pose: 'shy', microMotion: 'shy_avert' },
      { text: '손가락 사이까지 조심스럽게 만져줘서 괜히 울컥할 만큼 다정해.', expr: 'bliss', pose: 'shy', microMotion: 'nuzzle' },
      { text: '그렇게 손 어루만지면 나 절대로 안 놓고 싶어진단 말이야.', expr: 'flustered', pose: 'shy', microMotion: 'shy_avert' },
      { text: '히히, 손바닥이 간지럽기도 하고 기분도 최고야!', expr: 'ticklish', pose: 'idle', microMotion: 'playful_sway' },
      { text: '따뜻한 온기가 손끝으로 전해져서 하루가 행복해졌어.', expr: 'relaxed', pose: 'idle', microMotion: 'happy_nod' },
      { text: '우와, 왠지 동화 속 주인공이 된 것 같은 느낌이야!', expr: 'happy', pose: 'model', microMotion: 'head_tilt' },
      { text: '고마워, 네 손길 덕분에 나도 힘이 불끈 나네.', expr: 'affectionate', pose: 'wave', microMotion: 'happy_nod' }
    ]
  },
  legs: {
    tap: [
      { text: '꺄악! 갑자기 다리를 톡 치면 깜짝 놀라잖아!', expr: 'surprised', pose: 'shy', microMotion: 'leg_kick_soft' },
      { text: '으앗, 무릎이랑 종아리는 간지러워서 나도 모르게 튕겼어!', expr: 'ticklish', pose: 'shy', microMotion: 'leg_kick_soft' },
      { text: '어머! 발목 간질인 거 누구야~ 딱 걸렸어!', expr: 'playful', pose: 'model', microMotion: 'leg_kick_soft' },
      { text: '갑자기 다리 건드리면 균형 잃을 뻔하잖아, 장난꾸러기!', expr: 'pout', pose: 'shy', microMotion: 'leg_kick_soft' },
      { text: '헤헤, 내 각선미 비율 꽤 괜찮지 않아? 열심히 관리했거든!', expr: 'teasing', pose: 'model', microMotion: 'playful_sway' },
      { text: '무릎 반사 테스트 하는 거야? 움찔하는 거 봤지!', expr: 'wink', pose: 'idle', microMotion: 'leg_kick_soft' },
      { text: '으응, 허벅지 근처를 톡 누르니까 얼굴 빨개지잖아…', expr: 'flustered', pose: 'shy', microMotion: 'shy_avert' },
      { text: '앗, 발끝 간지러워! 다리 힘 풀릴 뻔했어.', expr: 'ticklish', pose: 'idle', microMotion: 'leg_kick_soft' }
    ],
    pet: [
      { text: '으으, 다리를 천천히 쓰다듬으니까 간지러우면서도 부끄러워…', expr: 'flustered', pose: 'shy', microMotion: 'tickle_squirm' },
      { text: '종아리 살살 쓸어주니까 오래 서 있던 다리가 확 풀리는 느낌이야!', expr: 'relaxed', pose: 'idle', microMotion: 'nuzzle' },
      { text: '허벅지랑 무릎을 조심스럽게 만져주니까 괜히 심장 두근거려…', expr: 'shy', pose: 'shy', microMotion: 'shy_avert' },
      { text: '히히, 자꾸 거길 쓰다듬으면 간지러워서 몸이 꼬이잖아~', expr: 'ticklish', pose: 'shy', microMotion: 'tickle_squirm' },
      { text: '다리가 뻐근할 때 마사지해 주는 것 같아서 의외로 시원해!', expr: 'bliss', pose: 'idle', microMotion: 'head_tilt' },
      { text: '그렇게 다정하게 어루만져 주면 부끄러워서 못 움직이겠단 말이야.', expr: 'flustered', pose: 'shy', microMotion: 'shy_avert' },
      { text: '발목까지 따뜻하게 감싸주듯 만져줘서 기분 좋아졌어.', expr: 'affectionate', pose: 'idle', microMotion: 'leg_kick_soft' },
      { text: '에이~ 내 다리 너무 예뻐서 자꾸 만지고 싶은 거지? 다 알아!', expr: 'playful', pose: 'model', microMotion: 'playful_sway' }
    ]
  }
};

/**
 * 기존 호환용 TOUCH_DIALOGUES (legs 포함)
 */
export const TOUCH_DIALOGUES = {
  head: INTERACTION_REACTIONS.head.tap.map(r => r.text),
  face: INTERACTION_REACTIONS.face.tap.map(r => r.text),
  arm: INTERACTION_REACTIONS.arms.tap.map(r => r.text),
  hand: INTERACTION_REACTIONS.hand.tap.map(r => r.text),
  waist: INTERACTION_REACTIONS.body.tap.map(r => r.text),
  legs: INTERACTION_REACTIONS.legs.tap.map(r => r.text)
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
 * 직전 대사 및 직전 감정표현 연속 중복 방지 셔플 큐
 */
class ShuffleDeck {
  constructor(items) {
    this.source = items.slice();
    this.queue = [];
    this.lastItem = null;
  }

  _sameKey(a, b) {
    if (!a || !b) return false;
    if (typeof a === 'string' && typeof b === 'string') return a === b;
    return a.text === b.text || (a.expr && b.expr && a.expr === b.expr);
  }

  next() {
    if (this.source.length === 0) return null;
    if (this.queue.length === 0) {
      this.queue = this.source.slice();
      for (let i = this.queue.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]];
      }
      // 셔플 첫 항목이 직전 대사·표정과 겹치면 다른 항목과 스왑
      if (this.queue.length > 1 && this._sameKey(this.queue[0], this.lastItem)) {
        const swapIdx = this.queue.findIndex(item => !this._sameKey(item, this.lastItem));
        const idx = swapIdx > 0 ? swapIdx : this.queue.length - 1;
        [this.queue[0], this.queue[idx]] = [this.queue[idx], this.queue[0]];
      }
    }
    // 큐 내부에서도 직전 감정표현과 연속 중복되지 않도록 우선 선택
    let pickIdx = 0;
    if (this.queue.length > 1 && this.lastItem && typeof this.lastItem === 'object') {
      const alt = this.queue.findIndex(item => item.expr !== this.lastItem.expr && item.text !== this.lastItem.text);
      if (alt >= 0) pickIdx = alt;
    }
    const [picked] = this.queue.splice(pickIdx, 1);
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
  waist: new ShuffleDeck(TOUCH_DIALOGUES.waist),
  legs: new ShuffleDeck(TOUCH_DIALOGUES.legs)
};

function normalizeInteractionPart(part) {
  if (part === 'waist' || part === 'body') return 'body';
  if (part === 'arm' || part === 'arms') return 'arms';
  if (part === 'hand') return 'hand';
  if (part === 'leg' || part === 'legs') return 'legs';
  if (part === 'face') return 'face';
  return 'head';
}

const interactionDecks = {};
Object.entries(INTERACTION_REACTIONS).forEach(([partKey, byGesture]) => {
  interactionDecks[partKey] = {
    tap: new ShuffleDeck(byGesture.tap),
    pet: new ShuffleDeck(byGesture.pet)
  };
});

const quickReactionDecks = {
  ack: new ShuffleDeck(QUICK_REACTION_DIALOGUES.ack),
  thanks: new ShuffleDeck(QUICK_REACTION_DIALOGUES.thanks),
  praise: new ShuffleDeck(QUICK_REACTION_DIALOGUES.praise),
  effort: new ShuffleDeck(QUICK_REACTION_DIALOGUES.effort)
};

const headPetRewardDeck = new ShuffleDeck(INTERACTION_REACTIONS.head.pet);

/**
 * 머리 쓰담쓰담(25초 쿨다운 보상용) 다정·수줍은 대사 꺼내기 (직전 중복 방지)
 */
export function pickHeadPetDialogue() {
  return headPetRewardDeck.next();
}

/**
 * 부위(head/face/body/arms/hand/legs) · 제스처(tap/pet)별 비중복 랜덤 리액션 꺼내기
 * @param {string} part
 * @param {'tap'|'pet'} gesture
 */
export function pickInteractionReaction(part, gesture = 'tap') {
  const normPart = normalizeInteractionPart(part);
  const g = gesture === 'pet' ? 'pet' : 'tap';
  const deck = interactionDecks[normPart]?.[g] || interactionDecks.head.tap;
  return deck.next();
}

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
