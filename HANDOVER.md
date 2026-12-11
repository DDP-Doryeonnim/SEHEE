# SEHEE-3D 프로젝트 최종 인수인계서

> **최종 갱신일:** 2026-12-11  
> **프로젝트명:** SEHEE-3D (PC · iPhone · Android 크로스플랫폼 3D VRM AI 컴패니언 & 확장형 AI 비서 웹 앱)  
> **원격 저장소:** https://github.com/DDP-Doryeonnim/SEHEE  
> **기준 커밋:** `323bc72` (`최적화 2단계`, `main` 워킹트리 클린 기준)  
> **로컬 작업 경로:** `e:\조재성\개발 테스트\SEHEE`  
> **기술 스택:** Zero-Build HTML5 · CSS3 · Vanilla ES Modules · Three.js `0.170.0` · `@pixiv/three-vrm` `3.3.0` · Web Speech API · Web Audio API · PWA

---

## 1. 프로젝트 개요 및 절대 보존 원칙

**SEHEE-3D**는 빌드 도구(Webpack/Vite/npm)나 전용 백엔드 서버 없이 GitHub Pages 같은 정적 호스팅만으로 PC, iPhone(Safari/PWA), Android에서 즉시 구동되는 **3D VRM AI 컴패니언 및 개인 비서 웹 앱**입니다.

### 절대 준수 5대 설계 원칙
1. **무빌드(Zero-Build) & 상대 경로(`./`) 엄수**
   - `index.html`의 `<script type="importmap">`으로 CDN ESM(`three@0.170.0`, `@pixiv/three-vrm@3.3.0`)을 직접 로드합니다.
   - GitHub Pages 서브경로(`/SEHEE/`) 호환을 위해 모든 JS·CSS·아이콘·VRM·manifest 경로는 반드시 상대 경로(`./`)만 사용합니다.
2. **추가 과금 0원 & API 키 보안 (밴·유출 원천 차단)**
   - `src/config.js`의 `DEFAULT_API_KEY`와 `DEFAULT_TAVILY_KEY`는 **반드시 `''`(빈 문자열)** 로 유지합니다. 코드·커밋 내 키 하드코딩은 절대 금지합니다.
   - 모든 API 키와 검색 프록시 URL은 앱 내 `[옵션]` 모달에서만 입력받아 브라우저 `localStorage`(`sehee3d_state_v1`)에만 저장합니다.
   - 유료 전용 모델(`pro`, `ultra`, `neon`, `carbon`, `argon`) 및 비대화 특수 모델은 화이트리스트 필터로 표시·호출 자체를 원천 차단합니다.
   - `429`(한도 초과) 발생 모델은 최소 60초(일일 한도 `PerDay` 감지 시 10분) 독립 쿨다운을 걸어 스팸 재요청을 차단하고, 가용 무료 모델 풀을 자동 순환합니다.
3. **침묵 대기 원칙 (Silent Standby)**
   - 앱 부팅, VRM 로딩, 마이크 권한 거부(`not-allowed`), 침묵(`no-speech`), 중단(`aborted`), AI/TTS 오류 시 선제 발화·자막·경고 팝업·텍스트 입력창 자동 팝업을 일절 수행하지 않습니다.
   - 텍스트 입력창(`"세희에게 말 걸기..."`)은 오직 하단 우측 키보드 아이콘 클릭 시에만 열립니다.
4. **원본 JSON·코드·URL 직접 발화 금지**
   - 실시간 검색(Tavily/Cloudflare) 및 AI 응답의 코드블록·HTML·URL·JSON 조각·마크다운 특수기호는 `sanitizeSearchText` / `sanitizeSpokenText` / `_sanitizeTtsText` 3중 필터로 제거한 뒤 자연스러운 한국어 구어체로만 출력합니다.
5. **로컬 스토리지 하위 호환성 유지**
   - 기존 저장 키(`sehee3d_state_v1`, `sehee3d_memory_v1`)의 구조를 깨지 않으며, 손상·누락·`NaN`·구버전 필드(호감도 v1, 제거된 틴트/외국어 음성 URI 등)가 있어도 자동 복원·무시합니다.

---

## 2. 디렉터리 구조 및 파일별 상세 명세

```text
SEHEE/
├── index.html                           # 풀스크린 3D 캔버스, HUD, 모달 4종, importmap (476 lines)
├── manifest.json                        # iOS/Android PWA 설치 매니페스트 (standalone, #0b101d)
├── HANDOVER.md                          # 본 최종 인수인계서
├── sample.html                          # 초기 벡터 마네킹·리깅 레퍼런스 원본 (보존용)
├── .gitignore
├── css/
│   └── style.css                        # Edge-to-Edge iOS PWA 레이아웃, Glassmorphism HUD, 1.5배 SVG 아이콘, 투명 자막
├── src/                                 # Vanilla ES Modules (총 13개 모듈, 약 13,259 lines)
│   ├── main.js          (2,074 lines)   # 앱 진입점(SeheeApp), 전체 상태 머신, 이벤트·모달·검색·호감도·제스처 통합 제어
│   ├── character.js     (3,251 lines)   # VRM 0.x/1.0 로더, 5종 의상 교체+Cache API/LRU, 18관절 드라이버 리그, Foot Lock IK, 생명감/제스처/쓰담 물리
│   ├── ai.js            (1,316 lines)   # 3단계 API 키 검증, 2/3순위 무료 모델 순환 라우터, 검색 요약기, 영구 대화 메모리(sehee3d_memory_v1)
│   ├── voice.js         (1,110 lines)   # 한국어 전용 TTS(Gemini 2.5 TTS→Web Speech), STT 핸즈프리, iOS 무음 우회, 검색 대기 앰비언트 효과음, 2D 오브 렌더러
│   ├── tools.js           (986 lines)   # 1순위 0ms 로컬 명령 라우터, 브리핑, 포모도로 타이머, 오프라인 미니게임 3종
│   ├── scene3d.js         (886 lines)   # Three.js 씬, 10종 실사 360° 무드, AR 카메라, 시점 조작 분리, WebGL 컨텍스트 복구, 절전 루프
│   ├── config.js          (713 lines)   # 전역 상수, 무료 모델 정책, 의상 5종, 포즈/표정, 무드 10종, 호감도 Lv.1~10 곡선 및 쿨다운 규칙
│   ├── motions.js         (633 lines)   # 내장 16종 자유 모션 라이브러리 + AI 실시간 관절 JSON([MOTION:{...}]) 해석·검증기
│   ├── dialogues.js       (471 lines)   # 20종 로컬 폴백 대사, 6부위×(탭/쓰담) 비중복 셔플 큐, 머리 쓰담 전용 10종, 즉답 4종
│   ├── bridge.js          (361 lines)   # Open-Meteo 실시간 날씨 + 2중 실시간 인터넷 검색(Tavily 1순위 → Cloudflare Workers 2순위)
│   ├── storage.js         (231 lines)   # localStorage(sehee3d_state_v1) CRUD, v1→v2 호감도 마이그레이션, 손상값 방어 정규화
│   ├── characters.js      (124 lines)   # 다중 캐릭터 레지스트리(CHARACTER_ROSTER), 세희 페르소나·시스템 프롬프트 빌더
│   └── memory.js          (103 lines)   # 비서 장기 기억(메모 최대 30 · 할 일 최대 40 · 선호도 최대 15) CRUD 및 프롬프트 컨텍스트 생성
└── assets/
    ├── models/                          # VRM 1.0 의상 5종 (총 ~85MB)
    │   ├── sehee.vrm           (18.4MB) # 기본 의상 (mannequin)
    │   ├── sehee_casual.vrm    (16.0MB) # 캐주얼 (casual)
    │   ├── sehee_dress.vrm     (17.3MB) # 드레스 (dress)
    │   ├── sehee_office.vrm    (17.8MB) # 오피스룩 (office)
    │   └── sehee_bikini.vrm    (15.8MB) # 비키니 (bikini)
    ├── icons/                           # PWA & 브라우저 아이콘
    │   ├── apple-touch-icon.png         # 180×180 (iOS 홈 화면)
    │   ├── icon-192.png                 # 192×192 (Android/PWA)
    │   ├── icon-512.png                 # 512×512 (PWA 스플래시)
    │   ├── favicon.png                  # 64×64 (브라우저 탭)
    │   └── icon-source.png              # 고해상도 원본
    ├── audio/                           # 선택 BGM 슬롯 (./assets/audio/bgm.mp3)
    └── characters/char_01/motions/      # 선택 .glb 모델/모션 확장 폴백 슬롯
```

---

## 3. 전체 시스템 아키텍처 및 요청 처리 흐름

```mermaid
flowchart TD
    User["사용자 입력 (음성 STT / 키보드 텍스트 / 3D 터치·쓰담 / 비전 사진)"] --> Main["main.js (SeheeApp)"]

    Main -->|"1. 로컬 명령 매칭"| Tools["tools.js (1순위 · API 0회 · 0ms)"]
    Tools -->|"포즈/모션/표정/의상/무드/카메라/브리핑/타이머/미니게임/추임새"| Out["3D 모션·표정 + 자막 + TTS"]

    Main -->|"2. 실시간 외부 정보 감지 (needsRealtimeSearch)"| SearchFlow["실시간 2중 검색 파이프라인"]
    SearchFlow -->|"병렬 A"| Filler["thinking_search 제스처 + 선행 대기 멘트 10종"]
    Filler -->|"멘트 종료 후 검색 미완료 시"| WaitSnd["Web Audio 앰비언트 대기 효과음 루프"]
    SearchFlow -->|"병렬 B-1 (Tavily 키 유 & 비쿨다운)"| Tavily["Tavily API (POST /search)"]
    Tavily -->|"429/432/401/타임아웃/빈결과"| CF["Cloudflare Workers 프록시 (2순위 무제한 폴백)"]
    SearchFlow -->|"병렬 B-2 (Tavily 키 미입력)"| CF
    Tavily -->|"정제 팩트 추출"| Sum["ai.js summarizeSearchResults (무료 Gemini 순환 요약)"]
    CF -->|"정제 팩트 추출"| Sum
    Sum -->|"요약 완료 → 0.2초 효과음 페이드아웃"| Out

    Main -->|"3. 일반/심화 대화 (classifyConversationTier)"| AI["ai.js (GeminiAIClient)"]
    AI -->|"2순위 경량 (LIGHT_POOL)"| Light["flash-lite / gemma-3·4 순환"]
    AI -->|"3순위 심화 (DEEP_POOL)"| Deep["무료 표준 flash / gemini-4-hydrogen 순환"]
    Light -->|"전 모델 429/오프라인/키 없음"| Fallback["dialogues.js (20종 로컬 셔플 폴백)"]
    Deep -->|"429 시 경량 폴백 후 소진"| Fallback
    Light --> Out
    Deep --> Out
    Fallback --> Out
```

---

## 4. 3D VRM 아바타 · 애니메이션 · 인터랙션 명세

### 4.1 VRM 0.x/1.0 로더 및 5종 의상 동적 교체 (`src/character.js`)
- **로드 우선순위:** VRM(`.vrm`) → (선택) GLB(`.glb`) → 내부 벡터 마네킹 폴백. 부팅 시 마네킹이 1초 깜빡이는 현상을 제거하기 위해 초기 벡터 메시는 비가시(`vectorRoot.visible = false`) 상태로 드라이버 리그 연산 전용으로만 동작합니다.
- **VRM 정규화 파이프라인 (`_prepareVrmEntry`):**
  1. `VRMLoaderPlugin`으로 로드 후 `VRMUtils.rotateVRM0(vrm)` 적용(VRM 0.x / 1.0 모두 `+Z` 정면 통일).
  2. 모든 `Mesh`/`SkinnedMesh`에 `frustumCulled = false`, `castShadow = true`, `receiveShadow = false` 적용(본 변형 시 바운딩 박스 컬링 소실 차단).
  3. 신장 측정 후 표준 높이에 맞춰 스케일·바닥(`y = 0`) 정렬.
  4. 18관절 드라이버 리그의 회전을 VRM 정규화 휴머노이드 본(`getNormalizedBoneNode`)에 매 프레임 리타겟팅.
- **5종 의상 매핑 (`OUTFIT_LIST`):**
  - `mannequin` (기본 의상) → `./assets/models/sehee.vrm` (실패 시 `./assets/models/SEHEE.vrm` 폴백)
  - `casual` (캐주얼) → `./assets/models/sehee_casual.vrm`
  - `dress` (드레스) → `./assets/models/sehee_dress.vrm`
  - `office` (오피스룩) → `./assets/models/sehee_office.vrm`
  - `bikini` (비키니) → `./assets/models/sehee_bikini.vrm`
  - *(참고)* 드레스룸 모달에서 의상 컬러 틴트 6색 팔레트 UI 및 이벤트는 제거되었으며, 기존 `localStorage`의 `tint` 필드는 에러 없이 무시됩니다.
- **의상 교체 레이스 컨디션 방어 & 캐싱:**
  - `outfitLoadToken`으로 연속 클릭 시 최신 요청만 반영하며, 동일 VRM 경로 재요청은 건너뜁니다.
  - **2단계 캐시:** 브라우저 `Cache API`(`sehee-vrm-cache-v1`)에 `.vrm` 바이너리를 저장(`QuotaExceededError` 시 조용히 메모리 로드 진행)하고, 파싱된 VRM 엔트리를 LRU 캐시(`vrmEntryCache`, 데스크톱 5개 / 터치 기기 3개) + 백그라운드 순차 프리로드로 즉시 전환합니다.
  - LRU 축출·교체 시 이전 VRM에 `VRMUtils.deepDispose` 실행 직후 `renderer.renderLists?.dispose()`를 호출해 GPU 리소스 누수를 차단합니다.

### 4.2 전신 행동·모션·표정·생명감 체계 (`src/character.js`, `src/motions.js`)
| 레이어 | 개수 | 상세 구성 |
| --- | :---: | --- |
| **기본 전신 포즈** | 11종 | `idle`, `wave`, `dance`, `sit_chair`(소품 없는 무릎 꿇기 앉기), `sit_floor`, `lie_back`, `lie_side`, `stretch`, `model`, `shy`, `bow` |
| **내장 자유 모션 (`motions.js`)** | 16종 | `jump`, `dog_crawl`, `cobra_stretch`, `superman_extension`, `bench_press`, `squat`, `pushup`, `plank`, `jumping_jack`, `kick`, `punch`, `yoga_tree`, `spin`, `run`, `heart`, `cheer` |
| **AI 실시간 관절 JSON** | 무제한 | 미등록 동작 요청 시 3순위 AI가 `[MOTION:{...}]` 관절 키프레임 JSON 생성 → `sanitizeCustomMotion()`으로 각도/범위 검증 후 즉시 실행 |
| **문맥 표현 제스처** | 16종 | `thinking_search`, `listening`, `greeting_wave`, `thumbs_up`, `clap_cheer`, `sigh_comfort`, `heart_chest`, `surprise_lean`, `pout_arms`, `cover_laugh`, `curious_tilt`, `agree_nod`, `emphasize_both`, `explain_one_hand`, `welcome_hands` 등 (`pickContextGestureFromText` 자동 연동) |
| **자율 대기 행동 (`idle`)** | 16종 | `hair_tuck`, `look_around`, `head_tilt`, `mini_stretch`, `hip_sway`, `hand_check`, `arm_fold`, `shy_fidget`, `neck_relax`, `mini_wave`, `hip_rest`, `deep_breath`, `hands_behind_back`, `double_hip_rest`, `chin_think_idle`, `adjust_outfit` (직전 중복 방지) |
| **미세 생명감 모션** | 7종 | `head_tilt`, `nuzzle`, `shy_avert`, `tickle_squirm`, `happy_nod`, `playful_sway`, `leg_kick_soft` + 자동 눈 깜빡임·호흡·미세 시선 이동 |
| **부위별 움찔 반사** | 6부위 | `head`, `face`, `arm`, `hand`, `waist`, `legs` (`triggerTouchFlinch`) |
| **표정 프리셋** | 16종 | 기본 8종(`neutral`, `smile`, `happy`, `shy`, `surprised`, `wink`, `angry`, `sleepy`) + 확장 8종(`bliss`, `flustered`, `ticklish`, `playful`, `pout`, `affectionate`, `teasing`, `relaxed`) |
| **VRM 립싱크** | 5모음 | 발화 상태(`isTalking`) 연동 `aa`, `ih`, `ou`, `ee`, `oh` 다중 모음 실시간 보간 |

### 4.3 접지 · 전환 보간 · Foot Lock IK
- **스툴 소품 제거 & 저자세 바닥 접지:** 캐릭터 외 의자·스툴 등 사물을 생성하지 않으며, 저자세(`sit_chair`, `sit_floor`, `lie_back`, `lie_side` 및 바닥 모션)에서는 `GROUND_CHECK_BONES`(10개 하체 본)의 월드 `minWorldY`를 측정해 `0.025m` 안전 마진 미만이면 즉시 상향 리프트(`vrmGroundLiftY`)하여 바닥 파묻힘을 차단합니다.
- **저자세 ↔ 서기 전환:** `1.35초` `easeInOutCubic` 기반 상체 선기립·하체 지연 기립 전환(`_startPoseTransitionIfNeeded`).
- **대기 Foot Lock 2-Bone Analytic IK:** `idle` 상태에서 양발이 미끄러지지 않도록 `_applyVrmFootLock()`이 2-Bone IK로 발 위치를 지면에 고정합니다. (사전 할당 스크래치 버퍼 14종으로 프레임당 GC 할당 0 달성)

### 4.4 시점 조작 분리 · 터치/쓰담쓰담 · 호감도 (`src/scene3d.js`, `src/main.js`, `src/config.js`, `src/dialogues.js`)
- **시점 조작 분리:**
  - **PC:** 마우스 우클릭 드래그(회전) + 휠(줌), 캔버스 `contextmenu` 차단. 좌클릭은 시점 회전 불가(터치·쓰담 전용).
  - **모바일:** 2손가락 드래그·핀치 줌만 시점 조작. 1손가락은 터치·쓰담 전용(`touch-action: none`). 활성 포인터가 2개 이상이 되면 쓰담 상태를 즉시 취소합니다.
- **머리 쓰담쓰담(Petting) 물리:**
  - `head` 포인터 다운 시 카메라 잠금, 이동 거리 `>= 10px`부터 손길 방향(`dx`, `dy`)에 비례한 고개/목 탄성 기울기·머리카락 `SpringBone` 흔들림·눈웃음·시선 추적·점진적 홍조(0→2.5초)가 실시간 작동합니다.
  - 누적 드래그 `>= 75px` 도달 시 전용 10종 셔플 대사(`pickHeadPetDialogue`) 및 호감도 반영.
- **호감도 Lv.1~10 곡선(v2) 및 파밍 차단 규칙 (`AFFECTION_RULES`):**
  - **레벨 컷:** `Lv.1(0) / Lv.2(20) / Lv.3(60) / Lv.4(130) / Lv.5(240) / Lv.6(400) / Lv.7(630) / Lv.8(950) / Lv.9(1400) / Lv.10(2000)` (구버전 v1 포인트는 강등 없이 자동 마이그레이션)
  - **출처별 쿨다운·보상:** 단순 터치 `+1`(Lv.1~4 30초 / Lv.5+ 60초), 쓰담쓰담 `+2`(Lv.5+ `+1`, 25초 쿨다운), 경량 대화 `+1` / 심화 대화 `+2` / 비전 `+2`(20초 쿨다운 + 직전 동일 텍스트 중복 차단), 모닝 브리핑 `+3`(일 1회), 포모도로 완주 `+1`(1분) / `+4`(5분+) / `+8`(25분+), 로컬 명령 `0`.

---

## 5. 무료 전용 AI 라우터 · 2중 실시간 검색 · 영구 메모리

### 5.1 무료 모델 화이트리스트 & 3단계 API 키 검증 (`src/config.js`, `src/ai.js`)
- **이중 필터 (`isAllowedFreeChatModel`):**
  - **원천 차단(유료):** `neon`, `carbon`, `argon`, `pro`, `ultra`
  - **원천 차단(비대화·특수):** `-image`, `-tts`, `computer-use`, `customtools`, `embedding`, `aqa`, `robotics`, `veo`, `imagen`, `lyria`, `live`
  - **2순위 경량 풀 (`LIGHT_POOL`):** `gemini-2.5-flash-lite`(기본) → `gemini-3.1-flash-lite` → `gemini-3.1-flash-lite-preview` → `gemini-3.5-flash-lite` → `gemini-2.0-flash-lite` → `gemma-3-27b-it` / `12b` / `4b` / `gemma-4` 계열
  - **3순위 심화 풀 (`DEEP_POOL`):** `gemini-2.5-flash` → `gemini-3-flash-preview` → `gemini-3.5-flash` → `gemini-3.6-flash` → `gemini-3.8-flash` → `gemini-4-hydrogen` → `gemini-2.0-flash`
- **3단계 API 키 유효성 검증 (`validateApiKeyAndLoadModels`):**
  1. 형식 검증(빈 값·공백·제어문자·16자 미만 차단)
  2. `GET /v1beta/models?key=...` 조회(8초 타임아웃) → `generateContent` 지원 무료 모델만 동적 분류하여 콤보박스 전체 로드
  3. 선택 모델로 경량 생성 핑(`"ok"`, `maxOutputTokens: 8`) 1회 실행 → 통과 시 `AI 대화 가능` 전환. *(앱 부팅 시에는 토큰을 소모하는 핑 없이 2단계 목록 조회만 수행)*
- **다중 모델 429 순환 엔진:**
  - `429`/`503` 응답 시 `Retry-After`·`retryDelay`를 파싱해 최소 `60초`(일일 한도 `PerDay` 감지 시 `600초`) 모델별 독립 쿨다운 적용 후, 같은 티어의 다른 가용 모델 → 반대 티어 가용 무료 모델까지 **사용 가능한 모든 무료 모델을 순환** 시도합니다.
  - Gemini 2.5+ thinking 모델 응답에서 `part.thought === true` 파트는 필터링해 실제 최종 답변 텍스트만 추출합니다.
  - 모든 무료 모델 소진·오프라인·키 미입력 시 `dialogues.js`의 20종 로컬 폴백 대사 셔플 큐로 무음 즉시 응답합니다.

### 5.2 2중 실시간 인터넷 검색 파이프라인 (`src/bridge.js`, `src/ai.js`, `src/voice.js`, `src/main.js`)
- **트리거 (`needsRealtimeSearch`):** 날씨, 미세먼지, 뉴스/속보, 주가/코스피/코인/환율/금값/유가, 경기 결과/순위, 최신 이슈/트렌드, 명시적 검색 요청 등 감지. 일반 잡담·대화 메모리 조회는 트리거되지 않습니다.
- **검색 2중 우선순위 (`performDualRealtimeSearch`):**
  1. **1순위 — Tavily API:** 옵션에 `tavilyApiKey`가 입력되어 있고 비쿨다운 상태이면 `POST https://api.tavily.com/search` (`search_depth: 'basic'`, `max_results: 4`, `include_answer: true`, 8초 타임아웃). `429`/`432` 발생 시 3분간 Tavily 쿨다운 후 즉시 2순위 우회.
  2. **2순위 — Cloudflare Workers 프록시 (무제한 자동 폴백):** 기본 URL `https://crimson-bush-c0b7.micro556089.workers.dev` (`GET {workerUrl}?q={encodeURIComponent(query)}`, 9초 타임아웃). Tavily 미입력·한도 초과·인증 오류·타임아웃·빈 결과 시 자동 전환.
- **실시간 검색 UX 흐름 (선행 멘트 → 앰비언트 효과음 → 구어체 요약 브리핑):**
  1. `thinking_search` 제스처 + 10종 선행 대기 멘트(`pickSearchFillerLine`) 발화와 동시에 백그라운드에서 `2중 검색 → 팩트 정제(최대 1,350자) → 무료 Gemini 핵심 요약(현재 날짜/시각 주입)` 병렬 실행.
  2. 선행 멘트 발화가 끝났는데 검색/요약이 아직 진행 중이면 **Gemini Live 스타일 Web Audio 앰비언트 펄스/차임 루프**(`startSearchWaitingSound()`, Major-9th 사인파 + 로우패스 필터, 저음량 1.45초 맥동, 외부 mp3 불필요)를 재생. *(선행 멘트 종료 전 요약이 이미 끝났다면 효과음 미재생)*
  3. 최종 요약 발화 직전 `stopSearchWaitingSound(0.2)`로 0.2초 페이드아웃 후 최종 브리핑 발화. 검색 실패·타임아웃·중단·연속 입력 등 모든 종료 경로는 `try / finally` 및 `_pendingSoundCleanup`으로 효과음 잔류·노드 누수를 원천 차단합니다.
  4. 모든 Gemini 모델이 429 소진된 비상 상황에서도 `cleanFallbackSummary`(URL·JSON·코드 제거 완료된 핵심 팩트)를 자연스럽게 발화합니다.

### 5.3 영구 저장소 2계층 스키마 (`src/storage.js`, `src/ai.js`, `src/memory.js`)
| `localStorage` 키 | 관리 모듈 | 저장 내용 및 방어 규칙 |
| --- | --- | --- |
| `sehee3d_state_v1` | `storage.js` | `affectionCurveVersion(2)`, `apiKey`, `tavilyApiKey`, `searchWorkerUrl`(`http(s)://` 검증), `model`, `activeCharacterId`, `ttsEnabled(true)`, `handsFree(true)`, `micEnabled(true)`, `bloomEnabled(false)`, `mood('day')`, `bgmVolume(0..1)`, `lastBriefingDate`, `characters[id]`(`outfit`, `personality`, `affection(0..1,000,000)`, `voice{voiceName, pitch(0.5..2), rate(0.5..2), volume(0..1)}`), `memory{memos, todos, preferences}` |
| `sehee3d_memory_v1` | `ai.js` | 최근 최대 30턴(15왕복) 영구 대화 이력(`history`) + 오래된 턴 자동 압축 요약(`memorySummary: { facts, topics, updatedAt }`). 옵션 모달 `[🧹 대화 기억 초기화]`로 개별 삭제 가능 |

---

## 6. 한국어 전용 음성 엔진(STT/TTS) 및 핸즈프리·iOS 최적화 (`src/voice.js`)

1. **한국어(`ko-KR`) 100% 필터링 & 우선순위 정렬**
   - 외국어 음성을 완전 배제하고 중복을 제거한 뒤: `SunHi / Natural / Neural / Online` → `Yuna / Sora / Enhanced / Premium` → `Google 한국의` → 기타 `ko-KR` 순 정렬.
2. **2단계 하이브리드 한국어 TTS**
   - **1순위 — Gemini 2.5 Flash TTS (`gemini-2.5-flash-preview-tts`):** 옵션 최상단 `[AI 성우] 세희 (차분·다정 · Kore)` / `(밝고 상냥 · Aoede)` 제공. REST 응답 Raw PCM(`24kHz 16-bit LE Mono`)에 44바이트 WAV 헤더를 결합해 공용 `HTMLAudioElement`로 재생 후 `URL.revokeObjectURL` 즉시 해제. 키 미입력·429(60초 쿨다운)·타임아웃(8초)·오류 시 자막/팝업 없이 2순위로 무음 폴백.
   - **2순위 — 내장 Web Speech API:** iOS 환경에서 기본/`Yuna` 선택 시 `utterance.voice = null`, `lang = 'ko-KR'`, `pitch = 1.0`, `rate = 1.0`으로 설정하여 기기에 다운로드된 **`유나(프리미엄)`** 시스템 음성을 그대로 사용합니다. 그 외 환경은 기본 `pitch = 1.06`, `rate = 0.96`.
3. **핸즈프리 연속 듣기 & 마이크 자동화**
   - `handsFree` 및 `micEnabled` 기본값은 `true`(사용자가 명시적으로 `false` 저장 시만 비활성).
   - 부팅 시 `navigator.permissions.query({ name: 'microphone' })`로 이미 허용된 경우 자동 시작하고, 브라우저 정책으로 차단된 경우 화면 첫 터치·클릭 시 자동 시작(`tryStartPendingAutoMic`). 불필요한 `getUserMedia` 재호출 팝업을 방지합니다.
4. **첫 발화 무음 버그 3대 근본 원인 제거**
   - **오디오 세션 충돌 차단:** TTS 발화 직전 `_ensureRecognitionStoppedBeforeTts()`로 `SpeechRecognition`을 먼저 중단하고 세션 해제 지연(`150ms`) 후 발화.
   - **공용 오디오 언락:** 첫 터치/마이크/UI 클릭 및 `visibilitychange` 복귀 시 `navigator.audioSession.type = 'playback'`, `AudioContext.resume()`, 무음 WAV 재생으로 iOS 무음 스위치를 우회.
   - **WebKit TTS 큐 워치독:** `speechSynthesis.speak` 후 `600ms` 내 `onstart` 미발생 시 `cancel → resume → 미디어 세션 재활성화` 후 1회 자동 재시도.

---

## 7. UI / HUD · iOS PWA · 무드/AR · 비서 도구

- **iOS Edge-to-Edge 물리 전체화면 (`index.html`, `css/style.css`, `src/scene3d.js`):**
  - `viewport-fit=cover`, `apple-mobile-web-app-status-bar-style=black-translucent`, `#canvas-container`에 `height: calc(100vh + env(safe-area-inset-top) + env(safe-area-inset-bottom))` 및 `min-height: 100lvh` 적용.
  - iOS 독립 실행(`navigator.standalone` / `display-mode: standalone`) 감지 시 물리 화면 높이(`physH`)로 렌더러와 카메라 종횡비를 강제 동기화해 하단 검은 띠를 제거합니다.
- **HUD 레이아웃:**
  - **상단 좌측:** AI 연결 상태 뱃지 + 호감도(`♥ Lv.N 세희`) + 포모도로 HUD(실행 시).
  - **상단 우측:** 단일 눈 토글 아이콘(`#btn-ui-toggle`, 46×46px, 27px SVG) → 펼침 시 세로 투명 블럭 6종 메뉴(`전신`, `상반신`, `얼굴`, `브리핑`, `무드/AR`, `옵션`).
  - **우측 중단:** 3종 슬림 독(`드레스룸`, `포즈·표정`, `비서`, 1.5배 27px SVG).
  - **하단 중앙:** 투명 순수 자막(`#subtitle`, 화자 라벨·배경·테두리 없음, 다중 텍스트 그림자, `pointer-events: none`) + 하단 3요소(`비전 카메라` · `2D 파란 물결 오브` · `키보드 입력 토글`).
  - **모달 4종:** `#modal-dressroom`, `#modal-poses`, `#modal-assistant`(브리핑·메모/할일·포모도로·미니게임 3종), `#modal-options`(Gemini API·실시간 검색·캐릭터/성격·한국어 음성·그래픽/무드/AR/BGM·데이터 관리).
- **10종 실사 무드 (`MOOD_PRESETS`):** `day`(스튜디오 낮), `white_studio`(화이트 화보), `sunset`(골든아워 노을), `beach`(산토리니 해변), `cherry_blossom`(봄 벚꽃 공원), `forest`(아침 숲속 햇살), `cafe`(파리 감성 카페), `penthouse`(럭셔리 펜트하우스), `night`(서울 야경 루프탑), `neon`(도쿄 네온 시티) + 후면 카메라 **AR 투명 캔버스 모드**.
- **비서 도구 (`src/tools.js`, `src/bridge.js`, `src/memory.js`):**
  - 모닝/스케줄 음성 브리핑(현재 시각 + Open-Meteo 실시간 날씨 + 미완료 할 일), 음성·UI 메모/할 일/선호도 CRUD, 포모도로 집중 타이머(25/15/5/1분), 오프라인 미니게임 3종(오늘의 운세 · 두음법칙 한국어 끝말잇기 · 스무고개), 비전 사진 인식(3순위 모델).
  - 드레스룸·브리핑·비서·무드·카메라·포즈·모션·표정·타이머 모두 **음성 명령 1순위(0ms)** 로 조작 가능합니다.

---

## 8. 최근 전면 재점검 · 성능 최적화 · 2회차 자체 디버깅 결과 (`323bc72`)

### 발견 및 반영된 핵심 최적화·패치 4건
1. **`src/character.js` — 60fps 렌더 루프 GC 부하 제거**
   - `_applyVrmFootLock()` 내 프레임당 22회 발생하던 `THREE.Vector3/Quaternion/.clone()` 할당(초당 ~1,320회)을 생성자 사전 할당 스크래치 버퍼 14종으로 치환해 프레임당 할당 `0` 달성.
   - 표정/접지 테이블을 모듈 상수(`VRM_EXPR_PRESETS`, `VRM_VOWEL_KEYS`, `VRM_VOWEL_SET`, `VRM_BASE_EXPR_KEYS`, `GROUND_CHECK_BONES`)로 호이스팅하고, 불필요한 `vrm.scene.updateMatrixWorld(true)` 재호출 생략.
2. **`src/voice.js` — 백그라운드 절전 · 오디오 노드 누수 차단 · 비브라우저 가드**
   - `VoiceOrbRenderer._startLoop()`에 `visibilitychange` 정지/재개 로직 추가(백그라운드 CPU/배터리 절전).
   - `stopSearchWaitingSound(0.2)` 페이드아웃 중 즉시 재시작 시 이전 `GainNode`/오실레이터가 누수되지 않도록 `_pendingSoundCleanup` 즉시 플러시 추가.
   - `_initSTT()` 및 `_activateMediaAudioSession()`에 `typeof window === 'undefined'` 안전 가드 추가(1회차 디버깅 발견 패치).
3. **`src/storage.js` — `localStorage` 손상/경계값 방어 강화**
   - `bgmVolume(0..1)`, `affection(0..1,000,000)`, 음성 `pitch`/`rate`/`volume` 범위 클램핑 및 `NaN` 차단, `searchWorkerUrl`의 `http(s)://` 스킴 검증 복구.
4. **`src/main.js` — 비동기 잠금 및 입력 검증 보강**
   - `handleVisionFile()`에 `setSuppressHandsFree(true)` / `finally { setSuppressHandsFree(false) }` 대칭 가드 적용.
   - `saveSearchConfig()`에 `http(s)://` URL 검증 추가, `#btn-reset-all` 전체 초기화 시 `voice.stopSpeaking()` 즉시 호출.

### WebGL · 모바일 공통 방어 (선행 반영 유지)
- `renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))` 2x 상한 고정.
- `webglcontextlost` / `webglcontextrestored` 자동 루프 중단·복구.
- `Scene3D` `visibilitychange` 백그라운드 루프 일시정지 + 복귀 시 `performance.now()` 재동기화 + `dt <= 0.05` 클램핑(`SpringBone` 튕김 차단).

### 1·2회차 자체 디버깅 검증 통과 내역
- **정적 전수 검사:** 13개 JS 모듈 문법 오류 0건(`node --check`), DOM ID 누락 0건, API 키 하드코딩 0건, 활성 VRM/아이콘 상대 경로 일치.
- **시나리오 검증 통과:** 손상 `localStorage` 복구, 무료 모델 화이트리스트, TTS 안전 필터(URL/JSON/코드 제거), 검색 대기 효과음 시작·중복 방지·페이드아웃 중 재시작 정리, Tavily `432` → Cloudflare 폴백, 빈 검색 결과 및 양쪽 네트워크 장애(`ECONNRESET`), Gemini `429` 다중 모델 순환 및 전체 소진 시 정제 팩트 폴백, `thought: true` 파트 제외, 로컬 1순위 명령 및 `dialogues.js` 비중복 셔플.

---

## 9. 전체 주요 커밋 이력 (`main`)

| 커밋 | 일자/단계 | 주요 변경 요약 |
| --- | --- | --- |
| `323bc72` | 최적화 2단계 | 60fps Foot Lock IK GC 제거, 2D 오브 백그라운드 절전, 대기음 노드 정리, `storage.js` 정규화, `main.js` 비전/URL/리셋 가드 |
| `c581d5a` / `765446d` | 검색 기능 강화 | 2중 실시간 인터넷 검색(Tavily 1순위 → Cloudflare 2순위), 검색 대기 앰비언트 효과음, 내부 요약 구어체 브리핑 |
| `dcc984d` / `58a3153` | 최적화 1단계 | 실시간 검색 실패/429 시 전 가용 무료 모델 순환 복구 및 모델 전환 안정화 |
| `ab2d9f0` | 7대 고도화 | 핸즈프리 기본 활성화, 마이크 자동화·유지, 첫 발화 무음 버그 3대 수정, 영구 대화 메모리(`sehee3d_memory_v1`), 30종+ 제스처·생명감 레이어 |
| `c7ace00` | 문서화 | 1차 최신 인수인계서(`HANDOVER.md`) 갱신 |
| `41cd398` | 음성 정비 | 음성 옵션 중복 제거, Gemini TTS 진단 토스트, iOS 프라이밍 개선 |
| `28fb8f1` | Gemini TTS | Gemini 2.5 Flash TTS 직결(PCM→WAV) 및 429 60초 쿨다운 무음 폴백 |
| `9adc178` / `24d0c35` | 한국어 음성 | 한국어(`ko-KR`) 100% 필터링, iOS 무음 모드 미디어 오디오 세션 고정, 유나(프리미엄) 시스템 음성 연동 |
| `40af648` | 안정화 | WebGL 픽셀비율 2x 상한, 컨텍스트 손실 복구, `visibilitychange` 절전, Cache API `.vrm` 캐싱 |
| `2f2df1c` | UI 정리 | 드레스룸 의상 컬러 틴트(6색 팔레트) UI·로직 제거 |
| `99f0e96` / `50b9924` | VRM 의상 | 5종 의상별 `.vrm` 자동 교체, LRU 캐시·프리로드, 소실/컬링 버그 수정 |

---

## 10. 운영 · 로컬 실행 · 유지보수 및 확장 가이드

### 10.1 로컬 실행 방법 (주의: `file://` 직접 열기 금지)
- ES Modules 및 `.vrm` `fetch`는 CORS 정책상 반드시 로컬 HTTP 서버로 실행해야 합니다.
  - 예: VS Code **Live Server** 또는 프로젝트 루트에서 `npx serve .` / `python -m http.server 8080` 후 `http://localhost:8080` 접속.
- **GitHub Pages 배포 확인:** 푸시 후 1~2분 내 반영. 모바일 PWA나 브라우저에 구버전 JS가 캐시되어 있으면 강력 새로고침(`Ctrl + Shift + R`) 또는 PWA 완전 종료 후 재실행.

### 10.2 초기 사용자 설정 체크리스트
1. 우측 상단 눈 아이콘 → `[옵션]` 모달 열기.
2. **Google AI Studio 무료 API 키** 입력 → `[키 검증 & 모델 불러오기]` 클릭 → 3단계 통과(`유효함`) 확인. (기본 모델 `gemini-2.5-flash-lite` 자동 선택)
3. *(선택)* **Tavily API 키** 입력 시 1순위 고품질 검색 사용; 미입력 시에도 기본 **Cloudflare Workers 프록시**(`https://crimson-bush-c0b7.micro556089.workers.dev`)로 즉시 실시간 검색 동작.
4. 음성 선택에서 `[AI 성우] 세희 (Gemini 2.5 TTS)` 또는 내장 한국어 음성 선택 후 `[🔊 목소리 테스트]` 확인.

### 10.3 향후 확장 포인트
- **신규 의상 추가:** `assets/models/sehee_{id}.vrm` 파일 추가 후 `src/config.js`의 `OUTFIT_LIST`에 항목 등록. (기존 VRM 캐시 갱신 필요 시 `src/character.js`의 캐시 이름 버전 범프)
- **신규 캐릭터 추가:** `src/characters.js`의 `CHARACTER_ROSTER`에 페르소나·음성 프로필·`vrmUrl` 추가.
- **신규 자유 모션 추가:** `src/motions.js`의 내장 라이브러리에 관절 계산 함수 및 한국어 트리거 패턴 추가.
- **Cloudflare 검색 워커 교체:** `[옵션]` 모달의 `Cloudflare 검색 프록시 URL` 입력창에서 코드 수정 없이 즉시 변경 가능(기본값 변경 시 `src/config.js`의 `DEFAULT_SEARCH_WORKER_URL` 수정).

### 10.4 주요 트러블슈팅 포인트
- **캐릭터가 보이지 않거나 버튼이 무반응일 때:** `file://` 프로토콜로 직접 열었는지 확인(반드시 HTTP/HTTPS 서버 또는 GitHub Pages로 접속).
- **실시간 검색 시 최신 정보가 안 나올 때:** `[옵션]`의 Cloudflare 프록시 URL 응답 상태 및 Gemini API 키 유효성·쿨다운 여부 확인(`[쿨다운 초기화]` 버튼 제공).
- **iOS에서 음성이 안 나올 때:** 화면을 1회 터치해 오디오 세션을 활성화하고, iOS 설정(`손쉬운 사용 → 읽어주기 및 말하기 → 음성 → 한국어`)에서 `유나(프리미엄)` 다운로드 여부 확인.
- **API 429 한도 초과가 잦을 때:** 무료 키 1개 기준으로 1순위 로컬 명령(0회)·2순위 경량 풀 우선 구조가 적용되어 있으며, 모든 모델 소진 시 자동으로 60초(또는 일일 한도 시 10분) 백오프 및 20종 로컬 폴백으로 전환됩니다.
