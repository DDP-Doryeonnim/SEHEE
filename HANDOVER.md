# SEHEE-3D 프로젝트 인수인계서

> **작성일:** 2026-12-10  
> **프로젝트명:** SEHEE-3D (PC · iPhone · Android 크로스플랫폼 3D AI 컴패니언 & 확장형 AI 비서 웹 앱)  
> **원격 저장소:** https://github.com/DDP-Doryeonnim/SEHEE  
> **로컬 작업 경로:** `e:\조재성\개발 테스트\SEHEE`

---

## 1. 프로젝트 개요 및 핵심 원칙

**SEHEE-3D**는 별도 빌드 도구나 백엔드 서버 없이 정적 웹 호스팅(GitHub Pages 등)만으로 PC와 모바일(PWA 홈 화면 설치 포함)에서 구동되는 **3D AI 컴패니언 & 개인 비서 웹 애플리케이션**입니다.

### 핵심 설계 원칙
1. **무빌드(Zero-Build) 정적 아키텍처:** HTML5 + CSS3 + Vanilla ES Modules + Three.js (`v0.170.0` `importmap` CDN). `npm` / `webpack` / 번들러 없음. 모든 경로는 GitHub Pages 서브경로 호환을 위해 상대 경로(`./`)를 엄수합니다.
2. **추가 과금 0원 구조:**
   - AI 대화·비전: 사용자 본인의 Google AI Studio 무료 API 키를 브라우저 `localStorage`에만 저장해 사용.
   - 음성 입출력: 브라우저 내장 무료 Web Speech API (`SpeechRecognition` / `speechSynthesis`).
   - 실시간 날씨: 무료 Open-Meteo API (API 키 불필요).
   - 한도 초과(`429`)·오프라인·키 미설정 시: 20종 로컬 대사 셔플 큐 + 16종 내장 자유 모션 + 로컬 미니게임 엔진으로 에러 없이 즉시 폴백.
3. **`sample.html` 3D 비주얼·리깅 100% 계승 및 `.glb` 자동 교체 슬롯:**
   - 원본 [sample.html](file:///e:/조재성/개발%20테스트/SEHEE/sample.html)의 조각형(Sculpted) 여성 3D 벡터 관절 마네킹·풀 페이셜 리깅·5종 의상·11종 포즈·8종 표정·스튜디오 스툴·발광 링·선택적 블룸을 100% 보존하여 [scene3d.js](file:///e:/조재성/개발%20테스트/SEHEE/src/scene3d.js)와 [character.js](file:///e:/조재성/개발%20테스트/SEHEE/src/character.js)로 모듈화했습니다.
   - 추후 `assets/characters/{charId}/model.glb` 파일을 배치하면 코드 수정 없이 자동 로드·교체되며, 파일이 없을 때(404)만 벡터 마네킹이 자동 구동됩니다.

---

## 2. 현재 Git 상태 및 인수 직후 최우선 확인 사항

> [!WARNING]
> **인수 직후 로컬 Git 커밋 이력 정리 필요 (API 키 보안)**

현재 기준(2026-12-10) 로컬 저장소 상태는 아래와 같습니다.

| 항목 | 상태 | 비고 |
| --- | --- | --- |
| 원격 `origin/main` | `47d0f9c` | 초기 전체 업로드 완료 (**API 키 미포함, 안전 상태**) |
| 로컬 `main` HEAD | `c760cfe` | 미푸시 로컬 커밋 1건 (`chore: 기본 Gemini API 키 복원` — API 키 포함됨) |
| 작업 트리 (`src/config.js`) | `modified` | `DEFAULT_API_KEY: ''`로 다시 비워져 있음 (미스테이징 상태) |

### 권장 조치 (다음 푸시 전 반드시 실행)
공개 저장소에 API 키가 커밋 히스토리로 올라가지 않도록, 미푸시 로컬 커밋 `c760cfe`를 되돌린 뒤 작업하는 것을 강력히 권장합니다.
```powershell
git reset --soft origin/main
git status
# 이후 필요한 변경만 새로 커밋 후 push
```
*(공개 저장소에 Google API 키를 푸시하면 GitHub Secret Scanning에 차단되거나 Google이 키를 자동 비활성화합니다. 키는 앱 우측 상단 `[옵션]` 모달에서 입력해 `localStorage`에 보관하세요.)*

---

## 3. 폴더 구조 및 전체 파일 명세 (21개 파일)

```text
SEHEE/
├── index.html                           (349줄) 풀스크린 3D 캔버스, 상/하단 HUD, 우측 독, 모달 4종, importmap
├── manifest.json                         (26줄) PWA 홈 화면 설치용 매니페스트 (인라인 SVG 아이콘 포함)
├── sample.html                         (1052줄) 원본 레퍼런스 단일 파일 (보존용)
├── HANDOVER.md                                  본 인수인계서
├── .gitignore                            (10줄) OS·에디터·로그 제외 규칙
├── css/
│   └── style.css                        (981줄) 모바일 세로 풀스크린(100dvh)·안전영역·PC 반응형 Glassmorphism HUD
├── src/
│   ├── config.js                        (418줄) 전역 상수, 실사 무드 10종, 의상 5종+틴트 6색, 포즈 11종, 표정 8종, 터치 변주 20종, 호감도 Lv.1~10
│   ├── characters.js                     (84줄) 다중 캐릭터 레지스트리(CHARACTER_ROSTER), 세희 페르소나 및 시스템 프롬프트 조립
│   ├── dialogues.js                     (239줄) 429/오프라인 로컬 폴백 20종(5카테고리) 셔플 큐, 부위별 터치 대사, 이벤트 대사
│   ├── storage.js                       (159줄) localStorage 영구 저장 매니저 (키: sehee3d_state_v1)
│   ├── memory.js                         (85줄) 장기 기억(메모·할 일·선호도) CRUD 및 Gemini 프롬프트 동적 주입
│   ├── scene3d.js                       (576줄) Three.js 씬, 3점 조명, PMREM, 360° 실사 파노라마 10종, 발광 링, 스툴, 블룸, AR 카메라, 카메라 프리셋
│   ├── character.js                    (1332줄) 18관절 벡터 마네킹, 풀 페이셜 리깅, 12종 자율 대기 행동, 5부위 움찔 반사, Raycaster, GLB 자동 폴백 로더
│   ├── motions.js                       (587줄) 하이브리드 자유 행동 모션 엔진 (내장 16종 라이브러리 + AI 실시간 관절 JSON Clamp/물리 해석기)
│   ├── voice.js                         (306줄) Web Speech API STT/TTS, 실시간 립싱크 콜백, 핸즈프리, 모바일 오디오 언락, 선택 BGM
│   ├── ai.js                            (311줄) Gemini 무료 REST API(텍스트+비전), [POSE][EXPR][MOTION] 파싱, 6턴 제한, 8초 타임아웃, 429 60초 쿨다운
│   ├── bridge.js                        (103줄) 무료 Open-Meteo 실시간 날씨 조회 어댑터 (Geolocation + 서울 기본/오프라인 폴백)
│   ├── tools.js                         (641줄) 통합 음성/텍스트 명령 라우터, 브리핑, 포모도로 타이머, 로컬 미니게임 3종
│   └── main.js                         (1109줄) 전체 상태 머신, UI 이벤트 바인딩, 터치/대화 후 자동 복귀 타이머 제어
└── assets/
    ├── README.md                         (31줄) 추후 .glb 모델·모션·BGM 교체 규격 안내서
    ├── audio/.gitkeep                           (선택) bgm.mp3 투입 슬롯
    └── characters/char_01/motions/.gitkeep      (추후) model.glb 및 motions/*.glb 투입 슬롯
```

---

## 4. 시스템 아키텍처 및 데이터 흐름

```mermaid
flowchart TD
    User["사용자 입력 (마이크 STT / 키보드 / 사진 비전 / 3D 부위 터치 / HUD 버튼)"]
    Main["src/main.js (SeheeApp 상태 머신)"]
    Tools["src/tools.js (음성 통합 명령 라우터)"]
    Motions["src/motions.js (내장 16종 + AI 관절 JSON 해석기)"]
    AI["src/ai.js (Gemini REST API v1beta + 429 폴백)"]
    Memory["src/memory.js & src/storage.js (localStorage)"]
    Bridge["src/bridge.js (Open-Meteo 날씨)"]
    Voice["src/voice.js (STT / TTS / 립싱크)"]
    Char["src/character.js (18관절 리깅 / 표정 / Raycaster / GLB)"]
    Scene["src/scene3d.js (Three.js / 360° 실사 무드 10종 / AR / 블룸)"]

    User --> Main
    Main -->|Raycaster 탭| Char
    Main -->|텍스트/음성 우선 라우팅| Tools
    Tools -->|드레스룸/무드/카메라/모달| Main
    Tools -->|내장 16종 모션| Motions
    Tools -->|브리핑 날씨| Bridge
    Tools -->|메모/할일 CRUD| Memory
    Main -->|일반 대화/비전/미등록 자유행동| AI
    Memory -->|장기 기억 주입| AI
    AI -->|"[POSE][EXPR][MOTION]"| Motions
    AI --> Main
    Main --> Voice
    Voice -->|isTalking 실시간 립싱크| Char
    Motions --> Char
    Char --> Scene
```

---

## 5. 3D 리깅 · 모션 · 실사 무드 상세 명세

### 5.1 18개 관절 좌표계 규칙 (신규 모션 개발 시 필수 참조)
`src/character.js`와 `src/motions.js`는 아래 좌표계를 기준으로 동작합니다.

| 관절 키 | 부위 | 기본값 / 축 부호 규칙 (단위: m, rad) |
| --- | --- | --- |
| `hips` | 골반 루트 | 서기 `y = 0.945`, 의자 `0.525`, 바닥 `0.112`, 눕기 `0.102`. `rx > 0` 앞으로 엎드리기(`+1.4`), `rx < 0` 천장 보고 눕기(`-1.52`) |
| `abdomen` / `chest` | 복부 / 가슴 | `rx > 0` 앞으로 숙이기(인사), `rx < 0` 뒤로 젖히기(신전) |
| `neck` / `head` | 목 / 머리 | `rx < 0` 고개 들기, `rx > 0` 고개 숙이기, `ry` 좌우 회전, `rz` 갸웃 |
| `shoulderL` / `shoulderR` | 좌(-X) / 우(+X) 어깨 | `rx < 0` 팔 앞으로 들기(`-1.4`), `rx > 0` 뒤로 뻗기. 만세: `shL.rz = -2.72`, `shR.rz = +2.72` |
| `elbowL` / `elbowR` | 팔꿈치 | `rx < 0` 팔꿈치 앞으로 굽히기 (`[-2.45, 0.15]` Clamp) |
| `wristL` / `wristR` | 손목 | 손바닥 각도 제어 |
| `hipL` / `hipR` | 고관절 | `rx < 0` 다리 앞으로 들기/앉기(`-1.52`), `rx > 0` 다리 뒤로 뻗기 |
| `kneeL` / `kneeR` | 무릎 | `rx > 0` 무릎 뒤로 굽히기 (`[0, 2.45]` Clamp — 역관절 방지) |
| `ankleL` / `ankleR` | 발목 | 발끝 각도 / 지면 접지 보정 |

### 5.2 애니메이션 계층 구조
1. **기본 11종 포즈 (`character.js`):** `idle`, `wave`, `dance`, `sit_chair`(스튜디오 스툴 자동 출현), `sit_floor`, `lie_back`, `lie_side`, `stretch`, `model`, `shy`, `bow`.
2. **8종 표정 프리셋 (`EXPR_TABLE`):** `neutral`, `smile`, `happy`, `shy`, `surprised`, `wink`, `angry`, `sleepy` + 자동 눈 깜빡임 + 시선 미세 움직임 + 볼터치 발색 + TTS 연동 실시간 립싱크(상/하 입술·치아·입안).
3. **자율 대기 행동 12종 (`character.js`):**
   - 기본 `idle` 시 지속적인 체중 이동·호흡·시선 탐색 위에 2~4.8초 간격(최초 1.4초)으로 직전 중복 없이 12종 행동 자동 순환:
     `hair_tuck`, `look_around`, `head_tilt`, `mini_stretch`, `hip_sway`, `hand_check`, `arm_fold`, `shy_fidget`, `neck_relax`, `mini_wave`, `hip_rest`, `deep_breath`.
4. **Raycaster 부위별 터치 3단계 리액션 (`main.js` · `character.js` · `config.js`):**
   - 드래그 회전과 구분되도록 이동 거리 **8px 미만 탭** + **1.5초 쿨다운** 적용.
   - 대상 5부위: `head`(헤어/귀/정수리), `face`(얼굴 전면/코/눈/볼/입), `arm`(어깨/상완/전완), `hand`(손목/손), `waist`(상체/허리/골반/의상).
   - **1단계:** 즉각 물리 움찔 반사(`triggerTouchFlinch`, 2배 빠른 보간 속도) → **2단계:** 부위별 4종씩 총 20종 포즈·표정 변주 + 터치 대사·TTS + 호감도 `+1` → **3단계:** 발화 종료 및 최소 유지 시간(`minReturnAt`) 경과 후 `idle`로 자동 복귀 *(포즈 바 수동 선택 시 잠금 유지)*.
5. **하이브리드 자유 행동 모션 엔진 (`motions.js`):**
   - **트랙 A (내장 고품질 16종, 0초 즉시·오프라인/429 동작):** `jump`(점프), `dog_crawl`(강아지 자세), `cobra_stretch`(신전운동), `superman_extension`(슈퍼맨 신전), `bench_press`(벤치프레스), `squat`(스쿼트), `pushup`(팔굽혀펴기), `plank`(플랭크), `jumping_jack`(팔벌려뛰기), `kick`(발차기), `punch`(복싱), `yoga_tree`(요가 나무자세), `spin`(빙그르르 턴), `run`(달리기), `heart`(하트), `cheer`(만세 환호).
   - **트랙 B (AI 실시간 자유 관절 JSON `LLM-to-Rig`):** 미등록 창의 동작 요청 시 Gemini가 `[MOTION:{...}]` JSON을 생성하고 `sanitizeCustomMotion()`이 인체 가동범위 Clamp + 점프 포물선 물리 + 주기 진동(`osc`)으로 60fps 구동.
   - 바닥 동작 전환 시 `scene3d.applyCameraPreset()`이 `character.isLowPose()`를 감지해 카메라 높이를 자동 조정합니다.

### 5.3 실사 모드 무드 10종 & AR (`config.js` · `scene3d.js`)
- `day`를 제외한 9종은 `1536×768` Equirectangular 파노라마 캔버스 텍스처를 1회 절차 생성 후 캐싱하여 `scene.background` (`backgroundBlurriness: 0.035` DSLR 보케감)와 `scene.environment` (PMREM IBL 반사광)에 동시 적용합니다.
- **10종 목록:** `day`(스튜디오 낮), `white_studio`(화이트 화보 스튜디오), `sunset`(골든아워 노을), `beach`(산토리니 해변), `cherry_blossom`(봄 벚꽃 공원), `forest`(아침 숲속 햇살), `cafe`(파리 감성 카페), `penthouse`(럭셔리 펜트하우스), `night`(서울 야경 루프탑), `neon`(도쿄 네온 시티).
- **AR 후면 카메라 배경:** `getUserMedia({ video: { facingMode: { ideal: 'environment' } } })` (PC 웹캠 자동 폴백), 캔버스 투명화(`setClearColor(0, 0)`) + 바닥 숨김. AR 활성 중에는 투명 알파 보존을 위해 블룸 패스를 자동 우회합니다.

---

## 6. AI · 음성 · 비서 · 저장소 상세 명세

### 6.1 Gemini 무료 REST API 규격 (`src/ai.js`)
- **엔드포인트:** `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={apiKey}`
  - **중요:** `v1` 엔드포인트는 `system_instruction` 필드를 거부(`HTTP 400 INVALID_ARGUMENT`)하므로 반드시 **`v1beta`**를 유지해야 합니다.
- **기본 모델:** `gemini-2.5-flash-lite` (옵션 모달에서 자유 변경 가능).
- **토큰 및 안정성 설정:** `maxOutputTokens: 560`(자유 관절 JSON 수용), 최근 6턴(3왕복) 히스토리 제한, 이미지 비전 업로드 시 `1024px` JPEG 0.82 리사이즈, 8초 `AbortController` 타임아웃.
- **오류/429 자동 폴백:** 키 미입력(`no_key`), 오프라인(`offline`), `400/401/403`, `429`(60초 쿨다운 + 상단 뱃지 `휴식 모드 (로컬 Xs)`), 타임아웃 시 에러 팝업 없이 `dialogues.js`의 20종 로컬 대사 풀(직전 중복 방지 셔플 큐)로 즉시 응답합니다.

### 6.2 음성 통합 제어 명령어 요약 (`src/tools.js`)

| 카테고리 | 예시 음성/채팅 명령 | 동작 |
| --- | --- | --- |
| **드레스룸** | `"드레스룸 열어줘"`, `"드레스 입어"`, `"로즈핑크 드레스 입어줘"`, `"비키니로 갈아입어"`, `"스카이블루 색으로 바꿔"`, `"드레스룸 닫아"` | 모달 열기/닫기, 5종 의상 및 6색 컬러 틴트 즉시 변경(동시 전환 가능) |
| **실사 무드 10종** | `"산토리니 해변으로 가자"`, `"파리 카페 무드"`, `"서울 야경으로 바꿔"`, `"화이트 스튜디오 무드"`, `"다음 무드"`, `"무드 열어줘"` | 10종 실사 무드 즉시 전환/순환/팝오버 열기 |
| **AR / 카메라** | `"AR 켜줘 / 꺼줘"`, `"전신 보여줘"`, `"상반신 보여줘"`, `"얼굴 클로즈업"` | AR 배경 토글, 카메라 프리셋 이동 |
| **브리핑 / 비서** | `"브리핑해줘"`, `"비서 열어줘"`, `"타이머 창 열어"`, `"미니게임 창 열어"`, `"창 다 닫아"` | Open-Meteo 날씨+시각+할 일 브리핑 카드 및 패널/탭 제어 |
| **메모 / 할 일** | `"메모해줘 내일 3시 회의"`, `"할 일 추가 운동하기"`, `"할 일 보여줘"`, `"메모 보여줘"` | `localStorage` 저장 및 AI 프롬프트 자동 반영 |
| **포모도로** | `"포모도로 25분 시작"`, `"타이머 1분"`, `"타이머 일시정지"`, `"타이머 중지"` | 상단 타이머 HUD 표시, 완료 시 호감도 `+5` |
| **미니게임 3종** | `"오늘의 운세"`, `"끝말잇기"`, `"스무고개"`, `"그만"` | 오프라인/429 완벽 동작 로컬 엔진 |
| **자유 행동** | `"점프해봐"`, `"강아지 자세해"`, `"벤치프레스 해"`, `"신전운동 해줘"`, `"좀비처럼 걸어봐"`, `"그만해"` | 내장 16종 즉시 실행 + 미등록 동작은 Gemini 실시간 관절 JSON 생성 |

### 6.3 `localStorage` 저장 스키마 (`src/storage.js`)
- **저장 키:** `sehee3d_state_v1`
```json
{
  "apiKey": "",
  "model": "gemini-2.5-flash-lite",
  "activeCharacterId": "char_01",
  "ttsEnabled": true,
  "handsFree": false,
  "bloomEnabled": false,
  "mood": "day",
  "bgmVolume": 0,
  "characters": {
    "char_01": {
      "outfit": "mannequin",
      "tint": "default",
      "personality": "innocent",
      "affection": 0,
      "voice": { "voiceName": "", "pitch": 1.18, "rate": 0.98, "volume": 1.0 }
    }
  },
  "memory": { "memos": [], "todos": [], "preferences": [] }
}
```

---

## 7. 로컬 실행 및 배포 가이드

### 7.1 로컬 실행 방법 (중요: `file://` 직접 열기 불가)
브라우저 CORS 보안 정책상 `index.html`을 파일 탐색기에서 직접 더블클릭(`file:///`)하면 `<script type="module">`이 차단되어 3D 캔버스와 버튼이 전혀 동작하지 않습니다. 반드시 **로컬 HTTP 서버**로 실행해야 합니다.

- **방법 A (Node.js 내장 서버 — 권장, Windows MIME 오류 없음):**
  ```powershell
  npx --yes serve . -l 4173
  # 또는 VS Code Live Server 확장으로 index.html 실행
  ```
- **방법 B (Python):**
  ```powershell
  python -m http.server 4173
  ```
  *(주의: 일부 Windows 환경에서 Python `http.server`가 `.js`를 `text/plain`으로 내려주어 ES 모듈이 막힐 수 있으므로 Node 기반 서버 또는 VS Code Live Server를 권장합니다.)*
- **접속 주소:** `http://127.0.0.1:4173/index.html` (코드 수정 후 캐시 방지를 위해 `Ctrl + Shift + R` 강력 새로고침 권장)

### 7.2 GitHub Pages 배포 및 모바일 PWA 설치
1. GitHub 저장소 **Settings → Pages → Build and deployment → Source: `Deploy from a branch` → Branch: `main` / `/ (root)`** 저장.
2. 배포 URL (`https://ddp-doryeonnim.github.io/SEHEE/`)로 PC/모바일 접속.
3. 모바일 Chrome(안드로이드) 메뉴 **'홈 화면에 추가'** 또는 Safari(iPhone) 공유 버튼 **'홈 화면에 추가'**로 앱처럼 전체 화면 실행 가능 (`HTTPS` 환경에서 마이크 STT 및 AR 후면 카메라 정상 권한 요청).

---

## 8. 추후 확장 가이드 (유지보수 포인트)

1. **고퀄리티 `.glb` 캐릭터 및 모션 교체 (`assets/README.md` 참조):**
   - `assets/characters/char_01/model.glb` 배치 시 [character.js](file:///e:/조재성/개발%20테스트/SEHEE/src/character.js)의 `applyCharacterSpec()`이 `HEAD` 확인 후 `GLTFLoader`로 자동 교체합니다. (Y-Up, 정면 +Z, 발바닥 y=0, 신장 1.7m 권장, Morph Target `jawOpen`/`mouthOpen`/`viseme_aa` 자동 립싱크 연동).
   - `assets/characters/char_01/motions/{poseId}.glb` (11종 포즈명) 배치 시 `AnimationMixer`로 자동 재생됩니다.
2. **신규 캐릭터(`char_02`, `char_03`...) 추가:**
   - [characters.js](file:///e:/조재성/개발%20테스트/SEHEE/src/characters.js)의 `CHARACTER_ROSTER` 배열에 새 캐릭터 객체를 추가하면 옵션 모달의 캐릭터 선택 드롭다운, 캐릭터별 독립 음성(`pitch`/`rate`/`volume`), 의상, 호감도, 에셋 경로(`assets/characters/{id}/`)가 자동 생성됩니다.
3. **BGM 오디오 추가:**
   - `assets/audio/bgm.mp3` 파일을 배치하면 옵션 모달의 BGM 볼륨 슬라이더로 즉시 제어됩니다.

---

## 9. 알려진 제약 사항 및 향후 고도화 제안

- **브라우저 음성 인식(STT) 제약:** iOS Safari 일부 버전이나 비보안(`http://` 비로컬 IP) 환경에서는 `SpeechRecognition`이 제한됩니다. 이 경우 자동으로 안내 토스트를 띄우고 하단 키보드 입력창에 포커스를 이동하도록 폴백 처리되어 있습니다.
- **실시간 AI 관절 모션(`LLM-to-Rig`) 정확도:** Gemini가 즉석 생성하는 18관절 JSON은 물리적 충돌(자기 관통 등)을 완전 계산하지 않으므로 간혹 개성 있게 표현될 수 있습니다. 자주 쓰는 핵심 동작은 [motions.js](file:///e:/조재성/개발%20테스트/SEHEE/src/motions.js)의 `MOTION_LIBRARY`에 프리셋으로 추가하는 것이 가장 고품질입니다.
- **향후 추천 로드맵:**
  1. `assets/characters/char_01/model.glb` 실사/애니 PBR 3D 모델 및 Mixamo 모션 투입
  2. `src/characters.js`에 2번·3번 캐릭터 추가 (개별 목소리/페르소나)
  3. 3D 씬 내 간단한 인터랙션 소품(바벨, 요가매트, 커피잔 등) 동적 출현 기능 추가
  4. `Service Worker` 추가를 통한 오프라인 완전 캐싱 PWA 고도화
