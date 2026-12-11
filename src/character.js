/**
 * SEHEE-3D 캐릭터 컨트롤러
 * - sample.html의 조각형(Sculpted) 여성 3D 벡터 관절 마네킹, 풀 페이셜 리깅,
 *   5종 외형, 11종 포즈, 8종 표정, 자동 깜빡임, 미세 시선, 실시간 립싱크 100% 보존
 * - 의상 컬러 틴트 6색 팔레트 실시간 적용
 * - Raycaster 부위별 터치 판별(head / face / arm / hand / waist)
 * - 추후 assets/characters/{charId}/model.glb 및 motions/*.glb 자동 로드·교체 훅
 *   (404 미존재 시 즉시 조각형 벡터 마네킹 구동)
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { OUTFIT_LIST, OUTFIT_TINTS, VALID_POSES, VALID_EXPRS } from './config.js';

const damp = (cur, target, k) => {
  const c = Number.isFinite(cur) ? cur : 0;
  const tgt = Number.isFinite(target) ? target : c;
  return c + (tgt - c) * k;
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const easeInOutCubic = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

const VALID_OUTFIT_IDS = new Set(OUTFIT_LIST.map(o => o.id));
const LOW_POSE_SET = new Set(['sit_chair', 'sit_floor', 'lie_back', 'lie_side']);

// 60fps 렌더 루프 내 불필요한 매 프레임 객체/배열 할당 제거용 정적 테이블
const VRM_EXPR_PRESETS = {
  neutral: {},
  smile: { happy: 0.45, relaxed: 0.25 },
  happy: { happy: 0.90 },
  shy: { relaxed: 0.45, happy: 0.25 },
  surprised: { surprised: 0.90 },
  wink: { blinkLeft: 1.0, happy: 0.40 },
  angry: { angry: 0.85 },
  sleepy: { relaxed: 0.70, blink: 0.55 },
  bliss: { happy: 0.65, relaxed: 0.55 },
  flustered: { surprised: 0.35, happy: 0.25, relaxed: 0.35 },
  ticklish: { happy: 0.80, blinkRight: 0.45 },
  playful: { happy: 0.65, blinkLeft: 0.55 },
  pout: { angry: 0.52, sad: 0.22 },
  affectionate: { happy: 0.58, relaxed: 0.42 },
  teasing: { happy: 0.50, relaxed: 0.25 },
  relaxed: { relaxed: 0.75, happy: 0.20 }
};
const VRM_VOWEL_KEYS = ['aa', 'ih', 'ou', 'ee', 'oh'];
const VRM_VOWEL_SET = new Set(VRM_VOWEL_KEYS);
const VRM_BASE_EXPR_KEYS = [
  'happy', 'relaxed', 'surprised', 'angry', 'sad',
  'blink', 'blinkLeft', 'blinkRight',
  'aa', 'ih', 'ou', 'ee', 'oh'
];
const GROUND_CHECK_BONES = [
  'hips', 'spine',
  'leftUpperLeg', 'rightUpperLeg',
  'leftLowerLeg', 'rightLowerLeg',
  'leftFoot', 'rightFoot',
  'leftToes', 'rightToes'
];

function lerpArr3(a, b, alpha) {
  return [
    a[0] + (b[0] - a[0]) * alpha,
    a[1] + (b[1] - a[1]) * alpha,
    a[2] + (b[2] - a[2]) * alpha
  ];
}

function lerpRot(obj, arr, k) {
  obj.rotation.x = damp(obj.rotation.x, arr[0], k);
  obj.rotation.y = damp(obj.rotation.y, arr[1], k);
  obj.rotation.z = damp(obj.rotation.z, arr[2], k);
}

/**
 * sample.html 표정 프리셋 8종 + 확장 감정 표현 8종 (총 16종, 선형 보간 지원)
 */
export const EXPR_TABLE = {
  // 기본 8종 (sample.html 100% 보존)
  neutral:      { upL: -0.36, upR: -0.36, loL:  0.28, loR:  0.28, browY: 0.136, browZ:  0.00, mouthOpen: 0.00, smile:  0.08, width: 1.00, blush: 0.00, lookX:  0.0000, lookY:  0.0000, shine: 1.00 },
  smile:        { upL: -0.28, upR: -0.28, loL:  0.08, loR:  0.08, browY: 0.139, browZ:  0.06, mouthOpen: 0.06, smile:  0.52, width: 1.12, blush: 0.24, lookX:  0.0000, lookY:  0.0000, shine: 1.15 },
  happy:        { upL:  0.16, upR:  0.16, loL: -0.24, loR: -0.24, browY: 0.142, browZ:  0.12, mouthOpen: 0.62, smile:  0.82, width: 1.24, blush: 0.48, lookX:  0.0000, lookY:  0.0000, shine: 1.35 },
  shy:          { upL: -0.14, upR: -0.14, loL:  0.14, loR:  0.14, browY: 0.139, browZ: -0.16, mouthOpen: 0.02, smile:  0.32, width: 0.88, blush: 0.72, lookX:  0.0022, lookY: -0.0012, shine: 1.25 },
  surprised:    { upL: -0.58, upR: -0.58, loL:  0.42, loR:  0.42, browY: 0.147, browZ:  0.08, mouthOpen: 0.88, smile: -0.05, width: 0.64, blush: 0.10, lookX:  0.0000, lookY:  0.0000, shine: 1.20 },
  wink:         { upL: -0.34, upR:  0.34, loL:  0.12, loR: -0.18, browY: 0.139, browZ:  0.05, mouthOpen: 0.14, smile:  0.62, width: 1.12, blush: 0.34, lookX:  0.0000, lookY:  0.0000, shine: 1.25 },
  angry:        { upL: -0.18, upR: -0.18, loL:  0.10, loR:  0.10, browY: 0.130, browZ:  0.28, mouthOpen: 0.04, smile: -0.46, width: 0.82, blush: 0.28, lookX:  0.0000, lookY:  0.0000, shine: 0.90 },
  sleepy:       { upL:  0.14, upR:  0.14, loL:  0.16, loR:  0.16, browY: 0.133, browZ: -0.10, mouthOpen: 0.20, smile: -0.05, width: 0.84, blush: 0.15, lookX:  0.0000, lookY: -0.0018, shine: 0.92 },
  // 확장 감정 표현 (총 16종 완성)
  bliss:        { upL:  0.22, upR:  0.22, loL: -0.22, loR: -0.22, browY: 0.140, browZ: -0.08, mouthOpen: 0.08, smile:  0.74, width: 1.16, blush: 0.66, lookX:  0.0000, lookY: -0.0006, shine: 1.38 },
  flustered:    { upL: -0.42, upR: -0.42, loL:  0.26, loR:  0.26, browY: 0.143, browZ: -0.20, mouthOpen: 0.34, smile:  0.04, width: 0.78, blush: 0.88, lookX: -0.0024, lookY:  0.0008, shine: 1.32 },
  ticklish:     { upL:  0.24, upR: -0.26, loL: -0.20, loR: -0.10, browY: 0.141, browZ: -0.12, mouthOpen: 0.48, smile:  0.78, width: 1.20, blush: 0.68, lookX:  0.0014, lookY:  0.0004, shine: 1.34 },
  playful:      { upL: -0.34, upR:  0.12, loL:  0.06, loR: -0.14, browY: 0.141, browZ:  0.10, mouthOpen: 0.24, smile:  0.68, width: 1.16, blush: 0.36, lookX:  0.0012, lookY:  0.0005, shine: 1.30 },
  pout:         { upL: -0.12, upR: -0.12, loL:  0.06, loR:  0.06, browY: 0.132, browZ:  0.22, mouthOpen: 0.02, smile: -0.34, width: 0.72, blush: 0.54, lookX: -0.0018, lookY:  0.0004, shine: 1.05 },
  affectionate: { upL:  0.08, upR:  0.08, loL: -0.18, loR: -0.18, browY: 0.139, browZ: -0.06, mouthOpen: 0.06, smile:  0.64, width: 1.14, blush: 0.58, lookX:  0.0000, lookY: -0.0004, shine: 1.45 },
  teasing:      { upL: -0.36, upR:  0.06, loL:  0.08, loR: -0.12, browY: 0.142, browZ:  0.16, mouthOpen: 0.12, smile:  0.58, width: 1.18, blush: 0.32, lookX:  0.0018, lookY:  0.0002, shine: 1.28 },
  relaxed:      { upL:  0.02, upR:  0.02, loL:  0.08, loR:  0.08, browY: 0.137, browZ: -0.06, mouthOpen: 0.04, smile:  0.40, width: 1.06, blush: 0.26, lookX:  0.0000, lookY: -0.0008, shine: 1.12 }
};

export { VALID_POSES, VALID_EXPRS };

/**
 * AI 응답 텍스트·표정 키워드 기반 문맥 표현 제스처 자동 선택
 */
export function pickContextGestureFromText(text = '', expr = 'smile') {
  const t = String(text || '').trim();
  const e = String(expr || 'smile').toLowerCase();
  if (/안녕|반가|오랜만|잘\s*잤|다녀왔|어서\s*와/.test(t)) return 'greeting_wave';
  if (/응원|화이팅|파이팅|최고|잘했|멋져|대단/.test(t)) return 'thumbs_up';
  if (/축하|신나|야호|와아|기뻐|좋아!/.test(t)) return 'clap_cheer';
  if (/미안|아쉽|힘들|위로|괜찮아|걱정|토닥/.test(t)) return 'sigh_comfort';
  if (/사랑|고마워|고맙|다정|마음|따뜻|소중/.test(t)) return 'heart_chest';
  if (/깜짝|놀랐|정말\?|진짜\?|헉|어머/.test(t) || e === 'surprised') return 'surprise_lean';
  if (/삐졌|흥|치|미워|장난/.test(t) || e === 'angry' || e === 'pout') return 'pout_arms';
  if (/부끄|수줍|히히|헤헤|몰라/.test(t) || e === 'shy' || e === 'flustered') return 'cover_laugh';
  if (/\?|궁금|왜|어떻게|글쎄|음\.\./.test(t)) return 'curious_tilt';
  if (/맞아|응,|그래|좋아|알겠|당연/.test(t)) return 'agree_nod';
  if (t.length >= 42) return 'emphasize_both';
  if (t.length >= 22) return 'explain_one_hand';
  if (e === 'happy' || e === 'bliss') return 'welcome_hands';
  return 'explain_one_hand';
}

const DEFAULT_OUTFIT_COLORS = {
  casualTop: 0xefefef,
  casualBottom: 0x456b96,
  dress: 0x191a20,
  sport: 0x2f3b4c,
  bikini: 0xd93855
};

function tagPart(obj, part) {
  obj.traverse(child => {
    if (child.isMesh) {
      child.userData.hitPart = part;
      child.userData.part = part;
    }
  });
  return obj;
}

export class CharacterController {
  constructor(scene3d) {
    this.scene3d = scene3d;
    this.scene = scene3d.scene;

    this.currentPose = 'idle';
    this.currentExpr = 'neutral';
    this.currentOutfit = 'mannequin';
    this.currentTint = 'default';
    this.isTalking = false;

    // 눈 깜빡임 · 입 보간 상태
    this.nextBlink = 2.8;
    this.blinkClock = 0;
    this.curOpen = 0;
    this.curSmile = 0;
    this.curWidth = 1;

    // 머리 쓰다듬기 고개 끄덕임 타이머
    this.headNodTimer = 0;

    // 1) 대기(idle) 자율 생동감 행동 스케줄러 (12종 자연 모션)
    this.idleAction = null;         // 현재 재생 중인 자율 행동 ID
    this.idleActionElapsed = 0;     // 경과 시간
    this.idleActionDuration = 0;    // 지속 시간
    this.idleNextCooldown = 1.4;    // 첫 접속 후 1.4초 만에 바로 자연스럽게 움직여 실행 중임을 체감
    this.lastIdleAction = null;     // 직전 행동 중복 방지
    this.idleExprOverride = null;   // 대기 행동 중 자연 미세 표정(미소/윙크/졸림 등)

    // 2) 부위별 터치 즉각 움찔(Flinch) 물리 반사 상태
    this.flinchType = null;         // 'head' | 'face' | 'arm' | 'hand' | 'waist' | 'legs'
    this.flinchTimer = 0;
    this.flinchDuration = 0.55;
    this.flinchSide = 1;            // 좌/우 랜덤 방향성

    // 2-1) 실시간 쓰담쓰담(Petting) 진행 상태 & 감정 연동 마이크로 모션 상태
    this.petState = null;           // { part, dx, dy, intensity }
    this.petSmoothDx = 0;
    this.petSmoothDy = 0;
    this.microMotionType = null;    // 'head_tilt' | 'nuzzle' | 'shy_avert' | 'tickle_squirm' | 'happy_nod' | 'playful_sway' | 'leg_kick_soft'
    this.microMotionTimer = 0;
    this.microMotionDuration = 1.0;
    this.microMotionSide = 1;

    // 2-2) 문맥 표현 제스처(16종) & 미세 생명감(시선 사카드·더블 깜빡임) 상태
    this.activeGesture = null;
    this.gestureElapsed = 0;
    this.gestureDuration = 3.2;
    this.gestureLoop = false;
    this._saccadeX = 0;
    this._saccadeY = 0;
    this._nextSaccade = 1.8;
    this._doubleBlinkPending = false;

    // 3) 자유 행동 프로시저럴 모션 상태 (내장 16종 + AI 실시간 관절 JSON)
    this.activeMotion = null;
    this.motionElapsed = 0;

    // Raycaster 및 히트 대상
    this.raycaster = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();

    // VRM 0.x / 1.0 표준 아바타 + 추후 .glb 외부 모델 교체 슬롯 상태
    this.gltfLoader = new GLTFLoader();
    this.gltfLoader.register(parser => new VRMLoaderPlugin(parser));

    this.isVrmActive = false;
    this.vrm = null;
    this.vrmRoot = null;
    this.vrmBones = {};
    this.vrmRestHipsPos = new THREE.Vector3(0, 0.945, 0);
    this.vrmBaseGroundY = 0;
    this.vrmGroundLiftY = 0;
    this.vrmScale = 1.0;
    this.vrmIsVrm0 = false;
    this.vrmAxisSign = 1;
    this.vrmExprWeights = {};
    this.vrmBlushExprNames = [];
    this.vrmBlushMorphs = [];
    this.vrmLookTarget = new THREE.Object3D();
    this.vrmRestFootWorldL = new THREE.Vector3(-0.088, 0.06, 0);
    this.vrmRestFootWorldR = new THREE.Vector3(0.088, 0.06, 0);
    this.vrmLegLenL = { thigh: 0.40, shin: 0.39 };
    this.vrmLegLenR = { thigh: 0.40, shin: 0.39 };
    this.footLockWeight = 0;
    this.missingVrmUrls = new Set();
    this.currentVrmUrl = '';
    this.pendingVrmUrl = '';
    this._lastTime = 0;
    this.vrmBufferCache = new Map();
    this.vrmBufferInFlight = new Map();
    this.vrmEntryCache = new Map();
    this.vrmEntryInFlight = new Map();
    const isTouchDevice = typeof window !== 'undefined' && (('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0);
    this.maxCachedVrmEntries = isTouchDevice ? 3 : 5;
    this._cachedCharId = null;
    this._preloadToken = 0;

    // 쓰담쓰담(Petting) 지속 · 점진적 홍조 · 탄성 반동 · 포즈 전환 타이머
    this.petDuration = 0;
    this.petBlushLevel = 0;
    this.petSpringVelX = 0;
    this.petSpringVelY = 0;
    this.poseTransitionActive = false;
    this.poseTransitionElapsed = 0;
    this.poseTransitionDuration = 1.35;
    this.poseTransitionDirection = 'none';
    this.poseSnapStart = null;

    this._qDriver = new THREE.Quaternion();
    this._qArmDownLeft = new THREE.Quaternion();
    this._qArmDownRight = new THREE.Quaternion();
    this._qTmp1 = new THREE.Quaternion();
    this._qTmp2 = new THREE.Quaternion();
    this._qTmp3 = new THREE.Quaternion();
    this._qTmp4 = new THREE.Quaternion();
    this._mTmp1 = new THREE.Matrix4();
    this._eTmp = new THREE.Euler(0, 0, 0, 'XYZ');
    this._vTmp1 = new THREE.Vector3();
    this._vTmp2 = new THREE.Vector3();
    this._vTmp3 = new THREE.Vector3();
    this._vTmp4 = new THREE.Vector3();
    this._vTmp5 = new THREE.Vector3();
    this._vTmp6 = new THREE.Vector3();
    this._vTmp7 = new THREE.Vector3();
    // Foot Lock 2-Bone IK 전용 재사용 스크래치 객체 (60fps 힙 할당 0건)
    this._vIkFootClamped = new THREE.Vector3();
    this._vIkShinDir = new THREE.Vector3();
    this._vIkUp = new THREE.Vector3();
    this._vIkRight = new THREE.Vector3();
    this._vIkFwd = new THREE.Vector3();
    this._vIkDown = new THREE.Vector3(0, -1, 0);
    this._qIkUpperW = new THREE.Quaternion();
    this._qIkLowerW = new THREE.Quaternion();
    this._qIkFootW = new THREE.Quaternion();
    this._qIkUpper = new THREE.Quaternion();
    this._qIkLower = new THREE.Quaternion();
    this._qIkFoot = new THREE.Quaternion();
    this._qFkFoot = new THREE.Quaternion();
    this._qInvTmp = new THREE.Quaternion();

    this.isGlbActive = false;
    this.glbRoot = null;
    this.glbMixer = null;
    this.glbActions = {};
    this.glbMorphMeshes = [];
    this.activeCharSpec = null;
    this._loadToken = 0;

    // 컨테이너 루트
    this.containerRoot = new THREE.Group();
    this.scene.add(this.containerRoot);

    this._initMaterials();
    this._buildVectorRig();
    this._buildOutfits();
    this.setOutfit('mannequin');
    // 초기 VRM/GLB 비동기 로딩 완료 전까지 기존 벡터 마네킹이 화면에 노출되지 않도록 숨김
    this.vectorRoot.visible = false;
  }

  _initMaterials() {
    // 4. 재질 정의 (sample.html 원본 100% 보존)
    this.bodyMat = new THREE.MeshStandardMaterial({ color: 0xd9c2ad, roughness: 0.52, metalness: 0.04 });
    this.jointMat = new THREE.MeshStandardMaterial({ color: 0xc9581b, roughness: 0.30, metalness: 0.22 });
    this.hairMat = new THREE.MeshStandardMaterial({ color: 0xe6be57, roughness: 0.44, metalness: 0.06, flatShading: true });
    this.hairDarkMat = new THREE.MeshStandardMaterial({ color: 0xcda13f, roughness: 0.50, metalness: 0.05, flatShading: true });
    this.browMat = new THREE.MeshStandardMaterial({ color: 0xb88c38, roughness: 0.55 });
    this.scleraMat = new THREE.MeshStandardMaterial({ color: 0xfafafa, roughness: 0.18 });
    this.irisMat = new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.14, metalness: 0.1 });
    this.pupilMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.1 });
    this.lashMat = new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.6 });
    this.lipMat = new THREE.MeshStandardMaterial({ color: 0xc97872, roughness: 0.36 });
    this.mouthInMat = new THREE.MeshStandardMaterial({ color: 0x4a1920, roughness: 0.85 });
    this.teethMat = new THREE.MeshStandardMaterial({ color: 0xfdfdfd, roughness: 0.25 });

    this.blushMat = new THREE.MeshBasicMaterial({
      map: this._createBlushTexture(),
      transparent: true,
      opacity: 0.0,
      depthWrite: false
    });

    this.outfitMats = {
      casualTop: new THREE.MeshStandardMaterial({ color: DEFAULT_OUTFIT_COLORS.casualTop, roughness: 0.78 }),
      casualBottom: new THREE.MeshStandardMaterial({ color: DEFAULT_OUTFIT_COLORS.casualBottom, roughness: 0.82 }),
      dress: new THREE.MeshStandardMaterial({ color: DEFAULT_OUTFIT_COLORS.dress, roughness: 0.46, metalness: 0.08 }),
      sport: new THREE.MeshStandardMaterial({ color: DEFAULT_OUTFIT_COLORS.sport, roughness: 0.55 }),
      bikini: new THREE.MeshStandardMaterial({ color: DEFAULT_OUTFIT_COLORS.bikini, roughness: 0.38 })
    };
  }

  _createBlushTexture() {
    const s = 128;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
    g.addColorStop(0, 'rgba(244, 114, 130, 0.85)');
    g.addColorStop(0.55, 'rgba(244, 114, 130, 0.32)');
    g.addColorStop(1, 'rgba(244, 114, 130, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
    return new THREE.CanvasTexture(c);
  }

  _enableShadow(m) {
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  _createLatheLimb(profile, len, mat, sx = 1, sz = 1, segs = 22) {
    const pts = [new THREE.Vector2(0.0001, 0)];
    for (const [t, r] of profile) pts.push(new THREE.Vector2(r, -t * len));
    pts.push(new THREE.Vector2(0.0001, -len));
    const geo = new THREE.LatheGeometry(pts, segs);
    geo.scale(sx, 1, sz);
    geo.computeVertexNormals();
    return this._enableShadow(new THREE.Mesh(geo, mat));
  }

  _createSculptedTorso(height, inflate = 0, mat = this.bodyMat, bustBoost = 1.0) {
    const geo = new THREE.CylinderGeometry(1, 1, height, 36, 20, false);
    geo.translate(0, height / 2, 0);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const t = THREE.MathUtils.clamp(y / height, 0, 1);
      const ang = Math.atan2(x, z);
      const rLen = Math.hypot(x, z);
      if (rLen < 0.0001) continue;
      const nx = x / rLen, nz = z / rLen;

      let rx = 0.095 + Math.sin(t * Math.PI * 0.78) * 0.046 + (t > 0.72 ? (t - 0.72) * 0.04 : 0);
      if (t > 0.90) rx *= THREE.MathUtils.lerp(1.0, 0.76, (t - 0.90) / 0.10);
      if (t < 0.08) rx *= THREE.MathUtils.lerp(0.86, 1.0, t / 0.08);
      let rz = 0.068 + Math.sin(t * Math.PI * 0.85) * 0.024;
      if (t > 0.90) rz *= THREE.MathUtils.lerp(1.0, 0.74, (t - 0.90) / 0.10);

      let bustZ = 0;
      if (nz > 0.05 && t > 0.20 && t < 0.82) {
        const vt = Math.sin(((t - 0.20) / 0.62) * Math.PI);
        const sideLobe = Math.exp(-Math.pow((Math.abs(ang) - 0.44) / 0.44, 2));
        bustZ = Math.pow(vt, 1.25) * sideLobe * 0.044 * bustBoost;
      }
      const backOffset = (nz < -0.2) ? Math.sin(t * Math.PI) * 0.008 * Math.abs(nz) : 0;
      pos.setXYZ(i, nx * (rx + inflate) * rLen, y, (nz * (rz + inflate) + (bustZ + backOffset) * Math.sign(nz || 1)) * rLen);
    }
    geo.computeVertexNormals();
    return this._enableShadow(new THREE.Mesh(geo, mat));
  }

  _createSculptedPelvis(height, inflate = 0, mat = this.bodyMat) {
    const geo = new THREE.CylinderGeometry(1, 1, height, 34, 16, false);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const t = THREE.MathUtils.clamp((y + height / 2) / height, 0, 1);
      const rLen = Math.hypot(x, z);
      if (rLen < 0.0001) continue;
      const nx = x / rLen, nz = z / rLen;

      let rx = 0.098 + Math.sin(t * Math.PI) * 0.042;
      if (t < 0.35) rx = THREE.MathUtils.lerp(0.048, 0.138, Math.pow(t / 0.35, 0.65));
      let rz = 0.072 + Math.sin(t * Math.PI) * 0.026;
      if (t < 0.30) rz = THREE.MathUtils.lerp(0.046, 0.092, t / 0.30);
      const glute = (nz < 0 && t > 0.15 && t < 0.85)
        ? Math.sin(((t - 0.15) / 0.70) * Math.PI) * Math.abs(nz) * 0.022
        : 0;
      pos.setXYZ(i, nx * (rx + inflate) * rLen, y, (nz * (rz + inflate) - glute) * rLen);
    }
    geo.computeVertexNormals();
    return this._enableShadow(new THREE.Mesh(geo, mat));
  }

  _createSculptedHead() {
    const g = new THREE.Group();
    const faceRig = { eyes: [], upperLids: [], lowerLids: [], brows: [], irisGroups: [] };

    // 두상 메쉬
    const geo = new THREE.SphereGeometry(0.10, 30, 24);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      x *= 0.84;
      y *= 1.12;
      z *= 0.94;
      if (y < 0) {
        const chinT = THREE.MathUtils.clamp(-y / 0.112, 0, 1);
        x *= 1 - chinT * 0.44;
        if (z > 0) z *= 1 - chinT * 0.14;
      }
      // 눈가 살짝 오목하게 패임
      if (z > 0.045) {
        const eyeSocket =
          Math.exp(-Math.pow((Math.abs(x) - 0.030) / 0.018, 2)) *
          Math.exp(-Math.pow((y - 0.008) / 0.015, 2));
        z -= eyeSocket * 0.008;
      }
      pos.setXYZ(i, x, y, z);
    }
    geo.computeVertexNormals();
    const skull = this._enableShadow(new THREE.Mesh(geo, this.bodyMat));
    skull.position.y = 0.105;
    skull.userData.hitPart = 'face';
    skull.userData.isSkull = true;
    g.add(skull);

    // 1) 좌·우 귀 (외이각 + 귓볼 입체 조형)
    [-1, 1].forEach(dir => {
      const ear = new THREE.Group();
      ear.position.set(dir * 0.082, 0.102, -0.006);
      ear.rotation.set(0.05, dir * 0.42, dir * -0.14);

      const outerEar = this._enableShadow(new THREE.Mesh(
        new THREE.TorusGeometry(0.014, 0.0045, 8, 16, Math.PI * 1.45),
        this.bodyMat
      ));
      outerEar.scale.set(0.75, 1.35, 0.7);
      outerEar.rotation.z = dir === -1 ? 0.55 : -2.1;
      ear.add(outerEar);

      const earBase = this._enableShadow(new THREE.Mesh(new THREE.SphereGeometry(0.013, 12, 12), this.bodyMat));
      earBase.scale.set(0.45, 1.32, 0.82);
      earBase.position.set(-dir * 0.003, -0.002, -0.002);
      ear.add(earBase);

      const lobe = this._enableShadow(new THREE.Mesh(new THREE.SphereGeometry(0.0065, 10, 10), this.bodyMat));
      lobe.position.set(dir * 0.001, -0.018, 0.001);
      ear.add(lobe);
      tagPart(ear, 'head');
      g.add(ear);
    });

    // 2) 코 (콧대 + 코끝 + 좌우 콧볼)
    const nose = new THREE.Group();
    nose.position.set(0, 0.095, 0.088);
    const bridge = this._enableShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0068, 0.028, 10), this.bodyMat));
    bridge.position.set(0, 0.008, 0.002);
    bridge.rotation.x = -0.22;
    nose.add(bridge);

    const tip = this._enableShadow(new THREE.Mesh(new THREE.SphereGeometry(0.0072, 12, 12), this.bodyMat));
    tip.scale.set(1.05, 0.82, 1.15);
    tip.position.set(0, -0.006, 0.008);
    nose.add(tip);

    [-1, 1].forEach(dir => {
      const wing = this._enableShadow(new THREE.Mesh(new THREE.SphereGeometry(0.0048, 10, 10), this.bodyMat));
      wing.scale.set(1.0, 0.72, 0.85);
      wing.position.set(dir * 0.0065, -0.0085, 0.003);
      nose.add(wing);
    });
    tagPart(nose, 'face');
    g.add(nose);

    // 눈 · 홍채 · 하이라이트 · 상/하 눈꺼풀 · 속눈썹 · 눈썹 · 볼터치
    faceRig.shines = [];
    [-1, 1].forEach(dir => {
      const eyePivot = new THREE.Group();
      eyePivot.position.set(dir * 0.030, 0.114, 0.074);
      eyePivot.rotation.y = dir * 0.16;

      const eyeball = new THREE.Mesh(new THREE.SphereGeometry(0.0135, 16, 14), this.scleraMat);
      eyePivot.add(eyeball);

      const irisG = new THREE.Group();
      const iris = new THREE.Mesh(new THREE.CircleGeometry(0.0068, 16), this.irisMat);
      iris.position.z = 0.0136;
      const pupil = new THREE.Mesh(new THREE.CircleGeometry(0.0034, 12), this.pupilMat);
      pupil.position.z = 0.0139;
      const shine = new THREE.Mesh(new THREE.CircleGeometry(0.0017, 8), this.scleraMat);
      shine.position.set(0.0022, 0.0024, 0.0141);
      irisG.add(iris, pupil, shine);
      eyePivot.add(irisG);
      faceRig.irisGroups.push(irisG);
      faceRig.shines.push(shine);

      const upLidPivot = new THREE.Group();
      const upLid = new THREE.Mesh(
        new THREE.SphereGeometry(0.0148, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
        this.bodyMat
      );
      const lash = new THREE.Mesh(
        new THREE.TorusGeometry(0.0146, 0.0014, 6, 16, Math.PI * 0.75),
        this.lashMat
      );
      lash.rotation.set(Math.PI / 2, 0, Math.PI * 0.125);
      upLidPivot.add(upLid, lash);
      upLidPivot.rotation.x = -0.35;
      eyePivot.add(upLidPivot);
      faceRig.upperLids.push(upLidPivot);

      const loLidPivot = new THREE.Group();
      const loLid = new THREE.Mesh(
        new THREE.SphereGeometry(0.0146, 14, 8, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.48),
        this.bodyMat
      );
      loLidPivot.add(loLid);
      loLidPivot.rotation.x = 0.28;
      eyePivot.add(loLidPivot);
      faceRig.lowerLids.push(loLidPivot);

      tagPart(eyePivot, 'face');
      g.add(eyePivot);
      faceRig.eyes.push(eyePivot);

      const browPivot = new THREE.Group();
      browPivot.position.set(dir * 0.031, 0.136, 0.081);
      browPivot.rotation.y = dir * 0.22;
      const browMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.0022, 0.022, 6, 10), this.browMat);
      browMesh.rotation.z = Math.PI / 2 - dir * 0.08;
      browMesh.scale.set(1, 1, 0.65);
      browPivot.add(browMesh);
      tagPart(browPivot, 'face');
      g.add(browPivot);
      faceRig.brows.push(browPivot);

      const blush = new THREE.Mesh(new THREE.PlaneGeometry(0.032, 0.022), this.blushMat);
      blush.position.set(dir * 0.044, 0.088, 0.074);
      blush.rotation.y = dir * 0.45;
      blush.userData.hitPart = 'face';
      g.add(blush);
    });

    // 4) 입 · 상/하 입술 · 좌/우 입꼬리 · 치아 · 입안 (표정 + 립싱크용)
    const mouthG = new THREE.Group();
    mouthG.position.set(0, 0.056, 0.081);

    const mouthInterior = new THREE.Mesh(new THREE.SphereGeometry(0.013, 14, 12), this.mouthInMat);
    mouthInterior.scale.set(1.25, 0.2, 0.6);
    mouthInterior.position.set(0, 0, -0.002);
    mouthG.add(mouthInterior);

    const teeth = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.0045, 0.005), this.teethMat);
    teeth.position.set(0, 0.0025, 0.002);
    teeth.visible = false;
    mouthG.add(teeth);

    const upperLip = new THREE.Group();
    const upCenter = new THREE.Mesh(new THREE.CapsuleGeometry(0.0034, 0.014, 6, 10), this.lipMat);
    upCenter.rotation.z = Math.PI / 2;
    upCenter.scale.set(1, 1, 0.8);
    upperLip.add(upCenter);
    upperLip.position.set(0, 0.0032, 0.0045);
    mouthG.add(upperLip);

    const lowerLip = new THREE.Group();
    const loCenter = new THREE.Mesh(new THREE.CapsuleGeometry(0.0040, 0.012, 6, 10), this.lipMat);
    loCenter.rotation.z = Math.PI / 2;
    loCenter.scale.set(1, 1, 0.85);
    lowerLip.add(loCenter);
    lowerLip.position.set(0, -0.0032, 0.0040);
    mouthG.add(lowerLip);

    const cornerL = new THREE.Mesh(new THREE.SphereGeometry(0.0028, 8, 8), this.lipMat);
    const cornerR = new THREE.Mesh(new THREE.SphereGeometry(0.0028, 8, 8), this.lipMat);
    cornerL.position.set(-0.0135, 0, 0.0018);
    cornerR.position.set( 0.0135, 0, 0.0018);
    mouthG.add(cornerL, cornerR);

    tagPart(mouthG, 'face');
    g.add(mouthG);
    faceRig.mouth = { group: mouthG, upperLip, lowerLip, cornerL, cornerR, interior: mouthInterior, teeth };

    // 5) 다면체 금발 보브 헤어
    const hairGroup = new THREE.Group();
    const capGeo = new THREE.IcosahedronGeometry(0.106, 2);
    const cp = capGeo.attributes.position;
    for (let i = 0; i < cp.count; i++) {
      let x = cp.getX(i), y = cp.getY(i), z = cp.getZ(i);
      x *= 0.96;
      y *= 1.05;
      z *= 1.02;
      if (z > 0.032 && y < 0.055) {
        z -= 0.036 * Math.max(0, 1 - Math.abs(x) / 0.078);
      }
      if (y < -0.02) y = -0.02 + (y + 0.02) * 0.4;
      cp.setXYZ(i, x, y, z);
    }
    capGeo.computeVertexNormals();
    const cap = this._enableShadow(new THREE.Mesh(capGeo, this.hairMat));
    cap.position.set(0, 0.126, -0.008);
    hairGroup.add(cap);

    [-1, 1].forEach(dir => {
      const bang = this._enableShadow(new THREE.Mesh(new THREE.ConeGeometry(0.040, 0.105, 5), this.hairMat));
      bang.position.set(dir * 0.050, 0.170, 0.064);
      bang.rotation.set(0.30, dir * 0.25, dir * 0.62);
      hairGroup.add(bang);

      const sideUpper = this._enableShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.032, 0.155, 6), this.hairMat));
      sideUpper.position.set(dir * 0.090, 0.094, -0.022);
      sideUpper.rotation.set(0.08, 0, dir * -0.10);
      sideUpper.scale.set(0.62, 1, 1.02);
      hairGroup.add(sideUpper);

      const sideTip = this._enableShadow(new THREE.Mesh(new THREE.ConeGeometry(0.031, 0.085, 6), this.hairDarkMat));
      sideTip.position.set(dir * 0.082, 0.002, -0.010);
      sideTip.rotation.set(Math.PI + 0.12, 0, dir * -0.22);
      sideTip.scale.set(0.65, 1, 0.98);
      hairGroup.add(sideTip);
    });

    const backBob = this._enableShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.082, 0.17, 7), this.hairDarkMat));
    backBob.position.set(0, 0.068, -0.044);
    backBob.rotation.x = 0.12;
    backBob.scale.set(1.02, 1, 0.72);
    hairGroup.add(backBob);

    tagPart(hairGroup, 'head');
    g.add(hairGroup);
    return { headGroup: g, faceRig };
  }

  _createArticulatedHand(dir) {
    const hand = new THREE.Group();
    const palm = this._enableShadow(new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.062, 0.018), this.bodyMat));
    palm.position.y = -0.035;
    hand.add(palm);

    const specs = [
      { x: -0.012, len: 0.050, rotZ: 0.04 },
      { x: -0.004, len: 0.056, rotZ: 0.01 },
      { x:  0.004, len: 0.052, rotZ: -0.02 },
      { x:  0.012, len: 0.042, rotZ: -0.05 }
    ];
    specs.forEach(f => {
      const fg = new THREE.Group();
      fg.position.set(f.x * dir, -0.064, 0.002);
      const s1 = this._enableShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0036, f.len * 0.55, 6), this.bodyMat));
      s1.position.y = -f.len * 0.275;
      const s2 = this._enableShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.0036, 0.0026, f.len * 0.45, 6), this.bodyMat));
      s2.position.set(-dir * 0.004, -f.len * 0.75, 0);
      s2.rotation.z = -dir * 0.28;
      fg.add(s1, s2);
      fg.rotation.z = f.rotZ * dir;
      hand.add(fg);
    });

    const thumb = this._enableShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.0052, 0.0038, 0.044, 6), this.bodyMat));
    thumb.position.set(-dir * 0.022, -0.044, 0.010);
    thumb.rotation.set(0.25, 0, -dir * 0.52);
    hand.add(thumb);
    tagPart(hand, 'hand');
    return hand;
  }

  _createSculptedFoot() {
    const f = new THREE.Group();
    const heel = this._enableShadow(new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.044, 0.075), this.bodyMat));
    heel.position.set(0, -0.036, -0.008);
    const vamp = this._enableShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.031, 0.115, 8), this.bodyMat));
    vamp.rotation.x = Math.PI / 2;
    vamp.scale.set(1.0, 1.0, 0.62);
    vamp.position.set(0, -0.040, 0.068);
    const sole = this._enableShadow(new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.012, 0.165), this.bodyMat));
    sole.position.set(0, -0.056, 0.036);
    f.add(heel, vamp, sole);
    return f;
  }

  _makeJoint(r, sx = 1, sy = 1, sz = 1) {
    const m = this._enableShadow(new THREE.Mesh(new THREE.SphereGeometry(r, 18, 16), this.jointMat));
    m.scale.set(sx, sy, sz);
    return m;
  }

  _buildVectorRig() {
    // 7. 계층형 전신 관절 리깅 조립 (sample.html 원본 100% 보존 + hitPart 태깅)
    const rig = {};
    this.rig = rig;

    rig.root = new THREE.Group();
    this.vectorRoot = rig.root;
    this.containerRoot.add(rig.root);

    rig.hips = new THREE.Group();
    rig.hips.position.set(0, 0.945, 0);
    rig.root.add(rig.hips);

    const pelvisMesh = this._createSculptedPelvis(0.155, 0, this.bodyMat);
    pelvisMesh.position.y = 0.005;
    pelvisMesh.userData.hitPart = 'waist';
    rig.hips.add(pelvisMesh);

    const lowerWaistJoint = this._makeJoint(0.056, 1.25, 0.62, 0.92);
    lowerWaistJoint.position.y = 0.095;
    lowerWaistJoint.userData.hitPart = 'waist';
    rig.hips.add(lowerWaistJoint);

    rig.abdomen = new THREE.Group();
    rig.abdomen.position.set(0, 0.115, 0);
    rig.hips.add(rig.abdomen);

    const abdomenMesh = this._enableShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.094, 0.092, 0.088, 28), this.bodyMat));
    abdomenMesh.position.y = 0.044;
    abdomenMesh.scale.set(1.06, 1, 0.78);
    abdomenMesh.userData.hitPart = 'waist';
    rig.abdomen.add(abdomenMesh);

    const upperWaistJoint = this._makeJoint(0.060, 1.24, 0.62, 0.92);
    upperWaistJoint.position.y = 0.104;
    upperWaistJoint.userData.hitPart = 'waist';
    rig.abdomen.add(upperWaistJoint);

    rig.chest = new THREE.Group();
    rig.chest.position.set(0, 0.122, 0);
    rig.abdomen.add(rig.chest);

    const torsoMesh = this._createSculptedTorso(0.258, 0, this.bodyMat, 1.0);
    torsoMesh.userData.hitPart = 'waist';
    rig.chest.add(torsoMesh);

    const neckJoint = this._makeJoint(0.036, 1.15, 0.72, 1.05);
    neckJoint.position.y = 0.262;
    neckJoint.userData.hitPart = 'face';
    rig.chest.add(neckJoint);

    rig.neck = new THREE.Group();
    rig.neck.position.set(0, 0.268, 0);
    rig.chest.add(rig.neck);

    const neckMesh = this._enableShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.076, 20), this.bodyMat));
    neckMesh.position.y = 0.038;
    neckMesh.userData.hitPart = 'face';
    rig.neck.add(neckMesh);

    const { headGroup, faceRig } = this._createSculptedHead();
    rig.head = headGroup;
    rig.head.position.set(0, 0.076, 0.004);
    rig.neck.add(rig.head);
    rig.face = faceRig;

    // 양팔
    [-1, 1].forEach(dir => {
      const side = dir === -1 ? 'L' : 'R';
      const shoulder = new THREE.Group();
      shoulder.position.set(dir * 0.156, 0.215, -0.004);
      const shJoint = this._makeJoint(0.036);
      shJoint.userData.hitPart = 'arm';
      shoulder.add(shJoint);
      rig.chest.add(shoulder);

      const upperArm = this._createLatheLimb(
        [[0, 0.031], [0.18, 0.037], [0.55, 0.032], [1, 0.025]],
        0.242, this.bodyMat, 1, 1.04
      );
      upperArm.position.y = -0.028;
      upperArm.userData.hitPart = 'arm';
      shoulder.add(upperArm);

      const elbow = new THREE.Group();
      elbow.position.set(0, -0.288, 0);
      const elJoint = this._makeJoint(0.027);
      elJoint.userData.hitPart = 'arm';
      elbow.add(elJoint);
      shoulder.add(elbow);

      const foreArm = this._createLatheLimb(
        [[0, 0.025], [0.22, 0.029], [0.68, 0.022], [1, 0.017]],
        0.220, this.bodyMat, 0.96, 1.04
      );
      foreArm.position.y = -0.021;
      foreArm.userData.hitPart = 'arm';
      elbow.add(foreArm);

      const wrist = new THREE.Group();
      wrist.position.set(0, -0.256, 0);
      const wrJoint = this._makeJoint(0.019);
      wrJoint.userData.hitPart = 'hand';
      wrist.add(wrJoint);
      elbow.add(wrist);

      const hand = this._createArticulatedHand(dir);
      hand.position.y = -0.012;
      wrist.add(hand);

      rig['shoulder' + side] = shoulder;
      rig['elbow' + side] = elbow;
      rig['wrist' + side] = wrist;
    });

    // 양다리 (전 파츠 'legs' 히트박스 매핑)
    [-1, 1].forEach(dir => {
      const side = dir === -1 ? 'L' : 'R';
      const hipJ = new THREE.Group();
      hipJ.position.set(dir * 0.088, -0.055, 0);
      const hipBall = this._makeJoint(0.044);
      hipBall.userData.hitPart = 'legs';
      hipBall.userData.part = 'legs';
      hipJ.add(hipBall);
      rig.hips.add(hipJ);

      const thigh = this._createLatheLimb(
        [[0, 0.058], [0.16, 0.068], [0.50, 0.059], [0.85, 0.046], [1, 0.040]],
        0.372, this.bodyMat, 0.96, 1.04
      );
      thigh.position.y = -0.030;
      tagPart(thigh, 'legs');
      hipJ.add(thigh);

      const knee = new THREE.Group();
      knee.position.set(0, -0.422, 0);
      const kneeBall = this._makeJoint(0.034);
      kneeBall.userData.hitPart = 'legs';
      kneeBall.userData.part = 'legs';
      knee.add(kneeBall);
      hipJ.add(knee);

      const shin = this._createLatheLimb(
        [[0, 0.037], [0.24, 0.046], [0.46, 0.042], [0.82, 0.028], [1, 0.024]],
        0.366, this.bodyMat, 0.95, 1.05
      );
      shin.position.y = -0.024;
      tagPart(shin, 'legs');
      knee.add(shin);

      const ankle = new THREE.Group();
      ankle.position.set(0, -0.406, 0);
      const ankleBall = this._makeJoint(0.024);
      ankleBall.userData.hitPart = 'legs';
      ankleBall.userData.part = 'legs';
      ankle.add(ankleBall);
      knee.add(ankle);

      const foot = this._createSculptedFoot();
      tagPart(foot, 'legs');
      ankle.add(foot);

      rig['hip' + side] = hipJ;
      rig['knee' + side] = knee;
      rig['ankle' + side] = ankle;
    });
  }

  _buildOutfits() {
    // 8. 의상 4종 오버레이 + 순수 마네킹 (sample.html 원본 100% 보존 + hitPart='waist')
    this.outfitMap = { mannequin: [], casual: [], dress: [], sport: [], bikini: [] };

    const cTop = this._createSculptedTorso(0.255, 0.006, this.outfitMats.casualTop, 1.02);
    const cBot = this._createSculptedPelvis(0.168, 0.007, this.outfitMats.casualBottom);
    cBot.position.y = 0.002;
    tagPart(cTop, 'waist');
    tagPart(cBot, 'waist');
    this.rig.chest.add(cTop);
    this.rig.hips.add(cBot);
    this.outfitMap.casual.push(cTop, cBot);

    const dTop = this._createSculptedTorso(0.256, 0.006, this.outfitMats.dress, 1.02);
    const dMid = this._enableShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.102, 0.104, 0.115, 28), this.outfitMats.dress));
    dMid.position.y = 0.044;
    dMid.scale.set(1.08, 1, 0.82);
    const dSkirt = this._createLatheLimb(
      [[0, 0.112], [0.25, 0.148], [0.65, 0.175], [1, 0.215]],
      0.36, this.outfitMats.dress, 1.06, 0.86, 30
    );
    dSkirt.position.y = 0.085;
    tagPart(dTop, 'waist');
    tagPart(dMid, 'waist');
    tagPart(dSkirt, 'waist');
    this.rig.chest.add(dTop);
    this.rig.abdomen.add(dMid);
    this.rig.hips.add(dSkirt);
    this.outfitMap.dress.push(dTop, dMid, dSkirt);

    const sTop = this._createSculptedTorso(0.20, 0.006, this.outfitMats.sport, 1.02);
    sTop.position.y = 0.055;
    const sBot = this._createSculptedPelvis(0.175, 0.006, this.outfitMats.sport);
    tagPart(sTop, 'waist');
    tagPart(sBot, 'waist');
    this.rig.chest.add(sTop);
    this.rig.hips.add(sBot);
    this.outfitMap.sport.push(sTop, sBot);

    const bTop = this._createSculptedTorso(0.115, 0.007, this.outfitMats.bikini, 1.05);
    bTop.position.y = 0.068;
    const bBot = this._createSculptedPelvis(0.125, 0.006, this.outfitMats.bikini);
    bBot.position.y = -0.015;
    tagPart(bTop, 'waist');
    tagPart(bBot, 'waist');
    this.rig.chest.add(bTop);
    this.rig.hips.add(bBot);
    this.outfitMap.bikini.push(bTop, bBot);
  }

  _getDefaultVrmCandidates(charSpec = this.activeCharSpec) {
    return [...new Set(
      [charSpec?.vrmUrl, charSpec?.assets?.vrmUrl, './assets/models/sehee.vrm', './assets/models/SEHEE.vrm'].filter(Boolean)
    )];
  }

  _getOutfitVrmCandidates(outfitId) {
    const isDefaultKey = !outfitId || outfitId === 'mannequin' || outfitId === 'default';
    if (isDefaultKey) {
      return this._getDefaultVrmCandidates(this.activeCharSpec);
    }
    const spec = OUTFIT_LIST.find(o => o.id === outfitId);
    const vrmPath = spec?.vrm || `./assets/models/sehee_${outfitId}.vrm`;
    return [vrmPath];
  }

  _disposeVrmScene(vrm) {
    if (!vrm?.scene) return;
    if (vrm.lookAt) vrm.lookAt.target = null;
    this.containerRoot.remove(vrm.scene);
    try {
      VRMUtils.deepDispose(vrm.scene);
    } catch {
      // 일부 리소스 해제 예외 무시
    }
    this.scene3d?.renderer?.renderLists?.dispose?.();
  }

  _disposeAllCachedVrms() {
    this._preloadToken++;
    for (const entry of this.vrmEntryCache.values()) {
      this._disposeVrmScene(entry?.vrm);
    }
    this.vrmEntryCache.clear();
    this.vrmBufferCache.clear();
    this.vrmBufferInFlight.clear();
    this.vrmEntryInFlight.clear();
  }

  _touchVrmEntryLru(url, entry) {
    if (this.vrmEntryCache.has(url)) {
      this.vrmEntryCache.delete(url);
    }
    this.vrmEntryCache.set(url, entry);

    while (this.vrmEntryCache.size > this.maxCachedVrmEntries) {
      let evictKey = null;
      for (const k of this.vrmEntryCache.keys()) {
        if (k !== this.currentVrmUrl && k !== this.pendingVrmUrl) {
          evictKey = k;
          break;
        }
      }
      if (!evictKey) break;
      const evicted = this.vrmEntryCache.get(evictKey);
      this.vrmEntryCache.delete(evictKey);
      this._disposeVrmScene(evicted?.vrm);
    }
  }

  _storeVrmBufferCache(url, buf) {
    if (!buf || buf.byteLength <= 0) return;
    this.vrmBufferCache.set(url, buf);
    while (this.vrmBufferCache.size > 6) {
      const firstKey = this.vrmBufferCache.keys().next().value;
      if (!firstKey || firstKey === url) break;
      this.vrmBufferCache.delete(firstKey);
    }
  }

  async _fetchVrmBuffer(url) {
    if (!url || this.missingVrmUrls.has(url)) return null;
    if (this.vrmBufferCache.has(url)) return this.vrmBufferCache.get(url);
    if (this.vrmBufferInFlight.has(url)) return this.vrmBufferInFlight.get(url);

    const p = (async () => {
      try {
        // 1) Cache API 조회 (네트워크 재다운로드 차단)
        let vrmCache = null;
        if (typeof window !== 'undefined' && 'caches' in window) {
          vrmCache = await window.caches.open('sehee-vrm-cache-v1').catch(() => null);
          if (vrmCache) {
            const cachedRes = await vrmCache.match(url).catch(() => null);
            if (cachedRes && cachedRes.ok) {
              const cachedBuf = await cachedRes.arrayBuffer().catch(() => null);
              if (cachedBuf && cachedBuf.byteLength > 0) {
                this._storeVrmBufferCache(url, cachedBuf);
                return cachedBuf;
              }
            }
          }
        }

        // 2) 캐시 미스 시 네트워크 fetch + response.clone() 비동기 저장 (QuotaExceededError 무시)
        const res = await fetch(url);
        if (!res.ok) {
          if (res.status === 404) this.missingVrmUrls.add(url);
          return null;
        }

        if (vrmCache) {
          try {
            const cloned = res.clone();
            await vrmCache.put(url, cloned).catch(() => {});
          } catch {
            // iOS 용량 부족(QuotaExceededError) 등 캐시 저장 실패 시 조용히 무시하고 메모리 로드 진행
          }
        }

        const buf = await res.arrayBuffer();
        if (buf && buf.byteLength > 0) {
          this._storeVrmBufferCache(url, buf);
          return buf;
        }
        return null;
      } catch {
        return null;
      } finally {
        this.vrmBufferInFlight.delete(url);
      }
    })();

    this.vrmBufferInFlight.set(url, p);
    return p;
  }

  async _getOrParseVrmEntry(url) {
    if (!url || this.missingVrmUrls.has(url)) return null;
    if (this.vrmEntryCache.has(url)) {
      const cached = this.vrmEntryCache.get(url);
      this._touchVrmEntryLru(url, cached);
      return cached;
    }
    if (this.vrmEntryInFlight.has(url)) {
      return this.vrmEntryInFlight.get(url);
    }

    const p = (async () => {
      try {
        let vrm = null;
        const buf = await this._fetchVrmBuffer(url);
        if (buf) {
          const slashIdx = url.lastIndexOf('/');
          const resourcePath = slashIdx >= 0 ? url.slice(0, slashIdx + 1) : './';
          const gltf = await this.gltfLoader.parseAsync(buf, resourcePath);
          vrm = gltf?.userData?.vrm || null;
        } else if (!this.missingVrmUrls.has(url) && typeof window !== 'undefined' && window.location?.protocol === 'file:') {
          // file:// 등 fetch ArrayBuffer 불가 환경 안전 폴백
          const gltf = await this.gltfLoader.loadAsync(url);
          vrm = gltf?.userData?.vrm || null;
        } else {
          return null;
        }

        if (!vrm) {
          this.missingVrmUrls.add(url);
          return null;
        }

        const entry = this._prepareVrmEntry(vrm, url);
        this._touchVrmEntryLru(url, entry);
        return entry;
      } catch {
        this.missingVrmUrls.add(url);
        return null;
      } finally {
        this.vrmEntryInFlight.delete(url);
      }
    })();

    this.vrmEntryInFlight.set(url, p);
    return p;
  }

  async _loadFirstValidVrm(candidates, token) {
    for (const url of candidates) {
      if (!url || this.missingVrmUrls.has(url)) continue;
      const entry = await this._getOrParseVrmEntry(url);
      if (token !== this._loadToken) return { aborted: true };
      if (entry?.vrm) {
        return { entry, vrm: entry.vrm, url };
      }
    }
    return { entry: null, vrm: null, url: '' };
  }

  async _preloadOutfitVrmsInBackground(charSpec, preloadToken) {
    const waitMs = ms => new Promise(r => setTimeout(r, ms));
    await waitMs(550);
    if (preloadToken !== this._preloadToken) return;

    const allCandidates = [];
    for (const outfit of OUTFIT_LIST) {
      for (const u of this._getOutfitVrmCandidates(outfit.id)) {
        if (u && !allCandidates.includes(u)) allCandidates.push(u);
      }
    }
    // 기본 폴백 URL도 마지막에 포함
    for (const u of this._getDefaultVrmCandidates(charSpec)) {
      if (u && !allCandidates.includes(u)) allCandidates.push(u);
    }

    // 1단계: 네트워크 대기 0ms를 위해 모든 의상 VRM 바이너리 순차 프리페치
    for (const url of allCandidates) {
      if (preloadToken !== this._preloadToken) return;
      if (url === this.currentVrmUrl || this.missingVrmUrls.has(url) || this.vrmBufferCache.has(url)) continue;
      while (this.pendingVrmUrl && preloadToken === this._preloadToken) {
        await waitMs(120);
      }
      if (preloadToken !== this._preloadToken) return;
      await this._fetchVrmBuffer(url);
      await waitMs(90);
    }

    // 2단계: 여유 메모리 디바이스(데스크톱 등)에서는 파싱·텍스처 디코딩까지 백그라운드 선처리
    const canPreParse = this.maxCachedVrmEntries >= 5 && ((navigator?.deviceMemory || 8) >= 4);
    if (!canPreParse) return;

    for (const url of allCandidates) {
      if (preloadToken !== this._preloadToken) return;
      if (url === this.currentVrmUrl || this.missingVrmUrls.has(url) || this.vrmEntryCache.has(url)) continue;
      if (this.vrmEntryCache.size >= this.maxCachedVrmEntries) break;
      while (this.pendingVrmUrl && preloadToken === this._preloadToken) {
        await waitMs(160);
      }
      if (preloadToken !== this._preloadToken) return;
      await this._getOrParseVrmEntry(url);
      await waitMs(280);
    }
  }

  /**
   * 캐릭터 외형 컬러 + 표준 .vrm 아바타 우선 로드 (의상별 VRM 포함, 실패 시 .glb -> 벡터 마네킹 폴백)
   */
  async applyCharacterSpec(charSpec) {
    const token = ++this._loadToken;
    const nextCharId = charSpec?.id || 'default';
    if (this._cachedCharId && this._cachedCharId !== nextCharId) {
      this._disposeAllCachedVrms();
    }
    this._cachedCharId = nextCharId;
    this.activeCharSpec = charSpec;

    // 벡터 마네킹(드라이버 겸 폴백)의 캐릭터별 외형 톤 반영
    if (charSpec?.appearance) {
      if (charSpec.appearance.hairColor != null) this.hairMat.color.setHex(charSpec.appearance.hairColor);
      if (charSpec.appearance.hairDarkColor != null) this.hairDarkMat.color.setHex(charSpec.appearance.hairDarkColor);
      if (charSpec.appearance.irisColor != null) this.irisMat.color.setHex(charSpec.appearance.irisColor);
    }

    // 기존 VRM / GLB 리소스 정리 (로딩 중에는 vectorRoot 숨김 유지)
    this._clearVrmModel(false);
    this._clearGlbModel(false);
    this.vectorRoot.visible = false;

    // 1순위: 현재 선택 의상 VRM -> 기본 VRM 순으로 로드 시도
    const outfitKey = this.currentOutfit;
    const outfitCandidates = (outfitKey && outfitKey !== 'mannequin' && outfitKey !== 'default')
      ? this._getOutfitVrmCandidates(outfitKey)
      : [];
    const vrmCandidates = [...new Set([...outfitCandidates, ...this._getDefaultVrmCandidates(charSpec)])];

    const vrmRes = await this._loadFirstValidVrm(vrmCandidates, token);
    if (vrmRes.aborted) return { loadedVrm: false, loadedGlb: false };
    if (vrmRes.entry || vrmRes.vrm) {
      const entry = vrmRes.entry || this._prepareVrmEntry(vrmRes.vrm, vrmRes.url);
      this._attachVrmEntry(entry);
      this._preloadOutfitVrmsInBackground(charSpec, ++this._preloadToken);
      if (this.currentOutfit !== outfitKey) {
        this._switchVrmOutfit(this.currentOutfit);
      }
      return { loadedVrm: true, loadedGlb: false };
    }

    // 2순위: 추후 assets/characters/{charId}/model.glb 파일이 투입되면 자동 로드·교체
    const modelUrl = charSpec?.assets?.modelUrl;
    if (!modelUrl) {
      if (token === this._loadToken) this.vectorRoot.visible = true;
      return { loadedVrm: false, loadedGlb: false };
    }

    try {
      const probe = await fetch(modelUrl, { method: 'HEAD' });
      if (token !== this._loadToken) return { loadedVrm: false, loadedGlb: false };
      if (!probe.ok) {
        this.vectorRoot.visible = true;
        this.isGlbActive = false;
        return { loadedVrm: false, loadedGlb: false };
      }

      const gltf = await this.gltfLoader.loadAsync(modelUrl);
      if (token !== this._loadToken) return { loadedVrm: false, loadedGlb: false };
      if (gltf?.userData?.vrm) {
        this._attachVrmModel(gltf.userData.vrm, modelUrl);
        return { loadedVrm: true, loadedGlb: false };
      }
      this._attachGlbModel(gltf, charSpec);
      return { loadedVrm: false, loadedGlb: true };
    } catch {
      if (token === this._loadToken) {
        this.vectorRoot.visible = true;
        this.isGlbActive = false;
      }
      return { loadedVrm: false, loadedGlb: false };
    }
  }

  _clearVrmModel(showFallback = true, forceDispose = false) {
    if (this.vrm) {
      if (this.vrmLookTarget.parent) {
        this.vrmLookTarget.parent.remove(this.vrmLookTarget);
      }
      if (this.vrm.lookAt) {
        this.vrm.lookAt.target = null;
      }
      if (this.vrm.scene) {
        this.containerRoot.remove(this.vrm.scene);
        const keepInCache = !forceDispose && this.currentVrmUrl && this.vrmEntryCache.has(this.currentVrmUrl);
        if (!keepInCache) {
          try {
            VRMUtils.deepDispose(this.vrm.scene);
          } catch {
            // 일부 리소스 해제 예외 무시
          }
        }
        this.scene3d?.renderer?.renderLists?.dispose?.();
      }
    }
    this.vrm = null;
    this.vrmRoot = null;
    this.vrmBones = {};
    this.vrmExprWeights = {};
    this.vrmBlushExprNames = [];
    this.vrmBlushMorphs = [];
    this.currentVrmUrl = '';
    this.vrmGroundLiftY = 0;
    this.isVrmActive = false;
    if (showFallback) {
      this.vectorRoot.visible = true;
    }
  }

  _prepareVrmEntry(vrm, sourceUrl = '') {
    // VRM 0.x(-Z 정면)와 VRM 1.0(+Z 정면) 모두 정면 +Z를 보도록 최초 1회 정규화
    VRMUtils.rotateVRM0(vrm);

    const isVrm0 = vrm.meta?.metaVersion === '0';
    const axisSign = isVrm0 ? -1 : 1;

    const blushMorphs = [];
    vrm.scene.traverse(obj => {
      if (obj.isMesh || obj.isSkinnedMesh) {
        obj.frustumCulled = false;
        obj.castShadow = true;
        obj.receiveShadow = false;
        if (obj.morphTargetDictionary && obj.morphTargetInfluences) {
          for (const [mKey, idx] of Object.entries(obj.morphTargetDictionary)) {
            if (/blush|cheek|shy|tere|赤|照|fcl_all_joy/i.test(mKey) && !/blink|brow|lash/i.test(mKey)) {
              blushMorphs.push({ influences: obj.morphTargetInfluences, index: idx });
            }
          }
        }
      }
    });

    const blushExprNames = [];
    if (vrm.expressionManager) {
      const exprMap = vrm.expressionManager.expressionMap || {};
      const customNames = Object.keys(exprMap);
      for (const eName of customNames) {
        if (/blush|cheek|shy|tere|fcl_all_joy/i.test(eName) && !/blink|brow/i.test(eName)) {
          blushExprNames.push(eName);
        }
      }
    }

    vrm.scene.scale.setScalar(1);
    vrm.scene.position.set(0, 0, 0);
    vrm.update(0);
    vrm.scene.updateMatrixWorld(true);

    // 휴머노이드 정규화 본 캐싱 (발가락 포함)
    const boneNames = [
      'hips', 'spine', 'chest', 'upperChest', 'neck', 'head',
      'leftUpperArm', 'leftLowerArm', 'leftHand',
      'rightUpperArm', 'rightLowerArm', 'rightHand',
      'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes',
      'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes'
    ];
    const bones = {};
    if (vrm.humanoid) {
      boneNames.forEach(name => {
        bones[name] = vrm.humanoid.getNormalizedBoneNode(name) || null;
      });
    }

    const pA = new THREE.Vector3();
    const pB = new THREE.Vector3();
    const pC = new THREE.Vector3();

    // 바운딩 박스 기준 신장 정규화 (~1.68m) 및 발바닥 y=0 접지 보정
    let box = new THREE.Box3().setFromObject(vrm.scene);
    let rawHeight = box.max.y - box.min.y;
    if (!Number.isFinite(rawHeight) || rawHeight < 0.4 || rawHeight > 4.5) {
      if (bones.head && (bones.leftFoot || bones.rightFoot)) {
        bones.head.getWorldPosition(pA);
        (bones.leftFoot || bones.rightFoot).getWorldPosition(pB);
        rawHeight = Math.max(0.8, (pA.y + 0.16) - (pB.y - 0.06));
      } else {
        rawHeight = 1.68;
      }
    }

    const normScale = 1.68 / rawHeight;
    vrm.scene.scale.setScalar(normScale);
    vrm.scene.updateMatrixWorld(true);

    box = new THREE.Box3().setFromObject(vrm.scene);
    let baseGroundY = 0;
    if (Number.isFinite(box.min.y)) {
      baseGroundY = -box.min.y;
    } else if (bones.leftFoot || bones.rightFoot) {
      (bones.leftFoot || bones.rightFoot).getWorldPosition(pB);
      baseGroundY = -(pB.y - 0.06);
    }
    vrm.scene.position.y = baseGroundY;
    vrm.scene.updateMatrixWorld(true);

    // 서기 기본 시점의 다리 길이 & 양발 월드 기준 좌표 캐싱 (Foot Lock 2-Bone IK용)
    let legLenL = { thigh: 0.40, shin: 0.39 };
    const restFootWorldL = new THREE.Vector3(-0.088, 0.06, 0);
    if (bones.leftUpperLeg && bones.leftLowerLeg && bones.leftFoot) {
      bones.leftUpperLeg.getWorldPosition(pA);
      bones.leftLowerLeg.getWorldPosition(pB);
      bones.leftFoot.getWorldPosition(pC);
      legLenL = {
        thigh: Math.max(0.18, pA.distanceTo(pB)),
        shin: Math.max(0.18, pB.distanceTo(pC))
      };
      restFootWorldL.copy(pC);
    }
    let legLenR = { thigh: 0.40, shin: 0.39 };
    const restFootWorldR = new THREE.Vector3(0.088, 0.06, 0);
    if (bones.rightUpperLeg && bones.rightLowerLeg && bones.rightFoot) {
      bones.rightUpperLeg.getWorldPosition(pA);
      bones.rightLowerLeg.getWorldPosition(pB);
      bones.rightFoot.getWorldPosition(pC);
      legLenR = {
        thigh: Math.max(0.18, pA.distanceTo(pB)),
        shin: Math.max(0.18, pB.distanceTo(pC))
      };
      restFootWorldR.copy(pC);
    }

    const qArmDownLeft = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, (-Math.PI / 2) * axisSign, 'XYZ'));
    const qArmDownRight = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, (Math.PI / 2) * axisSign, 'XYZ'));
    const restHipsPos = bones.hips
      ? bones.hips.position.clone()
      : new THREE.Vector3(0, 0.945 / normScale, 0);

    return {
      vrm,
      url: sourceUrl || '',
      normScale,
      isVrm0,
      axisSign,
      baseGroundY,
      restHipsPos,
      bones,
      legLenL,
      legLenR,
      restFootWorldL,
      restFootWorldR,
      qArmDownLeft,
      qArmDownRight,
      blushExprNames,
      blushMorphs
    };
  }

  _attachVrmEntry(entry) {
    const vrm = entry.vrm;
    vrm.scene.scale.setScalar(entry.normScale);
    vrm.scene.position.set(0, entry.baseGroundY, 0);
    vrm.scene.visible = true;
    this.containerRoot.add(vrm.scene);

    this.vrm = vrm;
    this.vrmRoot = vrm.scene;
    this.vrmBones = entry.bones;
    this.vrmScale = entry.normScale;
    this.vrmIsVrm0 = entry.isVrm0;
    this.vrmAxisSign = entry.axisSign;
    this.vrmBaseGroundY = entry.baseGroundY;
    this.vrmGroundLiftY = 0;
    this.vrmExprWeights = {};
    this.vrmBlushExprNames = entry.blushExprNames;
    this.vrmBlushMorphs = entry.blushMorphs;
    this.currentVrmUrl = entry.url || '';
    this.vrmLegLenL = entry.legLenL;
    this.vrmLegLenR = entry.legLenR;
    this.vrmRestFootWorldL.copy(entry.restFootWorldL);
    this.vrmRestFootWorldR.copy(entry.restFootWorldR);
    this.vrmRestHipsPos.copy(entry.restHipsPos);
    this._qArmDownLeft.copy(entry.qArmDownLeft);
    this._qArmDownRight.copy(entry.qArmDownRight);

    if (entry.url) {
      this._touchVrmEntryLru(entry.url, entry);
    }

    if (vrm.lookAt) {
      this.scene.add(this.vrmLookTarget);
      this.vrmLookTarget.position.copy(this.scene3d.camera.position);
      vrm.lookAt.target = this.vrmLookTarget;
    }

    if (entry.vrm.springBoneManager?.reset) {
      try { entry.vrm.springBoneManager.reset(); } catch {}
    }
    if (!this.petState && entry.blushMorphs?.length) {
      entry.blushMorphs.forEach(m => { m.influences[m.index] = 0; });
    }

    // 벡터 마네킹은 18관절 드라이버 리그로 계속 구동하고 시각 메시만 숨김
    this.vectorRoot.visible = false;
    this.isVrmActive = true;
    this.isGlbActive = false;
  }

  _attachVrmModel(vrm, sourceUrl = '') {
    const entry = this._prepareVrmEntry(vrm, sourceUrl);
    if (sourceUrl) {
      this._touchVrmEntryLru(sourceUrl, entry);
    }
    this._attachVrmEntry(entry);
  }

  _clearGlbModel(showFallback = true) {
    if (this.glbRoot) {
      this.containerRoot.remove(this.glbRoot);
      this.glbRoot = null;
    }
    this.glbMixer = null;
    this.glbActions = {};
    this.glbMorphMeshes = [];
    this.isGlbActive = false;
    if (showFallback && !this.isVrmActive) {
      this.vectorRoot.visible = true;
    }
  }

  _attachGlbModel(gltf, charSpec) {
    const model = gltf.scene;
    model.traverse(node => {
      if (node.isMesh) {
        node.castShadow = true;
        node.receiveShadow = true;
        const name = (node.name || '').toLowerCase();
        let assignedPart = 'waist';
        if (name.includes('hair') || name.includes('head')) assignedPart = 'head';
        else if (name.includes('face') || name.includes('neck')) assignedPart = 'face';
        else if (name.includes('hand') || name.includes('finger')) assignedPart = 'hand';
        else if (name.includes('arm') || name.includes('shoulder') || name.includes('elbow')) assignedPart = 'arm';
        else if (name.includes('thigh') || name.includes('leg') || name.includes('calf') || name.includes('knee') || name.includes('foot') || name.includes('shin') || name.includes('ankle') || name.includes('toe')) assignedPart = 'legs';
        node.userData.hitPart = assignedPart;
        node.userData.part = assignedPart;

        if (node.morphTargetDictionary && node.morphTargetInfluences) {
          this.glbMorphMeshes.push(node);
        }
      }
    });

    this.glbRoot = model;
    this.containerRoot.add(model);
    this.vectorRoot.visible = false;
    this.isGlbActive = true;

    this.glbMixer = new THREE.AnimationMixer(model);
    if (Array.isArray(gltf.animations) && gltf.animations.length > 0) {
      gltf.animations.forEach(clip => {
        const key = clip.name.toLowerCase();
        this.glbActions[key] = this.glbMixer.clipAction(clip);
      });
    }

    // 현재 포즈의 외부 모션 .glb 시도
    this._tryPlayGlbMotion(this.currentPose, charSpec);
  }

  async _tryPlayGlbMotion(poseId, charSpec = this.activeCharSpec) {
    if (!this.isGlbActive || !this.glbMixer) return;
    if (this.glbActions[poseId]) {
      Object.values(this.glbActions).forEach(a => a.fadeOut(0.25));
      this.glbActions[poseId].reset().fadeIn(0.25).play();
      return;
    }

    const dir = charSpec?.assets?.motionsDir;
    if (!dir) return;
    const motionUrl = `${dir}/${poseId}.glb`;
    try {
      const probe = await fetch(motionUrl, { method: 'HEAD' });
      if (!probe.ok) return;
      const gltf = await this.gltfLoader.loadAsync(motionUrl);
      if (gltf.animations && gltf.animations.length > 0 && this.glbMixer) {
        const action = this.glbMixer.clipAction(gltf.animations[0]);
        this.glbActions[poseId] = action;
        Object.values(this.glbActions).forEach(a => a.fadeOut(0.25));
        action.reset().fadeIn(0.25).play();
      }
    } catch {
      // 모션 파일 미존재 시 무시
    }
  }

  setOutfit(name) {
    const normalized = (name === 'default' || !VALID_OUTFIT_IDS.has(name)) ? 'mannequin' : name;
    this.currentOutfit = normalized;

    if (this.isVrmActive) {
      this._switchVrmOutfit(normalized);
      return;
    }

    const vecKey = this.outfitMap[normalized] ? normalized : 'casual';
    Object.entries(this.outfitMap).forEach(([k, list]) => {
      list.forEach(m => {
        m.visible = (k === vecKey);
      });
    });
    this.setOutfitTint(this.currentTint);
  }

  /**
   * 의상별 VRM 동적 교체 (중복 로드 방지 + 기존 상태 승계 + 이전 VRM 안전 해제 + 실패 시 현재 VRM 유지)
   */
  async _switchVrmOutfit(outfitId) {
    const candidates = this._getOutfitVrmCandidates(outfitId);
    if (candidates.includes(this.currentVrmUrl)) return;
    if (this.pendingVrmUrl && candidates.includes(this.pendingVrmUrl)) return;

    const token = ++this._loadToken;
    this.pendingVrmUrl = candidates[0] || '';
    try {
      const res = await this._loadFirstValidVrm(candidates, token);
      if (res.aborted) return;

      if (res.entry || res.vrm) {
        const entry = res.entry || this._prepareVrmEntry(res.vrm, res.url);
        this._swapAttachVrmPreservingState(entry);
        return;
      }

      console.warn(`[SEHEE-3D] 의상 VRM 로드 실패 (${candidates.join(', ')}): 현재 VRM 유지`);
    } finally {
      if (token === this._loadToken) {
        this.pendingVrmUrl = '';
      }
    }
  }

  _swapAttachVrmPreservingState(entry) {
    const newVrm = entry.vrm;
    const savedPose = this.currentPose;
    const savedExpr = this.currentExpr;
    const savedTalking = this.isTalking;
    const savedPet = this.petState ? { ...this.petState } : null;
    const savedExprWeights = { ...this.vrmExprWeights };
    const savedLookPos = this.vrmLookTarget.position.clone();
    const savedGroundLiftY = this.vrmGroundLiftY;

    this._clearVrmModel(false, false);
    this._attachVrmEntry(entry);

    this.currentPose = savedPose;
    this.currentExpr = savedExpr;
    this.isTalking = savedTalking;
    this.petState = savedPet;
    this.vrmExprWeights = savedExprWeights;
    this.vrmGroundLiftY = savedGroundLiftY;
    if (newVrm.lookAt) {
      this.vrmLookTarget.position.copy(savedLookPos);
    }
    this.update(0.016, this._lastTime);
    if (newVrm.springBoneManager?.reset) {
      try { newVrm.springBoneManager.reset(); } catch {}
    }
  }

  /**
   * 의상 컬러 틴트 6색 팔레트 실시간 적용
   */
  setOutfitTint(tintId) {
    const tint = OUTFIT_TINTS.find(t => t.id === tintId) || OUTFIT_TINTS[0];
    this.currentTint = tint.id;

    // VRM 활성 시 MToon 셀 셰이딩·피부 퀄리티 보존을 위해 안전한 no-op 처리
    if (this.isVrmActive) return;

    if (tint.hex == null) {
      // 기본 원색 복원
      Object.entries(DEFAULT_OUTFIT_COLORS).forEach(([k, hex]) => {
        this.outfitMats[k].color.setHex(hex);
      });
      return;
    }

    const baseColor = new THREE.Color(tint.hex);
    const darkerColor = baseColor.clone().multiplyScalar(0.72);
    this.outfitMats.casualTop.color.copy(baseColor);
    this.outfitMats.casualBottom.color.copy(darkerColor);
    this.outfitMats.dress.color.copy(baseColor);
    this.outfitMats.sport.color.copy(baseColor);
    this.outfitMats.bikini.color.copy(baseColor);
  }

  _snapshotDriverRig() {
    const rig = this.rig;
    const rotArr = g => (g ? [g.rotation.x, g.rotation.y, g.rotation.z] : [0, 0, 0]);
    return {
      hPos: [rig.hips.position.x, rig.hips.position.y, rig.hips.position.z],
      hRot: rotArr(rig.hips),
      abRot: rotArr(rig.abdomen),
      chRot: rotArr(rig.chest),
      nkRot: rotArr(rig.neck),
      hdRot: rotArr(rig.head),
      shL: rotArr(rig.shoulderL), elL: rotArr(rig.elbowL), wrL: rotArr(rig.wristL),
      shR: rotArr(rig.shoulderR), elR: rotArr(rig.elbowR), wrR: rotArr(rig.wristR),
      hpL: rotArr(rig.hipL), knL: rotArr(rig.kneeL), anL: rotArr(rig.ankleL),
      hpR: rotArr(rig.hipR), knR: rotArr(rig.kneeR), anR: rotArr(rig.ankleR)
    };
  }

  _startPoseTransitionIfNeeded(wasLow, nowLow, poseChanged) {
    if (!wasLow && !nowLow) return;
    if (wasLow === nowLow && !poseChanged) return;
    this.poseSnapStart = this._snapshotDriverRig();
    this.poseTransitionActive = true;
    this.poseTransitionElapsed = 0;
    this.poseTransitionDuration = 1.35;
    if (wasLow && !nowLow) {
      this.poseTransitionDirection = 'stand_up';
    } else if (!wasLow && nowLow) {
      this.poseTransitionDirection = 'sit_down';
    } else {
      this.poseTransitionDirection = 'low_shift';
    }
  }

  setPose(poseId) {
    const wasLow = this.isLowPose() || this.currentPose === 'sit_chair';
    const prevPose = this.currentPose;
    const prevMotion = this.activeMotion;

    const normalized = String(poseId || 'idle').toLowerCase();
    const nextPose = VALID_POSES.has(normalized) ? normalized : 'idle';
    this.currentPose = nextPose;
    // 일반 포즈로 전환 시 자유 모션 해제
    this.activeMotion = null;
    this.motionElapsed = 0;

    const nowLow = this.isLowPose() || nextPose === 'sit_chair';
    const poseChanged = prevPose !== nextPose || Boolean(prevMotion);
    this._startPoseTransitionIfNeeded(wasLow, nowLow, poseChanged);

    if (this.currentPose !== 'idle') {
      // 다른 포즈로 전환되면 자율 대기 행동 즉시 해제
      this.idleAction = null;
      this.idleExprOverride = null;
    } else {
      // 대기로 복귀 시 곧바로 생동감 있는 다음 행동 예약
      this.idleNextCooldown = 1.8 + Math.random() * 2.0;
    }
    if (this.isGlbActive) {
      this._tryPlayGlbMotion(this.currentPose);
    }
  }

  /**
   * 자유 행동 모션 (내장 16종 라이브러리 또는 AI 실시간 관절 JSON) 실행
   */
  setCustomMotion(motionSpec) {
    if (!motionSpec || typeof motionSpec.compute !== 'function') {
      this.clearCustomMotion();
      return;
    }
    const wasLow = this.isLowPose() || this.currentPose === 'sit_chair';
    const prevMotion = this.activeMotion;
    this.activeMotion = motionSpec;
    this.motionElapsed = 0;
    this.idleAction = null;
    this.idleExprOverride = null;

    const nowLow = this.isLowPose();
    this._startPoseTransitionIfNeeded(wasLow, nowLow, prevMotion !== motionSpec);
  }

  clearCustomMotion() {
    if (!this.activeMotion) return;
    const wasLow = this.isLowPose();
    this.activeMotion = null;
    this.motionElapsed = 0;
    const nowLow = this.isLowPose() || this.currentPose === 'sit_chair';
    this._startPoseTransitionIfNeeded(wasLow, nowLow, true);
  }

  isLowPose() {
    if (this.activeMotion) return Boolean(this.activeMotion.isLow);
    return this.currentPose === 'sit_floor' || this.currentPose === 'lie_back' || this.currentPose === 'lie_side';
  }

  setExpression(exprId) {
    const normalized = String(exprId || 'neutral').toLowerCase();
    this.currentExpr = VALID_EXPRS.has(normalized) ? normalized : 'neutral';
  }

  /**
   * 실시간 쓰담쓰담(Petting) 진행 상태 업데이트 (null 전달 시 해제)
   */
  setPettingState(info) {
    if (!info || info.active === false) {
      this.petState = null;
      return;
    }
    this.petState = {
      active: true,
      part: info.part || 'head',
      dx: Number(info.dx) || 0,
      dy: Number(info.dy) || 0,
      ndcX: clamp(Number(info.ndcX) || 0, -1, 1),
      ndcY: clamp(Number(info.ndcY) || 0, -1, 1),
      intensity: THREE.MathUtils.clamp(Number(info.intensity) || 0.4, 0.1, 1.0)
    };
    this.idleAction = null;
    this.idleExprOverride = null;
  }

  /**
   * 감정표현에 연동된 짧은 절차적 마이크로 모션 실행
   * @param {'head_tilt'|'nuzzle'|'shy_avert'|'tickle_squirm'|'happy_nod'|'playful_sway'|'leg_kick_soft'} type
   */
  triggerMicroMotion(type, duration = 1.15) {
    if (!type) return;
    this.microMotionType = type;
    this.microMotionDuration = Math.max(0.45, duration);
    this.microMotionTimer = this.microMotionDuration;
    this.microMotionSide = Math.random() < 0.5 ? -1 : 1;
  }

  /**
   * 문맥 표현 제스처(16종) 실행 (thinking_search, listening, explain_one_hand 등)
   */
  setGesture(gestureId, { duration = 3.2, loop = false } = {}) {
    if (!gestureId) {
      this.clearGesture();
      return;
    }
    this.activeGesture = gestureId;
    this.gestureElapsed = 0;
    this.gestureDuration = Math.max(0.8, duration);
    this.gestureLoop = Boolean(loop);
    this.idleAction = null;
    this.idleExprOverride = null;
  }

  clearGesture() {
    this.activeGesture = null;
    this.gestureElapsed = 0;
    this.gestureLoop = false;
  }

  setTalking(talking) {
    this.isTalking = Boolean(talking);
  }

  triggerHeadNod() {
    this.headNodTimer = 0.9;
  }

  /**
   * 부위별 즉각 움찔(Flinch) 반사 모션 트리거
   * @param {'head'|'face'|'arm'|'hand'|'waist'|'legs'} part
   */
  triggerTouchFlinch(part) {
    this.flinchType = part || 'waist';
    this.flinchDuration = (part === 'waist' || part === 'legs') ? 0.68 : (part === 'face' ? 0.58 : 0.52);
    this.flinchTimer = this.flinchDuration;
    this.flinchSide = Math.random() < 0.5 ? -1 : 1;
    // 자율 대기 행동은 즉시 중단해 터치 반응이 최우선 보이도록 함
    this.idleAction = null;
    this.idleExprOverride = null;
  }

  /**
   * 대기(idle) 자율 행동 12종 중 직전 중복 없이 다음 행동 선택
   */
  _pickNextIdleAction() {
    const catalog = [
      { id: 'hair_tuck',        dur: 3.4, expr: 'smile' },    // 금발 머리 귀 뒤로 살짝 넘기기
      { id: 'look_around',      dur: 3.8, expr: 'neutral' },  // 주변 호기심 있게 두리번거리기
      { id: 'head_tilt',        dur: 2.9, expr: 'smile' },    // 고개 갸웃하며 카메라 응시
      { id: 'mini_stretch',     dur: 3.6, expr: 'happy' },    // 가볍게 어깨·팔 펴며 기지개
      { id: 'hip_sway',         dur: 3.8, expr: 'smile' },    // 리듬 타듯 살랑살랑 체중 이동
      { id: 'hand_check',       dur: 3.2, expr: 'neutral' },  // 왼손 들어 손끝 살펴보기
      { id: 'arm_fold',         dur: 3.6, expr: 'neutral' },  // 가볍게 팔 모았다가 풀기
      { id: 'shy_fidget',       dur: 3.3, expr: 'shy' },      // 양손 배 앞에서 꼼지락 + 수줍음
      { id: 'neck_relax',       dur: 3.4, expr: 'sleepy' },   // 목 부드럽게 좌우 스트레칭
      { id: 'mini_wave',        dur: 2.8, expr: 'wink' },     // 가볍게 작은 손인사 + 윙크
      { id: 'hip_rest',         dur: 3.7, expr: 'smile' },    // 한쪽 손 허리에 올리고 S라인 휴식
      { id: 'deep_breath',      dur: 3.0, expr: 'smile' },    // 깊게 숨 들이쉬며 가슴 펴기
      { id: 'hands_behind_back',dur: 4.0, expr: 'relaxed' },  // 뒷짐 지고 여유롭게 서기
      { id: 'double_hip_rest',  dur: 3.6, expr: 'playful' },  // 양손 허리 얹고 자신감 있게 서기
      { id: 'chin_think_idle',  dur: 3.5, expr: 'neutral' },  // 턱 괴고 잠시 생각에 잠기기
      { id: 'adjust_outfit',    dur: 3.2, expr: 'smile' }     // 옷매무새 가볍게 정리하기
    ];
    const pool = catalog.filter(c => c.id !== this.lastIdleAction);
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    this.lastIdleAction = chosen.id;
    this.idleAction = chosen.id;
    this.idleActionElapsed = 0;
    this.idleActionDuration = chosen.dur;
    this.idleExprOverride = chosen.expr;
  }

  getHeadWorldPosition(outVec) {
    if (this.isVrmActive && this.vrmBones?.head) {
      return this.vrmBones.head.getWorldPosition(outVec);
    }
    if (this.isGlbActive && this.glbRoot) {
      outVec.set(0, 1.54, 0);
      return outVec;
    }
    return this.rig.head.getWorldPosition(outVec);
  }

  getHipsWorldPosition(outVec) {
    if (this.isVrmActive && this.vrmBones?.hips) {
      return this.vrmBones.hips.getWorldPosition(outVec);
    }
    if (this.isGlbActive && this.glbRoot) {
      outVec.set(0, 0.945, 0);
      return outVec;
    }
    return this.rig.hips.getWorldPosition(outVec);
  }

  /**
   * Raycaster 부위별 터치 판별 (VRM 병합 메시 본 거리 기반 판정 포함)
   * @returns {'head'|'face'|'arm'|'hand'|'waist'|'legs'|null}
   */
  raycastPart(clientX, clientY, domElement, camera) {
    const rect = domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;

    this._ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this._ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this._ndc, camera);

    if (this.isVrmActive && this.vrm?.scene) {
      const hits = this.raycaster.intersectObject(this.vrm.scene, true);
      for (const hit of hits) {
        if (!hit.object?.visible) continue;
        return this._classifyVrmHitPoint(hit.point);
      }
      return null;
    }

    const targetRoot = this.isGlbActive && this.glbRoot ? this.glbRoot : this.vectorRoot;
    const hits = this.raycaster.intersectObject(targetRoot, true);

    for (const hit of hits) {
      const obj = hit.object;
      if (!obj.visible) continue;
      // 숨겨진 의상 그룹 체크
      let visibleInTree = true;
      let cur = obj;
      while (cur) {
        if (!cur.visible) {
          visibleInTree = false;
          break;
        }
        cur = cur.parent;
      }
      if (!visibleInTree) continue;

      if (obj.userData.isSkull) {
        // 두상 로컬 좌표로 정수리/후두부는 head, 얼굴 전면/볼은 face 정밀 판별
        const localPt = obj.worldToLocal(hit.point.clone());
        return (localPt.y > 0.045 || localPt.z < 0.01) ? 'head' : 'face';
      }

      if (obj.userData.hitPart || obj.userData.part) {
        return obj.userData.hitPart || obj.userData.part;
      }
    }
    return null;
  }

  /**
   * VRM 교차점(hit.point)과 휴머노이드 본 월드 좌표 거리를 계산해 부위 판별
   */
  _classifyVrmHitPoint(worldPoint) {
    const b = this.vrmBones;
    if (!b || !b.hips) return 'waist';

    if (b.head) {
      b.head.getWorldPosition(this._vTmp1);
      // 정수리 중심은 head 본보다 약간 위(+0.07m)
      this._vTmp2.copy(this._vTmp1);
      this._vTmp2.y += 0.07;
      if (worldPoint.distanceTo(this._vTmp2) < 0.175) {
        const localHeadPt = b.head.worldToLocal(this._vTmp3.copy(worldPoint));
        const forwardSign = this.vrmIsVrm0 ? -1 : 1;
        const localForwardZ = localHeadPt.z * forwardSign;
        return (localForwardZ > 0.012 && localHeadPt.y < 0.13) ? 'face' : 'head';
      }
    }

    const boneCandidates = [
      ['leftHand', 'hand'],
      ['rightHand', 'hand'],
      ['leftUpperArm', 'arm'],
      ['leftLowerArm', 'arm'],
      ['rightUpperArm', 'arm'],
      ['rightLowerArm', 'arm'],
      ['leftUpperLeg', 'legs'],
      ['leftLowerLeg', 'legs'],
      ['leftFoot', 'legs'],
      ['rightUpperLeg', 'legs'],
      ['rightLowerLeg', 'legs'],
      ['rightFoot', 'legs'],
      ['neck', 'face'],
      ['chest', 'waist'],
      ['upperChest', 'waist'],
      ['spine', 'waist'],
      ['hips', 'waist']
    ];

    let bestPart = 'waist';
    let bestDist = Infinity;
    for (const [boneName, part] of boneCandidates) {
      const node = b[boneName];
      if (!node) continue;
      node.getWorldPosition(this._vTmp1);
      // 손·팔·다리는 가중 거리를 약간 유리하게 주어 몸통 본에 묻히지 않도록 보정
      const bias = (part === 'hand') ? 0.045 : (part === 'arm' || part === 'legs' ? 0.025 : 0);
      const d = Math.max(0, worldPoint.distanceTo(this._vTmp1) - bias);
      if (d < bestDist) {
        bestDist = d;
        bestPart = part;
      }
    }
    return bestPart;
  }

  /**
   * 60fps 전신 포즈 + 표정 + 눈 깜빡임 + 실시간 립싱크 업데이트
   * (sample.html 11~12번 보간 루프 100% 보존)
   */
  update(dt, t = this._lastTime) {
    const safeDt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.05) : 0.016;
    dt = safeDt;
    t = Number.isFinite(t) ? t : (this._lastTime || 0);
    this._lastTime = t;

    const k = 1 - Math.exp(-7.5 * dt);
    const kFace = 1 - Math.exp(-14.0 * dt);

    // GLB 모델 활성 시 믹서 + MorphTarget 립싱크 업데이트
    if (this.isGlbActive && this.glbMixer) {
      this.glbMixer.update(dt);
      const talkVal = this.isTalking
        ? Math.max(0, (Math.sin(t * 15.5) * 0.5 + Math.sin(t * 23.0 + 1.2) * 0.3 + 0.35) * 0.7)
        : 0;
      this.glbMorphMeshes.forEach(mesh => {
        const dict = mesh.morphTargetDictionary;
        const inf = mesh.morphTargetInfluences;
        for (const key of ['jawOpen', 'mouthOpen', 'viseme_aa', 'A']) {
          if (dict[key] !== undefined) {
            inf[dict[key]] = damp(inf[dict[key]], talkVal, kFace);
          }
        }
      });
      return;
    }

    const rig = this.rig;
    const breath = Math.sin(t * 2.2);
    const sway = Math.sin(t * 0.95);
    const sway2 = Math.cos(t * 0.62);

    // 기본 스탠딩 목표 포즈 (정적이지 않고 살아 숨 쉬는 지속적 생동감 베이스)
    let hPos = [sway * 0.022, 0.945 + breath * 0.006, Math.sin(t * 0.7) * 0.005];
    let hRot = [breath * 0.008, sway2 * 0.045, sway * 0.032];
    let abRot = [breath * 0.012, -sway2 * 0.028, -sway * 0.022];
    let chRot = [breath * 0.032, sway2 * 0.035, -sway * 0.018];
    let nkRot = [Math.sin(t * 1.1) * 0.022, sway * 0.025, 0];
    let hdRot = [
      0.02 + Math.sin(t * 0.85) * 0.045,
      Math.sin(t * 0.58) * 0.12 + Math.sin(t * 1.35) * 0.03,
      Math.sin(t * 0.48) * 0.055
    ];

    let shL = [0.05 + Math.sin(t * 0.95) * 0.045, 0, -0.15 - breath * 0.024], elL = [-0.18 - breath * 0.035, 0, 0.08 + sway * 0.03], wrL = [Math.sin(t * 1.4) * 0.06, 0.25, 0.04];
    let shR = [0.05 - Math.sin(t * 0.95) * 0.045, 0,  0.15 + breath * 0.024], elR = [-0.18 + breath * 0.035, 0, -0.08 + sway * 0.03], wrR = [Math.cos(t * 1.4) * 0.06, -0.25, -0.04];
    const kneeShiftL = Math.max(0, sway) * 0.045;
    const kneeShiftR = Math.max(0, -sway) * 0.045;
    let hpL = [-kneeShiftL * 0.5, 0.02, 0.03 - sway * 0.022], knL = [0.025 + kneeShiftL, 0, 0], anL = [-0.025 - kneeShiftL * 0.5, 0, -0.03 + sway * 0.015];
    let hpR = [-kneeShiftR * 0.5, -0.02, -0.03 - sway * 0.022], knR = [0.025 + kneeShiftR, 0, 0], anR = [-0.025 - kneeShiftR * 0.5, 0, 0.03 + sway * 0.015];

    // 자율 대기(idle) 행동 12종 스케줄링 & 모션 레이어 (대화/자유모션 중이 아닐 때 자연스럽게 재생)
    let idleLookX = 0;
    let idleLookY = 0;
    if (this.activeMotion) {
      this.motionElapsed += dt;
      const m = this.activeMotion.compute(t, this.motionElapsed);
      if (m) {
        if (m.hPos) hPos = m.hPos;
        if (m.hRot) hRot = m.hRot;
        if (m.abRot) abRot = m.abRot;
        if (m.chRot) chRot = m.chRot;
        if (m.nkRot) nkRot = m.nkRot;
        if (m.hdRot) hdRot = m.hdRot;
        if (m.shL) shL = m.shL;
        if (m.elL) elL = m.elL;
        if (m.wrL) wrL = m.wrL;
        if (m.shR) shR = m.shR;
        if (m.elR) elR = m.elR;
        if (m.wrR) wrR = m.wrR;
        if (m.hpL) hpL = m.hpL;
        if (m.knL) knL = m.knL;
        if (m.anL) anL = m.anL;
        if (m.hpR) hpR = m.hpR;
        if (m.knR) knR = m.knR;
        if (m.anR) anR = m.anR;
      }
    } else if (this.currentPose === 'idle' && this.flinchTimer <= 0) {
      if (this.idleAction) {
        this.idleActionElapsed += dt;
        const p = Math.min(1, this.idleActionElapsed / Math.max(0.1, this.idleActionDuration));
        // 부드러운 인-아웃 엔벨로프 (0 -> 1 -> 0)
        const env = p < 0.22
          ? Math.sin((p / 0.22) * (Math.PI / 2))
          : (p > 0.78 ? Math.sin(((1 - p) / 0.22) * (Math.PI / 2)) : 1);

        const a = this.idleAction;
        if (a === 'hair_tuck') {
          // 오른손 올려 금발 보브 옆머리 귀 뒤로 쓸어 넘기기
          const stroke = Math.sin(p * Math.PI * 2.5) * 0.14;
          shR = [-0.62 * env + 0.05 * (1 - env), 0.15 * env, 0.15 + 1.08 * env];
          elR = [-0.18 - 1.55 * env, 0, -0.08 - (0.35 + stroke) * env];
          wrR = [0.22 * env, -0.55 * env, -0.25 * env];
          hdRot[1] -= 0.14 * env;
          hdRot[2] -= 0.15 * env;
          chRot[1] -= 0.06 * env;
          idleLookX = -0.0016 * env;
        } else if (a === 'look_around') {
          // 좌우 호기심 있게 천천히 둘러보기
          const scan = Math.sin(p * Math.PI * 2);
          hdRot[1] = scan * 0.42 * env;
          hdRot[0] = (0.04 + Math.cos(p * Math.PI * 2) * 0.06) * env;
          nkRot[1] = scan * 0.16 * env;
          chRot[1] = scan * 0.14 * env;
          shL[2] -= 0.08 * env;
          shR[2] += 0.08 * env;
          idleLookX = scan * 0.0026 * env;
        } else if (a === 'head_tilt') {
          // 고개 갸웃하며 양손 가볍게 배 앞으로 모으기
          const side = this.flinchSide || 1;
          hdRot[2] = side * 0.26 * env;
          hdRot[0] = 0.06 * env;
          chRot[2] = side * 0.06 * env;
          shL = [-0.26 * env, 0, -0.10];
          elL = [-0.68 * env, 0, 0.34 * env];
          shR = [-0.26 * env, 0, 0.10];
          elR = [-0.68 * env, 0, -0.34 * env];
        } else if (a === 'mini_stretch') {
          // 반쯤 기지개 켜듯 어깨·팔 부드럽게 펼치기
          hPos[1] += 0.012 * env;
          abRot[0] -= 0.06 * env;
          chRot[0] -= 0.11 * env;
          hdRot[0] -= 0.10 * env;
          shL = [-0.22 * env, 0, -0.15 - 1.45 * env];
          elL = [-0.45 * env, 0, 0.22 * env];
          shR = [-0.22 * env, 0, 0.15 + 1.45 * env];
          elR = [-0.45 * env, 0, -0.22 * env];
        } else if (a === 'hip_sway') {
          // 리듬 타듯 좌우로 살랑살랑 흔들기
          const beat = Math.sin(p * Math.PI * 4);
          hPos[0] = beat * 0.052 * env;
          hRot[2] = beat * 0.075 * env;
          hRot[1] = beat * 0.12 * env;
          chRot[1] = -beat * 0.10 * env;
          hdRot[2] = -beat * 0.10 * env;
          shL = [-0.18 * env + beat * 0.12, 0, -0.26 * env];
          elL = [-0.48 * env, 0, 0.15 * env];
          shR = [-0.18 * env - beat * 0.12, 0, 0.26 * env];
          elR = [-0.48 * env, 0, -0.15 * env];
        } else if (a === 'hand_check') {
          // 왼손 살짝 올려 손등/손톱 바라보기
          shL = [-0.58 * env, -0.12 * env, -0.28 * env];
          elL = [-1.05 * env, 0, 0.42 * env];
          wrL = [0.25 * env, 0.65 * env + Math.sin(p * Math.PI * 3) * 0.25 * env, 0.15 * env];
          hdRot[0] = 0.20 * env;
          hdRot[1] = -0.22 * env;
          idleLookX = -0.0018 * env;
          idleLookY = -0.0016 * env;
        } else if (a === 'arm_fold') {
          // 팔을 가슴 아래로 가볍게 모았다가 풀기
          hRot[1] = -0.12 * env;
          chRot[1] = 0.08 * env;
          hdRot[1] = 0.06 * env;
          shL = [-0.46 * env, 0, -0.06];
          elL = [-1.18 * env, 0, 0.65 * env];
          shR = [-0.42 * env, 0, 0.06];
          elR = [-1.12 * env, 0, -0.62 * env];
        } else if (a === 'shy_fidget') {
          // 수줍게 양손 배 앞에서 꼼지락 + 살짝 안짱다리
          const fid = Math.sin(p * Math.PI * 6) * 0.07 * env;
          chRot[0] += 0.05 * env;
          hdRot[0] = 0.14 * env;
          hdRot[2] = 0.12 * env;
          shL = [-0.36 * env, 0, -0.08];
          elL = [-0.82 * env, 0, 0.42 * env + fid];
          shR = [-0.36 * env, 0, 0.08];
          elR = [-0.82 * env, 0, -0.42 * env - fid];
          hpL[1] = -0.12 * env;
          hpR[1] = 0.12 * env;
          idleLookX = 0.0020 * env;
          idleLookY = -0.0012 * env;
        } else if (a === 'neck_relax') {
          // 목 좌우로 부드럽게 풀기
          const tilt = Math.sin(p * Math.PI * 2);
          nkRot[2] = tilt * 0.18 * env;
          hdRot[2] = tilt * 0.26 * env;
          hdRot[0] = 0.08 * env;
          shL[2] -= 0.06 * env;
          shR[2] += 0.06 * env;
        } else if (a === 'mini_wave') {
          // 가볍게 작은 손인사로 살아있음 어필
          shR = [-0.35 * env, 0.08 * env, 0.15 + 1.72 * env];
          elR = [-0.25 * env, 0, -0.58 * env + Math.sin(p * Math.PI * 6) * 0.28 * env];
          wrR = [0, -0.35 * env, Math.sin(p * Math.PI * 6) * 0.22 * env];
          hdRot[2] = -0.10 * env;
          hdRot[1] = 0.08 * env;
        } else if (a === 'hip_rest') {
          // 한쪽 손 허리에 얹고 자연스러운 체중 이동 휴식
          hPos[0] = -0.032 * env;
          hRot[1] = -0.22 * env;
          hRot[2] = 0.08 * env;
          chRot[1] = 0.14 * env;
          chRot[2] = -0.06 * env;
          hdRot[2] = 0.09 * env;
          shL = [0.10 * env, 0, -0.15 - 0.50 * env];
          elL = [-0.30 * env, 0, 1.25 * env];
          hpR[0] = -0.14 * env;
          knR[0] = 0.18 * env;
        } else if (a === 'deep_breath') {
          // 깊게 숨 들이쉬며 가슴 펴고 어깨 릴랙스
          const inhale = Math.sin(p * Math.PI);
          hPos[1] += 0.010 * inhale;
          chRot[0] -= 0.09 * inhale;
          hdRot[0] -= 0.06 * inhale;
          shL[2] -= 0.14 * inhale;
          shR[2] += 0.14 * inhale;
          elL[0] -= 0.12 * inhale;
          elR[0] -= 0.12 * inhale;
        } else if (a === 'hands_behind_back') {
          // 뒷짐 지고 여유롭게 서기
          hPos[0] = Math.sin(p * Math.PI * 2) * 0.025 * env;
          chRot[0] -= 0.05 * env;
          hdRot[2] = Math.sin(p * Math.PI * 2) * 0.08 * env;
          shL = [0.32 * env, 0.14 * env, -0.18 * env];
          elL = [-0.62 * env, 0, 0.36 * env];
          shR = [0.32 * env, -0.14 * env, 0.18 * env];
          elR = [-0.62 * env, 0, -0.36 * env];
        } else if (a === 'double_hip_rest') {
          // 양손 허리 얹고 자신감 있게 서기
          chRot[0] -= 0.06 * env;
          hdRot[0] -= 0.04 * env;
          shL = [0.12 * env, 0, -0.15 - 0.52 * env];
          elL = [-0.28 * env, 0, 1.24 * env];
          shR = [0.12 * env, 0,  0.15 + 0.52 * env];
          elR = [-0.28 * env, 0, -1.24 * env];
        } else if (a === 'chin_think_idle') {
          // 턱 괴고 잠시 생각하기
          hdRot[0] = -0.06 * env;
          hdRot[2] = 0.14 * env;
          shR = [-0.72 * env, 0.12 * env, 0.28 * env];
          elR = [-1.45 * env, 0, -0.32 * env];
          wrR = [0.18 * env, -0.35 * env, 0];
          idleLookX = 0.0018 * env;
          idleLookY = 0.0016 * env;
        } else if (a === 'adjust_outfit') {
          // 옷매무새 가볍게 정리하기
          const brush = Math.sin(p * Math.PI * 4) * 0.09 * env;
          hdRot[0] = 0.18 * env;
          shL = [-0.34 * env, 0, -0.12];
          elL = [-0.78 * env, 0, 0.44 * env + brush];
          shR = [-0.34 * env, 0,  0.12];
          elR = [-0.78 * env, 0, -0.44 * env - brush];
          idleLookY = -0.0018 * env;
        }

        if (this.idleActionElapsed >= this.idleActionDuration) {
          this.idleAction = null;
          this.idleExprOverride = null;
          this.idleNextCooldown = 2.0 + Math.random() * 2.8;
        }
      } else {
        this.idleNextCooldown -= dt;
        if (this.idleNextCooldown <= 0 && !this.isTalking) {
          this._pickNextIdleAction();
        }
      }
    }

    // 포즈 11종 분기 (자유 모션 미실행 시 sample.html 원본 수치 100% 보존)
    if (this.activeMotion) {
      // 자유 모션이 이미 목표 관절 좌표를 설정함
    } else if (this.currentPose === 'wave') {
      shR = [-0.25, 0.1, 2.38];
      elR = [-0.15, 0, -0.52 + Math.sin(t * 7.2) * 0.34];
      wrR = [0, -0.4, Math.sin(t * 7.2) * 0.22];
      hdRot = [0.02, 0.08, -0.09];
    } else if (this.currentPose === 'dance') {
      const b = t * 4.4;
      hPos = [Math.sin(b) * 0.05, 0.935 + Math.abs(Math.cos(b)) * 0.022, 0];
      hRot = [0, Math.sin(b) * 0.22, Math.sin(b) * 0.04];
      chRot = [0.02, -Math.sin(b) * 0.16, 0];
      shL = [-0.55 + Math.sin(b) * 0.32, 0, -0.52]; elL = [-0.88, 0, 0.18];
      shR = [-0.55 - Math.sin(b) * 0.32, 0,  0.52]; elR = [-0.88, 0, -0.18];
      const kL = Math.max(0, Math.sin(b)) * 0.22;
      const kR = Math.max(0, -Math.sin(b)) * 0.22;
      hpL = [-kL * 0.52, 0, 0.03]; knL = [kL, 0, 0]; anL = [-kL * 0.48, 0, -0.03];
      hpR = [-kR * 0.52, 0, -0.03]; knR = [kR, 0, 0]; anR = [-kR * 0.48, 0, 0.03];
    } else if (this.currentPose === 'sit_chair') {
      const stoolTopY = this.scene3d?.getStoolTopY?.();
      if (stoolTopY != null) {
        // 스툴 존재 시 스툴 상판(stoolTopY) 기준 골반 안착 + 고관절 미세 외전
        hPos = [0, stoolTopY + 0.075 + breath * 0.002, -0.04];
        hRot = [0, 0.08, 0];
        chRot = [0.04 + breath * 0.015, -0.06, 0];
        hdRot = [0.02, Math.sin(t * 0.6) * 0.05, -0.04];
        hpL = [-1.52, 0.06,  0.09]; knL = [1.50, 0, 0]; anL = [0.04, 0, -0.03];
        hpR = [-1.52, -0.06, -0.09]; knR = [1.50, 0, 0]; anR = [0.04, 0,  0.03];
        shL = [-0.36, 0, -0.12]; elL = [-0.82, 0, -0.18]; wrL = [0.1, 0.3, 0];
        shR = [-0.36, 0,  0.12]; elR = [-0.82, 0,  0.18]; wrR = [0.1, -0.3, 0];
      } else {
        // 의자 없이 바닥에 단정히 무릎 꿇고 앉기 (미세 외전 각도로 무릎/허벅지 겹침 방지)
        hPos = [0, 0.285 + breath * 0.002, -0.02];
        hRot = [-0.04, 0.10, 0];
        abRot = [0.05, -0.04, 0];
        chRot = [0.04 + breath * 0.015, -0.04, 0];
        hdRot = [0.04, Math.sin(t * 0.6) * 0.06, -0.05];
        hpL = [-1.18, 0.04,  0.065]; knL = [2.62, 0, 0]; anL = [1.10, 0, -0.02];
        hpR = [-1.18, -0.04, -0.065]; knR = [2.62, 0, 0]; anR = [1.10, 0,  0.02];
        shL = [-0.46, 0, -0.10]; elL = [-0.64, 0,  0.28]; wrL = [0.08,  0.25, 0];
        shR = [-0.46, 0,  0.10]; elR = [-0.64, 0, -0.28]; wrR = [0.08, -0.25, 0];
      }
    } else if (this.currentPose === 'sit_floor') {
      hPos = [0, 0.112, -0.04];
      hRot = [-0.15, 0.06, 0];
      abRot = [0.08, 0, 0];
      chRot = [0.06 + breath * 0.015, -0.04, 0];
      hdRot = [0.05, Math.sin(t * 0.6) * 0.06, -0.05];
      hpL = [-2.05, 0.12, -0.14]; knL = [1.45, 0, 0]; anL = [0.75, 0, 0];
      hpR = [-2.05, -0.12, 0.14]; knR = [1.45, 0, 0]; anR = [0.75, 0, 0];
      shL = [0.50, 0, -0.26]; elL = [-0.10, 0, 0.04]; wrL = [0.85, 0, 0];
      shR = [0.50, 0,  0.26]; elR = [-0.10, 0, -0.04]; wrR = [0.85, 0, 0];
    } else if (this.currentPose === 'lie_back') {
      hPos = [0, 0.102, -0.14];
      hRot = [-1.52, 0, 0];
      abRot = [0.05, 0, 0];
      chRot = [0.06 + breath * 0.014, 0, 0];
      nkRot = [0.18, 0, 0];
      hdRot = [0.16, Math.sin(t * 0.5) * 0.07, 0.05];
      hpL = [-0.06, 0, -0.08]; knL = [0.10, 0, 0]; anL = [0.22, 0, 0];
      hpR = [-0.82, 0,  0.06]; knR = [1.52, 0, 0]; anR = [0.68, 0, 0];
      shL = [-0.10, 0, -0.42]; elL = [-0.28, 0, 0.12]; wrL = [0, 0.3, 0];
      shR = [-0.22, 0,  2.32]; elR = [-0.95, 0, -0.65]; wrR = [0, -0.2, 0];
    } else if (this.currentPose === 'lie_side') {
      hPos = [0.06, 0.145, 0];
      hRot = [0, 0.06, -1.42];
      abRot = [0, 0, 0.24];
      chRot = [breath * 0.015, 0, 0.34];
      nkRot = [0, 0, 0.28];
      hdRot = [0.04, -0.06 + Math.sin(t * 0.55) * 0.05, 0.34];
      shR = [-0.16, 0, 1.32]; elR = [-1.25, 0, -0.45]; wrR = [0, 0, -0.2];
      shL = [0.08, 0, -0.14]; elL = [-0.52, 0, 0.36]; wrL = [0, 0.2, 0];
      hpL = [-0.42, 0, -0.08]; knL = [0.76, 0, 0]; anL = [0.25, 0, 0];
      hpR = [-0.18, 0,  0.10]; knR = [0.36, 0, 0]; anR = [0.20, 0, 0];
    } else if (this.currentPose === 'stretch') {
      const s = Math.sin(t * 1.4) * 0.08;
      hPos = [0, 0.955 + breath * 0.006, 0];
      abRot = [-0.08, 0, 0];
      chRot = [-0.14 + s * 0.4, 0, 0];
      hdRot = [-0.12, 0, s];
      shL = [-0.18, 0, -2.72 + s]; elL = [-0.26, 0, 0.14]; wrL = [0, 0, 0.2];
      shR = [-0.18, 0,  2.72 - s]; elR = [-0.26, 0, -0.14]; wrR = [0, 0, -0.2];
      hpL = [0.04, 0, 0.04]; knL = [0.02, 0, 0];
      hpR = [0.04, 0, -0.04]; knR = [0.02, 0, 0];
    } else if (this.currentPose === 'model') {
      hPos = [-0.03, 0.940 + breath * 0.003, 0];
      hRot = [0, -0.28, 0.10];
      abRot = [0, 0.10, -0.08];
      chRot = [-0.04, 0.18, -0.06];
      hdRot = [0.03, 0.08, 0.09];
      shL = [0.12, 0, -0.68]; elL = [-0.32, 0, 1.38]; wrL = [0, 0.4, 0.3];
      shR = [0.05, 0,  0.16]; elR = [-0.18, 0, -0.08];
      hpL = [0.04, 0, -0.07]; knL = [0.02, 0, 0]; anL = [-0.04, 0, -0.03];
      hpR = [-0.20, 0.16, -0.06]; knR = [0.22, 0, 0]; anR = [0.02, 0, 0.04];
    } else if (this.currentPose === 'shy') {
      hPos = [0, 0.938 + breath * 0.003, 0];
      hRot = [0, 0.10, Math.sin(t * 1.6) * 0.02];
      chRot = [0.06, -0.06, 0];
      hdRot = [0.14, -0.08, 0.12];
      shL = [-0.42, 0, -0.06]; elL = [-0.88, 0, 0.42]; wrL = [0, 0.4, 0];
      shR = [-0.42, 0,  0.06]; elR = [-0.88, 0, -0.42]; wrR = [0, -0.4, 0];
      hpL = [0.02, -0.18, 0.05]; knL = [0.08, 0, 0]; anL = [-0.08, 0, -0.05];
      hpR = [0.02,  0.18, -0.05]; knR = [0.08, 0, 0]; anR = [-0.08, 0, 0.05];
    } else if (this.currentPose === 'bow') {
      hPos = [0, 0.935, -0.04];
      abRot = [0.18, 0, 0];
      chRot = [0.42, 0, 0];
      hdRot = [0.12, 0, 0];
      shL = [-0.36, 0, 0.02]; elL = [-0.55, 0, 0.36];
      shR = [-0.36, 0, -0.02]; elR = [-0.55, 0, -0.36];
    }

    // 머리 쓰다듬기 고개 끄덕임 오버레이
    if (this.headNodTimer > 0) {
      this.headNodTimer = Math.max(0, this.headNodTimer - dt);
      const nodPhase = (0.9 - this.headNodTimer) / 0.9;
      hdRot[0] += Math.sin(nodPhase * Math.PI * 4) * 0.16 * (1 - nodPhase * 0.4);
    }

    // 부위별 즉각 움찔(Flinch) 물리 반사 오버레이 (순간 충격 -> 탄성 감쇠)
    if (this.flinchTimer > 0) {
      this.flinchTimer = Math.max(0, this.flinchTimer - dt);
      const fp = 1 - this.flinchTimer / Math.max(0.01, this.flinchDuration);
      // 빠르게 튀어 올랐다가 부드럽게 풀리는 탄성 곡선
      const kick = Math.sin(Math.pow(fp, 0.55) * Math.PI);
      const s = this.flinchSide;

      if (this.flinchType === 'waist') {
        // 허리 간지럼 움찔: 몸 쏙 움츠리며 어깨 바짝 올리고 팔꿈치 모음
        hPos[1] += 0.024 * kick;
        hPos[0] += s * 0.032 * kick;
        abRot[0] += 0.20 * kick;
        abRot[2] += s * 0.14 * kick;
        chRot[0] += 0.16 * kick;
        chRot[1] -= s * 0.18 * kick;
        hdRot[0] -= 0.18 * kick;
        hdRot[2] -= s * 0.22 * kick;
        shL[0] -= 0.42 * kick; shL[2] += 0.18 * kick; elL[0] -= 0.72 * kick; elL[2] += 0.36 * kick;
        shR[0] -= 0.42 * kick; shR[2] -= 0.18 * kick; elR[0] -= 0.72 * kick; elR[2] -= 0.36 * kick;
      } else if (this.flinchType === 'face') {
        // 볼/얼굴 콕 움찔: 고개 살짝 뒤로 피하며 양손이 얼굴 근처로 깜짝 올라옴
        hPos[2] -= 0.035 * kick;
        chRot[0] -= 0.10 * kick;
        hdRot[0] -= 0.20 * kick;
        hdRot[1] += s * 0.28 * kick;
        hdRot[2] -= s * 0.22 * kick;
        shL[0] -= 0.55 * kick; elL[0] -= 0.95 * kick;
        shR[0] -= 0.55 * kick; elR[0] -= 0.95 * kick;
      } else if (this.flinchType === 'arm') {
        // 어깨/팔 톡 움찔: 어깨 들썩 + 상체 살짝 돌아봄
        hPos[1] += 0.014 * kick;
        chRot[1] += s * 0.22 * kick;
        hdRot[1] += s * 0.26 * kick;
        hdRot[2] += s * 0.14 * kick;
        shR[2] += 0.38 * kick; elR[0] -= 0.42 * kick;
        shL[2] -= 0.28 * kick; elL[0] -= 0.32 * kick;
      } else if (this.flinchType === 'hand') {
        // 손 터치: 반갑게 손 살짝 들어올리며 상체 앞으로 기울임
        chRot[0] += 0.09 * kick;
        hdRot[0] += 0.08 * kick;
        hdRot[2] -= 0.12 * kick;
        shR[0] -= 0.65 * kick; shR[2] += 0.32 * kick; elR[0] -= 0.55 * kick;
      } else if (this.flinchType === 'head') {
        // 머리 쓰다듬기: 기분 좋게 어깨 힘 빠지며 살짝 고개 숙임
        hPos[1] -= 0.012 * kick;
        chRot[0] += 0.06 * kick;
        hdRot[0] += 0.18 * kick;
        hdRot[2] += s * 0.14 * kick;
      } else if (this.flinchType === 'legs') {
        // 다리 터치: 간지럽고 깜짝 놀라 한쪽 무릎·발끝 살짝 들썩 & 체중 이동
        hPos[1] += 0.014 * kick;
        hPos[0] -= s * 0.028 * kick;
        hRot[2] -= s * 0.08 * kick;
        chRot[0] += 0.12 * kick;
        hdRot[0] += 0.14 * kick;
        hdRot[2] -= s * 0.15 * kick;
        if (s < 0) {
          hpL[0] -= 0.28 * kick; knL[0] += 0.52 * kick; anL[0] -= 0.24 * kick;
        } else {
          hpR[0] -= 0.28 * kick; knR[0] += 0.52 * kick; anR[0] -= 0.24 * kick;
        }
        shL[0] -= 0.22 * kick;
        shR[0] -= 0.22 * kick;
      }
    }

    // 절차적 감정 마이크로 모션 오버레이 (고개 갸웃 · 비비기 · 수줍음 · 간지럼 등)
    if (this.microMotionTimer > 0) {
      this.microMotionTimer = Math.max(0, this.microMotionTimer - dt);
      const mp = 1 - this.microMotionTimer / Math.max(0.01, this.microMotionDuration);
      const env = Math.sin(mp * Math.PI);
      const ms = this.microMotionSide;

      if (this.microMotionType === 'head_tilt') {
        hdRot[2] += ms * 0.24 * env;
        hdRot[0] += 0.06 * env;
        nkRot[2] += ms * 0.08 * env;
      } else if (this.microMotionType === 'nuzzle') {
        const rock = Math.sin(mp * Math.PI * 3);
        hdRot[0] += 0.12 * env;
        hdRot[2] += (0.16 * ms + rock * 0.14) * env;
        chRot[2] += 0.06 * ms * env;
        hPos[1] -= 0.008 * env;
      } else if (this.microMotionType === 'shy_avert') {
        hdRot[1] -= ms * 0.30 * env;
        hdRot[0] += 0.12 * env;
        chRot[1] -= ms * 0.10 * env;
        shL[2] += 0.10 * env;
        shR[2] -= 0.10 * env;
      } else if (this.microMotionType === 'tickle_squirm') {
        const wriggle = Math.sin(mp * Math.PI * 5);
        abRot[2] += wriggle * 0.10 * env;
        chRot[1] += wriggle * 0.14 * env;
        hdRot[2] -= wriggle * 0.15 * env;
        shL[0] -= 0.26 * env; shR[0] -= 0.26 * env;
        knL[0] += Math.max(0, wriggle) * 0.16 * env;
        knR[0] += Math.max(0, -wriggle) * 0.16 * env;
      } else if (this.microMotionType === 'happy_nod') {
        const nod = Math.sin(mp * Math.PI * 4);
        hdRot[0] += Math.max(0, nod) * 0.16 * env;
        hPos[1] += Math.abs(nod) * 0.008 * env;
      } else if (this.microMotionType === 'playful_sway') {
        const sw = Math.sin(mp * Math.PI * 3);
        hPos[0] += sw * 0.025 * env;
        hRot[2] += sw * 0.06 * env;
        chRot[1] -= sw * 0.12 * env;
        hdRot[2] -= sw * 0.14 * env;
      } else if (this.microMotionType === 'leg_kick_soft') {
        const kick = Math.sin(mp * Math.PI * 2);
        hPos[0] -= ms * 0.025 * env;
        hRot[2] -= ms * 0.06 * env;
        if (ms < 0) {
          hpL[0] -= 0.18 * env; knL[0] += 0.34 * env; anL[0] += kick * 0.22 * env;
        } else {
          hpR[0] -= 0.18 * env; knR[0] += 0.34 * env; anR[0] += kick * 0.22 * env;
        }
      }
    }

    // 실시간 쓰담쓰담(Petting) 진행 중 반응 (손길 방향 따라 고개/목 탄성 기울임 + 점진적 홍조)
    let petBlushBoost = 0;
    let petEyeCloseBoost = 0;
    let petSmileBoost = 0;
    if (this.petState && this.petState.active) {
      this.petDuration = Math.min(4.0, this.petDuration + dt);
      this.petBlushLevel = clamp(this.petDuration / 2.5, 0, 1);

      const kp = 1 - Math.exp(-12.0 * dt);
      const inten = this.petState.intensity;
      const dxScaled = clamp(this.petState.dx * 0.12, -0.40, 0.40);
      const dyScaled = clamp(this.petState.dy * 0.12, -0.32, 0.32);

      // 탄성 반동 스프링 업데이트 (SpringBone 머리카락 흔들림 유도)
      const springForceX = (dxScaled - this.petSmoothDx) * 26.0 - this.petSpringVelX * 7.5;
      const springForceY = (dyScaled - this.petSmoothDy) * 26.0 - this.petSpringVelY * 7.5;
      this.petSpringVelX += springForceX * dt;
      this.petSpringVelY += springForceY * dt;
      this.petSmoothDx = damp(this.petSmoothDx, dxScaled + this.petSpringVelX * 0.06, kp);
      this.petSmoothDy = damp(this.petSmoothDy, dyScaled + this.petSpringVelY * 0.06, kp);

      const wave = Math.sin(t * 7.0) * 0.055 * inten;
      petBlushBoost = 0.72 * this.petBlushLevel;
      petEyeCloseBoost = 0.56 * inten;
      petSmileBoost = 0.35 * inten;

      if (this.petState.part === 'head' || this.petState.part === 'face') {
        nkRot[2] += (this.petSmoothDx * 0.32 + wave * 0.45);
        nkRot[0] += 0.04 * inten + this.petSmoothDy * 0.16;
        hdRot[2] += (this.petSmoothDx * 0.68 + wave);
        hdRot[0] += 0.09 * inten + this.petSmoothDy * 0.34;
        hdRot[1] += this.petSmoothDx * 0.24;
        chRot[2] += this.petSmoothDx * 0.16;
      } else if (this.petState.part === 'legs') {
        hPos[0] += this.petSmoothDx * 0.055 + wave * 0.35;
        hRot[2] += this.petSmoothDx * 0.16;
        abRot[1] -= this.petSmoothDx * 0.22;
        knL[0] += Math.max(0, -this.petSmoothDx) * 0.28 + 0.06 * inten;
        knR[0] += Math.max(0,  this.petSmoothDx) * 0.28 + 0.06 * inten;
        hdRot[0] += 0.10 * inten;
        hdRot[2] -= this.petSmoothDx * 0.26;
      } else {
        chRot[1] += this.petSmoothDx * 0.36;
        chRot[2] += this.petSmoothDx * 0.18 + wave * 0.6;
        hdRot[1] += this.petSmoothDx * 0.24;
        hdRot[2] -= this.petSmoothDx * 0.20;
      }
    } else {
      this.petDuration = Math.max(0, this.petDuration - dt * 1.1);
      this.petBlushLevel = Math.max(0, this.petBlushLevel - dt / 2.2);
      this.petSpringVelX = damp(this.petSpringVelX, 0, k);
      this.petSpringVelY = damp(this.petSpringVelY, 0, k);
      this.petSmoothDx = damp(this.petSmoothDx, 0, k);
      this.petSmoothDy = damp(this.petSmoothDy, 0, k);
      petBlushBoost = 0.55 * this.petBlushLevel;
    }

    // 10-B. 문맥 표현 제스처 16종 오버레이 (검색/생각 중, 경청, 설명, 공감, 응원 등)
    if (this.activeGesture && !this.activeMotion && this.flinchTimer <= 0) {
      this.gestureElapsed += dt;
      const gDur = Math.max(0.8, this.gestureDuration);
      const gp = this.gestureLoop
        ? ((this.gestureElapsed % gDur) / gDur)
        : clamp(this.gestureElapsed / gDur, 0, 1);
      const genv = this.gestureLoop
        ? Math.min(1, this.gestureElapsed / 0.35)
        : (gp < 0.18 ? Math.sin((gp / 0.18) * (Math.PI / 2)) : (gp > 0.78 ? Math.sin(((1 - gp) / 0.22) * (Math.PI / 2)) : 1));
      const g = this.activeGesture;

      if (g === 'thinking_search') {
        // 정보 검색·생각 중 전용 포즈 (손가락 턱 괴기 + 시선 상단 이동)
        hdRot[0] = -0.10 * genv;
        hdRot[1] = Math.sin(t * 1.1) * 0.10 * genv;
        hdRot[2] = 0.16 * genv;
        nkRot[2] = 0.06 * genv;
        shR = [-0.78 * genv, 0.14 * genv, 0.26 * genv];
        elR = [-1.52 * genv, 0, -0.34 * genv];
        wrR = [0.22 * genv, -0.32 * genv, 0];
        shL = [-0.28 * genv, 0, -0.10];
        elL = [-0.75 * genv, 0, 0.42 * genv];
        idleLookX += 0.0022 * genv;
        idleLookY += 0.0028 * genv;
      } else if (g === 'listening') {
        // 음성 입력 중 경청 포즈 (상체 살짝 기울이고 고개 갸웃)
        abRot[0] += 0.06 * genv;
        chRot[0] += 0.08 * genv;
        hdRot[2] += 0.14 * genv;
        hdRot[0] += 0.04 * genv;
        shL = [-0.24 * genv, 0, -0.10];
        elL = [-0.62 * genv, 0, 0.30 * genv];
        shR = [-0.24 * genv, 0,  0.10];
        elR = [-0.62 * genv, 0, -0.30 * genv];
      } else if (g === 'greeting_wave') {
        shR = [-0.28 * genv, 0.10 * genv, 0.15 + 2.05 * genv];
        elR = [-0.20 * genv, 0, -0.48 * genv + Math.sin(t * 7.4) * 0.30 * genv];
        wrR = [0, -0.35 * genv, Math.sin(t * 7.4) * 0.20 * genv];
        hdRot[2] -= 0.10 * genv;
      } else if (g === 'agree_nod') {
        const nod = Math.sin(gp * Math.PI * 4) * genv;
        hdRot[0] += Math.max(0, nod) * 0.22;
        nkRot[0] += Math.max(0, nod) * 0.08;
      } else if (g === 'curious_tilt') {
        hdRot[2] += 0.24 * genv;
        nkRot[2] += 0.08 * genv;
        shR = [-0.36 * genv, 0, 0.22 * genv];
        elR = [-0.88 * genv, 0, -0.22 * genv];
      } else if (g === 'welcome_hands') {
        chRot[0] += 0.06 * genv;
        shL = [-0.46 * genv, 0, -0.12];
        elL = [-1.05 * genv, 0, 0.48 * genv];
        shR = [-0.46 * genv, 0,  0.12];
        elR = [-1.05 * genv, 0, -0.48 * genv];
      } else if (g === 'explain_one_hand') {
        const beat = Math.sin(t * 4.5) * 0.10 * genv;
        shR = [-0.48 * genv + beat, 0.08 * genv, 0.32 * genv];
        elR = [-0.96 * genv, 0, -0.18 * genv];
        wrR = [0.15 * genv, -0.40 * genv, beat];
        hdRot[1] += 0.08 * genv;
      } else if (g === 'emphasize_both') {
        const beat = Math.sin(t * 4.2) * 0.08 * genv;
        shL = [-0.42 * genv + beat, -0.08 * genv, -0.38 * genv];
        elL = [-0.82 * genv, 0, 0.16 * genv];
        shR = [-0.42 * genv - beat,  0.08 * genv,  0.38 * genv];
        elR = [-0.82 * genv, 0, -0.16 * genv];
      } else if (g === 'heart_chest') {
        chRot[0] += 0.05 * genv;
        hdRot[2] += 0.12 * genv;
        shR = [-0.56 * genv, 0.15 * genv, 0.14 * genv];
        elR = [-1.35 * genv, 0, -0.58 * genv];
        shL = [-0.30 * genv, 0, -0.10];
        elL = [-0.72 * genv, 0, 0.35 * genv];
      } else if (g === 'cover_laugh') {
        hdRot[0] += 0.08 * genv;
        hdRot[2] += 0.14 * genv;
        shR = [-0.82 * genv, 0.18 * genv, 0.24 * genv];
        elR = [-1.58 * genv, 0, -0.42 * genv];
      } else if (g === 'pout_arms') {
        hRot[1] -= 0.14 * genv;
        hdRot[1] += 0.22 * genv;
        hdRot[2] -= 0.10 * genv;
        shL = [-0.48 * genv, 0, -0.06];
        elL = [-1.22 * genv, 0, 0.66 * genv];
        shR = [-0.44 * genv, 0,  0.06];
        elR = [-1.16 * genv, 0, -0.64 * genv];
      } else if (g === 'surprise_lean') {
        hPos[2] -= 0.04 * genv;
        chRot[0] -= 0.12 * genv;
        hdRot[0] -= 0.12 * genv;
        shL = [-0.54 * genv, 0, -0.26 * genv];
        elL = [-1.12 * genv, 0, 0.22 * genv];
        shR = [-0.54 * genv, 0,  0.26 * genv];
        elR = [-1.12 * genv, 0, -0.22 * genv];
      } else if (g === 'clap_cheer') {
        const clap = Math.abs(Math.sin(t * 9.0)) * genv;
        hPos[1] += clap * 0.012;
        shL = [-0.55 * genv, 0, -0.14];
        elL = [-1.15 * genv, 0, (0.48 + clap * 0.22) * genv];
        shR = [-0.55 * genv, 0,  0.14];
        elR = [-1.15 * genv, 0, -(0.48 + clap * 0.22) * genv];
      } else if (g === 'thumbs_up') {
        shR = [-0.66 * genv, 0.08 * genv, 0.32 * genv];
        elR = [-1.05 * genv, 0, -0.18 * genv];
        wrR = [0.15 * genv, -0.50 * genv, 0.12 * genv];
        hdRot[2] -= 0.10 * genv;
      } else if (g === 'sigh_comfort') {
        hPos[1] -= 0.010 * genv;
        chRot[0] += 0.10 * genv;
        hdRot[0] += 0.14 * genv;
        shL[2] += 0.06 * genv;
        shR[2] -= 0.06 * genv;
      } else if (g === 'confident_pose') {
        chRot[0] -= 0.08 * genv;
        shL = [0.10 * genv, 0, -0.15 - 0.50 * genv];
        elL = [-0.28 * genv, 0, 1.22 * genv];
        shR = [-0.36 * genv, 0, 0.42 * genv];
        elR = [-0.62 * genv, 0, -0.18 * genv];
      }

      if (!this.gestureLoop && this.gestureElapsed >= gDur) {
        this.activeGesture = null;
        this.gestureElapsed = 0;
      }
    }

    // 10-C. 발화 중 억양/음절 연동 미세 상체·머리·손목 제스처 + 시선 사카드
    if (this.isTalking && !this.activeMotion) {
      const talkCadence = Math.sin(t * 5.2);
      const talkAccent = Math.sin(t * 2.7 + 0.8);
      hdRot[0] += talkCadence * 0.035;
      hdRot[2] += talkAccent * 0.04;
      chRot[0] += talkAccent * 0.022;
      wrR[0] += talkCadence * 0.08;
      wrL[0] -= talkCadence * 0.06;
    }

    this._nextSaccade -= dt;
    if (this._nextSaccade <= 0) {
      this._saccadeX = (Math.random() - 0.5) * 0.0024;
      this._saccadeY = (Math.random() - 0.5) * 0.0014;
      this._nextSaccade = 1.4 + Math.random() * 2.6;
    }
    idleLookX += this._saccadeX;
    idleLookY += this._saccadeY;

    // 10-D. 해부학적 관절 각도 안전 클램핑 (팔·어깨 메쉬 뚫림 및 기괴한 꺾임 원천 차단)
    hdRot[0] = clamp(hdRot[0], -0.48, 0.52);
    hdRot[1] = clamp(hdRot[1], -0.68, 0.68);
    hdRot[2] = clamp(hdRot[2], -0.42, 0.42);
    nkRot[0] = clamp(nkRot[0], -0.32, 0.36);
    nkRot[1] = clamp(nkRot[1], -0.38, 0.38);
    nkRot[2] = clamp(nkRot[2], -0.28, 0.28);
    elL[0] = clamp(elL[0], -2.25, 0.08);
    elR[0] = clamp(elR[0], -2.25, 0.08);

    // 11-A. 저자세(앉기/눕기) <-> 서기/모션 전환 시 Cubic Ease-In-Out + 단계적 기립 시퀀스
    if (this.poseTransitionActive && this.poseSnapStart && this.flinchTimer <= 0) {
      this.poseTransitionElapsed += dt;
      const u = clamp(this.poseTransitionElapsed / this.poseTransitionDuration, 0, 1);
      const isStandUp = this.poseTransitionDirection === 'stand_up';
      const tUpper = isStandUp
        ? easeInOutCubic(clamp(u / 0.75, 0, 1))
        : easeInOutCubic(u);
      const tLower = isStandUp
        ? easeInOutCubic(clamp((u - 0.15) / 0.85, 0, 1))
        : easeInOutCubic(u);

      const s0 = this.poseSnapStart;
      hPos = lerpArr3(s0.hPos, hPos, tLower);
      hRot = lerpArr3(s0.hRot, hRot, tLower);
      hpL = lerpArr3(s0.hpL, hpL, tLower);
      knL = lerpArr3(s0.knL, knL, tLower);
      anL = lerpArr3(s0.anL, anL, tLower);
      hpR = lerpArr3(s0.hpR, hpR, tLower);
      knR = lerpArr3(s0.knR, knR, tLower);
      anR = lerpArr3(s0.anR, anR, tLower);

      abRot = lerpArr3(s0.abRot, abRot, tUpper);
      chRot = lerpArr3(s0.chRot, chRot, tUpper);
      nkRot = lerpArr3(s0.nkRot, nkRot, tUpper);
      hdRot = lerpArr3(s0.hdRot, hdRot, tUpper);
      shL = lerpArr3(s0.shL, shL, tUpper);
      elL = lerpArr3(s0.elL, elL, tUpper);
      wrL = lerpArr3(s0.wrL, wrL, tUpper);
      shR = lerpArr3(s0.shR, shR, tUpper);
      elR = lerpArr3(s0.elR, elR, tUpper);
      wrR = lerpArr3(s0.wrR, wrR, tUpper);

      rig.hips.position.set(hPos[0], hPos[1], hPos[2]);
      lerpRot(rig.hips, hRot, 1);
      lerpRot(rig.abdomen, abRot, 1);
      lerpRot(rig.chest, chRot, 1);
      lerpRot(rig.neck, nkRot, 1);
      lerpRot(rig.head, hdRot, 1);
      lerpRot(rig.shoulderL, shL, 1); lerpRot(rig.elbowL, elL, 1); lerpRot(rig.wristL, wrL, 1);
      lerpRot(rig.shoulderR, shR, 1); lerpRot(rig.elbowR, elR, 1); lerpRot(rig.wristR, wrR, 1);
      lerpRot(rig.hipL, hpL, 1); lerpRot(rig.kneeL, knL, 1); lerpRot(rig.ankleL, anL, 1);
      lerpRot(rig.hipR, hpR, 1); lerpRot(rig.kneeR, knR, 1); lerpRot(rig.ankleR, anR, 1);

      if (u >= 1) {
        this.poseTransitionActive = false;
        this.poseSnapStart = null;
      }
    } else {
      // 일반 관절 보간 적용 (움찔 반사 중에는 보간 속도를 빠르게 해 즉각적인 반응감 구현)
      const kPose = this.flinchTimer > 0 ? (1 - Math.exp(-16.0 * dt)) : k;
      rig.hips.position.x = damp(rig.hips.position.x, hPos[0], kPose);
      rig.hips.position.y = damp(rig.hips.position.y, hPos[1], kPose);
      rig.hips.position.z = damp(rig.hips.position.z, hPos[2], kPose);
      lerpRot(rig.hips, hRot, kPose);
      lerpRot(rig.abdomen, abRot, kPose);
      lerpRot(rig.chest, chRot, kPose);
      lerpRot(rig.neck, nkRot, kPose);
      lerpRot(rig.head, hdRot, kPose);

      lerpRot(rig.shoulderL, shL, kPose); lerpRot(rig.elbowL, elL, kPose); lerpRot(rig.wristL, wrL, kPose);
      lerpRot(rig.shoulderR, shR, kPose); lerpRot(rig.elbowR, elR, kPose); lerpRot(rig.wristR, wrR, kPose);
      lerpRot(rig.hipL, hpL, kPose); lerpRot(rig.kneeL, knL, kPose); lerpRot(rig.ankleL, anL, kPose);
      lerpRot(rig.hipR, hpR, kPose); lerpRot(rig.kneeR, knR, kPose); lerpRot(rig.ankleR, anR, kPose);
    }

    // Foot Lock 블렌드 가중치 계산 (idle 및 자율 대기 행동 중에만 1로 활성화)
    const wantFootLock = Boolean(
      !this.activeMotion &&
      this.currentPose === 'idle' &&
      !this.poseTransitionActive &&
      this.flinchType !== 'legs'
    );
    const kLock = wantFootLock ? (1 - Math.exp(-6.5 * dt)) : (1 - Math.exp(-14.0 * dt));
    this.footLockWeight = damp(this.footLockWeight, wantFootLock ? 1 : 0, kLock);

    // 12. 표정 + 자동 눈 깜빡임 + 실시간 립싱크 업데이트
    // 대기 중 기본(neutral) 표정일 때는 자율 행동의 미세 표정(미소/윙크 등)을 자연스럽게 연동
    const effectiveExpr = this.petState
      ? (this.petState.part === 'legs' ? 'ticklish' : (this.petState.part === 'waist' ? 'affectionate' : 'bliss'))
      : (this.currentPose === 'idle' && this.currentExpr === 'neutral' && this.idleExprOverride && !this.isTalking
        ? this.idleExprOverride
        : this.currentExpr);
    const ex = EXPR_TABLE[effectiveExpr] || EXPR_TABLE.neutral;

    this.blinkClock += dt;
    let blinkAmt = 0;
    if (this.blinkClock > this.nextBlink) {
      const p = (this.blinkClock - this.nextBlink) / 0.14;
      if (p < 1) {
        blinkAmt = Math.sin(p * Math.PI);
      } else {
        this.blinkClock = 0;
        this.nextBlink = 2.6 + Math.random() * 2.8;
      }
    }

    const blinkL = (effectiveExpr === 'happy' || effectiveExpr === 'bliss') ? 0 : blinkAmt;
    const blinkR = (effectiveExpr === 'happy' || effectiveExpr === 'bliss' || effectiveExpr === 'wink') ? 0 : blinkAmt;

    const targetUpL = THREE.MathUtils.clamp(THREE.MathUtils.lerp(ex.upL, 0.42, blinkL) + petEyeCloseBoost * 0.25, -0.62, 0.45);
    const targetUpR = THREE.MathUtils.clamp(THREE.MathUtils.lerp(ex.upR, 0.42, blinkR) + petEyeCloseBoost * 0.25, -0.62, 0.45);
    rig.face.upperLids[0].rotation.x = damp(rig.face.upperLids[0].rotation.x, targetUpL, kFace);
    rig.face.upperLids[1].rotation.x = damp(rig.face.upperLids[1].rotation.x, targetUpR, kFace);
    rig.face.lowerLids[0].rotation.x = damp(rig.face.lowerLids[0].rotation.x, ex.loL - petEyeCloseBoost * 0.12, kFace);
    rig.face.lowerLids[1].rotation.x = damp(rig.face.lowerLids[1].rotation.x, ex.loR - petEyeCloseBoost * 0.12, kFace);

    // 눈썹
    rig.face.brows[0].position.y = damp(rig.face.brows[0].position.y, ex.browY, kFace);
    rig.face.brows[1].position.y = damp(rig.face.brows[1].position.y, ex.browY, kFace);
    rig.face.brows[0].rotation.z = damp(rig.face.brows[0].rotation.z, -ex.browZ, kFace);
    rig.face.brows[1].rotation.z = damp(rig.face.brows[1].rotation.z,  ex.browZ, kFace);

    // 시선 미세 움직임 + 동공 반짝임 (자율 행동 및 쓰담쓰담 연동)
    const microLookX = ex.lookX + idleLookX + (this.petState ? this.petSmoothDx * 0.004 : 0) + Math.sin(t * 0.9) * 0.0008;
    const microLookY = ex.lookY + idleLookY;
    rig.face.irisGroups.forEach(ig => {
      ig.position.x = damp(ig.position.x, microLookX, kFace);
      ig.position.y = damp(ig.position.y, microLookY, kFace);
    });
    if (rig.face.shines) {
      const targetShine = (ex.shine || 1.0) + (this.petState ? 0.25 : 0);
      rig.face.shines.forEach(sh => {
        const sVal = damp(sh.scale.x, targetShine, kFace);
        sh.scale.set(sVal, sVal, 1);
      });
    }

    // 볼터치
    const targetBlush = Math.min(0.95, ex.blush + petBlushBoost);
    this.blushMat.opacity = damp(this.blushMat.opacity, targetBlush, k * 0.95);

    // 입 & 실시간 립싱크 (TTS 연동 규격과 동일)
    let talkPulse = 0;
    if (this.isTalking) {
      const wave =
        Math.sin(t * 15.5) * 0.5 +
        Math.sin(t * 23.0 + 1.2) * 0.3 +
        Math.sin(t * 7.8) * 0.2;
      talkPulse = Math.max(0, wave * 0.55 + 0.35);
    }
    const targetOpen = Math.min(1, Math.max(ex.mouthOpen, talkPulse * 0.78));
    const targetWidth = this.isTalking
      ? ex.width * (0.92 + Math.sin(t * 11.0) * 0.12)
      : ex.width;

    this.curOpen = damp(this.curOpen, targetOpen, kFace);
    this.curSmile = damp(this.curSmile, Math.min(1, ex.smile + petSmileBoost), kFace);
    this.curWidth = damp(this.curWidth, targetWidth, kFace);

    const m = rig.face.mouth;
    m.upperLip.position.y = 0.0032 + this.curOpen * 0.0032;
    m.lowerLip.position.y = -0.0032 - this.curOpen * 0.0082;
    m.upperLip.scale.x = this.curWidth;
    m.lowerLip.scale.x = this.curWidth * (1 - this.curOpen * 0.12);

    const cornerX = 0.0135 * this.curWidth;
    const cornerY = this.curSmile * 0.0048 - this.curOpen * 0.0012;
    m.cornerL.position.set(-cornerX, cornerY, 0.0018);
    m.cornerR.position.set( cornerX, cornerY, 0.0018);

    m.interior.visible = this.curOpen > 0.08;
    m.interior.scale.set(1.15 * this.curWidth, 0.15 + this.curOpen * 0.82, 0.55);
    m.interior.position.y = -this.curOpen * 0.0022;
    m.teeth.visible = this.curOpen > 0.22 && this.curSmile > 0.15;
    m.teeth.position.y = 0.0024 + this.curOpen * 0.0015;

    // 13. VRM 아바타 활성 시 18관절 드라이버 리그 -> 휴머노이드 본 리타겟팅 + 표정/시선/립싱크/SpringBone 갱신
    if (this.isVrmActive && this.vrm) {
      this._syncVrmFromDriverRig(dt, t, effectiveExpr, ex, blinkAmt, microLookX, microLookY, petEyeCloseBoost);
    }
  }

  /**
   * 18관절 드라이버 리그(this.rig) -> VRM 휴머노이드 정규화 본 실시간 리타겟팅
   * - 화면 좌우 정합: driver L(-X, 화면 좌측) <-> VRM right*, driver R(+X, 화면 우측) <-> VRM left*
   * - VRM 0.x(metaVersion==='0')는 rx, rz 부호 반전(axisSign=-1), ry 동일
   */
  _syncVrmFromDriverRig(dt, t, effectiveExpr, ex, blinkAmt, microLookX, microLookY, petEyeCloseBoost = 0) {
    const vrm = this.vrm;
    const b = this.vrmBones;
    const rig = this.rig;
    const s = this.vrmAxisSign;
    const scale = Math.max(0.01, this.vrmScale);
    const kExpr = 1 - Math.exp(-12.0 * dt);

    const copyDriverRot = (vrmBone, driverGroup, weight = 1.0) => {
      if (!vrmBone || !driverGroup) return;
      vrmBone.rotation.set(
        driverGroup.rotation.x * s * weight,
        driverGroup.rotation.y * weight,
        driverGroup.rotation.z * s * weight,
        'XYZ'
      );
    };

    // 1) 골반 위치(서기/앉기/눕기/점프/스쿼트) & 회전 동기화
    if (b.hips && rig.hips) {
      const dx = rig.hips.position.x;
      const dy = rig.hips.position.y - 0.945;
      const dz = rig.hips.position.z;
      b.hips.position.set(
        this.vrmRestHipsPos.x + (dx * s) / scale,
        this.vrmRestHipsPos.y + dy / scale,
        this.vrmRestHipsPos.z + (dz * s) / scale
      );
      copyDriverRot(b.hips, rig.hips, 1.0);
    }

    // 2) 척추 · 가슴 · 목 · 머리
    copyDriverRot(b.spine, rig.abdomen, 1.0);
    if (b.chest && b.upperChest) {
      copyDriverRot(b.chest, rig.chest, 0.62);
      copyDriverRot(b.upperChest, rig.chest, 0.38);
    } else {
      copyDriverRot(b.chest || b.upperChest, rig.chest, 1.0);
    }
    copyDriverRot(b.neck, rig.neck, 1.0);
    copyDriverRot(b.head, rig.head, 1.0);

    // 3) 어깨 (부모 공간 앞쪽 곱으로 T-포즈 해제 및 짐벌 꼬임 방지)
    // driver shoulderR(+X) -> VRM leftUpperArm, driver shoulderL(-X) -> VRM rightUpperArm
    if (b.leftUpperArm && rig.shoulderR) {
      this._eTmp.set(rig.shoulderR.rotation.x * s, rig.shoulderR.rotation.y, rig.shoulderR.rotation.z * s, 'XYZ');
      this._qDriver.setFromEuler(this._eTmp);
      b.leftUpperArm.quaternion.copy(this._qDriver).multiply(this._qArmDownLeft);
    }
    if (b.rightUpperArm && rig.shoulderL) {
      this._eTmp.set(rig.shoulderL.rotation.x * s, rig.shoulderL.rotation.y, rig.shoulderL.rotation.z * s, 'XYZ');
      this._qDriver.setFromEuler(this._eTmp);
      b.rightUpperArm.quaternion.copy(this._qDriver).multiply(this._qArmDownRight);
    }

    // 4) 팔꿈치 (T-포즈 로컬 Y축 굽힘: leftLowerArm ry = elR.rx, rightLowerArm ry = -elL.rx)
    if (b.leftLowerArm && rig.elbowR) {
      const bend = THREE.MathUtils.clamp(rig.elbowR.rotation.x, -2.4, 0.08);
      b.leftLowerArm.rotation.set(
        rig.elbowR.rotation.y * s,
        bend,
        rig.elbowR.rotation.z * s,
        'XYZ'
      );
    }
    if (b.rightLowerArm && rig.elbowL) {
      const bend = THREE.MathUtils.clamp(rig.elbowL.rotation.x, -2.4, 0.08);
      b.rightLowerArm.rotation.set(
        -rig.elbowL.rotation.y * s,
        -bend,
        rig.elbowL.rotation.z * s,
        'XYZ'
      );
    }

    // 5) 손목/손 (전완 T-포즈 로컬 축 정합)
    if (b.leftHand && rig.wristR) {
      b.leftHand.rotation.set(
        -rig.wristR.rotation.y * s,
        THREE.MathUtils.clamp(rig.wristR.rotation.x, -1.5, 1.5),
        rig.wristR.rotation.z * s,
        'XYZ'
      );
    }
    if (b.rightHand && rig.wristL) {
      b.rightHand.rotation.set(
        rig.wristL.rotation.y * s,
        -THREE.MathUtils.clamp(rig.wristL.rotation.x, -1.5, 1.5),
        rig.wristL.rotation.z * s,
        'XYZ'
      );
    }

    // 6) 다리 · 무릎 · 발목 (driver R(+X) -> VRM left*, driver L(-X) -> VRM right*)
    copyDriverRot(b.leftUpperLeg, rig.hipR, 1.0);
    copyDriverRot(b.rightUpperLeg, rig.hipL, 1.0);
    if (b.leftLowerLeg && rig.kneeR) {
      b.leftLowerLeg.rotation.set(
        Math.max(-0.05, rig.kneeR.rotation.x) * s,
        rig.kneeR.rotation.y,
        rig.kneeR.rotation.z * s,
        'XYZ'
      );
    }
    if (b.rightLowerLeg && rig.kneeL) {
      b.rightLowerLeg.rotation.set(
        Math.max(-0.05, rig.kneeL.rotation.x) * s,
        rig.kneeL.rotation.y,
        rig.kneeL.rotation.z * s,
        'XYZ'
      );
    }
    copyDriverRot(b.leftFoot, rig.ankleR, 1.0);
    copyDriverRot(b.rightFoot, rig.ankleL, 1.0);

    // 6-A) 대기 모드 발바닥 지면 고정 (Foot Lock: 2-Bone IK + 골반 기울기 상쇄)
    if (this.footLockWeight > 0.005) {
      vrm.scene.updateMatrixWorld(true);
      this._applyVrmFootLock();
    }

    // 7) VRM 표정 프리셋 + 쓰담쓰담 눈웃음·실눈·미세 진동·점진적 홍조 + 눈 깜빡임 + 다중 모음 립싱크
    const em = vrm.expressionManager;
    if (em) {
      const targetMap = { ...(VRM_EXPR_PRESETS[effectiveExpr] || {}) };
      const hasExpr = name => {
        try {
          return Boolean(em.getExpression(name));
        } catch {
          return false;
        }
      };

      // wink 시 blinkLeft 미지원 모델이면 blink: 0.4 폴백
      if (targetMap.blinkLeft && !hasExpr('blinkLeft')) {
        targetMap.blink = Math.max(targetMap.blink || 0, 0.4);
        delete targetMap.blinkLeft;
      }
      if (targetMap.blinkRight && !hasExpr('blinkRight')) {
        delete targetMap.blinkRight;
      }

      const isHeadPetting = Boolean(this.petState && this.petState.active && (this.petState.part === 'head' || this.petState.part === 'face'));
      if (isHeadPetting) {
        // 쓰담쓰담 눈웃음·실눈 + 저주파 sin 미세 파형(±0.06) + 점진적 홍조
        const inten = this.petState.intensity;
        const oscHappy = Math.sin(t * 3.2) * 0.06;
        const oscRelax = Math.cos(t * 2.5) * 0.05;
        targetMap.blink = clamp(0.38 + inten * 0.08 + Math.sin(t * 1.9) * 0.02, 0.32, 0.48);
        targetMap.happy = clamp(0.50 + inten * 0.12 + oscHappy, 0.45, 0.65);
        targetMap.relaxed = clamp(0.46 + inten * 0.10 + oscRelax, 0.40, 0.60);
      } else {
        if (petEyeCloseBoost > 0.05) {
          targetMap.blink = Math.max(targetMap.blink || 0, petEyeCloseBoost * 0.65);
        }
        // 자동 눈 깜빡임 (wink/sleepy/petting 시 간섭 방지)
        if (effectiveExpr !== 'wink' && effectiveExpr !== 'sleepy' && effectiveExpr !== 'happy' && effectiveExpr !== 'bliss') {
          targetMap.blink = Math.max(targetMap.blink || 0, blinkAmt);
        }
      }

      // 점진적 홍조 반영 (발견된 홍조 블렌드셰이프 또는 모프, 없을 시 relaxed/happy 온기 보정)
      if (this.petBlushLevel > 0.005) {
        const blushWeight = clamp(this.petBlushLevel * 0.85, 0, 0.95);
        if (this.vrmBlushExprNames.length > 0) {
          this.vrmBlushExprNames.forEach(bName => {
            targetMap[bName] = Math.max(targetMap[bName] || 0, blushWeight);
          });
        } else if (this.vrmBlushMorphs.length > 0) {
          this.vrmBlushMorphs.forEach(m => {
            m.influences[m.index] = damp(m.influences[m.index] || 0, blushWeight, kExpr);
          });
        } else if (!isHeadPetting) {
          targetMap.relaxed = Math.max(targetMap.relaxed || 0, blushWeight * 0.45);
          targetMap.happy = Math.max(targetMap.happy || 0, blushWeight * 0.25);
        }
      } else if (this.vrmBlushMorphs.length > 0) {
        this.vrmBlushMorphs.forEach(m => {
          m.influences[m.index] = damp(m.influences[m.index] || 0, 0, kExpr);
        });
      }

      // TTS 발화 시 다중 모음 블렌드셰이프 (aa, ih, ou, ee, oh) 부드러운 파형 구동
      if (this.isTalking) {
        const amp = THREE.MathUtils.clamp(this.curOpen * 1.15, 0, 0.88);
        const wAA = Math.max(0, Math.sin(t * 7.2) * 0.5 + 0.5);
        const wIH = Math.max(0, Math.sin(t * 9.4 + 1.3) * 0.5 + 0.35);
        const wOU = Math.max(0, Math.sin(t * 6.1 + 2.6) * 0.5 + 0.3);
        const wEE = Math.max(0, Math.sin(t * 8.3 + 4.0) * 0.5 + 0.25);
        const wOH = Math.max(0, Math.sin(t * 5.7 + 5.1) * 0.5 + 0.3);
        const sum = Math.max(0.001, wAA + wIH + wOU + wEE + wOH);
        targetMap.aa = (wAA / sum) * amp * 1.65;
        targetMap.ih = (wIH / sum) * amp * 1.35;
        targetMap.ou = (wOU / sum) * amp * 1.25;
        targetMap.ee = (wEE / sum) * amp * 1.20;
        targetMap.oh = (wOH / sum) * amp * 1.35;
      } else {
        for (let i = 0; i < VRM_VOWEL_KEYS.length; i++) {
          targetMap[VRM_VOWEL_KEYS[i]] = 0;
        }
      }

      const fastSpeed = 1 - Math.exp(-18.0 * dt);
      const managedKeys = this.vrmBlushExprNames.length > 0
        ? VRM_BASE_EXPR_KEYS.concat(this.vrmBlushExprNames)
        : VRM_BASE_EXPR_KEYS;
      for (let i = 0; i < managedKeys.length; i++) {
        const key = managedKeys[i];
        const goal = THREE.MathUtils.clamp(targetMap[key] || 0, 0, 1);
        const prev = this.vrmExprWeights[key] || 0;
        const speed = (VRM_VOWEL_SET.has(key) || key.startsWith('blink')) ? fastSpeed : kExpr;
        const next = damp(prev, goal, speed);
        this.vrmExprWeights[key] = next;
        try {
          em.setValue(key, next);
        } catch {
          // 모델에 해당 블렌드셰이프가 없으면 무시
        }
      }
    }

    // 8) 시선 추적 (쓰담쓰담 시 포인터 ndcX/ndcY 추적 + 평상시 카메라 방향 미세 시선 이동)
    if (vrm.lookAt && this.scene3d?.camera) {
      const camPos = this.scene3d.camera.position;
      if (this.petState && this.petState.active) {
        this._vTmp1.set(1, 0, 0).applyQuaternion(this.scene3d.camera.quaternion);
        this._vTmp2.set(0, 1, 0).applyQuaternion(this.scene3d.camera.quaternion);
        const ptrX = clamp(this.petState.ndcX || 0, -1, 1) * 1.45;
        const ptrY = clamp(this.petState.ndcY || 0, -1, 1) * 1.10;
        this._vTmp3.copy(camPos).addScaledVector(this._vTmp1, ptrX).addScaledVector(this._vTmp2, ptrY);
        this.vrmLookTarget.position.lerp(this._vTmp3, 1 - Math.exp(-12.0 * dt));
      } else {
        this._vTmp3.set(
          camPos.x + microLookX * 260,
          camPos.y + microLookY * 260,
          camPos.z
        );
        this.vrmLookTarget.position.lerp(this._vTmp3, 1 - Math.exp(-8.0 * dt));
      }
    }

    // 9) VRM 휴머노이드 · 표정 · SpringBone(머리카락/의상 물리) 최종 갱신 (dt 스파이크 클램핑)
    const safeDt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.05);
    vrm.update(safeDt);

    // 10) 저자세 다리·발 바닥 파묻힘 방지 (minWorldY >= 0.025m 클램프, 비진동 기준점 계산)
    const inLowPose = this.isLowPose() || this.currentPose === 'sit_chair';
    let targetLiftY = 0;
    if (inLowPose) {
      vrm.scene.updateMatrixWorld(true);
      let minWorldY = Infinity;
      for (let i = 0; i < GROUND_CHECK_BONES.length; i++) {
        const boneKey = GROUND_CHECK_BONES[i];
        const boneNode = b[boneKey] || vrm.humanoid?.getRawBoneNode(boneKey);
        if (!boneNode) continue;
        boneNode.getWorldPosition(this._vTmp1);
        if (Number.isFinite(this._vTmp1.y) && this._vTmp1.y < minWorldY) {
          minWorldY = this._vTmp1.y;
        }
      }
      if (Number.isFinite(minWorldY) && minWorldY < Infinity) {
        const unliftedMinY = minWorldY - this.vrmGroundLiftY;
        targetLiftY = Math.max(0, 0.025 - unliftedMinY);
      }
    }
    const prevLiftY = this.vrmGroundLiftY;
    const kLift = targetLiftY > this.vrmGroundLiftY
      ? (1 - Math.exp(-16.0 * dt))
      : (1 - Math.exp(-8.0 * dt));
    this.vrmGroundLiftY = damp(this.vrmGroundLiftY, targetLiftY, kLift);
    if (Math.abs(this.vrmGroundLiftY) < 0.0002 && targetLiftY === 0) {
      this.vrmGroundLiftY = 0;
    }
    const desiredY = this.vrmBaseGroundY + this.vrmGroundLiftY;
    if (Math.abs(vrm.scene.position.y - desiredY) > 1e-5 || prevLiftY !== this.vrmGroundLiftY) {
      vrm.scene.position.y = desiredY;
      vrm.scene.updateMatrixWorld(true);
    }
  }

  /**
   * 대기 모드 양발 지면 고정 (2-Bone Analytic IK + 골반 기울기 상쇄 + 과신전/NaN 방지)
   */
  _applyVrmFootLock() {
    const b = this.vrmBones;
    const w = clamp(this.footLockWeight, 0, 1);
    if (!b.hips || w <= 0.005) return;

    const s = this.vrmAxisSign;
    const hipsYaw = this.rig?.hips?.rotation?.y || 0;
    const qHipsWorld = this._qTmp1;
    b.hips.getWorldQuaternion(qHipsWorld);
    const qHipsInv = this._qTmp2.copy(qHipsWorld).invert();

    // 캐릭터 정면 기준 로컬 전방 벡터 (무릎이 해부학적 앞쪽으로만 굽히도록 방향 지정)
    const fwdWorld = this._vTmp6.set(Math.sin(hipsYaw) * s, 0, Math.cos(hipsYaw) * s).normalize();
    const poleWorld = this._vTmp7.set(Math.sin(hipsYaw), 0, Math.cos(hipsYaw)).normalize();

    const solveLeg = (upperBone, lowerBone, footBone, targetWorld, lens) => {
      if (!upperBone || !lowerBone || !footBone) return;
      const L1 = Math.max(0.18, lens.thigh);
      const L2 = Math.max(0.18, lens.shin);

      const qFkUpper = this._qTmp3.copy(upperBone.quaternion);
      const qFkLower = this._qTmp4.copy(lowerBone.quaternion);

      const pHip = upperBone.getWorldPosition(this._vTmp1);
      const toTarget = this._vTmp2.copy(targetWorld).sub(pHip);
      const rawDist = toTarget.length();
      if (!Number.isFinite(rawDist) || rawDist < 0.05) return;

      const minReach = Math.abs(L1 - L2) + 0.03;
      const maxReach = (L1 + L2) * 0.995; // 다리 과신전 방지 (99.5% 클램프)
      const d = clamp(rawDist, minReach, maxReach);
      const dir = toTarget.divideScalar(rawDist);

      const cosAlpha = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
      const alpha = Math.acos(cosAlpha);

      // 해부학적 정면(+Z) 무릎 극점 방향 계산 (dir에 직교)
      const bendNorm = this._vTmp3.copy(poleWorld).addScaledVector(dir, -poleWorld.dot(dir));
      if (bendNorm.lengthSq() < 1e-6) {
        bendNorm.set(0, 0, 1);
      } else {
        bendNorm.normalize();
      }

      // 허벅지 & 정강이 목표 월드 방향 (사전 할당 스크래치 벡터 재사용 — 힙 할당 0건)
      const thighDir = this._vTmp4.copy(dir).multiplyScalar(Math.cos(alpha)).addScaledVector(bendNorm, Math.sin(alpha)).normalize();
      const pKnee = this._vTmp5.copy(pHip).addScaledVector(thighDir, L1);
      const pFootClamped = this._vIkFootClamped.copy(pHip).addScaledVector(dir, d);
      const shinDir = this._vIkShinDir.copy(pFootClamped).sub(pKnee).normalize();

      const buildBoneWorldQuat = (downVec, outQuat) => {
        const upAxis = this._vIkUp.copy(downVec).negate().normalize();
        const rightAxis = this._vIkRight.crossVectors(upAxis, fwdWorld);
        if (rightAxis.lengthSq() < 1e-6) {
          rightAxis.set(s, 0, 0);
        } else {
          rightAxis.normalize();
        }
        const fwdAxis = this._vIkFwd.crossVectors(rightAxis, upAxis).normalize();
        this._mTmp1.makeBasis(rightAxis, upAxis, fwdAxis);
        outQuat.setFromRotationMatrix(this._mTmp1);
        return outQuat;
      };

      const qUpperWorld = buildBoneWorldQuat(thighDir, this._qIkUpperW);
      const qLowerWorld = buildBoneWorldQuat(shinDir, this._qIkLowerW);
      const qFootWorld = buildBoneWorldQuat(this._vIkDown, this._qIkFootW);

      const qIkUpper = this._qIkUpper.copy(qHipsInv).multiply(qUpperWorld);
      const qIkLower = this._qIkLower.copy(this._qInvTmp.copy(qUpperWorld).invert()).multiply(qLowerWorld);
      const qIkFoot = this._qIkFoot.copy(this._qInvTmp.copy(qLowerWorld).invert()).multiply(qFootWorld);

      const isValidQuat = q =>
        Number.isFinite(q.x) && Number.isFinite(q.y) && Number.isFinite(q.z) && Number.isFinite(q.w);

      if (isValidQuat(qIkUpper) && isValidQuat(qIkLower) && isValidQuat(qIkFoot)) {
        upperBone.quaternion.slerpQuaternions(qFkUpper, qIkUpper, w);
        lowerBone.quaternion.slerpQuaternions(qFkLower, qIkLower, w);
        const qFkFoot = this._qFkFoot.copy(footBone.quaternion);
        footBone.quaternion.slerpQuaternions(qFkFoot, qIkFoot, w);
      }
    };

    solveLeg(b.leftUpperLeg, b.leftLowerLeg, b.leftFoot, this.vrmRestFootWorldL, this.vrmLegLenL);
    solveLeg(b.rightUpperLeg, b.rightLowerLeg, b.rightFoot, this.vrmRestFootWorldR, this.vrmLegLenR);
  }
}
