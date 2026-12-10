/**
 * SEHEE-3D 3D 씬 매니저 (sample.html 씬·조명·링·스툴·블룸·카메라 100% 보존)
 * + 무드 조명 4종(스튜디오 낮 / 노을 / 야경 / 네온)
 * + AR 후면 카메라 배경 토글
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { MOOD_PRESETS, CAMERA_FRAMING } from './config.js';

const damp = (cur, target, k) => cur + (target - cur) * k;

export class Scene3D {
  constructor(container) {
    this.container = container;
    this.bloomEnabled = false;
    this.composer = null;
    this.bloomPass = null;
    this.currentMood = 'day';
    this.arEnabled = false;
    this.arStream = null;
    this.arVideoEl = null;

    this.currentCamMode = 'full';
    this.cameraLocked = false;
    this.camLerpActive = false;
    this.camGoalPos = new THREE.Vector3(0.26, 1.18, 3.2);
    this.camGoalTarget = new THREE.Vector3(0, 0.88, 0);
    this._tmpHeadPos = new THREE.Vector3();
    this._tmpHipsPos = new THREE.Vector3();

    this.clock = new THREE.Clock();
    this._rafId = null;
    this._contextLost = false;
    this._onFrame = null;
    this._lastFrameMs = performance.now();
    this._elapsedSec = 0;

    this._initScene();
    this._initLights();
    this._initStage();
    this._bindResize();
    this._bindLifecycleEvents();
  }

  _getViewportSize() {
    const rect = this.container.getBoundingClientRect();
    const w = Math.round(rect.width) || this.container.clientWidth || window.innerWidth || document.documentElement.clientWidth;
    let h = Math.round(rect.height) || this.container.clientHeight || window.innerHeight || document.documentElement.clientHeight;

    const isIOSStandalone =
      window.navigator.standalone === true ||
      (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches);
    if (isIOSStandalone) {
      const physH = window.innerWidth < window.innerHeight
        ? Math.max(window.screen.height, window.screen.width)
        : Math.min(window.screen.height, window.screen.width);
      h = Math.max(this.container.clientHeight || 0, window.innerHeight || 0, physH || 0, h);
    }

    return { w: Math.max(1, w), h: Math.max(1, h) };
  }

  _initScene() {
    // 1. 씬 · 경량 최적화 렌더러 · 선택적 블룸 (sample.html 동일 설정 + AR용 alpha:true)
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0f1014);
    this.scene.fog = new THREE.FogExp2(0x0f1014, 0.12);

    const { w, h } = this._getViewportSize();
    const aspect = w / h;

    this.camera = new THREE.PerspectiveCamera(34, aspect, 0.05, 35);
    const initFrame = this._computeFullFraming('idle', false, aspect);
    this.camera.position.copy(initFrame.pos);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.renderer.setClearColor(0x0f1014, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.defaultEnvTex = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.defaultEnvTex;
    this.scene.environmentIntensity = 0.42;
    this._panoramaCache = {};

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(initFrame.target);
    this.camGoalPos.copy(initFrame.pos);
    this.camGoalTarget.copy(initFrame.target);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.enablePan = false;
    this.controls.minDistance = 0.42;
    this.controls.maxDistance = 6.2;
    this.controls.maxPolarAngle = Math.PI * 0.505;

    // 시점 조작 분리: PC는 우클릭 드래그 회전(좌클릭은 쓰담쓰담/터치 전용), 모바일은 2손가락만 회전·줌
    this.controls.mouseButtons = {
      LEFT: null,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.ROTATE
    };
    if (THREE.TOUCH && THREE.TOUCH.DOLLY_ROTATE !== undefined) {
      this.controls.touches = {
        ONE: null,
        TWO: THREE.TOUCH.DOLLY_ROTATE
      };
    } else {
      this.controls.touches = { ONE: null, TWO: null };
      this._bindTwoFingerOrbitFallback();
    }

    this.renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());
    this.controls.update();

    this.controls.addEventListener('start', () => {
      this.camLerpActive = false;
    });
  }

  /**
   * THREE.TOUCH.DOLLY_ROTATE 미지원 시 2손가락 이동 평균 회전 + 핀치 줌 폴백
   */
  _bindTwoFingerOrbitFallback() {
    const dom = this.renderer.domElement;
    let prevMid = null;
    let prevDist = 0;
    const offset = new THREE.Vector3();
    const spherical = new THREE.Spherical();

    const getTwoInfo = touches => {
      const a = touches[0];
      const b = touches[1];
      return {
        midX: (a.clientX + b.clientX) * 0.5,
        midY: (a.clientY + b.clientY) * 0.5,
        dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
      };
    };

    dom.addEventListener('touchstart', e => {
      if (this.cameraLocked) return;
      if (e.touches.length === 2) {
        this.camLerpActive = false;
        const info = getTwoInfo(e.touches);
        prevMid = { x: info.midX, y: info.midY };
        prevDist = info.dist;
      } else {
        prevMid = null;
      }
    }, { passive: true });

    dom.addEventListener('touchmove', e => {
      if (this.cameraLocked) return;
      if (e.touches.length !== 2 || !prevMid) return;
      const info = getTwoInfo(e.touches);
      const dx = info.midX - prevMid.x;
      const dy = info.midY - prevMid.y;

      offset.copy(this.camera.position).sub(this.controls.target);
      spherical.setFromVector3(offset);

      const rotScale = (2 * Math.PI) / Math.max(320, dom.clientHeight || window.innerHeight);
      spherical.theta -= dx * rotScale * 0.9;
      spherical.phi = THREE.MathUtils.clamp(
        spherical.phi - dy * rotScale * 0.9,
        0.18,
        this.controls.maxPolarAngle
      );

      if (prevDist > 10 && info.dist > 10) {
        const zoomFactor = prevDist / info.dist;
        spherical.radius = THREE.MathUtils.clamp(
          spherical.radius * zoomFactor,
          this.controls.minDistance,
          this.controls.maxDistance
        );
      }

      offset.setFromSpherical(spherical);
      this.camera.position.copy(this.controls.target).add(offset);
      this.camera.lookAt(this.controls.target);

      prevMid = { x: info.midX, y: info.midY };
      prevDist = info.dist;
    }, { passive: true });

    dom.addEventListener('touchend', e => {
      if (e.touches.length < 2) {
        prevMid = null;
        prevDist = 0;
      }
    }, { passive: true });
  }

  _ensureComposer() {
    if (this.composer) return;
    const { w, h } = this._getViewportSize();
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.floor(w / 2), Math.floor(h / 2)),
      0.5,
      0.4,
      0.88
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
  }

  _initLights() {
    // 2. 3점 스튜디오 조명 (경량 1024 그림자 — sample.html 원본 유지)
    this.keyLight = new THREE.DirectionalLight(0xfff2e3, 2.3);
    this.keyLight.position.set(2.1, 3.3, 2.5);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 0.5;
    this.keyLight.shadow.camera.far = 9;
    this.keyLight.shadow.camera.left = -1.6;
    this.keyLight.shadow.camera.right = 1.6;
    this.keyLight.shadow.camera.top = 2.2;
    this.keyLight.shadow.camera.bottom = -0.6;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.015;
    this.scene.add(this.keyLight);

    this.fillLight = new THREE.DirectionalLight(0xc7d7f5, 0.65);
    this.fillLight.position.set(-2.5, 1.6, 1.4);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight(0xffcf87, 1.3);
    this.rimLight.position.set(-0.6, 2.4, -2.5);
    this.scene.add(this.rimLight);

    this.ringBounceLight = new THREE.PointLight(0xff9b3d, 0.85, 1.9, 1.8);
    this.ringBounceLight.position.set(0, 0.14, 0.1);
    this.scene.add(this.ringBounceLight);
    this.ringBounceBase = 0.82;
  }

  _createFloorGridTexture() {
    const s = 256;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#121318';
    ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = 'rgba(255,255,255,0.065)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, s - 2, s - 2);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(28, 28);
    return tex;
  }

  _createRingHaloTexture() {
    // 흰색 기반 알파 그라데이션을 사용해 무드별 haloColor가 탁해지지 않고 선명하게 발색되도록 보정
    const s = 256;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(128, 128, 70, 128, 128, 126);
    g.addColorStop(0.0, 'rgba(255,255,255,0)');
    g.addColorStop(0.44, 'rgba(255,255,255,0.34)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.72)');
    g.addColorStop(0.68, 'rgba(255,255,255,0.22)');
    g.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
    return new THREE.CanvasTexture(c);
  }

  _initStage() {
    // 3. 바닥 그리드 + 발광 링 (sample.html 원본 100% 보존)
    this.floor = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 18),
      new THREE.MeshStandardMaterial({
        map: this._createFloorGridTexture(),
        roughness: 0.72,
        metalness: 0.18
      })
    );
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.receiveShadow = true;
    this.scene.add(this.floor);

    this.glowRingMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.4, 1.55, 0.72)
    });
    this.glowRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.45, 0.0085, 12, 96),
      this.glowRingMat
    );
    this.glowRing.rotation.x = Math.PI / 2;
    this.glowRing.position.y = 0.008;
    this.scene.add(this.glowRing);

    this.ringHaloMat = new THREE.MeshBasicMaterial({
      map: this._createRingHaloTexture(),
      color: new THREE.Color(0xffb45a),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.ringHalo = new THREE.Mesh(
      new THREE.PlaneGeometry(1.22, 1.22),
      this.ringHaloMat
    );
    this.ringHalo.rotation.x = -Math.PI / 2;
    this.ringHalo.position.y = 0.002;
    this.scene.add(this.ringHalo);
  }

  setBloom(enabled) {
    this.bloomEnabled = Boolean(enabled);
    if (this.bloomEnabled) this._ensureComposer();
  }

  /**
   * 머리 쓰담쓰담 등 단일 제스처 중 카메라 회전 일시 잠금/해제
   */
  setCameraLock(locked) {
    this.cameraLocked = Boolean(locked);
    if (this.controls) {
      this.controls.enabled = !this.cameraLocked;
    }
  }

  /**
   * 스툴 존재 시 상판 월드 Y 높이 반환 (사물 비생성 시 null 반환)
   */
  getStoolTopY() {
    if (this.studioStool && this.studioStool.visible) {
      return 0.4545;
    }
    return null;
  }

  /**
   * 실사 모드 10종용 360° Equirectangular 파노라마 배경 + IBL 환경맵 절차 생성 (캐싱)
   */
  _getPanoramaAssets(type) {
    if (this._panoramaCache[type]) return this._panoramaCache[type];

    const w = 1536;
    const h = 768;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');

    // 결정적 의사난수 (매번 동일한 고퀄 실사 구도 유지)
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const drawBokeh = (count, colors, yMin, yMax, rMin, rMax, alphaMax = 0.45) => {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < count; i++) {
        const x = rand() * w;
        const y = h * (yMin + rand() * (yMax - yMin));
        const r = rMin + rand() * (rMax - rMin);
        const col = colors[Math.floor(rand() * colors.length)];
        const a = 0.08 + rand() * alphaMax;
        const g = ctx.createRadialGradient(x, y, r * 0.12, x, y, r);
        g.addColorStop(0, col.replace('A', (a * 1.15).toFixed(3)));
        g.addColorStop(0.7, col.replace('A', (a * 0.6).toFixed(3)));
        g.addColorStop(1, col.replace('A', '0'));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    const drawSky = stops => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      stops.forEach(([pos, col]) => g.addColorStop(pos, col));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    };

    const drawSoftClouds = (color, yBase, count = 26) => {
      ctx.save();
      for (let i = 0; i < count; i++) {
        const x = rand() * w;
        const y = h * (yBase + (rand() - 0.5) * 0.18);
        const rx = 70 + rand() * 190;
        const ry = 18 + rand() * 44;
        const g = ctx.createRadialGradient(x, y, rx * 0.1, x, y, rx);
        g.addColorStop(0, color);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    const drawCitySkyline = (silColor, winColors, horizonY) => {
      ctx.save();
      ctx.fillStyle = silColor;
      let x = 0;
      while (x < w) {
        const bw = 22 + rand() * 58;
        const bh = 35 + rand() * 165;
        ctx.fillRect(x, horizonY - bh, bw - 2, bh + (h - horizonY));
        // 빌딩 창문 불빛
        const cols = Math.floor(bw / 9);
        const rows = Math.floor(bh / 11);
        for (let r = 1; r < rows; r++) {
          for (let col = 1; col < cols; col++) {
            if (rand() > 0.55) {
              ctx.fillStyle = winColors[Math.floor(rand() * winColors.length)];
              ctx.fillRect(x + col * 8, horizonY - bh + r * 10, 4, 5);
            }
          }
        }
        ctx.fillStyle = silColor;
        x += bw;
      }
      ctx.restore();
    };

    if (type === 'white_studio') {
      // 2. 화이트 화보 스튜디오 (소프트박스 호리존)
      drawSky([[0, '#eef2f7'], [0.45, '#f9fafc'], [0.55, '#e2e8f0'], [1, '#cbd5e1']]);
      // 천장·측면 대형 소프트박스 하이라이트
      drawBokeh(6, ['rgba(255,255,255,A)'], 0.08, 0.25, 110, 220, 0.65);
    } else if (type === 'sunset') {
      // 3. 골든아워 노을
      drawSky([[0, '#1e1b3a'], [0.24, '#5b2c5b'], [0.42, '#c84b5c'], [0.52, '#ff9a56'], [0.62, '#3a1d28'], [1, '#140c12']]);
      // 태양 글로우
      const sg = ctx.createRadialGradient(w * 0.52, h * 0.48, 8, w * 0.52, h * 0.48, 220);
      sg.addColorStop(0, 'rgba(255,244,200,0.95)');
      sg.addColorStop(0.28, 'rgba(255,165,92,0.55)');
      sg.addColorStop(1, 'rgba(255,100,80,0)');
      ctx.fillStyle = sg;
      ctx.fillRect(0, 0, w, h);
      drawSoftClouds('rgba(255,196,148,0.28)', 0.36, 32);
      drawBokeh(28, ['rgba(255,180,105,A)', 'rgba(255,112,135,A)'], 0.35, 0.58, 12, 48, 0.32);
    } else if (type === 'beach') {
      // 4. 산토리니 해변 (맑은 하늘 + 에메랄드 바다 수평선 + 햇빛 윤슬)
      drawSky([[0, '#1d74c6'], [0.30, '#58b4eb'], [0.49, '#c7ecff'], [0.505, '#0e85a8'], [0.62, '#14a3b8'], [0.76, '#d9c29e'], [1, '#a88c68']]);
      const sun = ctx.createRadialGradient(w * 0.38, h * 0.28, 8, w * 0.38, h * 0.28, 160);
      sun.addColorStop(0, 'rgba(255,255,235,0.98)');
      sun.addColorStop(0.35, 'rgba(255,245,200,0.45)');
      sun.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sun;
      ctx.fillRect(0, 0, w, h);
      drawSoftClouds('rgba(255,255,255,0.42)', 0.25, 28);
      // 바다 수면 윤슬 반짝임
      drawBokeh(65, ['rgba(255,252,225,A)', 'rgba(180,245,255,A)'], 0.51, 0.65, 5, 20, 0.45);
    } else if (type === 'cherry_blossom') {
      // 5. 봄 벚꽃 공원
      drawSky([[0, '#89b7e8'], [0.34, '#d9d4f2'], [0.50, '#ffd8e8'], [0.64, '#5a4352'], [1, '#2a1e26']]);
      drawSoftClouds('rgba(255,214,232,0.52)', 0.34, 34);
      drawBokeh(95, ['rgba(255,192,220,A)', 'rgba(255,232,242,A)', 'rgba(255,155,195,A)'], 0.14, 0.62, 10, 56, 0.42);
    } else if (type === 'forest') {
      // 6. 아침 숲속 햇살 (에메랄드 실루엣 + 황금 갓레이)
      drawSky([[0, '#0f2b22'], [0.32, '#1d4d3a'], [0.50, '#4c7c58'], [0.65, '#193122'], [1, '#0b1710']]);
      // 나무 기둥 실루엣
      ctx.fillStyle = 'rgba(8,22,15,0.65)';
      for (let i = 0; i < 42; i++) {
        const tx = rand() * w;
        const tw = 8 + rand() * 24;
        ctx.fillRect(tx, h * 0.12, tw, h * 0.58);
      }
      // 햇살 갓레이
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 12; i++) {
        const rx = w * (0.18 + i * 0.065);
        const rg = ctx.createLinearGradient(rx, 0, rx + 90, h * 0.65);
        rg.addColorStop(0, 'rgba(255,244,184,0.22)');
        rg.addColorStop(1, 'rgba(255,244,184,0)');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.moveTo(rx, 0);
        ctx.lineTo(rx + 46, 0);
        ctx.lineTo(rx + 150, h * 0.68);
        ctx.lineTo(rx + 60, h * 0.68);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      drawBokeh(55, ['rgba(255,242,175,A)', 'rgba(155,245,180,A)'], 0.20, 0.58, 8, 42, 0.35);
    } else if (type === 'cafe') {
      // 7. 파리 감성 카페 (따뜻한 우드·앰버 톤 + 텅스텐 펜던트 보케)
      drawSky([[0, '#1e140f'], [0.38, '#3b261a'], [0.54, '#5e3d28'], [0.68, '#281a12'], [1, '#120b08']]);
      // 창문 밖 부드러운 오후 빛
      drawBokeh(18, ['rgba(255,222,170,A)'], 0.25, 0.50, 45, 110, 0.32);
      drawBokeh(60, ['rgba(255,190,105,A)', 'rgba(255,150,70,A)', 'rgba(255,235,195,A)'], 0.18, 0.58, 8, 36, 0.48);
    } else if (type === 'penthouse') {
      // 8. 럭셔리 펜트하우스 (도시 황혼 통유리 + 샹들리에 골드 보케)
      drawSky([[0, '#121024'], [0.32, '#2d234a'], [0.49, '#8b5a6f'], [0.56, '#231b30'], [1, '#0e0b14']]);
      drawCitySkyline('rgba(16,13,26,0.9)', ['rgba(255,224,150,0.85)', 'rgba(255,190,110,0.75)', 'rgba(210,225,255,0.6)'], h * 0.54);
      drawBokeh(55, ['rgba(255,215,120,A)', 'rgba(255,240,190,A)'], 0.12, 0.56, 10, 44, 0.42);
    } else if (type === 'night') {
      // 9. 서울 야경 루프탑 (별빛 밤하늘 + 도시 야경 스카이라인 + 쿨 문라이트)
      drawSky([[0, '#040814'], [0.35, '#0c1833'], [0.52, '#172c52'], [0.64, '#091122'], [1, '#040710']]);
      // 별빛
      ctx.fillStyle = 'rgba(235,245,255,0.85)';
      for (let i = 0; i < 160; i++) {
        ctx.fillRect(rand() * w, rand() * h * 0.42, 1.8, 1.8);
      }
      drawCitySkyline('rgba(8,13,26,0.92)', ['rgba(255,228,160,0.9)', 'rgba(125,211,252,0.85)', 'rgba(255,140,140,0.75)'], h * 0.54);
      drawBokeh(65, ['rgba(125,211,252,A)', 'rgba(255,220,145,A)', 'rgba(147,197,253,A)'], 0.38, 0.58, 8, 34, 0.36);
    } else if (type === 'neon') {
      // 10. 도쿄 네온 시티 (딥 퍼플 + 마젠타·시안 네온 보케)
      drawSky([[0, '#090414'], [0.34, '#1b0a33'], [0.52, '#2e104d'], [0.66, '#130824'], [1, '#07030e']]);
      drawCitySkyline('rgba(10,5,20,0.92)', ['rgba(244,114,182,0.92)', 'rgba(34,211,238,0.92)', 'rgba(192,132,252,0.9)'], h * 0.54);
      drawBokeh(85, ['rgba(244,114,182,A)', 'rgba(34,211,238,A)', 'rgba(192,132,252,A)'], 0.20, 0.62, 10, 48, 0.48);
    }

    const bgTex = new THREE.CanvasTexture(c);
    bgTex.mapping = THREE.EquirectangularReflectionMapping;
    bgTex.colorSpace = THREE.SRGBColorSpace;
    const envTex = this.pmrem.fromEquirectangular(bgTex).texture;

    this._panoramaCache[type] = { bgTex, envTex };
    return this._panoramaCache[type];
  }

  /**
   * 실사 모드 무드 10종 적용
   */
  setMood(moodId) {
    const m = MOOD_PRESETS[moodId] || MOOD_PRESETS.day;
    this.currentMood = m.id;

    this.keyLight.color.setHex(m.keyColor);
    this.keyLight.intensity = m.keyIntensity;
    this.fillLight.color.setHex(m.fillColor);
    this.fillLight.intensity = m.fillIntensity;
    this.rimLight.color.setHex(m.rimColor);
    this.rimLight.intensity = m.rimIntensity;
    this.ringBounceLight.color.setHex(m.ringLightColor);
    this.ringBounceBase = m.ringLightBase;
    this.glowRingMat.color.setRGB(m.ringColor[0], m.ringColor[1], m.ringColor[2]);
    this.ringHaloMat.color.setHex(m.haloColor || m.ringLightColor);
    this.floor.material.color.setHex(m.floorTint || 0xffffff);

    this.scene.environmentIntensity = m.envIntensity;
    this.renderer.toneMappingExposure = m.exposure;

    if (!this.arEnabled) {
      if (m.panorama) {
        const { bgTex, envTex } = this._getPanoramaAssets(m.panorama);
        this.scene.background = bgTex;
        this.scene.backgroundBlurriness = 0.035;
        this.scene.environment = envTex;
      } else {
        this.scene.background = new THREE.Color(m.bg);
        this.scene.backgroundBlurriness = 0;
        this.scene.environment = this.defaultEnvTex;
      }
      this.scene.fog = new THREE.FogExp2(m.bg, m.fogDensity);
      this.renderer.setClearColor(m.bg, 1);
      this.floor.visible = true;
    }
  }

  /**
   * AR 후면 카메라 배경 토글
   */
  async setARMode(enabled, videoEl) {
    this.arVideoEl = videoEl;
    if (!enabled) {
      this._stopARStream();
      this.arEnabled = false;
      if (videoEl) {
        videoEl.srcObject = null;
        videoEl.classList.remove('active');
      }
      this.setMood(this.currentMood);
      return { ok: true, enabled: false };
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return { ok: false, error: '이 브라우저는 카메라 AR 배경을 지원하지 않습니다.' };
    }

    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false
        });
      } catch {
        // 후면 카메라가 없는 PC 웹캠 등은 기본 카메라로 폴백
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }

      this.arStream = stream;
      this.arEnabled = true;
      if (videoEl) {
        videoEl.srcObject = stream;
        videoEl.classList.add('active');
        await videoEl.play().catch(() => {});
      }

      // 배경/안개/바닥 투명화하여 실제 카메라 영상 위에 캐릭터 배치
      this.scene.background = null;
      this.scene.fog = null;
      this.renderer.setClearColor(0x000000, 0);
      this.floor.visible = false;
      return { ok: true, enabled: true };
    } catch (err) {
      this._stopARStream();
      this.arEnabled = false;
      return { ok: false, error: '카메라 권한이 거부되었거나 카메라를 열 수 없습니다.' };
    }
  }

  _stopARStream() {
    if (this.arStream) {
      this.arStream.getTracks().forEach(track => track.stop());
      this.arStream = null;
    }
  }

  /**
   * 화면 종횡비(모바일 세로 vs PC 가로) 및 포즈 높이에 따른 최적 전신(full) 카메라 위치 계산
   */
  _computeFullFraming(pose = 'idle', isLow = false, aspect = null) {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const asp = aspect != null ? aspect : (w / Math.max(1, h));
    const isPortrait = asp < CAMERA_FRAMING.PORTRAIT_ASPECT_THRESHOLD;
    const isChair = !isLow && pose === 'sit_chair';

    if (isLow) {
      const distBoost = isPortrait ? THREE.MathUtils.lerp(1.12, 1.32, THREE.MathUtils.clamp((0.85 - asp) / 0.40, 0, 1)) : 1.0;
      return {
        target: new THREE.Vector3(0, 0.28, 0),
        pos: new THREE.Vector3(0.42, 0.90, 2.58 * distBoost)
      };
    }

    if (isChair) {
      const distBoost = isPortrait ? THREE.MathUtils.lerp(1.14, 1.34, THREE.MathUtils.clamp((0.85 - asp) / 0.40, 0, 1)) : 1.0;
      return {
        target: new THREE.Vector3(0, 0.44, 0),
        pos: new THREE.Vector3(0.28, 0.90, 2.55 * distBoost)
      };
    }

    if (isPortrait) {
      // 세로 비율(예: 390×844 -> aspect 0.46)에 맞춰 Z 거리를 3.60~4.38로 반응형 보정
      const t = THREE.MathUtils.clamp((0.85 - asp) / (0.85 - 0.45), 0, 1);
      const minP = CAMERA_FRAMING.PORTRAIT_FULL_MIN.pos;
      const maxP = CAMERA_FRAMING.PORTRAIT_FULL_MAX.pos;
      const minT = CAMERA_FRAMING.PORTRAIT_FULL_MIN.target;
      const maxT = CAMERA_FRAMING.PORTRAIT_FULL_MAX.target;
      return {
        pos: new THREE.Vector3(
          THREE.MathUtils.lerp(minP[0], maxP[0], t),
          THREE.MathUtils.lerp(minP[1], maxP[1], t),
          THREE.MathUtils.lerp(minP[2], maxP[2], t)
        ),
        target: new THREE.Vector3(
          THREE.MathUtils.lerp(minT[0], maxT[0], t),
          THREE.MathUtils.lerp(minT[1], maxT[1], t),
          THREE.MathUtils.lerp(minT[2], maxT[2], t)
        )
      };
    }

    const dPos = CAMERA_FRAMING.DESKTOP_FULL.pos;
    const dTgt = CAMERA_FRAMING.DESKTOP_FULL.target;
    return {
      pos: new THREE.Vector3(dPos[0], dPos[1], dPos[2]),
      target: new THREE.Vector3(dTgt[0], dTgt[1], dTgt[2])
    };
  }

  /**
   * 포즈·화면비율 연동형 카메라 프리셋 (full / upper / face)
   */
  applyCameraPreset(mode, characterController, immediate = false) {
    this.currentCamMode = mode;
    this.scene.updateMatrixWorld(true);

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const asp = w / Math.max(1, h);
    const isPortrait = asp < CAMERA_FRAMING.PORTRAIT_ASPECT_THRESHOLD;
    const portraitMul = isPortrait ? THREE.MathUtils.lerp(1.08, 1.24, THREE.MathUtils.clamp((0.85 - asp) / 0.40, 0, 1)) : 1.0;

    const pose = characterController ? characterController.currentPose : 'idle';
    if (characterController) {
      characterController.getHeadWorldPosition(this._tmpHeadPos);
      characterController.getHipsWorldPosition(this._tmpHipsPos);
    } else {
      this._tmpHeadPos.set(0, 1.54, 0);
      this._tmpHipsPos.set(0, 0.945, 0);
    }

    // 머리 중심 높이 오프셋
    const faceCenter = this._tmpHeadPos.clone().add(new THREE.Vector3(0, 0.09, 0));

    if (mode === 'face') {
      if (pose === 'lie_back') {
        this.camGoalTarget.copy(faceCenter);
        this.camGoalPos.copy(faceCenter).add(new THREE.Vector3(0.10, 0.58 * portraitMul, 0.30 * portraitMul));
      } else {
        this.camGoalTarget.copy(faceCenter);
        this.camGoalPos.copy(faceCenter).add(new THREE.Vector3(0.06, 0.03, 0.56 * portraitMul));
      }
    } else if (mode === 'upper') {
      const mid = this._tmpHipsPos.clone().lerp(faceCenter, 0.65);
      this.camGoalTarget.copy(mid);
      this.camGoalPos.copy(mid).add(
        pose === 'lie_back'
          ? new THREE.Vector3(0.25, 1.15 * portraitMul, 0.72 * portraitMul)
          : new THREE.Vector3(0.18, 0.14, 1.38 * portraitMul)
      );
    } else {
      const isLow = characterController && typeof characterController.isLowPose === 'function'
        ? characterController.isLowPose()
        : (pose === 'sit_floor' || pose === 'lie_back' || pose === 'lie_side');
      const frame = this._computeFullFraming(
        characterController?.activeMotion ? 'idle' : pose,
        isLow,
        asp
      );
      this.camGoalTarget.copy(frame.target);
      this.camGoalPos.copy(frame.pos);
    }

    if (immediate) {
      this.camera.position.copy(this.camGoalPos);
      this.controls.target.copy(this.camGoalTarget);
      this.controls.update();
      this.camLerpActive = false;
    } else {
      this.camLerpActive = true;
    }
  }

  _bindResize() {
    this._onResize = () => {
      const { w, h } = this._getViewportSize();
      const pr = Math.min(window.devicePixelRatio || 1, 2);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setPixelRatio(pr);
      this.renderer.setSize(w, h, false);
      if (this.composer) {
        if (typeof this.composer.setPixelRatio === 'function') {
          this.composer.setPixelRatio(pr);
        }
        this.composer.setSize(w, h);
      }
      if (this.onViewportResize) {
        this.onViewportResize(w, h);
      }
    };
    window.addEventListener('resize', this._onResize);
    window.addEventListener('orientationchange', this._onResize);
    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => this._onResize());
      this._resizeObserver.observe(this.container);
    }
  }

  _bindLifecycleEvents() {
    const dom = this.renderer?.domElement;
    if (dom) {
      dom.addEventListener('webglcontextlost', e => {
        e.preventDefault();
        this._contextLost = true;
        if (this._rafId != null) {
          cancelAnimationFrame(this._rafId);
          this._rafId = null;
        }
      });

      dom.addEventListener('webglcontextrestored', () => {
        this._contextLost = false;
        this.renderer.resetState?.();
        this.renderer.renderLists?.dispose?.();
        if (this._onResize) this._onResize();
        this._lastFrameMs = performance.now();
        if (!document.hidden && this._onFrame && this._rafId == null) {
          this._scheduleNextFrame();
        }
      });
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this._rafId != null) {
          cancelAnimationFrame(this._rafId);
          this._rafId = null;
        }
      } else {
        this._lastFrameMs = performance.now();
        if (!this._contextLost && this._onFrame && this._rafId == null) {
          this._scheduleNextFrame();
        }
      }
    });
  }

  _scheduleNextFrame() {
    if (this._contextLost || document.hidden || !this._runLoopTick) return;
    this._rafId = requestAnimationFrame(this._runLoopTick);
  }

  /**
   * 60fps 메인 애니메이션 루프 시작
   */
  startLoop(onFrame) {
    this._onFrame = onFrame;
    this._lastFrameMs = performance.now();

    this._runLoopTick = () => {
      this._rafId = null;
      if (this._contextLost || document.hidden) return;

      const now = performance.now();
      const rawDt = (now - this._lastFrameMs) * 0.001;
      this._lastFrameMs = now;
      const safeDt = Math.min(Math.max(rawDt, 0), 0.05);
      this._elapsedSec += safeDt;
      const t = this._elapsedSec;

      if (this._onFrame) this._onFrame(safeDt, t);

      // 바닥 링 미세 맥동
      this.ringBounceLight.intensity = this.ringBounceBase + Math.sin(t * 2.4) * 0.1;

      if (this.camLerpActive) {
        const kc = 1 - Math.exp(-6.5 * safeDt);
        this.camera.position.lerp(this.camGoalPos, kc);
        this.controls.target.lerp(this.camGoalTarget, kc);
        if (this.camera.position.distanceTo(this.camGoalPos) < 0.005) {
          this.camLerpActive = false;
        }
      }

      this.controls.update();

      // AR 투명 배경 상태에서는 일반 렌더러로 알파 보존, 평상시에는 블룸 옵션 적용
      if (this.bloomEnabled && this.composer && !this.arEnabled) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }

      this._scheduleNextFrame();
    };

    if (!document.hidden && !this._contextLost) {
      this._runLoopTick();
    }
  }
}
