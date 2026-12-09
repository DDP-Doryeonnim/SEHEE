# SEHEE-3D 에셋 교체 규격 안내서

SEHEE-3D는 코드 수정 없이 추후 고퀄리티 `.glb` 3D 모델, 모션 파일, BGM 오디오를 자동 로드·교체할 수 있도록 설계되어 있습니다.
파일이 없는 경우(404)에는 에러 없이 내장된 조각형(Sculpted) 벡터 마네킹과 기본 동작으로 자동 폴백됩니다.

## 1. 캐릭터 3D 모델 교체 규격

- **1번 캐릭터 '세희' 기본 경로:** `assets/characters/char_01/model.glb`
- **신규 캐릭터 확장 경로:** `assets/characters/{charId}/model.glb`
  - `src/characters.js`의 `CHARACTER_ROSTER` 배열에 새 캐릭터 객체를 추가하면 자동으로 드롭다운과 독립 저장소가 생성됩니다.
- **권장 모델 규격:**
  - 포맷: glTF 2.0 Binary (`.glb`)
  - 좌표계: Y-Up, 정면 +Z 방향, 발바닥이 `y = 0`에 위치
  - 권장 신장: 약 `1.65m ~ 1.75m` (170cm 기준)
  - 권장 용량: 모바일 로딩 최적화를 위해 15MB 이하, 텍스처 2K 이하 권장
  - 페이셜 블렌드셰이프(선택): `jawOpen`, `mouthOpen`, `viseme_aa`, `mouthSmile`, `eyeBlinkLeft`, `eyeBlinkRight` 등의 Morph Target이 있으면 립싱크·표정이 자동 매핑됩니다.

## 2. 포즈/모션 `.glb` 교체 규격

- **경로:** `assets/characters/{charId}/motions/{poseId}.glb`
- **지원 `poseId` 11종:**
  - `idle.glb` (대기)
  - `wave.glb` (손 흔들기)
  - `dance.glb` (댄스)
  - `sit_chair.glb` (의자 앉기)
  - `sit_floor.glb` (바닥 앉기)
  - `lie_back.glb` (천장 눕기)
  - `lie_side.glb` (옆으로 눕기)
  - `stretch.glb` (기지개)
  - `model.glb` (모델 포즈)
  - `shy.glb` (수줍음)
  - `bow.glb` (인사)
- Mixamo 등에서 내보낸 스켈레톤 애니메이션 `.glb`를 위 이름으로 넣으면 해당 포즈 선택 시 `AnimationMixer`로 자동 재생됩니다.

## 3. BGM 오디오 교체 규격 (선택)

- **경로:** `assets/audio/bgm.mp3`
- Suno 등으로 제작한 루프용 MP3를 넣으면 옵션 모달의 BGM 볼륨 슬라이더로 제어할 수 있습니다.
