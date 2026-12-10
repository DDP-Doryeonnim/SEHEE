/**
 * [비서 확장] 도구 라우터
 * 1) 모닝/스케줄 음성 브리핑 (현재 시각 + Open-Meteo 날씨 + 저장된 할 일)
 * 2) 메모 / 할 일 음성 명령 처리
 * 3) 포모도로 집중 타이머 엔진 (25분 / 15분 / 5분 / 1분 테스트용)
 * 4) 음성 미니게임 3종 (오늘의 운세 뽑기 / 끝말잇기 / 스무고개 — 오프라인·429 완벽 동작)
 */

import { MOOD_PRESETS, MOOD_ORDER, OUTFIT_LIST, OUTFIT_TINTS } from './config.js';
import { pickQuickReaction } from './dialogues.js';
import { memory } from './memory.js';
import { fetchWeather } from './bridge.js';
import { matchLibraryMotion } from './motions.js';

/**
 * 1) 모닝 · 스케줄 브리핑 데이터 생성
 */
export async function generateBriefing() {
  const now = new Date();
  const weekdays = ['일', '월', '화', '수', '목', '금', '토'];
  const hours = now.getHours();
  const mins = String(now.getMinutes()).padStart(2, '0');
  const ampm = hours < 12 ? '오전' : '오후';
  const h12 = hours % 12 || 12;
  const dateStr = `${now.getMonth() + 1}월 ${now.getDate()}일 (${weekdays[now.getDay()]})`;
  const timeStr = `${ampm} ${h12}시 ${mins}분`;

  const weather = await fetchWeather();
  const pendingTodos = memory.getPendingTodos();
  const memos = memory.getAll().memos.slice(0, 3);

  let todoSpeech = '아직 등록된 할 일이 없어요. 여유롭게 하루를 계획해 볼까요?';
  if (pendingTodos.length > 0) {
    const topItems = pendingTodos.slice(0, 3).map(t => t.text).join(', ');
    todoSpeech = `남은 할 일은 총 ${pendingTodos.length}개예요. ${topItems} 일정이 기다리고 있어요.`;
  }

  const speech = `지금은 ${dateStr} ${timeStr}이에요. ${weather.summary} ${todoSpeech}`;

  return {
    dateStr,
    timeStr,
    weather,
    pendingTodos,
    memos,
    speech
  };
}

/**
 * 2) 포모도로 집중 타이머 엔진
 */
export class PomodoroTimer {
  constructor({ onTick, onComplete, onStateChange } = {}) {
    this.onTick = onTick || (() => {});
    this.onComplete = onComplete || (() => {});
    this.onStateChange = onStateChange || (() => {});

    this.totalSeconds = 0;
    this.remainingSeconds = 0;
    this.running = false;
    this.paused = false;
    this._timerId = null;
  }

  start(minutes = 25) {
    this.stop(false);
    this.totalSeconds = Math.max(1, Math.round(minutes * 60));
    this.remainingSeconds = this.totalSeconds;
    this.running = true;
    this.paused = false;

    this.onStateChange({ active: true, paused: false, remainingSeconds: this.remainingSeconds, totalSeconds: this.totalSeconds });
    this.onTick(this.remainingSeconds, this.formatTime(this.remainingSeconds));

    this._timerId = setInterval(() => {
      if (this.paused) return;
      this.remainingSeconds -= 1;
      if (this.remainingSeconds <= 0) {
        this.remainingSeconds = 0;
        this.onTick(0, '00:00');
        clearInterval(this._timerId);
        this._timerId = null;
        this.running = false;
        this.paused = false;
        this.onStateChange({ active: false, paused: false, remainingSeconds: 0, totalSeconds: this.totalSeconds });
        this.onComplete(minutes);
      } else {
        this.onTick(this.remainingSeconds, this.formatTime(this.remainingSeconds));
      }
    }, 1000);
  }

  togglePause() {
    if (!this.running) return false;
    this.paused = !this.paused;
    this.onStateChange({
      active: true,
      paused: this.paused,
      remainingSeconds: this.remainingSeconds,
      totalSeconds: this.totalSeconds
    });
    return this.paused;
  }

  stop(notify = true) {
    clearInterval(this._timerId);
    this._timerId = null;
    const wasRunning = this.running;
    this.running = false;
    this.paused = false;
    this.remainingSeconds = 0;
    if (notify && wasRunning) {
      this.onStateChange({ active: false, paused: false, remainingSeconds: 0, totalSeconds: 0 });
    }
  }

  formatTime(sec = this.remainingSeconds) {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  }
}

/**
 * 3) 로컬 음성 미니게임 3종 엔진 (오늘의 운세 / 끝말잇기 / 스무고개)
 *    - 429 한도 초과 / 오프라인 환경에서도 100% 독립 작동
 */
const FORTUNES = [
  { grade: '대길 ✨', score: 98, msg: '오늘은 모든 일이 술술 풀리는 최고의 날이야! 망설이던 일을 바로 시작해 봐.', item: '따뜻한 아메리카노', color: '골드' },
  { grade: '대길 🌟', score: 95, msg: '반가운 소식이나 기분 좋은 우연이 찾아올 거야. 환하게 웃으면 행운이 배가 돼!', item: '이어폰', color: '스카이블루' },
  { grade: '상길 🍀', score: 89, msg: '집중력이 아주 좋은 날이야. 중요한 작업을 오전에 끝내면 오후가 훨씬 여유로워져.', item: '메모장', color: '에메랄드' },
  { grade: '상길 💫', score: 86, msg: '주변 사람에게 따뜻한 한마디를 건네면 큰 행운으로 돌아오는 하루야.', item: '손수건', color: '로즈핑크' },
  { grade: '중길 ☀️', score: 80, msg: '평온하고 안정적인 하루가 될 거야. 잠깐 산책하면서 바람을 쐬면 아이디어가 떠올라.', item: '텀블러', color: '화이트' },
  { grade: '중길 🎵', score: 78, msg: '좋아하는 음악을 들으면서 리듬을 타면 막혔던 일이 의외로 쉽게 풀릴 거야.', item: '플레이리스트', color: '라벤더' },
  { grade: '소길 🌼', score: 72, msg: '서두르기보다 차근차근 점검할수록 좋은 결과가 따라와. 충분한 수분 섭취 잊지 마!', item: '물병', color: '민트' },
  { grade: '소길 🌙', score: 70, msg: '오늘은 작은 휴식이 보약이야. 15분만 눈을 감고 쉬어도 컨디션이 확 살아나.', item: '안대', color: '네이비' }
];

const WORD_CHAIN_DICT = [
  '가방', '방울', '울음', '음악', '악기', '기차', '차표', '표정', '정원', '원숭이',
  '이름', '름름', '사과', '과자', '자전거', '거울', '울타리', '리본', '본능', '능력',
  '역사', '사랑', '랑데부', '부채', '채소', '소풍', '풍선', '선물', '물감', '감자',
  '자석', '석양', '양말', '말투', '투명', '명상', '상자', '자료', '요리', '리듬',
  '바다', '다람쥐', '쥐불놀이', '이불', '불꽃', '꽃잎', '잎새', '새벽', '벽지', '지갑',
  '갑옷', '옷장', '장미', '미소', '소리', '리모컨', '컨디션', '선풍기', '기린', '인형',
  '형광등', '등대', '대나무', '무지개', '개구리', '리허설', '설탕', '탕수육', '육교', '교실',
  '실내화', '화분', '분수', '수박', '박수', '수첩', '첩보', '보물', '물고기', '기억',
  '억새', '새우', '우산', '산책', '책상', '상상', '상추', '추억', '우주', '주머니',
  '니트', '트럭', '럭비', '비행기', '기분', '분위기', '기적', '적도', '도서관', '관람차',
  '차갑다', '다이어리', '리조트', '트럼펫', '하늘', '늘보', '보석', '석류', '유리', '리더',
  '더위', '위성', '성공', '공책', '책임', '임금', '금발', '발자국', '국화', '화요일',
  '일기', '기쁨', '별빛', '빛깔', '깔개', '개나리', '나비', '비누', '누나', '나무',
  '무대', '대답', '답장', '장난감', '감동', '동화', '화장품', '품격', '격려', '여우',
  '우유', '유성', '성격', '커피', '피아노', '노래', '래퍼', '퍼즐', '즐거움', '구름'
];

const DUEUM_MAP = {
  '녀': '여', '뇨': '요', '뉴': '유', '니': '이',
  '랴': '야', '려': '여', '례': '예', '료': '요', '류': '유', '리': '이',
  '라': '나', '래': '내', '로': '노', '뢰': '뇌', '루': '누', '르': '느'
};

const TWENTY_Q_ITEMS = [
  { answer: '사과', category: '과일', clues: ['빨갛거나 초록색이야', '아삭아삭하고 달콤해', '백설공주 이야기에 나와'], tags: ['음식', '과일', '먹', '빨', '달', '나무', '식물'] },
  { answer: '고양이', category: '동물', clues: ['야옹하고 울어', '수염이 있고 집에서 많이 키워', '높은 곳을 좋아해'], tags: ['동물', '생물', '애완', '반려', '털', '귀여', '네발'] },
  { answer: '스마트폰', category: '전자기기', clues: ['매일 손에 들고 다녀', '전화도 하고 인터넷도 돼', '화면 터치로 조작해'], tags: ['전자', '기계', '물건', '손', '화면', '통신', '휴대'] },
  { answer: '우산', category: '생활용품', clues: ['비 오는 날 꼭 필요해', '펼쳤다 접었다 할 수 있어', '머리 위로 들고 써'], tags: ['물건', '비', '날씨', '생활', '접', '손'] },
  { answer: '피아노', category: '악기', clues: ['검은 건반과 흰 건반이 있어', '아름다운 소리가 나', '손가락으로 연주해'], tags: ['악기', '음악', '소리', '물건', '건반', '크'] },
  { answer: '커피', category: '음료', clues: ['향기가 아주 진해', '졸릴 때 많이 마셔', '카페에서 제일 인기 많아'], tags: ['음식', '음료', '마시', '카페', '쓰', '검', '따뜻', '차갑'] },
  { answer: '자전거', category: '탈것', clues: ['바퀴가 두 개야', '페달을 밟아서 달려', '기름 없이 친환경적이야'], tags: ['탈것', '교통', '바퀴', '운동', '물건', '야외'] },
  { answer: '태양', category: '자연', clues: ['낮에 하늘에서 빛나', '아주 뜨겁고 눈부셔', '지구를 따뜻하게 비춰줘'], tags: ['자연', '하늘', '우주', '빛', '뜨거', '크', '둥글'] },
  { answer: '라면', category: '음식', clues: ['끓는 물에 3~4분이면 완성돼', '꼬불꼬불한 면이 들어있어', '야식으로 최고야'], tags: ['음식', '먹', '뜨거', '면', '매', '요리'] },
  { answer: '책', category: '물건', clues: ['종이가 여러 장 묶여 있어', '도서관이나 서점에 많아', '지식과 이야기가 담겨 있어'], tags: ['물건', '종이', '공부', '읽', '네모', '도서관'] }
];

export class MiniGameEngine {
  constructor() {
    this.activeGame = null; // null | 'wordchain' | 'twentyq'
    this.usedWords = new Set();
    this.lastWord = '';
    this.tqTarget = null;
    this.tqCount = 0;
  }

  getActiveGame() {
    return this.activeGame;
  }

  stopGame() {
    const prev = this.activeGame;
    this.activeGame = null;
    this.usedWords.clear();
    this.lastWord = '';
    this.tqTarget = null;
    this.tqCount = 0;
    return prev;
  }

  /**
   * ① 오늘의 운세 뽑기
   */
  drawFortune() {
    const picked = FORTUNES[Math.floor(Math.random() * FORTUNES.length)];
    return {
      ...picked,
      speech: `오늘의 운세는 ${picked.grade}, 행운 점수 ${picked.score}점! ${picked.msg} 행운 아이템은 ${picked.item}이야.`,
      pose: picked.score >= 85 ? 'dance' : 'wave',
      expr: picked.score >= 85 ? 'happy' : 'smile'
    };
  }

  /**
   * ② 끝말잇기 시작
   */
  startWordChain() {
    this.activeGame = 'wordchain';
    this.usedWords.clear();
    const starters = ['사과', '바다', '하늘', '음악', '선물', '커피', '구름'];
    const first = starters[Math.floor(Math.random() * starters.length)];
    this.usedWords.add(first);
    this.lastWord = first;
    return {
      text: `끝말잇기 시작! 내가 먼저 할게. '${first}'! '${first[first.length - 1]}'(으)로 시작하는 단어를 말해줘. 그만하려면 '그만'이라고 해!`,
      pose: 'wave',
      expr: 'happy'
    };
  }

  /**
   * ③ 스무고개 시작
   */
  startTwentyQ() {
    this.activeGame = 'twentyq';
    this.tqTarget = TWENTY_Q_ITEMS[Math.floor(Math.random() * TWENTY_Q_ITEMS.length)];
    this.tqCount = 0;
    return {
      text: `스무고개 시작! 내가 속으로 하나를 골랐어. 힌트: 카테고리는 '${this.tqTarget.category}'야! 질문을 하거나 '힌트'라고 말해봐.`,
      pose: 'model',
      expr: 'wink'
    };
  }

  /**
   * 진행 중인 미니게임 입력 처리
   */
  handleInput(rawText) {
    const text = String(rawText || '').trim();
    if (!this.activeGame) return null;

    if (/^(그만|종료|끝|나가기|포기)/.test(text)) {
      const answerInfo = this.activeGame === 'twentyq' && this.tqTarget
        ? ` 정답은 '${this.tqTarget.answer}'였어!`
        : '';
      this.stopGame();
      return {
        text: `게임 종료! 재밌었어.${answerInfo} 또 놀고 싶으면 언제든 말해줘!`,
        pose: 'bow',
        expr: 'smile'
      };
    }

    if (this.activeGame === 'wordchain') {
      return this._playWordChainTurn(text);
    }
    if (this.activeGame === 'twentyq') {
      return this._playTwentyQTurn(text);
    }
    return null;
  }

  _playWordChainTurn(input) {
    const word = input.replace(/[^가-힣]/g, '');
    if (word.length < 2) {
      return {
        text: `두 글자 이상의 한글 단어를 말해줘! 현재 제시어는 '${this.lastWord}'야.`,
        pose: 'shy',
        expr: 'surprised'
      };
    }

    const expectedChar = this.lastWord[this.lastWord.length - 1];
    const altChar = DUEUM_MAP[expectedChar] || expectedChar;
    const firstChar = word[0];

    if (firstChar !== expectedChar && firstChar !== altChar) {
      const hintChar = altChar !== expectedChar ? `'${expectedChar}' 또는 '${altChar}'` : `'${expectedChar}'`;
      return {
        text: `앗, ${hintChar}(으)로 시작해야 해! '${this.lastWord}' 다음 단어를 다시 말해줘.`,
        pose: 'shy',
        expr: 'angry'
      };
    }

    if (this.usedWords.has(word)) {
      return {
        text: `'${word}'는 이미 나온 단어잖아! 다른 단어로 말해줘.`,
        pose: 'shy',
        expr: 'wink'
      };
    }

    this.usedWords.add(word);
    const tail = word[word.length - 1];
    const tailAlt = DUEUM_MAP[tail] || tail;

    const candidates = WORD_CHAIN_DICT.filter(
      w => !this.usedWords.has(w) && (w[0] === tail || w[0] === tailAlt)
    );

    if (candidates.length === 0) {
      this.stopGame();
      return {
        text: `으악, '${tail}'(으)로 시작하는 단어가 생각이 안 나! 네가 이겼어, 대단하다!`,
        pose: 'dance',
        expr: 'surprised'
      };
    }

    const reply = candidates[Math.floor(Math.random() * candidates.length)];
    this.usedWords.add(reply);
    this.lastWord = reply;
    const nextChar = reply[reply.length - 1];
    return {
      text: `'${word}' 좋았어! 그럼 나는 '${reply}'! 자, '${nextChar}'(으)로 이어줘.`,
      pose: 'wave',
      expr: 'happy'
    };
  }

  _playTwentyQTurn(input) {
    const item = this.tqTarget;
    this.tqCount += 1;

    if (input.includes(item.answer)) {
      const tries = this.tqCount;
      this.stopGame();
      return {
        text: `딩동댕! ${tries}번 만에 정답 '${item.answer}'을(를) 맞혔어! 정말 똑똑하다!`,
        pose: 'dance',
        expr: 'happy'
      };
    }

    if (this.tqCount >= 20) {
      const ans = item.answer;
      this.stopGame();
      return {
        text: `20번을 다 썼네! 정답은 '${ans}'였어. 다음 판에는 꼭 맞혀봐!`,
        pose: 'shy',
        expr: 'wink'
      };
    }

    if (/힌트/.test(input)) {
      const clueIdx = Math.min(item.clues.length - 1, Math.floor((this.tqCount - 1) / 2));
      return {
        text: `(${this.tqCount}/20) 특별 힌트! ${item.clues[clueIdx]}. 이제 감이 와?`,
        pose: 'model',
        expr: 'smile'
      };
    }

    const matched = item.tags.some(tag => input.includes(tag));
    if (matched) {
      return {
        text: `(${this.tqCount}/20) 응, 맞아! 아주 좋은 질문이야. 조금만 더 좁혀봐!`,
        pose: 'wave',
        expr: 'happy'
      };
    }

    const extraClue = this.tqCount % 3 === 0
      ? ` 힌트 하나 줄게: ${item.clues[Math.floor(this.tqCount / 3) % item.clues.length]}.`
      : '';
    return {
      text: `(${this.tqCount}/20) 음, 그건 아니야!${extraClue}`,
      pose: 'idle',
      expr: 'neutral'
    };
  }
}

/**
 * 실사 무드 10종 음성 키워드 매칭
 */
const MOOD_VOICE_RULES = [
  { id: 'white_studio',   re: /(화이트\s*스튜디오|화보\s*스튜디오|하얀\s*스튜디오|화보\s*무드|화이트\s*무드)/ },
  { id: 'day',            re: /(스튜디오\s*낮|기본\s*스튜디오|기본\s*무드|낮\s*무드|다크\s*스튜디오)/ },
  { id: 'sunset',         re: /(골든\s*아워|노을|석양)/ },
  { id: 'beach',          re: /(산토리니|해변|바닷가)/ },
  { id: 'cherry_blossom', re: /(벚꽃|봄\s*공원|꽃길)/ },
  { id: 'forest',         re: /(숲속|아침\s*숲|숲\s*무드|숲\s*배경)/ },
  { id: 'cafe',           re: /(파리\s*카페|감성\s*카페|카페\s*무드|카페\s*배경|카페로)/ },
  { id: 'penthouse',      re: /(펜트\s*하우스|럭셔리|라운지)/ },
  { id: 'night',          re: /(서울\s*야경|루프탑|야경\s*무드|야경\s*배경|야경으로|밤\s*무드)/ },
  { id: 'neon',           re: /(도쿄\s*네온|네온\s*시티|네온\s*무드|네온\s*배경|네온으로|사이버)/ }
];

const OUTFIT_VOICE_RULES = [
  { id: 'mannequin', re: /(마네킹|기본\s*몸체|기본\s*상태)/ },
  { id: 'casual',    re: /(사복|일상복|캐주얼)/ },
  { id: 'dress',     re: /(드레스|원피스)/ },
  { id: 'sport',     re: /(스포츠\s*웨어|스포츠복|운동복|트레이닝복|레깅스)/ },
  { id: 'bikini',    re: /(비키니|수영복)/ }
];

const TINT_VOICE_RULES = [
  { id: 'white',   re: /(화이트|하얀색|흰색|하얗게)/ },
  { id: 'black',   re: /(블랙|검은색|검정색|까만색)/ },
  { id: 'rose',    re: /(로즈\s*핑크|로즈색|장미색|핑크색|핑크|분홍색|분홍)/ },
  { id: 'sky',     re: /(스카이\s*블루|하늘색|파란색|블루)/ },
  { id: 'emerald', re: /(에메랄드|초록색|녹색|그린|민트색)/ },
  { id: 'default', re: /(원래\s*색|기본\s*색|틴트\s*초기화)/ }
];

/**
 * Tier B-①: 기본 11종 포즈 정밀 매칭 (복합어 우선 배치)
 */
const BASE_POSE_RULES = [
  {
    id: 'sit_floor',
    label: '바닥 앉기',
    expr: 'smile',
    re: /(바닥(?:에)?\s*앉|털썩\s*앉|주저\s*앉|바닥\s*앉기)/,
    reply: '바닥에 편하게 털썩 앉았어! 여기 앉아 있으니까 아늑하네.'
  },
  {
    id: 'sit_chair',
    label: '앉기',
    expr: 'smile',
    re: /(의자(?:에)?\s*앉|스툴(?:에)?\s*앉|단정히\s*앉|무릎\s*앉|앉아\s*봐|앉아\s*줘|앉아$|앉으|앉기)/,
    reply: '바닥에 단정히 앉았어! 잠깐 쉬면서 얘기하자.'
  },
  {
    id: 'lie_side',
    label: '옆으로 눕기',
    expr: 'smile',
    re: /(옆으로\s*누워|옆으로\s*눕|기대\s*누워|기대어?\s*눕)/,
    reply: '옆으로 편하게 기대 누웠어. 어때, 여유로워 보이지?'
  },
  {
    id: 'lie_back',
    label: '천장 눕기',
    expr: 'sleepy',
    re: /(천장\s*보고\s*누워|편하게\s*누워|천장\s*눕기|누워\s*봐|누워\s*줘|누워$|눕기)/,
    reply: '편하게 누웠어~ 천장 보니까 마음이 탁 풀린다.'
  },
  {
    id: 'idle',
    label: '일어서기(기본 자세)',
    expr: 'smile',
    re: /(일어서|일어나|서\s*있어|차렷|기본\s*자세|원래\s*자세)/,
    reply: '짜잔, 바로 일어섰어! 이제 뭐 해볼까?'
  },
  {
    id: 'wave',
    label: '손 흔들기',
    expr: 'happy',
    re: /(손\s*흔들|인사\s*손|바이\s*바이|안녕\s*손)/,
    reply: '안녕안녕! 이렇게 힘차게 손 흔들어 줄게!'
  },
  {
    id: 'dance',
    label: '댄스',
    expr: 'happy',
    re: /(춤\s*좀?\s*춰|춤춰|댄스|춤\s*추)/,
    reply: '신나는 리듬에 맞춰 춤춰 볼게! 내 춤 어때?'
  },
  {
    id: 'stretch',
    label: '기지개',
    expr: 'happy',
    re: /(기지개|몸\s*좀\s*풀|스트레칭\s*해)/,
    reply: '으으~ 기지개 쭉 켜니까 몸이 한결 가벼워졌어!'
  },
  {
    id: 'model',
    label: '모델 포즈',
    expr: 'wink',
    re: /(모델\s*포즈|포즈\s*취해|화보\s*포즈|멋진\s*포즈)/,
    reply: '짜잔! 화보 모델처럼 포즈 잡아봤어, 멋지지?'
  },
  {
    id: 'shy',
    label: '수줍음 포즈',
    expr: 'shy',
    re: /(수줍어\s*해|부끄러워\s*해|수줍음\s*포즈)/,
    reply: '으응… 자꾸 그렇게 쳐다보면 나 진짜 부끄러워져…'
  },
  {
    id: 'bow',
    label: '인사',
    expr: 'smile',
    re: /(꾸벅\s*인사|배꼽\s*인사|인사\s*해|인사해|절\s*해)/,
    reply: '정중하게 꾸벅 인사드릴게요! 반가워요.'
  }
];

/**
 * Tier B-③: 8종 표정 정밀 매칭 (복합어 우선 배치)
 */
const EXPR_VOICE_RULES = [
  { id: 'happy',     label: '활짝 웃음', re: /(활짝\s*웃|환하게\s*웃|크게\s*웃|활짝\s*미소)/, reply: '하하! 이렇게 활짝 웃으니까 기분까지 좋아지네!' },
  { id: 'smile',     label: '미소',      re: /(웃어\s*봐|웃어\s*줘|미소\s*지어|미소\s*표정|예쁘게\s*웃)/, reply: '방긋~ 부드럽게 미소 지어봤어!' },
  { id: 'shy',       label: '수줍음',    re: /(수줍은\s*표정|부끄러운\s*표정)/, reply: '볼이 살짝 빨개진 것 같아… 부끄럽네.' },
  { id: 'surprised', label: '놀람',      re: /(놀란\s*표정|깜짝\s*놀라|놀라\s*봐)/, reply: '어머, 깜짝이야! 놀란 표정 제대로 나왔어?' },
  { id: 'wink',      label: '윙크',      re: /(윙크\s*해|윙크\s*봐|윙크)/, reply: '찡긋! 내 윙크 받아줘!' },
  { id: 'angry',     label: '삐짐',      re: /(삐져\s*봐|삐진\s*표정|화난\s*표정|화내\s*봐)/, reply: '흥! 나 지금 제대로 삐졌단 말이야!' },
  { id: 'sleepy',    label: '졸림',      re: /(졸린\s*표정|졸려\s*보여|하품\s*해)/, reply: '후암… 눈꺼풀이 스르르 무거워지네.' },
  { id: 'neutral',   label: '기본 표정', re: /(기본\s*표정|무표정|표정\s*풀어)/, reply: '알았어, 차분하게 기본 표정으로 돌아왔어.' }
];

/**
 * 4) 음성/텍스트 통합 명령 라우터 (API 최소화 3단계 분류: Tier A / Tier B / Tier C)
 * - Tier A: 순수 UI·시스템 제어 & 로컬 미니게임 (API 호출 0회)
 * - Tier B: 1차 로컬 즉시 실행(0ms) + 2차 초경량 API 대답 선택적 호출
 * - 반환값 null -> Tier C (풀 Gemini API 대화/비전/미등록 창의 행동)
 */
export async function routeAssistantCommand(rawText, {
  miniGame,
  pomodoro,
  currentMood = 'day',
  onBriefingReady,
  onMemoryChanged,
  onUIAction
} = {}) {
  const text = String(rawText || '').trim();
  if (!text) return null;

  // ==================== [Tier A: API 호출 0회] ====================

  // A-1. 진행 중인 로컬 미니게임 답변 최우선 처리
  if (miniGame && miniGame.getActiveGame()) {
    const res = miniGame.handleInput(text);
    if (res) {
      return { handled: true, tier: 1, type: 'minigame', ...res };
    }
  }

  // A-2. UI 숨김 / 보이기
  if (/(UI|유아이|화면\s*버튼|메뉴)\s*(숨겨|숨김|가려|꺼)/i.test(text)) {
    if (onUIAction) onUIAction({ action: 'set_ui_hidden', hidden: true });
    return { handled: true, tier: 1, type: 'ui', text: '화면을 깔끔하게 숨겼어!', pose: 'idle', expr: 'smile' };
  }
  if (/(UI|유아이|화면\s*버튼|메뉴)\s*(보여|복구|켜|나타)/i.test(text)) {
    if (onUIAction) onUIAction({ action: 'set_ui_hidden', hidden: false });
    return { handled: true, tier: 1, type: 'ui', text: '메뉴를 다시 보여줄게!', pose: 'idle', expr: 'smile' };
  }

  // A-3. AR / 블룸 시스템 토글
  if (/(AR|에이알|카메라\s*배경|증강\s*현실)\s*(켜|시작|열어|온|on)/i.test(text)) {
    if (onUIAction) onUIAction({ action: 'set_ar', enabled: true });
    return { handled: true, tier: 1, type: 'ar', text: 'AR 카메라 배경을 켜볼게! 이제 현실 공간에 같이 있어.', pose: 'wave', expr: 'happy' };
  }
  if (/(AR|에이알|카메라\s*배경|증강\s*현실)\s*(꺼|중지|닫아|오프|off)/i.test(text)) {
    if (onUIAction) onUIAction({ action: 'set_ar', enabled: false });
    return { handled: true, tier: 1, type: 'ar', text: 'AR 카메라 배경을 끄고 스튜디오로 돌아왔어!', pose: 'idle', expr: 'smile' };
  }
  if (/(블룸|글로우|후처리)\s*(켜|온|on)/i.test(text)) {
    if (onUIAction) onUIAction({ action: 'set_bloom', enabled: true });
    return { handled: true, tier: 1, type: 'system', text: '블룸 효과를 켰어! 반짝임이 더 예뻐졌지?', pose: 'idle', expr: 'smile' };
  }
  if (/(블룸|글로우|후처리)\s*(꺼|오프|off)/i.test(text)) {
    if (onUIAction) onUIAction({ action: 'set_bloom', enabled: false });
    return { handled: true, tier: 1, type: 'system', text: '블룸 효과를 껐어!', pose: 'idle', expr: 'neutral' };
  }

  // A-4. 패널 · 모달 열기/닫기
  if (/(드레스\s*룸|옷장)\s*(닫아|꺼)/.test(text)) {
    if (onUIAction) onUIAction({ action: 'close_modal', modal: 'dressroom' });
    return { handled: true, tier: 1, type: 'ui', text: '드레스룸 닫았어!', pose: 'idle', expr: 'smile' };
  }
  if (/(드레스\s*룸|옷장)\s*(열어|보여|켜|가자)/.test(text) || /^(드레스\s*룸|옷장)$/.test(text)) {
    if (onUIAction) onUIAction({ action: 'open_modal', modal: 'dressroom' });
    return { handled: true, tier: 1, type: 'ui', text: '드레스룸 열었어! 어떤 옷을 입어볼까?', pose: 'model', expr: 'happy' };
  }
  if (/(옵션|설정)\s*(닫아|꺼)/.test(text)) {
    if (onUIAction) onUIAction({ action: 'close_modal', modal: 'options' });
    return { handled: true, tier: 1, type: 'ui', text: '옵션 창을 닫았어!', pose: 'idle', expr: 'smile' };
  }
  if (/(옵션|설정)\s*(열어|보여|켜)/.test(text)) {
    if (onUIAction) onUIAction({ action: 'open_modal', modal: 'options' });
    return { handled: true, tier: 1, type: 'ui', text: '옵션 설정 창을 열었어!', pose: 'idle', expr: 'smile' };
  }
  if (/(무드\s*(?:창|목록|팝업)?\s*(?:닫아|꺼))/.test(text)) {
    if (onUIAction) onUIAction({ action: 'close_mood_popover' });
    return { handled: true, tier: 1, type: 'ui', text: '무드 선택 창을 닫았어!', pose: 'idle', expr: 'smile' };
  }
  if (/(무드\s*(?:창|목록|선택)?\s*(?:열어|보여|켜)|무드\s*목록)/.test(text)) {
    if (onUIAction) onUIAction({ action: 'open_mood_popover' });
    return { handled: true, tier: 1, type: 'ui', text: '실사 무드 10종 선택 창을 열었어! 원하는 장소를 골라봐.', pose: 'wave', expr: 'smile' };
  }
  if (/(비서\s*(?:닫아|꺼)|브리핑\s*(?:닫아|꺼)|창\s*(?:다\s*)?닫아|패널\s*닫아)/.test(text)) {
    if (onUIAction) onUIAction({ action: 'close_all' });
    return { handled: true, tier: 1, type: 'ui', text: '열려 있던 창을 깔끔하게 닫았어!', pose: 'idle', expr: 'smile' };
  }
  if (/(비서\s*(?:열어|패널|보여|켜)|할\s*일\s*탭|메모장\s*열어|타이머\s*(?:창|열어)|미니\s*게임\s*(?:창|열어))/.test(text) || /^비서$/.test(text)) {
    let tab = 'tab-todo';
    if (/타이머/.test(text)) tab = 'tab-pomo';
    else if (/게임/.test(text)) tab = 'tab-game';
    if (onUIAction) onUIAction({ action: 'open_assistant', tab });
    return { handled: true, tier: 1, type: 'ui', text: 'AI 비서 패널을 열었어! 무엇을 도와줄까?', pose: 'bow', expr: 'smile' };
  }
  if (/(포즈\s*(?:창|패널|바)\s*열어|표정\s*창\s*열어)/.test(text)) {
    if (onUIAction) onUIAction({ action: 'open_pose_drawer' });
    return { handled: true, tier: 1, type: 'ui', text: '포즈랑 표정 컨트롤 바를 열었어!', pose: 'wave', expr: 'happy' };
  }

  // A-5. 타이머 일시정지 / 재개 / 중지
  if (/(타이머|포모도로)\s*(?:중지|멈춰|꺼|취소|종료)/.test(text)) {
    if (pomodoro) pomodoro.stop(true);
    return { handled: true, tier: 1, type: 'pomodoro_stop', text: '집중 타이머를 중지했어. 잠깐 쉬었다가 다시 하자!', pose: 'stretch', expr: 'smile' };
  }
  if (/(타이머|포모도로)\s*(?:일시\s*정지|잠깐|재개|다시)/.test(text)) {
    const paused = pomodoro ? pomodoro.togglePause() : false;
    return {
      handled: true,
      tier: 1,
      type: 'pomodoro_pause',
      text: paused ? '타이머를 잠깐 일시정지했어.' : '타이머를 다시 이어서 시작할게!',
      pose: 'idle',
      expr: 'smile'
    };
  }

  // A-6. 진행 중인 동작/게임 중지
  if (/^(?:그만\s*해|그만|멈춰|동작\s*중지|쉬어)$/.test(text)) {
    return {
      handled: true,
      tier: 1,
      type: 'motion_stop',
      text: '알았어! 동작을 멈추고 편하게 쉬고 있을게.',
      pose: 'idle',
      expr: 'smile',
      motion: null,
      forceResetIdle: true
    };
  }

  // A-7. 로컬 미니게임 3종 시작 (API 호출 0회)
  if (/(오늘의?\s*운세|운세\s*뽑|운세\s*봐)/.test(text)) {
    const f = miniGame.drawFortune();
    return {
      handled: true,
      tier: 1,
      type: 'fortune',
      text: f.speech,
      pose: f.pose,
      expr: f.expr,
      data: f
    };
  }
  if (/끝말잇기/.test(text)) {
    const r = miniGame.startWordChain();
    return { handled: true, tier: 1, type: 'wordchain_start', ...r };
  }
  if (/스무고개/.test(text)) {
    const r = miniGame.startTwentyQ();
    return { handled: true, tier: 1, type: 'twentyq_start', ...r };
  }

  // ==================== [Tier B: 1차 즉시 로컬 실행 + 2차 초경량 AI 대답] ====================

  // B-⑦-1. 브리핑 (Open-Meteo 날씨 + 시각 + 할 일 카드 즉시 표시)
  if (/(브리핑|오늘\s*일정|날씨\s*알려|모닝\s*브리핑)/.test(text)) {
    const briefing = await generateBriefing();
    if (onBriefingReady) onBriefingReady(briefing);
    const weatherNote = briefing.weather.ok
      ? `${briefing.weather.city} ${briefing.weather.temp}도(${briefing.weather.condition})`
      : briefing.weather.condition;
    return {
      handled: true,
      tier: 1,
      type: 'briefing',
      actionSummary: `브리핑 카드 표시 완료 (${briefing.dateStr} ${briefing.timeStr}, 날씨: ${weatherNote}, 남은 할 일 ${briefing.pendingTodos.length}개)`,
      text: briefing.speech,
      pose: 'bow',
      expr: 'smile',
      data: briefing
    };
  }

  // B-⑦-2. 스케줄 · 일정 · 약속 · 할 일 등록 (앞/뒤 양방향 자연어 패턴 모두 지원)
  const schedFront = text.match(/^(?:스케줄|일정|약속|할\s*일|투두)\s*(?:잡아\s*줘|추가(?:해\s*줘)?|등록(?:해\s*줘)?|넣어\s*줘)\s*[:：]?\s*(.+)$/);
  const schedBack = !schedFront
    ? text.match(/^(.+?)\s*(?:스케줄|일정|약속|할\s*일|투두)(?:을|를)?\s*(?:잡아\s*줘|추가(?:해\s*줘)?|등록(?:해\s*줘)?|넣어\s*줘)$/)
    : null;
  const schedContent = (schedFront?.[1] || schedBack?.[1] || '').trim();
  if (schedContent) {
    memory.addTodo(schedContent);
    if (onMemoryChanged) onMemoryChanged();
    return {
      handled: true,
      tier: 1,
      type: 'todo_add',
      actionSummary: `스케줄/할 일 '${schedContent}' 등록 완료`,
      text: `할 일 목록에 '${schedContent}' 잘 등록해 뒀어!`,
      pose: 'wave',
      expr: 'happy'
    };
  }

  // B-⑦-3. 메모 등록 (앞/뒤 양방향 패턴)
  const memoFront = text.match(/^(?:메모\s*(?:해\s*줘|추가(?:해\s*줘)?|저장(?:해\s*줘)?)|기억\s*해\s*줘)\s*[:：]?\s*(.+)$/);
  const memoBack = !memoFront
    ? text.match(/^(.+?)\s*(?:메모\s*(?:해\s*줘|추가(?:해\s*줘)?|저장(?:해\s*줘)?)|기억\s*해\s*줘)$/)
    : null;
  const memoContent = (memoFront?.[1] || memoBack?.[1] || '').trim();
  if (memoContent) {
    memory.addMemo(memoContent);
    if (onMemoryChanged) onMemoryChanged();
    return {
      handled: true,
      tier: 1,
      type: 'memo_add',
      actionSummary: `장기 기억 메모 '${memoContent}' 저장 완료`,
      text: `'${memoContent}' 메모에 잘 적어뒀어! 잊지 않고 기억할게.`,
      pose: 'wave',
      expr: 'smile'
    };
  }

  // B-⑦-4. 스케줄 / 할 일 / 메모 조회
  if (/^(?:스케줄|일정|할\s*일|투두)\s*(?:목록|보여\s*줘|알려\s*줘|확인)/.test(text)) {
    const pending = memory.getPendingTodos();
    if (onUIAction) onUIAction({ action: 'open_assistant', tab: 'tab-todo' });
    const summary = pending.length === 0
      ? '남은 일정이나 할 일이 하나도 없어! 아주 여유롭네.'
      : `남은 일정은 ${pending.length}개야: ${pending.slice(0, 3).map(t => t.text).join(', ')}.`;
    return {
      handled: true,
      tier: 1,
      type: 'todo_list',
      actionSummary: `할 일/스케줄 목록 표시 (남은 항목 ${pending.length}개)`,
      text: summary,
      pose: 'wave',
      expr: 'smile'
    };
  }

  if (/^메모\s*(?:목록|보여\s*줘|알려\s*줘|확인)/.test(text)) {
    const memos = memory.getAll().memos;
    if (onUIAction) onUIAction({ action: 'open_assistant', tab: 'tab-todo' });
    const summary = memos.length === 0
      ? '저장된 메모가 아직 없어. 기억할 내용이 있으면 메모해줘라고 말해줘!'
      : `최근 메모는 ${memos.length}개야: ${memos.slice(0, 3).map(m => m.text).join(', ')}.`;
    return {
      handled: true,
      tier: 1,
      type: 'memo_list',
      actionSummary: `메모 목록 표시 (저장된 메모 ${memos.length}개)`,
      text: summary,
      pose: 'wave',
      expr: 'smile'
    };
  }

  // B-⑦-5. 포모도로 타이머 시작
  const pomoMatch = text.match(/(?:포모도로|집중\s*타이머|타이머)\s*(\d+)\s*분?/);
  if (pomoMatch || /(?:포모도로|집중\s*모드)\s*시작/.test(text)) {
    const mins = pomoMatch ? Math.min(60, Math.max(1, parseInt(pomoMatch[1], 10))) : 25;
    if (pomodoro) pomodoro.start(mins);
    return {
      handled: true,
      tier: 1,
      type: 'pomodoro_start',
      actionSummary: `포모도로 집중 타이머 ${mins}분 시작 및 앉기`,
      text: `좋아, ${mins}분 집중 타이머 시작! 옆에서 조용히 응원할게.`,
      pose: 'sit_chair',
      expr: 'smile'
    };
  }

  // B-④. 의상 5종 & 컬러 틴트 6색 변경
  const outfitHit = OUTFIT_VOICE_RULES.find(r => r.re.test(text));
  const tintHit = TINT_VOICE_RULES.find(r => r.re.test(text));
  const hasDressVerb = outfitHit
    ? /(입어|입혀|갈아입|바꿔|변경|해\s*줘|보여\s*줘|옷|드레스|사복|비키니|수영복|스포츠|마네킹)/.test(text)
    : /(색|컬러|틴트|바꿔|변경|입어|입혀|옷)/.test(text);

  if ((outfitHit || tintHit) && hasDressVerb && !/(무드|배경|스튜디오|조명|분위기)/.test(text)) {
    const msgs = [];
    const summaryParts = [];
    if (outfitHit) {
      if (onUIAction) onUIAction({ action: 'set_outfit', outfit: outfitHit.id });
      const oLabel = OUTFIT_LIST.find(o => o.id === outfitHit.id)?.label || outfitHit.id;
      msgs.push(`${oLabel}(으)로 갈아입었어`);
      summaryParts.push(`의상 '${oLabel}' 착용`);
    }
    if (tintHit) {
      if (onUIAction) onUIAction({ action: 'set_tint', tint: tintHit.id });
      const tLabel = OUTFIT_TINTS.find(t => t.id === tintHit.id)?.label || tintHit.id;
      msgs.push(`컬러를 ${tLabel}(으)로 맞췄어`);
      summaryParts.push(`컬러 '${tLabel}' 적용`);
    }
    return {
      handled: true,
      tier: 1,
      type: 'dressroom_change',
      actionSummary: summaryParts.join(', '),
      text: `짜잔! ${msgs.join(', ')}! 어때, 잘 어울려?`,
      pose: 'model',
      expr: 'wink'
    };
  }

  // B-⑤. 배경 · 실사 무드 10종 변경 (개별 / 랜덤 / 다음 순환)
  if (/(랜덤\s*(?:배경|무드|분위기)|아무\s*배경)/.test(text)) {
    const pool = MOOD_ORDER.filter(id => id !== currentMood);
    const pickedId = pool[Math.floor(Math.random() * pool.length)] || 'day';
    const preset = MOOD_PRESETS[pickedId];
    if (onUIAction) onUIAction({ action: 'set_mood', mood: pickedId });
    return {
      handled: true,
      tier: 1,
      type: 'mood_change',
      actionSummary: `배경/무드를 랜덤으로 '${preset.label}'(으)로 변경`,
      text: `랜덤 선택! '${preset.label}' 무드로 바꿨어, 어때?`,
      pose: 'model',
      expr: 'happy'
    };
  }

  const moodHit = MOOD_VOICE_RULES.find(r => r.re.test(text));
  const hasMoodContext = /(무드|배경|분위기|조명|모드|바꿔|변경|가자|보여|스튜디오|노을|산토리니|해변|벚꽃|숲속|카페|펜트하우스|야경|네온)/.test(text);
  if (moodHit && hasMoodContext) {
    const preset = MOOD_PRESETS[moodHit.id];
    if (onUIAction) onUIAction({ action: 'set_mood', mood: moodHit.id });
    return {
      handled: true,
      tier: 1,
      type: 'mood_change',
      actionSummary: `실사 무드를 '${preset.label}'(으)로 변경`,
      text: `짠! '${preset.label}' 실사 무드로 바꿨어. 분위기 어때?`,
      pose: 'model',
      expr: 'happy'
    };
  }

  if (/(다음\s*(?:무드|배경)|무드\s*바꿔|배경\s*바꿔|분위기\s*바꿔|조명\s*바꿔)/.test(text)) {
    const idx = Math.max(0, MOOD_ORDER.indexOf(currentMood));
    const nextId = MOOD_ORDER[(idx + 1) % MOOD_ORDER.length];
    const preset = MOOD_PRESETS[nextId];
    if (onUIAction) onUIAction({ action: 'set_mood', mood: nextId });
    return {
      handled: true,
      tier: 1,
      type: 'mood_change',
      actionSummary: `배경/무드를 '${preset.label}'(으)로 변경`,
      text: `분위기 전환! '${preset.label}' 무드로 바꿨어.`,
      pose: 'wave',
      expr: 'smile'
    };
  }

  // B-⑥. 카메라 시점 전환
  if (/(전신\s*(?:보여|카메라|모드|으로)|멀리\s*보여)/.test(text)) {
    if (onUIAction) onUIAction({ action: 'set_camera', cam: 'full' });
    return {
      handled: true,
      tier: 1,
      type: 'camera',
      actionSummary: '카메라 시점을 전신 뷰로 전환',
      text: '전신 뷰로 맞췄어!',
      pose: 'model',
      expr: 'smile'
    };
  }
  if (/(상반신\s*(?:보여|카메라|모드|으로))/.test(text)) {
    if (onUIAction) onUIAction({ action: 'set_camera', cam: 'upper' });
    return {
      handled: true,
      tier: 1,
      type: 'camera',
      actionSummary: '카메라 시점을 상반신 뷰로 전환',
      text: '상반신 뷰로 가까이 왔어!',
      pose: 'wave',
      expr: 'smile'
    };
  }
  if (/(얼굴\s*(?:보여|클로즈업|카메라|확대)|가까이\s*보여|클로즈업)/.test(text)) {
    if (onUIAction) onUIAction({ action: 'set_camera', cam: 'face' });
    return {
      handled: true,
      tier: 1,
      type: 'camera',
      actionSummary: '카메라 시점을 얼굴 클로즈업으로 전환',
      text: '얼굴 클로즈업! 내 표정 잘 보여?',
      pose: 'idle',
      expr: 'wink'
    };
  }

  // B-②. 내장 16종 자유 모션 즉시 실행 (motions.js)
  const libMatch = matchLibraryMotion(text);
  if (libMatch) {
    const { id, spec } = libMatch;
    const motionLines = {
      jump: '하나, 둘, 폴짝! 어때, 나 생각보다 꽤 높이 뛰지?',
      dog_crawl: '멍멍! 강아지 자세로 네 발로 기어가 볼게, 귀엽지 않아?',
      cobra_stretch: '후아~ 척추랑 허리가 시원하게 펴지는 신전운동 자세야! 같이 따라 해 봐.',
      superman_extension: '슈퍼맨 신전운동! 팔다리 쭉 들어 올리니까 등 근육이 확 당기네!',
      bench_press: '으쌰, 으쌰! 누워서 바벨 밀어 올리는 벤치프레스 자세 어때? 꽤 진지하지?',
      squat: '하나, 둘! 스쿼트 자세 완벽하지? 허리 곧게 펴고 운동해 보자!',
      pushup: '팔굽혀펴기 시작! 하나, 둘, 생각보다 힘드네, 응원해 줘!',
      plank: '코어 힘 꽉 주고 플랭크 버티기! 흔들리지 않고 잘 버티고 있지?',
      jumping_jack: '하나 둘 셋 넷! 팔벌려뛰기 하니까 금방 몸이 따뜻해진다!',
      kick: '이얏! 하이 킥 어때? 내 유연성 장난 아니지?',
      punch: '원, 투! 섀도우 복싱 펀치! 스트레스 확 풀리는 기분이야!',
      yoga_tree: '중심 잡고 요가 나무 자세~ 마음이 차분해지는 느낌이야.',
      spin: '빙그르르 한 바퀴! 우아하게 돌아봤는데 어땠어?',
      run: '헛둘 헛둘! 제자리 달리기 시작! 같이 뛰면 더 재밌겠다!',
      heart: '짜잔! 머리 위로 커다란 하트 보내줄게, 받아줘!',
      cheer: '만세! 오늘 하루도 최고로 파이팅이야!'
    };
    return {
      handled: true,
      tier: 1,
      type: 'library_motion',
      actionSummary: `자유 모션 '${spec.label}' 실행`,
      text: motionLines[id] || `${spec.label} 자세 해볼게! 어때?`,
      pose: 'idle',
      expr: spec.expr || 'happy',
      motion: { type: 'library', id, spec }
    };
  }

  // B-①. 기본 11종 포즈 명령
  for (const rule of BASE_POSE_RULES) {
    if (rule.re.test(text)) {
      return {
        handled: true,
        tier: 1,
        type: 'base_pose',
        actionSummary: `전신 포즈 '${rule.label}' 실행`,
        text: rule.reply,
        pose: rule.id,
        expr: rule.expr,
        motion: null,
        updateCamera: true
      };
    }
  }

  // B-③. 8종 표정 명령
  for (const rule of EXPR_VOICE_RULES) {
    if (rule.re.test(text)) {
      return {
        handled: true,
        tier: 1,
        type: 'expression',
        actionSummary: `표정을 '${rule.label}'(으)로 변경`,
        text: rule.reply,
        pose: null,
        expr: rule.id,
        motion: null
      };
    }
  }

  // 1순위 초고속 로컬 즉답: 단순 추임새 · 감사 · 칭찬 · 격려 (API 호출 0회, 짧은 단독 발화만 매칭)
  if (text.length <= 16) {
    const cleanPunc = text.replace(/[!?.~ㅋㅎ\s]+$/g, '').trim();
    if (/^(?:응+|어+|오케이|ok|알았어|알겠어|좋아|그래|네+|예+|ㅇㅇ|굿)$/i.test(cleanPunc)) {
      const q = pickQuickReaction('ack');
      return { handled: true, tier: 1, type: 'quick_reaction', ...q };
    }
    if (/^(?:고마워|고맙다|고마워요|감사해|감사해요|감사합니다|땡큐|고맙네)/.test(cleanPunc)) {
      const q = pickQuickReaction('thanks');
      return { handled: true, tier: 1, type: 'quick_reaction', ...q };
    }
    if (/^(?:예쁘다|예뻐|이쁘다|이뻐|귀엽다|귀여워|멋지다|멋져|잘했어|최고야|최고|짱이야|사랑스러워)/.test(cleanPunc)) {
      const q = pickQuickReaction('praise');
      return { handled: true, tier: 1, type: 'quick_reaction', ...q };
    }
    if (/^(?:수고했어|수고했어요|고생했어|고생했어요|수고해)/.test(cleanPunc)) {
      const q = pickQuickReaction('effort');
      return { handled: true, tier: 1, type: 'quick_reaction', ...q };
    }
  }

  // 해당 사항 없음 -> 2순위(LIGHT_POOL) 또는 3순위(DEEP_POOL) AI 라우팅
  return null;
}
