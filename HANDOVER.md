# SEHEE-3D 프로젝트 인수인계서 (최신본)

> **최종 갱신일:** 2026-12-10  
> **프로젝트명:** SEHEE-3D (PC · iPhone · Android 크로스플랫폼 3D VRM AI 컴패니언 & 확장형 AI 비서 웹 앱)  
> **원격 저장소:** https://github.com/DDP-Doryeonnim/SEHEE  
> **기준 커밋:** `41cd398` (`origin/main` 동기화 완료)  
> **로컬 작업 경로:** `e:\조재성\개발 테스트\SEHEE`

---

## 1. 프로젝트 개요 및 핵심 설계 원칙

**SEHEE-3D**는 빌드 도구나 백엔드 서버 없이 GitHub Pages 등 정적 웹 호스팅만으로 PC·iPhone·Android(PWA 홈 화면 설치 포함)에서 구동되는 **3D VRM AI 컴패니언 & 개인 비서 웹 애플리케이션**입니다.

### 핵심 원칙
1. **무빌드(Zero-Build) 정적 아키텍처:** HTML5 + CSS3 + Vanilla ES Modules + Three.js (`v0.170.0`) + `@pixiv/three-vrm` (`v3.3.0`) `importmap` CDN. 모든 경로는 GitHub Pages 서브경로 호환을 위해 상대 경로(`./`)를 엄수합니다.
2. **추가 과금 0원 & 보안 원칙:**
   - **API 키 하드코딩 절대 금지:** `src/config.js`의 `DEFAULT_API_KEY`는 항상 `''`(빈 문자열) 유지. 사용자가 옵션 모달에서 본인 Google AI Studio 무료 API 키를 입력하면 브라우저 `localStorage`(`sehee3d_state_v1`)에만 저장합니다.
   - **무료 전용 모델 화이트리스트:** 유료 전용(`pro`, `ultra`, `neon`, `carbon`, `argon`) 및 비대화 특수 모델은 콤보박스와 순환 풀에서 원천 차단합니다.
   - **429 한도 초과 방어:** 모델별 독립 60초 쿨다운 + 다음 무료 모델 자동 순환 + 전체 소진/오프라인/키 미입력 시 20종 로컬 대사 셔플 큐로 무음 즉시 폴백합니다.
3. **침묵 대기 원칙 (Silent Standby):**
   - 앱 부팅, VRM 로딩, 마이크 권한 거부(`not-allowed`), 침묵(`no-speech`), AI/TTS 오류 시 선제 발화·자막·경고 팝업·텍스트 입력창 자동 오픈을 절대 수행하지 않습니다.
   - 초기 상태에서는 하단 파란 물결 오브(`standby`)만 조용히 대기하며, 텍스트 입력창은 오직 하단 우측 키보드 아이콘 클릭 시에만 열립니다.

---

## 2. 폴더 구조 및 주요 파일 명세

```text
SEHEE/
├── index.html                  # 풀스크린(100lvh/Edge-to-Edge) 3D 캔버스, 상단 우측 단일 눈 토글 6메뉴, 우측 3독, 하단 3요소, 모달 4종, importmap
├── manifest.json               # iOS/Android PWA 홈 화면 설치 매니페스트 (SEHEE 아이콘 180/192/512/64px 연결)
├── HANDOVER.md                 # 본 최신 인수인계서
├── sample.html                 # 원본 레퍼런스 단일 파일 (보존용)
├── .gitignore
├── css/
│   └── style.css               # iOS PWA 물리 전체화면 강제 확장, 1.5배 SVG 아이콘, 완전 투명 순수 자막, 하단 3요소 레이아웃
├── src/
│   ├── config.js               # 전역 상수, 무료 모델 정책, GEMINI_TTS_CONFIG, 의상 5종(VRM 경로), 실사 무드 10종, 호감도 Lv.1~10 곡선
│   ├── characters.js           # 다중 캐릭터 레지스트리(CHARACTER_ROSTER), 1번 '세희' 페르소나·vrmUrl·음성 프로필
│   ├── dialogues.js            # 20종 로컬 폴백 대사, 5부위×(탭/쓰담쓰담) 비중복 셔플 큐, 머리 쓰담쓰담 전용 10종 대사
│   ├── storage.js              # localStorage(sehee3d_state_v1) 영구 저장 및 호감도 v2 마이그레이션
│   ├── memory.js               # 장기 기억(메모·할 일·선호도) CRUD 및 3순위 AI 프롬프트 동적 주입
│   ├── scene3d.js              # Three.js 씬, 360° 실사 무드 10종, AR 카메라, 시점 조작 분리, 픽셀비율 2x 상한, WebGL 컨텍스트 복구, visibilitychange 절전
│   ├── character.js            # VRM 0.x/1.0 로더, Cache API+LRU 5종 의상 VRM 교체, 18관절 드라이버 리그, 저자세 접지/전환, Foot Lock 2-Bone IK, 쓰담쓰담 물리·표정
│   ├── motions.js              # 내장 16종 자유 모션 + AI 실시간 관절 JSON 해석기
│   ├── voice.js                # 한국어(ko-KR) 100% 필터링, 1순위 Gemini 2.5 Flash TTS(PCM→WAV) + 2순위 내장 TTS(iOS 유나 프리미엄) 무음 폴백, iOS 무음모드 우회, VRM 립싱크
│   ├── ai.js                   # 3단계 API 키 유효성 검증, 2순위 경량 풀(LIGHT_POOL)/3순위 심화 풀(DEEP_POOL) 자동 에스컬레이션 & 429 순환
│   ├── bridge.js               # 무료 Open-Meteo 실시간 날씨 조회 어댑터
│   ├── tools.js                # 1순위 로컬 명령 라우터(포즈·모션·표정·의상·무드·카메라·브리핑·포모도로·미니게임 3종)
│   └── main.js                 # 전체 상태 머신, HUD·드레스룸·옵션 모달 제어, 쓰담쓰담/터치 제스처 분기, 호감도 파밍 차단
└── assets/
    ├── models/                 # VRM 1.0 의상 5종 (SEHEE.vrm, sehee_casual.vrm, sehee_dress.vrm, sehee_office.vrm, sehee_bikini.vrm)
    ├── icons/                  # PWA 앱 아이콘 (apple-touch-icon.png, icon-192.png, icon-512.png, favicon.png)
    ├── audio/                  # (선택) bgm.mp3 슬롯
    └── characters/char_01/     # (선택) .glb 모델/모션 확장 슬롯
```

---

## 3. 핵심 구현 기능 요약

### 3.1 3D VRM 아바타 · 5종 의상 자동 교체 · 물리 고도화 (`src/character.js`, `src/scene3d.js`)
- **VRM 1.0 아바타 & 드라이버 리그:** 기존 벡터 마네킹은 화면에 숨기고(`vectorRoot.visible = false`) 18관절 드라이버 리그로만 구동하며, VRM 휴머노이드 정규화 본(`getNormalizedBoneNode`)에 실시간 리타겟팅합니다.
- **5종 의상 VRM 동적 교체 (`OUTFIT_LIST`):**
  - `mannequin`(기본 의상) → `./assets/models/sehee.vrm` (`./assets/models/SEHEE.vrm` 폴백)
  - `casual`(캐주얼) → `./assets/models/sehee_casual.vrm`
  - `dress`(드레스) → `./assets/models/sehee_dress.vrm`
  - `office`(오피스룩) → `./assets/models/sehee_office.vrm`
  - `bikini`(비키니) → `./assets/models/sehee_bikini.vrm`
  - 드레스룸 모달에서 불필요한 6색 컬러 틴트 UI는 제거되었습니다.
- **로딩 최적화 & 메모리 안전:**
  - `Cache API`(`sehee-vrm-cache-v1`)로 `.vrm` 바이너리를 로컬 캐싱(`QuotaExceededError` 시 조용히 메모리 로드 진행)하고, LRU 파싱 캐시(`vrmEntryCache`, 데스크톱 5개/터치 기기 3개)와 백그라운드 순차 프리로드로 의상 전환 지연을 최소화했습니다.
  - VRM 해제 시 `VRMUtils.deepDispose` 직후 `renderer.renderLists.dispose()`를 호출해 WebGL 메모리 누수를 차단합니다.
- **접지·전환·대기 발 고정:**
  - `sit_chair`는 스툴 소품 없이 바닥 무릎 꿇기 자세로 구성되며, 저자세(`sit_chair`/`sit_floor`/`lie_back`/`lie_side`)에서는 하체 주요 본 월드 `minWorldY >= 0.025m` 클램프로 바닥 파묻힘을 차단합니다.
  - 저자세 ↔ 서기 전환 시 1.35초 Cubic Ease-In-Out + 상체 선기립·하체 지연 기립 시퀀스를 적용합니다.
  - 대기(`idle`) 상태에서는 2-Bone Analytic IK(`_applyVrmFootLock`)로 양발을 지면에 고정합니다.

### 3.2 시점 조작 분리 · 머리 쓰담쓰담 · 호감도 (`src/scene3d.js`, `src/main.js`, `src/character.js`, `src/dialogues.js`)
- **시점 조작 분리:** PC는 마우스 우클릭 드래그·휠 줌, 모바일은 2손가락 드래그·핀치 줌만 카메라를 회전시킵니다. 1손가락/좌클릭은 터치(Tap)와 쓰담쓰담(Petting) 전용입니다.
- **머리 쓰담쓰담:** `head` 포인터 다운 시 카메라 잠금, `>= 10px` 드래그 시 손길 방향(`dx`, `dy`)에 따른 고개/목 탄성 기울기·머리카락 SpringBone 흔들림·실눈 눈웃음·시선 추적·점진적 홍조(0→2.5초)가 연동됩니다. `>= 75px` 도달 시 25초 쿨다운으로 호감도 `+3` 및 전용 10종 셔플 대사를 출력합니다.
- **호감도 Lv.1~10:** 누적 포인트 가파른 곡선(`0 / 20 / 60 / 130 / 240 / 400 / 630 / 950 / 1400 / 2000`) + 출처별 쿨다운(터치 30~60초, 쓰담 25초, 대화 20초, 브리핑 일 1회)으로 연타 파밍을 차단합니다.

### 3.3 1·2·3순위 무료 AI 라우터 (`src/ai.js`, `src/tools.js`, `src/config.js`)
- **1순위 (API 0회 · 0ms):** 11종 포즈, 16종 내장 모션, 8종 표정, 5종 의상, 10종 실사 무드, 카메라, AR/블룸, 메모/할 일/브리핑/포모도로, 미니게임 3종, 3D 부위 터치·쓰담쓰담, 단순 추임새.
- **2순위 (`LIGHT_POOL`):** 일상 대화 (`gemini-2.5-flash-lite` 등 무료 경량 모델 429 시 60초 쿨다운 후 다음 경량 모델 자동 순환).
- **3순위 (`DEEP_POOL`):** 35자 이상/복잡 질문/후속 심화 질문/비전 인식/미등록 자유 관절 모션 (`gemini-2.5-flash` 등 무료 심화 모델 자동 에스컬레이션 & 순환).

### 3.4 한국어 전용 하이브리드 음성 엔진 (`src/voice.js`, `src/main.js`, `src/config.js`)
- **음성 목록 한국어 100% 필터링:** 외국어 음성 완전 제외 및 중복 제거 후 `SunHi/Natural/Neural/Online` → `Yuna/Sora/Enhanced/Premium` → `Google 한국의` → 기타 한국어 순 정렬.
- **1순위 — Gemini 2.5 Flash TTS (`gemini-2.5-flash-preview-tts`):**
  - 옵션 드롭다운 최상단에 `gemini-tts:Kore`(차분·다정), `gemini-tts:Aoede`(밝고 상냥) 제공.
  - 사용자 API 키로 REST 호출(8초 타임아웃) → Raw PCM(24kHz 16-bit LE Mono)에 44바이트 WAV 헤더를 결합해 공용 `HTMLAudioElement`로 재생 후 `URL.revokeObjectURL` 즉시 해제.
  - API 키 미입력, `429`(60초 쿨다운), HTTP/네트워크/타임아웃 오류 시 자막·팝업 없이 2순위 내장 음성으로 무음 자동 폴백. (`🔊 목소리 테스트` 클릭 시에만 토스트로 실제 재생 엔진/폴백 사유 안내)
- **2순위 — 내장 Web Speech API & iOS 최적화:**
  - 첫 터치·클릭 및 `visibilitychange` 복귀 시 `navigator.audioSession.type = 'playback'`, 공용 `AudioContext` `resume()`, 언뮤트 무음 WAV 재생으로 iOS 무음·진동 스위치를 우회합니다.
  - iOS 기본/`Yuna` 선택 시 `utterance.voice = null`, `lang = 'ko-KR'`, `pitch = 1.0`, `rate = 1.0`으로 설정해 iOS 시스템 **`유나(프리미엄)`** 음성이 자연스럽게 출력되도록 연동합니다.
  - 1순위(`Audio`)와 2순위(`Utterance`) 모두 동일한 `_setTalking()` 콜백으로 VRM 다중 모음 립싱크(`aa, ih, ou, ee, oh`)를 동기화합니다.

### 3.5 WebGL 안정성 및 모바일 절전 (`src/scene3d.js`, `src/main.js`, `src/character.js`)
- `renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))` 상한 고정.
- `webglcontextlost` / `webglcontextrestored` 자동 루프 정지·복구.
- `document.hidden` (`visibilitychange`) 시 `requestAnimationFrame` 루프 일시 정지 및 복귀 시 `performance.now()` 재동기화 + `dt <= 0.05` 클램핑으로 `SpringBone` 튕김 방지.

---

## 4. 최근 주요 커밋 이력 (`origin/main`)

| 커밋 | 요약 |
| --- | --- |
| `41cd398` | 음성 옵션 중복 제거 및 Gemini TTS 진단·iOS 프라이밍 개선 |
| `28fb8f1` | Gemini 2.5 Flash TTS 직결 및 429 60초 쿨다운 무음 폴백 |
| `9adc178` | iOS 무음 모드 미디어 오디오 세션 고정 및 유나(프리미엄) 연동 |
| `24d0c35` | 한국어(`ko-KR`) 전용 필터링 및 자연어 음성 패치 |
| `40af648` | WebGL 메모리/컨텍스트 방어, `visibilitychange` 절전, Cache API `.vrm` 캐싱 |
| `2f2df1c` | 드레스룸 의상 컬러 틴트(6색 팔레트) UI·로직 제거 |
| `99f0e96` | 5종 의상별 `.vrm` 자동 교체 및 LRU 캐싱·프리로드 |

---

## 5. 운영 및 유지보수 주의 사항

1. **API 키 보안:** `src/config.js`의 `DEFAULT_API_KEY`는 반드시 `''`로 유지하고, 키는 앱 내 `[옵션]` 모달에서만 입력하세요.
2. **GitHub Pages 배포 확인:** 푸시 후 1~2분 뒤 반영되며, 모바일 PWA/브라우저 캐시로 이전 JS가 남아 있을 경우 강력 새로고침(`Ctrl + Shift + R`) 또는 PWA 재실행이 필요합니다.
3. **신규 의상/캐릭터 확장:**
   - 의상 추가: `assets/models/sehee_{id}.vrm` 투입 후 `src/config.js`의 `OUTFIT_LIST`에 항목 추가.
   - 캐릭터 추가: `src/characters.js`의 `CHARACTER_ROSTER`에 신규 객체 추가 및 `assets/models/` 경로 지정.
