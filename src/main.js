/**
 * SEHEE-3D 메인 애플리케이션 컨트롤러
 * - 3D 씬, 캐릭터 리깅, Raycaster 부위별 터치, STT/TTS + 립싱크,
 *   Gemini 무료 API + 429 로컬 폴백, 드레스룸, 포즈/표정, 비서 기능, 옵션 모달 통합
 */

import {
  APP_CONSTANTS,
  OUTFIT_LIST,
  PERSONALITY_PRESETS,
  TOUCH_PART_META,
  MOOD_PRESETS,
  MOOD_ORDER,
  getFreeModelTier,
  getAffectionLevelInfo,
  evaluateAffectionGain,
  getLocalDateKey
} from './config.js';
import { getCharacterRoster, getCharacterById } from './characters.js';
import { pickTouchDialogue, pickInteractionReaction, pickHeadPetDialogue, EVENT_DIALOGUES } from './dialogues.js';
import { storage } from './storage.js';
import { memory } from './memory.js';
import { Scene3D } from './scene3d.js';
import { CharacterController, pickContextGestureFromText } from './character.js';
import { VoiceManager, VoiceOrbRenderer } from './voice.js';
import { GeminiAIClient, needsRealtimeSearch, pickSearchFillerLine } from './ai.js';
import { performDualRealtimeSearch } from './bridge.js';
import { generateBriefing, PomodoroTimer, MiniGameEngine, routeAssistantCommand } from './tools.js';

// ================= DOM 헬퍼 =================
const $ = id => document.getElementById(id);

class SeheeApp {
  constructor() {
    this.state = storage.getState();
    this.activeChar = getCharacterById(this.state.activeCharacterId);
    this.charState = storage.getCharacterState(this.activeChar.id);

    this.subtitleTimer = null;
    this.toastTimer = null;
    this.autoReturnTimer = null;
    this.followUpExprTimer = null;
    this.pendingReturnToIdle = false;
    this.minReturnAt = 0;
    this.manualPoseLocked = false;
    this.lastTouchTime = 0;
    this.lastPetRewardAt = 0;
    this.lastTouchVariantIdx = {};
    this.pointerDownPos = null;
    this.activePointers = new Map();
    this.strokeGesture = null;
    this.manualLipsyncTest = false;
    this.aiBusy = false;
    this.affectionCooldowns = { touch: 0, pet: 0, chat: 0 };
    this.lastAffectionChatText = '';
    this.levelPulseTimer = null;

    this._initCore();
    this._initUI();
    this._applySavedState();
    this._bindCanvasTouch();
    this._bindAudioUnlock();

    // 앱 부팅 시 저장된 API 키가 있으면 토큰 소모 없이 GET /v1beta/models 1회만 호출해 콤보박스 로드
    this._bootstrapApiModels();

    // 최초 부팅 시 반응형 전신(full) 프레이밍 즉시 적용 + 화면 회전/리사이즈 자동 보정
    this.scene3d.applyCameraPreset('full', this.character, true);
    this.scene3d.onViewportResize = () => {
      if (this.scene3d.currentCamMode === 'full') {
        this.scene3d.applyCameraPreset('full', this.character, false);
      }
    };

    // 60fps 메인 루프 가동 (침묵 대기 원칙: 부팅 시 선제 발화·자동 인사 자막 출력 없음)
    this.scene3d.startLoop((dt, t) => {
      const safeDt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.05);
      this.character.update(safeDt, t);
    });

    // 마이크 권한이 이미 허용된 경우 자동 음성 인식 개시 (차단 시 첫 터치에서 자동 개시)
    this.voice.tryAutoStartMicrophone({ micEnabled: this.state.micEnabled !== false });
  }

  _initCore() {
    const canvasContainer = $('canvas-container');
    this.scene3d = new Scene3D(canvasContainer);
    this.character = new CharacterController(this.scene3d);

    this.ai = new GeminiAIClient({
      onStatusChange: info => this._renderAiStatus(info)
    });

    this.orb = new VoiceOrbRenderer($('voice-orb-canvas'));

    this.voice = new VoiceManager({
      onTalkingChange: talking => {
        if (!this.manualLipsyncTest) {
          this.character.setTalking(talking);
        }
        if (talking) {
          this._setOrbState('speaking');
        } else {
          this._setOrbState(this.voice.isListening ? 'listening' : (this.aiBusy ? 'thinking' : 'standby'));
        }
        // 발화가 끝나고 자동 복귀 예약 중이면 최소 동작 유지 시간 보장 후 자연스럽게 대기 자세 복귀
        if (!talking && this.pendingReturnToIdle && !this.manualPoseLocked) {
          const remain = Math.max(1100, this.minReturnAt - Date.now());
          this._scheduleReturnToIdle(remain);
        }
      },
      onListenStateChange: (listening, interim) => {
        $('voice-interim-chip').classList.toggle('hidden', !listening);
        $('voice-interim-text').textContent = interim || '듣고 있어요...';
        if (listening) {
          this._setOrbState('listening');
          if (!this.character.isLowPose() && !this.character.activeMotion) {
            this.character.setGesture('listening', { duration: 6.0, loop: true });
          }
        } else {
          if (this.character.activeGesture === 'listening') {
            this.character.clearGesture();
          }
          if (!this.aiBusy && !this.voice.isSpeaking) {
            this._setOrbState('standby');
          }
        }
      },
      onTranscript: text => {
        this.handleUserInput(text);
      },
      onSttError: code => {
        // 마이크 권한 거부·장치 없음·침묵 등 어떤 오류에서도 자막·TTS·키보드 입력창 강제 팝업 금지
        console.warn(`[SEHEE Voice] STT 오류 무시 후 standby 복귀: ${code}`);
        if (!this.aiBusy && !this.voice.isSpeaking) {
          this._setOrbState('standby');
        }
      },
      onUnsupported: () => {
        // 미지원 브라우저에서도 자막·토스트·입력창 강제 오픈 없이 조용히 standby 유지
        console.warn('[SEHEE Voice] 음성 인식 미지원 — standby 유지');
        if (!this.aiBusy && !this.voice.isSpeaking) {
          this._setOrbState('standby');
        }
      },
      onVoicesLoaded: () => {
        this._populateVoiceSelect();
      }
    });

    this.miniGame = new MiniGameEngine();

    this.pomodoro = new PomodoroTimer({
      onTick: (_sec, formatted) => {
        $('pomo-hud-time').textContent = formatted;
        $('pomo-modal-time').textContent = formatted;
      },
      onStateChange: st => {
        $('pomo-hud').classList.toggle('hidden', !st.active);
        $('pomo-hud-pause').textContent = st.paused ? '▶' : '⏸';
        if (st.active) {
          $('pomo-modal-status').textContent = st.paused
            ? '타이머가 일시정지되었어요.'
            : '집중 진행 중! 세희가 옆에서 조용히 함께하고 있어요.';
        } else {
          $('pomo-modal-status').textContent = '집중 시간을 선택하면 세희가 옆에서 함께 집중해 줘요. (완료 시 1분 +1 / 5~15분 +4 / 25분 +8)';
        }
      },
      onComplete: minutes => {
        const msg = EVENT_DIALOGUES.pomodoroDone[Math.floor(Math.random() * EVENT_DIALOGUES.pomodoroDone.length)];
        const gained = this.addAffection('pomodoro', { minutes });
        this.performResponse(msg, 'dance', 'happy');
        this.showToast(`🎉 포모도로 완료! 호감도 +${gained}`);
      }
    });
  }

  _bindAudioUnlock() {
    let armed = false;
    const unlockOnce = () => {
      this.voice.unlockAudio(true);
      this.voice.tryStartPendingAutoMic();
      disarm();
    };
    const arm = () => {
      if (armed) return;
      armed = true;
      window.addEventListener('pointerdown', unlockOnce, { passive: true, capture: true });
      window.addEventListener('touchstart', unlockOnce, { passive: true, capture: true });
      window.addEventListener('click', unlockOnce, { passive: true, capture: true });
    };
    const disarm = () => {
      if (!armed) return;
      armed = false;
      window.removeEventListener('pointerdown', unlockOnce, true);
      window.removeEventListener('touchstart', unlockOnce, true);
      window.removeEventListener('click', unlockOnce, true);
    };

    arm();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.voice.stopSearchWaitingSound(0.1);
      } else {
        this.voice.markNeedsReunlock();
        arm();
      }
    });
  }

  /**
   * 3D 캔버스 Raycaster 부위별 단순 터치(Tap) vs 한 손/좌클릭 쓰담쓰담(Petting) 정밀 구분
   * - 2손가락 이상 감지 시 쓰담쓰담 즉시 취소 (2손가락 시점 회전과 충돌 차단)
   */
  _bindCanvasTouch() {
    const dom = this.scene3d.renderer.domElement;

    dom.addEventListener('pointerdown', e => {
      this.activePointers.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
        pointerType: e.pointerType,
        button: e.button
      });

      // 멀티터치(2손가락 이상) 시작 시 진행 중이던 쓰담쓰담/터치 제스처 즉시 취소 및 카메라 잠금 해제
      if (this.activePointers.size >= 2) {
        this._cancelStrokeGesture();
        return;
      }

      // PC 마우스는 좌클릭(button === 0)만 쓰담쓰담·터치 허용 (우클릭 드래그는 시점 회전 전용)
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      const hitPart = this.character.raycastPart(e.clientX, e.clientY, dom, this.scene3d.camera);
      const isHead = hitPart === 'head';
      if (isHead) {
        // 머리 쓰담쓰담 중 카메라 회전 일시 잠금
        this.scene3d.setCameraLock?.(true);
      }

      const rect = dom.getBoundingClientRect();
      const ndcX = rect.width ? ((e.clientX - rect.left) / rect.width) * 2 - 1 : 0;
      const ndcY = rect.height ? -((e.clientY - rect.top) / rect.height) * 2 + 1 : 0;

      this.strokeGesture = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        prevX: e.clientX,
        prevY: e.clientY,
        startTime: Date.now(),
        hitPart,
        currentPart: hitPart,
        isHeadMode: isHead,
        strokeDist: 0,
        isPetting: false,
        petTriggeredInStroke: false,
        petRewardedInStroke: false,
        lastReactionAt: 0,
        lastSparkleAt: 0
      };

      if (isHead) {
        this.character.setPettingState({
          active: true,
          part: 'head',
          dx: 0,
          dy: 0,
          ndcX,
          ndcY,
          intensity: 0.12
        });
      }
    });

    dom.addEventListener('pointermove', e => {
      if (this.activePointers.has(e.pointerId)) {
        const ptr = this.activePointers.get(e.pointerId);
        ptr.x = e.clientX;
        ptr.y = e.clientY;
      }

      if (this.activePointers.size >= 2) {
        this._cancelStrokeGesture();
        return;
      }

      const g = this.strokeGesture;
      if (!g || g.pointerId !== e.pointerId) return;

      const dx = e.clientX - g.prevX;
      const dy = e.clientY - g.prevY;
      const step = Math.hypot(dx, dy);
      g.prevX = e.clientX;
      g.prevY = e.clientY;
      if (step < 0.8) return;

      const rect = dom.getBoundingClientRect();
      const ndcX = rect.width ? ((e.clientX - rect.left) / rect.width) * 2 - 1 : 0;
      const ndcY = rect.height ? -((e.clientY - rect.top) / rect.height) * 2 + 1 : 0;
      const normDx = dx / Math.max(60, (rect.width || 400) * 0.14);
      const normDy = dy / Math.max(60, (rect.height || 700) * 0.14);

      if (g.isHeadMode) {
        g.strokeDist += step;
        if (g.strokeDist >= 10) {
          g.isPetting = true;
          const now = Date.now();
          this.character.setPettingState({
            active: true,
            part: 'head',
            dx: normDx,
            dy: normDy,
            ndcX,
            ndcY,
            intensity: Math.min(1, (g.strokeDist - 10) / 65)
          });

          if (now - g.lastSparkleAt >= 120) {
            g.lastSparkleAt = now;
            this._spawnPetSparkle(e.clientX, e.clientY);
          }

          // 누적 이동 75px 도달 시 1회 드래그당 1회 보상 판정 (25초 쿨다운)
          if (g.strokeDist >= 75 && !g.petRewardedInStroke) {
            g.petRewardedInStroke = true;
            if (now - this.lastPetRewardAt >= 25000) {
              this.lastPetRewardAt = now;
              this._rewardHeadPet();
            }
          }
        }
        return;
      }

      const moveHit = this.character.raycastPart(e.clientX, e.clientY, dom, this.scene3d.camera);
      if (moveHit) {
        g.currentPart = moveHit;
        g.hitPart = g.hitPart || moveHit;
        g.strokeDist += step;
      } else if (g.isPetting && g.currentPart) {
        // 쓰담쓰담 중 손끝이 살짝 스쳐도 부드럽게 감쇠 유지
        g.strokeDist += step * 0.45;
      }

      // 35px 이상 기타 부위 문지르기 -> 쓰담쓰담 실시간 진행 상태 돌입
      if (g.strokeDist >= 35 && g.currentPart) {
        g.isPetting = true;
        const now = Date.now();
        this.character.setPettingState({
          active: true,
          part: g.currentPart,
          dx: normDx * 12,
          dy: normDy * 12,
          ndcX,
          ndcY,
          intensity: Math.min(1, (g.strokeDist - 35) / 75)
        });

        if (now - g.lastSparkleAt >= 130) {
          g.lastSparkleAt = now;
          this._spawnPetSparkle(e.clientX, e.clientY);
        }

        // 110px 도달 시 쓰담쓰담 완료 반응 발동 (연속 문지름 시 2.2초 간격으로 갱신)
        if (g.strokeDist >= 110 && (!g.petTriggeredInStroke || (now - g.lastReactionAt >= 2200))) {
          g.petTriggeredInStroke = true;
          g.lastReactionAt = now;
          this.onCharacterPet(g.currentPart);
        }
      }
    });

    const onPointerEnd = e => {
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size === 0) {
        this.scene3d.setCameraLock?.(false);
      }

      const g = this.strokeGesture;
      if (!g || g.pointerId !== e.pointerId) {
        if (this.activePointers.size === 0) {
          this.character.setPettingState(null);
        }
        return;
      }

      this.strokeGesture = null;
      this.scene3d.setCameraLock?.(false);
      this.character.setPettingState(null);

      if (e.type !== 'pointerup' || this.activePointers.size > 0) return;

      if (g.isHeadMode) {
        const elapsed = Date.now() - g.startTime;
        if (g.strokeDist < 10 && elapsed < 350) {
          const now = Date.now();
          if (now - this.lastTouchTime < APP_CONSTANTS.TOUCH_COOLDOWN_MS) return;
          this.lastTouchTime = now;
          this.onCharacterTap('head');
        }
        return;
      }

      if (g.isPetting) {
        // 35px~109px 쓰담쓰담 진행 후 손을 뗀 경우에도 1회 완료 리액션 발동
        if (!g.petTriggeredInStroke && g.currentPart) {
          this.onCharacterPet(g.currentPart);
        }
        return;
      }

      const totalDist = Math.hypot(e.clientX - g.startX, e.clientY - g.startY);
      const elapsed = Date.now() - g.startTime;
      if (totalDist < 14 && elapsed < 350 && g.hitPart) {
        const now = Date.now();
        if (now - this.lastTouchTime < APP_CONSTANTS.TOUCH_COOLDOWN_MS) return;
        this.lastTouchTime = now;
        this.onCharacterTap(g.hitPart);
      }
    };

    dom.addEventListener('pointerup', onPointerEnd);
    dom.addEventListener('pointercancel', onPointerEnd);
    dom.addEventListener('pointerleave', () => {
      if (this.activePointers.size === 0) {
        this._cancelStrokeGesture();
      }
    });
  }

  _cancelStrokeGesture() {
    this.strokeGesture = null;
    this.scene3d.setCameraLock?.(false);
    this.character.setPettingState(null);
  }

  /**
   * 머리 쓰담쓰담 25초 쿨다운 통과 시 호감도 +3 및 전용 다정·수줍은 대사/TTS 출력
   */
  _rewardHeadPet() {
    const prevInfo = getAffectionLevelInfo(this.charState.affection);
    const nextPts = storage.addAffection(3, this.activeChar.id);
    this.charState = storage.getCharacterState(this.activeChar.id);
    const nextInfo = getAffectionLevelInfo(nextPts);
    this._renderAffection();
    this.showToast(`💖 쓰담쓰담! 호감도 +3 (${nextInfo.points}pt)`);

    if (nextInfo.level > prevInfo.level) {
      this._triggerLevelUpPulse();
      const lvlMsg = EVENT_DIALOGUES.levelUp(nextInfo.level, nextInfo.title);
      setTimeout(() => this.showToast(`💖 호감도 레벨 업! Lv.${nextInfo.level} ${nextInfo.title}`), 1100);
      this._renderAiStatus({ state: 'ready', label: '1순위 로컬' });
      this.speakAndShow(lvlMsg);
      return;
    }

    const reaction = pickHeadPetDialogue();
    if (reaction) {
      this._renderAiStatus({ state: 'ready', label: '1순위 로컬' });
      this.speakAndShow(reaction.text);
    }
  }

  _spawnPetSparkle(x, y) {
    const glyphs = ['♡', '✦', '♥', '✨'];
    const el = document.createElement('span');
    el.className = 'pet-sparkle-particle';
    el.textContent = glyphs[Math.floor(Math.random() * glyphs.length)];
    const driftX = Math.round((Math.random() - 0.5) * 28);
    el.style.left = `${Math.round(x)}px`;
    el.style.top = `${Math.round(y - 8)}px`;
    el.style.setProperty('--drift-x', `${driftX}px`);
    el.style.color = Math.random() < 0.6 ? '#fda4af' : '#fef08a';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 920);
  }

  onCharacterTap(part) {
    return this._handleBodyPartTouch(part);
  }

  onCharacterPet(part) {
    const reaction = pickInteractionReaction(part, 'pet');
    if (!reaction) return;

    this._cancelAutoReturn();
    this.manualPoseLocked = false;

    const reactionPose = reaction.pose || 'idle';
    const reactionExpr = reaction.expr || 'bliss';
    this.setPoseAndSync(reactionPose, false);
    this.setExprAndSync(reactionExpr);

    if (reaction.microMotion) {
      this.character.triggerMicroMotion(reaction.microMotion, 1.35);
    }
    if (part === 'head') {
      this.character.triggerHeadNod();
    }

    this.addAffection('pet');
    this._renderAiStatus({ state: 'ready', label: '1순위 로컬' });
    this.speakAndShow(reaction.text);

    this.pendingReturnToIdle = true;
    this.minReturnAt = Date.now() + 2800;
    this._scheduleReturnToIdle(4000);
  }

  _handleBodyPartTouch(part) {
    const reaction = pickInteractionReaction(part, 'tap');
    const meta = TOUCH_PART_META[part] || TOUCH_PART_META.waist;

    // 기존 자동 복귀·후속 표정 타이머 초기화
    this._cancelAutoReturn();
    this.manualPoseLocked = false;

    // 1단계: 즉각 움찔(Flinch) 물리 반사 실행
    this.character.triggerTouchFlinch(part);

    // 2단계: 부위·제스처별 비중복 셔플 큐 리액션(대사 + 확장 감정표현 + 마이크로 모션) 적용
    const line = reaction?.text || pickTouchDialogue(part);
    const reactionPose = reaction?.pose || meta.pose || 'idle';
    const reactionExpr = reaction?.expr || meta.expr || 'smile';

    this.setPoseAndSync(reactionPose, false);
    this.setExprAndSync(reactionExpr);

    if (reaction?.microMotion) {
      this.character.triggerMicroMotion(reaction.microMotion, 1.15);
    } else if (meta.headNod) {
      this.character.triggerHeadNod();
    }

    this.addAffection('touch');
    this._renderAiStatus({ state: 'ready', label: '1순위 로컬' });
    this.speakAndShow(line);

    // 3단계: 터치 반응 후 자연스럽게 기본 대기 자세(idle)로 자동 복귀 예약
    this.pendingReturnToIdle = true;
    this.minReturnAt = Date.now() + 2600;
    // TTS가 꺼져 있거나 아주 짧을 때도 확실히 복귀하도록 안전 타이머 병행
    this._scheduleReturnToIdle(3600);
  }

  _cancelAutoReturn() {
    clearTimeout(this.autoReturnTimer);
    clearTimeout(this.followUpExprTimer);
    this.autoReturnTimer = null;
    this.followUpExprTimer = null;
    this.pendingReturnToIdle = false;
  }

  _scheduleReturnToIdle(delayMs = 3200) {
    clearTimeout(this.autoReturnTimer);
    this.autoReturnTimer = setTimeout(() => {
      if (this.manualPoseLocked || this.voice.isSpeaking) {
        if (this.voice.isSpeaking && !this.manualPoseLocked) {
          this._scheduleReturnToIdle(1200);
        }
        return;
      }
      const wasLow = this.character.isLowPose();
      this.pendingReturnToIdle = false;
      this.character.clearCustomMotion();
      this.setPoseAndSync('idle', wasLow);
      this.setExprAndSync('neutral');
    }, delayMs);
  }

  /**
   * 저장된 설정 및 캐릭터 상태 복원
   */
  _applySavedState() {
    this.state = storage.getState();
    this.activeChar = getCharacterById(this.state.activeCharacterId);
    this.charState = storage.getCharacterState(this.activeChar.id);

    // 저장된 의상 먼저 반영 후 3D 캐릭터/VRM 비동기 로더 실행 (초기 부팅 시 중복 로드 방지)
    const validOutfit = OUTFIT_LIST.some(o => o.id === this.charState.outfit)
      ? this.charState.outfit
      : 'mannequin';
    if (validOutfit !== this.charState.outfit) {
      this.charState = storage.updateCharacterState({ outfit: validOutfit });
    }
    this.character.setOutfit(this.charState.outfit);
    this.character.applyCharacterSpec(this.activeChar);

    // 씬 설정 복원
    this.scene3d.setBloom(this.state.bloomEnabled);
    this.scene3d.setMood(this.state.mood);

    // 한국어 자연어 기본 발화 파라미터 1회 보정 (기존 1.18/0.98 미조정 상태 -> 1.06/0.96)
    try {
      if (!localStorage.getItem('sehee3d_voice_ko_preset_v1')) {
        const curV = this.charState?.voice;
        if (curV && Math.abs((curV.pitch ?? 1.18) - 1.18) < 0.001 && Math.abs((curV.rate ?? 0.98) - 0.98) < 0.001) {
          this.charState = storage.updateCharacterState({ voice: { pitch: 1.06, rate: 0.96 } });
        }
        localStorage.setItem('sehee3d_voice_ko_preset_v1', '1');
      }
    } catch {
      // localStorage 접근 예외 무시
    }

    // 과거 Gemini TTS / Edge Neural 저장값은 오류 없이 기본 한국어 내장 음성으로 자동 마이그레이션
    const curVoiceName = String(this.charState?.voice?.voiceName || '');
    if (curVoiceName.startsWith('gemini-tts:') || curVoiceName === '__neural__' || curVoiceName === 'system:auto') {
      this.charState = storage.updateCharacterState({ voice: { voiceName: '' } });
    }

    // 음성 설정 복원
    this.voice.setTtsEnabled(this.state.ttsEnabled);
    this.voice.setHandsFree(this.state.handsFree !== false);
    this.voice.setBgmVolume(this.state.bgmVolume);

    // 상태 표시 동기화
    this.ai.emitStatus(this.state.apiKey);
    this._renderAffection();
    this._renderDressroom();
    this._renderMemoryLists();
    this._syncOptionsForm();
    this._syncMoodButtons();
  }

  _initUI() {
    // 1. 카메라 프리셋 버튼
    document.querySelectorAll('.cam-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.cam-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.scene3d.applyCameraPreset(btn.dataset.cam, this.character);
      });
    });

    // 2. 상단 우측 단일 UI 토글 & 세로 투명 6아이콘 메뉴 (기본 접힘)
    $('btn-ui-toggle').addEventListener('click', e => {
      e.stopPropagation();
      const isCurrentlyOpen = !$('top-menu-drawer').classList.contains('collapsed');
      this.setTopMenuOpen(!isCurrentlyOpen);
    });

    $('btn-briefing').addEventListener('click', () => this.runBriefing());
    $('btn-close-briefing').addEventListener('click', () => $('briefing-card').classList.add('hidden'));

    $('btn-mood').addEventListener('click', e => {
      e.stopPropagation();
      const willOpen = $('mood-popover').classList.contains('hidden');
      $('mood-popover').classList.toggle('hidden', !willOpen);
      $('btn-mood').classList.toggle('toggle-on', willOpen);
    });

    $('quick-mood-grid').addEventListener('click', e => {
      const btn = e.target.closest('button[data-mood]');
      if (!btn) return;
      this.setMood(btn.dataset.mood);
    });

    // 실사 모드 무드 10종 팝오버 및 옵션 셀렉트 동적 생성
    this._buildMoodControls();

    $('btn-quick-ar').addEventListener('click', () => this.toggleAR(!this.scene3d.arEnabled));

    $('btn-options').addEventListener('click', () => {
      $('mood-popover').classList.add('hidden');
      $('btn-mood').classList.remove('toggle-on');
      this._syncOptionsForm();
      this._populateVoiceSelect();
      $('modal-options').classList.remove('hidden');
    });

    // 호감도 뱃지 클릭 시 정보 토스트
    $('affection-badge').addEventListener('click', () => {
      const info = getAffectionLevelInfo(this.charState.affection);
      this.showToast(`${this.activeChar.name} ♥ Lv.${info.level} '${info.title}' (${info.points} / ${info.nextPoints}pt)`);
    });

    // 포모도로 상단 HUD 버튼
    $('pomo-hud-pause').addEventListener('click', () => this.pomodoro.togglePause());
    $('pomo-hud-stop').addEventListener('click', () => {
      this.pomodoro.stop(true);
      this.showToast('집중 타이머를 중지했어요.');
    });

    // 3. 우측 슬림 독
    $('dock-dressroom').addEventListener('click', () => {
      this._renderDressroom();
      $('modal-dressroom').classList.remove('hidden');
    });

    $('dock-pose').addEventListener('click', () => {
      const drawer = $('pose-drawer');
      const hidden = drawer.classList.toggle('hidden');
      $('dock-pose').classList.toggle('active', !hidden);
      // 하단 UI 겹침 방지: 포즈 패널 열면 키보드 입력창 닫기
      if (!hidden) this.openKeyboardInput(false);
    });
    $('btn-close-pose').addEventListener('click', () => {
      $('pose-drawer').classList.add('hidden');
      $('dock-pose').classList.remove('active');
    });

    $('dock-assistant').addEventListener('click', () => {
      this._renderMemoryLists();
      this._renderGameBanner();
      $('modal-assistant').classList.remove('hidden');
    });

    // 4. 포즈(11종) · 표정(8종) · 립싱크 테스트
    $('pose-bar').addEventListener('click', e => {
      const btn = e.target.closest('button[data-pose]');
      if (!btn) return;
      this._cancelAutoReturn();
      // 사용자가 수동으로 선택한 포즈는 유지 (대기 선택 시 잠금 해제)
      this.manualPoseLocked = btn.dataset.pose !== 'idle';
      this.setPoseAndSync(btn.dataset.pose, true);
    });

    $('expr-bar').addEventListener('click', e => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.id === 'btn-lipsync-test') {
        this.manualLipsyncTest = !this.manualLipsyncTest;
        this.character.setTalking(this.manualLipsyncTest);
        btn.classList.toggle('toggle-on', this.manualLipsyncTest);
        btn.textContent = this.manualLipsyncTest ? '립싱크 ON' : '립싱크 테스트';
        return;
      }
      if (btn.dataset.expr) {
        this.setExprAndSync(btn.dataset.expr);
      }
    });

    // 5. 하단 초미니멀 3요소 독 (좌: 카메라 / 중: 파란 물결 오브 / 우: 키보드)
    $('voice-orb').addEventListener('click', () => {
      this.voice.unlockAudio();
      // 세희가 발화 중이면 즉시 발화 중단 후 standby 복귀
      if (this.voice.isSpeaking) {
        this.voice.stopSpeaking();
        this._setOrbState('standby');
        return;
      }
      if (this.aiBusy) return;
      this.voice.startListening();
    });

    $('btn-keyboard').addEventListener('click', e => {
      e.stopPropagation();
      const form = $('chat-input-form');
      const willOpen = form.classList.contains('hidden');
      this.openKeyboardInput(willOpen);
    });

    $('chat-input-form').addEventListener('submit', e => {
      e.preventDefault();
      const input = $('chat-input');
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      this.openKeyboardInput(false);
      this.handleUserInput(text);
    });

    $('btn-vision').addEventListener('click', () => {
      $('vision-file-input').value = '';
      $('vision-file-input').click();
    });

    $('vision-file-input').addEventListener('change', e => {
      const file = e.target.files?.[0];
      if (file) this.handleVisionFile(file);
    });

    // 6. 모달 닫기 공통 (닫기 버튼 + 백드롭 클릭)
    document.querySelectorAll('.modal-close').forEach(btn => {
      btn.addEventListener('click', () => {
        $(btn.dataset.close)?.classList.add('hidden');
      });
    });
    document.querySelectorAll('.modal-backdrop').forEach(bd => {
      bd.addEventListener('click', e => {
        if (e.target === bd) bd.classList.add('hidden');
      });
    });

    // 팝오버 및 텍스트 입력창 외부 클릭 시 닫기
    document.addEventListener('click', e => {
      const pop = $('mood-popover');
      const moodBtn = $('btn-mood');
      if (!pop.classList.contains('hidden') && !pop.contains(e.target) && !moodBtn.contains(e.target)) {
        pop.classList.add('hidden');
        moodBtn.classList.remove('toggle-on');
      }
      const chatForm = $('chat-input-form');
      const kbBtn = $('btn-keyboard');
      if (!chatForm.classList.contains('hidden') && !chatForm.contains(e.target) && !kbBtn.contains(e.target)) {
        this.openKeyboardInput(false);
      }
    });

    // 7. 비서 패널 탭 & 기능 바인딩
    this._bindAssistantModal();

    // 8. 옵션 모달 바인딩
    this._bindOptionsModal();
  }

  _bindAssistantModal() {
    $('assistant-tabs').addEventListener('click', e => {
      const btn = e.target.closest('.tab-btn');
      if (!btn) return;
      document.querySelectorAll('#assistant-tabs .tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      document.querySelectorAll('#modal-assistant .tab-pane').forEach(p => p.classList.add('hidden'));
      $(btn.dataset.tab)?.classList.remove('hidden');
    });

    // 할 일 추가
    $('todo-add-form').addEventListener('submit', e => {
      e.preventDefault();
      const input = $('todo-input');
      if (!input.value.trim()) return;
      memory.addTodo(input.value.trim());
      input.value = '';
      this._renderMemoryLists();
    });

    // 메모 추가
    $('memo-add-form').addEventListener('submit', e => {
      e.preventDefault();
      const input = $('memo-input');
      if (!input.value.trim()) return;
      memory.addMemo(input.value.trim());
      input.value = '';
      this._renderMemoryLists();
    });

    // 포모도로 프리셋 시작
    document.querySelectorAll('.pomo-start-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const mins = parseInt(btn.dataset.min, 10) || 25;
        this.pomodoro.start(mins);
        $('modal-assistant').classList.add('hidden');
        const msg = EVENT_DIALOGUES.pomodoroStart[Math.floor(Math.random() * EVENT_DIALOGUES.pomodoroStart.length)];
        this.performResponse(`${mins}분 타이머 시작! ${msg}`, 'sit_chair', 'smile');
      });
    });

    $('btn-pomo-pause').addEventListener('click', () => this.pomodoro.togglePause());
    $('btn-pomo-stop').addEventListener('click', () => {
      this.pomodoro.stop(true);
      this.showToast('타이머를 중지했어요.');
    });

    // 미니게임 3종
    $('btn-game-fortune').addEventListener('click', () => {
      const f = this.miniGame.drawFortune();
      const box = $('fortune-result-box');
      box.classList.remove('hidden');
      box.innerHTML =
        `<strong>${f.grade} (${f.score}점)</strong><br>` +
        `${f.msg}<br>` +
        `<small>행운 아이템: ${f.item} · 행운 색상: ${f.color}</small>`;
      this.performResponse(f.speech, f.pose, f.expr);
    });

    $('btn-game-wordchain').addEventListener('click', () => {
      const r = this.miniGame.startWordChain();
      this._renderGameBanner();
      $('modal-assistant').classList.add('hidden');
      this.performResponse(r.text, r.pose, r.expr);
    });

    $('btn-game-twentyq').addEventListener('click', () => {
      const r = this.miniGame.startTwentyQ();
      this._renderGameBanner();
      $('modal-assistant').classList.add('hidden');
      this.performResponse(r.text, r.pose, r.expr);
    });

    $('btn-game-stop').addEventListener('click', () => {
      this.miniGame.stopGame();
      this._renderGameBanner();
      this.showToast('진행 중인 게임을 종료했어요.');
    });
  }

  _bindOptionsModal() {
    // 캐릭터 드롭다운 초기화
    const charSelect = $('opt-character');
    charSelect.innerHTML = '';
    getCharacterRoster().forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = `${c.name} (${c.englishName})`;
      charSelect.appendChild(opt);
    });

    // 성격 프리셋 드롭다운 초기화
    const persSelect = $('opt-personality');
    persSelect.innerHTML = '';
    Object.values(PERSONALITY_PRESETS).forEach(p => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.label;
      persSelect.appendChild(opt);
    });

    // API 키 보기/숨기기
    $('btn-toggle-key-vis').addEventListener('click', () => {
      const inp = $('opt-api-key');
      const isPwd = inp.type === 'password';
      inp.type = isPwd ? 'text' : 'password';
      $('btn-toggle-key-vis').textContent = isPwd ? '숨김' : '보기';
    });

    // API 키 삭제
    $('btn-delete-api-key').addEventListener('click', () => {
      $('opt-api-key').value = '';
      storage.update({ apiKey: '', model: APP_CONSTANTS.DEFAULT_MODEL });
      this.state = storage.getState();
      this.ai.lightPool = [];
      this.ai.deepPool = [];
      this.ai.availableModels = [];
      this.ai.resetCooldown('');
      this.ai.setKeyValidated(false, '');
      this._renderModelSelect([], APP_CONSTANTS.DEFAULT_MODEL);
      this._setApiValidBadge('empty', '미입력');
      this._setApiHelperMsg('API 키가 삭제되었습니다.', true);
    });

    // API 키 입력 수정 시 미검증 상태로 전환
    $('opt-api-key').addEventListener('input', () => {
      const val = $('opt-api-key').value.trim();
      if (!val) {
        this._setApiValidBadge('empty', '미입력');
      } else {
        this._setApiValidBadge('empty', '검증 필요');
      }
    });

    // 3단계 API 키 검증 & 사용 가능한 모델 전체 불러오기
    $('btn-validate-api').addEventListener('click', async () => {
      const rawKey = $('opt-api-key').value.trim();
      const preferredModel = $('opt-model').value || this.state.model || APP_CONSTANTS.DEFAULT_MODEL;
      this._setApiValidBadge('checking', '검증 중...');
      this._setApiHelperMsg('1단계 형식 → 2단계 모델 목록 조회 → 3단계 생성 핑 검증 중...', null);

      const res = await this.ai.validateApiKeyAndLoadModels(rawKey, preferredModel);

      if (res.models && res.models.length > 0) {
        this._renderModelSelect(res.models, res.selectedModel);
      } else if (!res.ok && res.step <= 2) {
        this._renderModelSelect([], APP_CONSTANTS.DEFAULT_MODEL);
      }

      if (res.ok) {
        storage.update({ apiKey: rawKey, model: res.selectedModel });
        this.state = storage.getState();
        this._setApiValidBadge('valid', `유효함 (모델 ${res.models.length}개 사용 가능)`);
        this._setApiHelperMsg(res.message, true);
      } else {
        // 키가 잘못된 경우 빈 상태가 아니면 기존 저장 키를 강제 덮어쓰지 않음 (잘못된 키 저장 방지)
        if (res.badge === 'empty') {
          storage.update({ apiKey: '' });
          this.state = storage.getState();
        }
        const badgeLabel = {
          empty: '미입력',
          invalid: '잘못된 API 키',
          quota: '할당량 초과(429)',
          network: '네트워크 오류'
        }[res.badge] || '검증 실패';
        this._setApiValidBadge(res.badge || 'invalid', badgeLabel);
        this._setApiHelperMsg(res.message, false);
      }
    });

    // 모델 콤보박스 변경 시 즉시 localStorage 저장
    $('opt-model').addEventListener('change', e => {
      const selected = e.target.value || APP_CONSTANTS.DEFAULT_MODEL;
      storage.update({ model: selected });
      this.state = storage.getState();
      this._setApiHelperMsg(`모델이 '${selected}'(으)로 저장되었습니다. 필요 시 연결 테스트를 눌러 확인하세요.`, true);
    });

    // 선택 모델 3단계 경량 생성 핑 연결 테스트
    $('btn-test-api').addEventListener('click', async () => {
      const rawKey = $('opt-api-key').value.trim() || this.state.apiKey;
      const model = $('opt-model').value || APP_CONSTANTS.DEFAULT_MODEL;
      this._setApiValidBadge('checking', '검증 중...');
      this._setApiHelperMsg(`'${model}' 모델 경량 생성 핑 테스트 중...`, null);

      const res = await this.ai.pingSelectedModel(rawKey, model);
      if (res.ok) {
        storage.update({ apiKey: rawKey, model });
        this.state = storage.getState();
        const cnt = this.ai.availableModels.length;
        this._setApiValidBadge('valid', cnt > 0 ? `유효함 (모델 ${cnt}개 사용 가능)` : '유효함');
        this._setApiHelperMsg(res.message, true);
      } else {
        const badgeLabel = {
          empty: '미입력',
          invalid: '잘못된 API 키',
          quota: '할당량 초과(429)',
          network: '네트워크 오류'
        }[res.badge] || '연결 실패';
        this._setApiValidBadge(res.badge || 'invalid', badgeLabel);
        this._setApiHelperMsg(res.message, false);
      }
    });

    // 쿨다운 초기화
    $('btn-reset-cooldown').addEventListener('click', () => {
      this.ai.resetCooldown(this.state.apiKey);
      this._setApiHelperMsg('모든 모델의 쿨다운이 초기화되었습니다.', true);
    });

    // 2중 실시간 검색 설정 (Tavily 1순위 API 키 + Cloudflare 2순위 프록시 URL)
    const tavilyInput = $('opt-tavily-key');
    const workerInput = $('opt-search-worker-url');
    const searchMsg = $('search-cfg-msg');
    const setSearchMsg = (txt, ok) => {
      if (!searchMsg) return;
      searchMsg.textContent = txt;
      searchMsg.className = 'helper-msg' + (ok === true ? ' ok' : ok === false ? ' err' : '');
    };
    const saveSearchConfig = (silent = false) => {
      const tavilyApiKey = (tavilyInput?.value || '').trim();
      const rawWorker = (workerInput?.value || '').trim();
      const isValidWorker = /^https?:\/\//i.test(rawWorker);
      const searchWorkerUrl = isValidWorker ? rawWorker : APP_CONSTANTS.DEFAULT_SEARCH_WORKER_URL;
      if (workerInput && !isValidWorker) workerInput.value = searchWorkerUrl;
      storage.update({ tavilyApiKey, searchWorkerUrl });
      this.state = storage.getState();
      if (!silent) {
        if (rawWorker && !isValidWorker) {
          setSearchMsg('URL 형식이 올바르지 않아 기본 Cloudflare 프록시 URL로 복원 저장했습니다.', false);
          return;
        }
        setSearchMsg(
          tavilyApiKey
            ? 'Tavily 1순위 키와 Cloudflare 2순위 URL이 저장되었습니다.'
            : 'Cloudflare 2순위 검색 프록시 URL이 저장되었습니다. (Tavily 미입력 시 자동 폴백)',
          true
        );
      }
    };

    $('btn-toggle-tavily-vis')?.addEventListener('click', () => {
      if (!tavilyInput) return;
      const show = tavilyInput.type === 'password';
      tavilyInput.type = show ? 'text' : 'password';
      $('btn-toggle-tavily-vis').textContent = show ? '숨김' : '보기';
    });

    $('btn-delete-tavily-key')?.addEventListener('click', () => {
      if (tavilyInput) tavilyInput.value = '';
      storage.update({ tavilyApiKey: '' });
      this.state = storage.getState();
      setSearchMsg('Tavily 키가 삭제되었습니다. 실시간 검색 시 Cloudflare 2순위가 자동 동작합니다.', null);
    });

    $('btn-save-search-cfg')?.addEventListener('click', () => saveSearchConfig(false));
    tavilyInput?.addEventListener('change', () => saveSearchConfig(true));
    workerInput?.addEventListener('change', () => saveSearchConfig(true));

    // 캐릭터 변경
    charSelect.addEventListener('change', () => {
      storage.update({ activeCharacterId: charSelect.value });
      this.ai.clearHistory();
      this._applySavedState();
      this._populateVoiceSelect();
      this.showToast(`캐릭터를 '${this.activeChar.name}'(으)로 전환했어요.`);
    });

    // 성격 프리셋 변경
    persSelect.addEventListener('change', () => {
      this.charState = storage.updateCharacterState({ personality: persSelect.value });
      this.showToast(`성격이 '${PERSONALITY_PRESETS[persSelect.value]?.label}' 모드로 변경되었어요.`);
    });

    // TTS / 핸즈프리 토글
    $('opt-tts-toggle').addEventListener('change', e => {
      storage.update({ ttsEnabled: e.target.checked });
      this.voice.setTtsEnabled(e.target.checked);
    });

    $('opt-handsfree-toggle').addEventListener('change', e => {
      storage.update({ handsFree: e.target.checked });
      this.voice.setHandsFree(e.target.checked);
    });

    // 목소리 · 피치 · 속도 · 볼륨 (캐릭터별 저장)
    $('opt-voice-select').addEventListener('change', e => {
      this.charState = storage.updateCharacterState({ voice: { voiceName: e.target.value } });
    });

    $('opt-pitch').addEventListener('input', e => {
      const val = parseFloat(e.target.value);
      $('val-pitch').textContent = val.toFixed(2);
      this.charState = storage.updateCharacterState({ voice: { pitch: val } });
    });

    $('opt-rate').addEventListener('input', e => {
      const val = parseFloat(e.target.value);
      $('val-rate').textContent = val.toFixed(2);
      this.charState = storage.updateCharacterState({ voice: { rate: val } });
    });

    $('opt-volume').addEventListener('input', e => {
      const val = parseFloat(e.target.value);
      $('val-volume').textContent = val.toFixed(2);
      this.charState = storage.updateCharacterState({ voice: { volume: val } });
    });

    $('btn-voice-test').addEventListener('click', async () => {
      // iOS Safari 비동기 오디오 재생을 위해 테스트 클릭 제스처에서 강제 오디오 세션 프라이밍
      this.voice.unlockAudio(true);
      const selectedVoiceName = $('opt-voice-select')?.value ?? this.charState.voice.voiceName;
      if (selectedVoiceName !== this.charState.voice.voiceName) {
        this.charState = storage.updateCharacterState({ voice: { voiceName: selectedVoiceName } });
      }
      const sample = `안녕, 나는 ${this.activeChar.name}야! 지금 목소리 어때? 마음에 들어?`;
      this.showSubtitle(sample);
      const res = await this.voice.speak(
        sample,
        { ...this.charState.voice, voiceName: selectedVoiceName, lang: this.activeChar.voice.lang },
        this.activeChar.voice.preferredNames
      );
      if (res?.ok && res.voiceLabel) {
        this.showToast(`🔊 ${res.voiceLabel} 테스트 재생 중`);
      }
    });

    // 블룸 · AR · 무드 · BGM
    $('opt-bloom-toggle').addEventListener('change', e => {
      storage.update({ bloomEnabled: e.target.checked });
      this.scene3d.setBloom(e.target.checked);
    });

    $('opt-ar-toggle').addEventListener('change', async e => {
      await this.toggleAR(e.target.checked);
    });

    $('opt-mood-select').addEventListener('change', e => {
      this.setMood(e.target.value);
    });

    $('opt-bgm-volume').addEventListener('input', e => {
      const v = parseFloat(e.target.value);
      $('val-bgm').textContent = `${Math.round(v * 100)}%`;
      storage.update({ bgmVolume: v });
      this.voice.setBgmVolume(v);
    });

    // 대화 기억만 수동 초기화
    $('btn-clear-chat-memory')?.addEventListener('click', () => {
      const ok = window.confirm('세희와 나눈 지난 대화 기억을 초기화할까요?');
      if (!ok) return;
      this.ai.clearPersistentMemory();
      this.showToast('대화 기억을 초기화했어요.');
    });

    // 데이터 초기화
    $('btn-reset-all').addEventListener('click', () => {
      const ok = window.confirm('API 키, 호감도, 메모, 할 일, 음성 설정을 모두 초기화할까요?');
      if (!ok) return;
      this.voice.stopSpeaking();
      this.pomodoro.stop(true);
      this.miniGame.stopGame();
      this.ai.clearPersistentMemory();
      this.ai.resetCooldown('');
      storage.resetAll();
      this.ai.lightPool = [];
      this.ai.deepPool = [];
      this.ai.availableModels = [];
      this.ai.resetCooldown('');
      this.ai.setKeyValidated(false, '');
      this._renderModelSelect([], APP_CONSTANTS.DEFAULT_MODEL);
      this._setApiValidBadge('empty', '미입력');
      this._applySavedState();
      this._populateVoiceSelect();
      this.showToast('모든 데이터가 초기화되었습니다.');
    });
  }

  _formatKoreanVoiceLabel(voice) {
    const raw = String(voice?.name || '한국어 음성').trim();
    const cleaned = raw
      .replace(/^Microsoft\s+/i, '')
      .replace(/\s*-\s*Korean\s*\(Korea\)/i, '')
      .replace(/\s*\(Korea\)/i, '')
      .trim() || raw;
    const low = raw.toLowerCase();
    if (/sunhi|natural|neural|online/.test(low)) return `[고품질 자연] ${cleaned}`;
    if (/yuna|sora|enhanced|premium/.test(low)) return `[고음질] ${cleaned}`;
    if (low.includes('google') && (low.includes('한국') || low.includes('korean'))) return '[Google 한국어]';
    return `${cleaned} (한국어)`;
  }

  _populateVoiceSelect() {
    const sel = $('opt-voice-select');
    if (!sel) return;
    const voices = this.voice.getAvailableVoices();
    const savedKey = String(this.charState?.voice?.voiceName || this.charState?.voice?.voiceURI || '').trim();

    sel.innerHTML = '';

    // 기본 한국어 내장 음성 (iOS 유나 프리미엄 / 기기 최우선 한국어 음성 자동 연동)
    const sysAutoOpt = document.createElement('option');
    sysAutoOpt.value = '';
    sysAutoOpt.textContent = '[내장 음성] 기기 기본 한국어 (자동 / 유나)';
    sel.appendChild(sysAutoOpt);

    voices.forEach(v => {
      const opt = document.createElement('option');
      opt.value = v.name;
      opt.textContent = this._formatKoreanVoiceLabel(v);
      sel.appendChild(opt);
    });

    // 저장된 값이 한국어 목록에 존재할 때만 선택 (과거 gemini-tts:* / 외국어 voiceURI는 오류 없이 기본값 대체)
    if (!savedKey || savedKey.startsWith('gemini-tts:') || savedKey === '__neural__' || savedKey === 'system:auto') {
      sel.value = '';
    } else {
      const matched = voices.find(v => v.name === savedKey || v.voiceURI === savedKey);
      sel.value = matched ? matched.name : '';
    }
  }

  /**
   * 앱 초기 부팅 시 저장된 API 키가 있으면 토큰 소모 없이 GET /v1beta/models만 1회 호출해 콤보박스 로드
   */
  async _bootstrapApiModels() {
    this.state = storage.getState();
    const savedKey = (this.state.apiKey || '').trim();
    const savedModel = this.state.model || APP_CONSTANTS.DEFAULT_MODEL;

    if (!savedKey) {
      this.ai.setKeyValidated(false, '');
      this._renderModelSelect([], APP_CONSTANTS.DEFAULT_MODEL);
      this._setApiValidBadge('empty', '미입력');
      return;
    }

    this._renderModelSelect([], savedModel);
    this._setApiValidBadge('checking', '검증 중...');
    const res = await this.ai.fetchAvailableModels(savedKey);

    if (res.ok) {
      const chosen = res.models.some(m => m.id === savedModel)
        ? savedModel
        : (res.models.some(m => m.id === APP_CONSTANTS.DEFAULT_MODEL) ? APP_CONSTANTS.DEFAULT_MODEL : res.models[0].id);
      this._renderModelSelect(res.models, chosen);
      if (chosen !== savedModel) {
        storage.update({ model: chosen });
        this.state = storage.getState();
      }
      this.ai.setKeyValidated(true, savedKey);
      this._setApiValidBadge('valid', `유효함 (모델 ${res.models.length}개 사용 가능)`);
    } else {
      this.ai.setKeyValidated(false, savedKey);
      const badgeLabel = {
        empty: '미입력',
        invalid: '잘못된 API 키',
        quota: '할당량 초과(429)',
        network: '네트워크 오류'
      }[res.badge] || '검증 필요';
      this._setApiValidBadge(res.badge || 'invalid', badgeLabel);
    }
  }

  _setOrbState(state) {
    if (this.orb) this.orb.setState(state);
    const btn = $('voice-orb');
    if (!btn) return;
    btn.classList.remove('state-standby', 'state-listening', 'state-thinking', 'state-speaking');
    btn.classList.add(`state-${state}`);
  }

  _renderModelSelect(models = [], selectedId = APP_CONSTANTS.DEFAULT_MODEL) {
    const sel = $('opt-model');
    if (!sel) return;
    sel.innerHTML = '';

    const defId = APP_CONSTANTS.DEFAULT_MODEL;
    if (!Array.isArray(models) || models.length === 0) {
      const opt = document.createElement('option');
      const fallbackId = selectedId || defId;
      const tierTag = getFreeModelTier(fallbackId) === 'deep' ? '[3순위 심화]' : '[2순위 경량]';
      opt.value = fallbackId;
      opt.textContent = fallbackId === defId
        ? `${tierTag} ${defId} (기본 권장)`
        : `${tierTag} ${fallbackId}`;
      sel.appendChild(opt);
      sel.value = opt.value;
      return;
    }

    models.forEach(m => {
      const opt = document.createElement('option');
      const tierTag = m.tier === 'deep' ? '[3순위 심화]' : '[2순위 경량]';
      opt.value = m.id;
      opt.textContent = m.id === defId
        ? `${tierTag} ${m.id} (기본 권장)`
        : (m.displayName && m.displayName !== m.id
          ? `${tierTag} ${m.id} — ${m.displayName}`
          : `${tierTag} ${m.id}`);
      sel.appendChild(opt);
    });

    if (models.some(m => m.id === selectedId)) {
      sel.value = selectedId;
    } else if (models.some(m => m.id === defId)) {
      sel.value = defId;
    } else {
      sel.value = models[0].id;
    }
  }

  _setApiValidBadge(state, label) {
    const el = $('api-valid-badge');
    if (!el) return;
    el.className = `api-valid-badge ${state || 'empty'}`;
    el.textContent = label;
  }

  _syncOptionsForm() {
    this.state = storage.getState();
    this.charState = storage.getCharacterState(this.activeChar.id);

    $('opt-api-key').value = this.state.apiKey || '';
    if ($('opt-tavily-key')) $('opt-tavily-key').value = this.state.tavilyApiKey || '';
    if ($('opt-search-worker-url')) {
      $('opt-search-worker-url').value = this.state.searchWorkerUrl || APP_CONSTANTS.DEFAULT_SEARCH_WORKER_URL;
    }
    this._renderModelSelect(this.ai.availableModels, this.state.model || APP_CONSTANTS.DEFAULT_MODEL);
    $('opt-character').value = this.activeChar.id;
    $('opt-personality').value = this.charState.personality || 'innocent';
    $('opt-tts-toggle').checked = Boolean(this.state.ttsEnabled);
    $('opt-handsfree-toggle').checked = Boolean(this.state.handsFree);
    $('opt-bloom-toggle').checked = Boolean(this.state.bloomEnabled);
    $('opt-ar-toggle').checked = Boolean(this.scene3d.arEnabled);
    $('opt-mood-select').value = this.state.mood || 'day';
    this._populateVoiceSelect();

    const v = this.charState.voice;
    $('opt-pitch').value = v.pitch;
    $('val-pitch').textContent = Number(v.pitch).toFixed(2);
    $('opt-rate').value = v.rate;
    $('val-rate').textContent = Number(v.rate).toFixed(2);
    $('opt-volume').value = v.volume;
    $('val-volume').textContent = Number(v.volume).toFixed(2);

    $('opt-bgm-volume').value = this.state.bgmVolume || 0;
    $('val-bgm').textContent = `${Math.round((this.state.bgmVolume || 0) * 100)}%`;
  }

  _setApiHelperMsg(text, ok) {
    const el = $('api-test-msg');
    el.textContent = text;
    el.className = 'helper-msg' + (ok === true ? ' ok' : ok === false ? ' err' : '');
  }

  // ================= UI 렌더링 =================
  _renderAiStatus({ state, label }) {
    const dot = $('ai-status-dot');
    dot.className = 'status-dot ' + state;
    $('ai-status-text').textContent = label;
  }

  _renderAffection() {
    const info = getAffectionLevelInfo(this.charState.affection);
    $('affection-text').textContent = `Lv.${info.level} ${this.activeChar.name}`;
  }

  _renderDressroom() {
    const outfitWrap = $('dressroom-outfits');
    if (!outfitWrap) return;
    outfitWrap.innerHTML = '';
    OUTFIT_LIST.forEach(item => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'outfit-card' + (this.charState.outfit === item.id ? ' active' : '');
      btn.innerHTML = `<div class="outfit-card-name">${item.label}</div><div class="outfit-card-desc">${item.desc}</div>`;
      btn.addEventListener('click', () => {
        this.charState = storage.updateCharacterState({ outfit: item.id });
        this.character.setOutfit(item.id);
        this._renderDressroom();
      });
      outfitWrap.appendChild(btn);
    });
  }

  _renderMemoryLists() {
    const data = memory.getAll();

    // 할 일
    const todoUl = $('todo-list');
    todoUl.innerHTML = '';
    if (data.todos.length === 0) {
      todoUl.innerHTML = '<li class="empty-hint">등록된 할 일이 없습니다.</li>';
    } else {
      data.todos.forEach(item => {
        const li = document.createElement('li');
        li.className = 'item-row' + (item.done ? ' done' : '');
        const label = document.createElement('label');
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = Boolean(item.done);
        cb.addEventListener('change', () => {
          memory.toggleTodo(item.id);
          this._renderMemoryLists();
        });
        const span = document.createElement('span');
        span.textContent = item.text;
        label.append(cb, span);

        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'item-del-btn';
        del.textContent = '삭제';
        del.addEventListener('click', () => {
          memory.deleteTodo(item.id);
          this._renderMemoryLists();
        });

        li.append(label, del);
        todoUl.appendChild(li);
      });
    }

    // 메모
    const memoUl = $('memo-list');
    memoUl.innerHTML = '';
    if (data.memos.length === 0) {
      memoUl.innerHTML = '<li class="empty-hint">저장된 메모가 없습니다.</li>';
    } else {
      data.memos.forEach(item => {
        const li = document.createElement('li');
        li.className = 'item-row';
        const span = document.createElement('span');
        span.textContent = item.text;

        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'item-del-btn';
        del.textContent = '삭제';
        del.addEventListener('click', () => {
          memory.deleteMemo(item.id);
          this._renderMemoryLists();
        });

        li.append(span, del);
        memoUl.appendChild(li);
      });
    }
  }

  _renderGameBanner() {
    const active = this.miniGame.getActiveGame();
    const banner = $('game-status-banner');
    const stopBtn = $('btn-game-stop');
    if (active === 'wordchain') {
      banner.textContent = `🔤 끝말잇기 진행 중! 현재 제시어: '${this.miniGame.lastWord}'`;
      stopBtn.classList.remove('hidden');
    } else if (active === 'twentyq') {
      banner.textContent = `❓ 스무고개 진행 중! (${this.miniGame.tqCount}/20) 질문하거나 '힌트'를 입력해 보세요.`;
      stopBtn.classList.remove('hidden');
    } else {
      banner.textContent = '진행 중인 게임 없음 — 오프라인/429에서도 완벽 작동!';
      stopBtn.classList.add('hidden');
    }
  }

  _buildMoodControls() {
    const grid = $('quick-mood-grid');
    const sel = $('opt-mood-select');
    if (grid) grid.innerHTML = '';
    if (sel) sel.innerHTML = '';

    MOOD_ORDER.forEach(id => {
      const m = MOOD_PRESETS[id];
      if (!m) return;
      if (grid) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'hud-btn';
        btn.dataset.mood = id;
        btn.textContent = m.label;
        grid.appendChild(btn);
      }
      if (sel) {
        const opt = document.createElement('option');
        opt.value = id;
        opt.textContent = m.label;
        sel.appendChild(opt);
      }
    });
  }

  _syncMoodButtons() {
    const mood = this.state.mood || 'day';
    document.querySelectorAll('#quick-mood-grid button').forEach(b => {
      b.classList.toggle('active', b.dataset.mood === mood);
    });
    if ($('opt-mood-select')) $('opt-mood-select').value = mood;
  }

  /**
   * 음성 명령으로 전달된 UI/환경 제어 액션 실행
   */
  _handleVoiceUIAction(cmd) {
    if (!cmd || !cmd.action) return;
    switch (cmd.action) {
      case 'open_modal':
        if (cmd.modal === 'dressroom') {
          this._renderDressroom();
          $('modal-dressroom').classList.remove('hidden');
        } else if (cmd.modal === 'options') {
          this._syncOptionsForm();
          this._populateVoiceSelect();
          $('modal-options').classList.remove('hidden');
        }
        break;
      case 'close_modal':
        if (cmd.modal === 'dressroom') $('modal-dressroom').classList.add('hidden');
        else if (cmd.modal === 'options') $('modal-options').classList.add('hidden');
        break;
      case 'open_assistant': {
        this._renderMemoryLists();
        this._renderGameBanner();
        $('modal-assistant').classList.remove('hidden');
        const tabId = cmd.tab || 'tab-todo';
        document.querySelectorAll('#assistant-tabs .tab-btn').forEach(b => {
          b.classList.toggle('active', b.dataset.tab === tabId);
        });
        document.querySelectorAll('#modal-assistant .tab-pane').forEach(p => {
          p.classList.toggle('hidden', p.id !== tabId);
        });
        break;
      }
      case 'open_mood_popover':
        this.setTopMenuOpen(true);
        $('mood-popover').classList.remove('hidden');
        $('btn-mood').classList.add('toggle-on');
        break;
      case 'close_mood_popover':
        $('mood-popover').classList.add('hidden');
        $('btn-mood').classList.remove('toggle-on');
        break;
      case 'set_bloom':
        storage.update({ bloomEnabled: Boolean(cmd.enabled) });
        this.state = storage.getState();
        this.scene3d.setBloom(Boolean(cmd.enabled));
        if ($('opt-bloom-toggle')) $('opt-bloom-toggle').checked = Boolean(cmd.enabled);
        break;
      case 'set_ui_hidden':
        // UI 숨김/표시는 오직 상단 6개 세로 메뉴에만 적용 (좌상단·우측 3아이콘·하단 3요소 항상 유지)
        this.setTopMenuOpen(!Boolean(cmd.hidden));
        break;
      case 'open_pose_drawer':
        $('pose-drawer').classList.remove('hidden');
        $('dock-pose').classList.add('active');
        this.openKeyboardInput(false);
        break;
      case 'close_all':
        $('modal-dressroom').classList.add('hidden');
        $('modal-assistant').classList.add('hidden');
        $('modal-options').classList.add('hidden');
        $('briefing-card').classList.add('hidden');
        $('mood-popover').classList.add('hidden');
        $('btn-mood').classList.remove('toggle-on');
        $('pose-drawer').classList.add('hidden');
        $('dock-pose').classList.remove('active');
        break;
      case 'set_outfit':
        this.charState = storage.updateCharacterState({ outfit: cmd.outfit });
        this.character.setOutfit(cmd.outfit);
        this._renderDressroom();
        break;
      case 'set_mood':
        this.setMood(cmd.mood);
        break;
      case 'set_ar':
        this.toggleAR(Boolean(cmd.enabled));
        break;
      case 'set_camera':
        document.querySelectorAll('.cam-btn').forEach(b => {
          b.classList.toggle('active', b.dataset.cam === cmd.cam);
        });
        this.scene3d.applyCameraPreset(cmd.cam, this.character);
        break;
      default:
        break;
    }
  }

  // ================= 핵심 액션 =================
  /**
   * 상단 우측 세로 6아이콘 메뉴 펼침/접힘 제어 (다른 HUD 요소는 항상 유지)
   */
  setTopMenuOpen(open) {
    const drawer = $('top-menu-drawer');
    const toggleBtn = $('btn-ui-toggle');
    if (!drawer || !toggleBtn) return;
    drawer.classList.toggle('collapsed', !open);
    drawer.setAttribute('aria-hidden', String(!open));
    toggleBtn.classList.toggle('open', Boolean(open));
    toggleBtn.setAttribute('aria-expanded', String(Boolean(open)));
    if (!open) {
      $('mood-popover')?.classList.add('hidden');
      $('btn-mood')?.classList.remove('toggle-on');
    }
  }

  setMood(moodId) {
    if (!MOOD_PRESETS[moodId]) return;
    storage.update({ mood: moodId });
    this.state = storage.getState();
    this.scene3d.setMood(moodId);
    this._syncMoodButtons();
    this.showToast(`무드 조명: ${MOOD_PRESETS[moodId].label}`);
  }

  async toggleAR(enable) {
    const res = await this.scene3d.setARMode(enable, $('ar-video'));
    const active = Boolean(res.ok && res.enabled);
    $('btn-quick-ar').classList.toggle('toggle-on', active);
    $('btn-quick-ar').textContent = active ? 'AR 카메라 배경 ON' : 'AR 카메라 배경 OFF';
    $('opt-ar-toggle').checked = active;
    if (!res.ok && res.error) {
      this.showToast(res.error);
    } else if (active) {
      this.showToast('AR 카메라 배경이 켜졌습니다.');
    }
  }

  setPoseAndSync(poseId, updateCam = true) {
    this.character.setPose(poseId);
    document.querySelectorAll('#pose-bar button[data-pose]').forEach(b => {
      b.classList.toggle('active', b.dataset.pose === this.character.currentPose);
    });
    if (updateCam) {
      setTimeout(() => {
        this.scene3d.applyCameraPreset(this.scene3d.currentCamMode, this.character);
      }, 160);
    }
  }

  setExprAndSync(exprId) {
    this.character.setExpression(exprId);
    document.querySelectorAll('#expr-bar button[data-expr]').forEach(b => {
      b.classList.toggle('active', b.dataset.expr === this.character.currentExpr);
    });
  }

  /**
   * 호감도 획득 (출처별 쿨다운 · 도배 차단 · 일일 제한 · 실제 레벨업 시 펄스 연출)
   * @param {'touch'|'local_cmd'|'chat_light'|'chat_deep'|'vision'|'briefing'|'pomodoro'} source
   * @param {object} meta
   * @returns {number} 실제 증가한 호감도 포인트
   */
  addAffection(source, meta = {}) {
    const prevInfo = getAffectionLevelInfo(this.charState.affection);
    const now = Date.now();
    const todayStr = getLocalDateKey(new Date(now));
    const curState = storage.getState();

    const evalRes = evaluateAffectionGain({
      source,
      meta,
      currentLevel: prevInfo.level,
      now,
      cooldowns: this.affectionCooldowns,
      lastChatText: this.lastAffectionChatText,
      lastBriefingDate: curState.lastBriefingDate || '',
      todayStr
    });

    if (!evalRes || evalRes.delta <= 0) {
      return 0;
    }

    if (evalRes.nextTouchAt) this.affectionCooldowns.touch = evalRes.nextTouchAt;
    if (evalRes.nextPetAt) this.affectionCooldowns.pet = evalRes.nextPetAt;
    if (evalRes.nextChatAt) this.affectionCooldowns.chat = evalRes.nextChatAt;
    if (typeof evalRes.nextLastChatText === 'string') this.lastAffectionChatText = evalRes.nextLastChatText;
    if (evalRes.nextBriefingDate) {
      storage.update({ lastBriefingDate: evalRes.nextBriefingDate });
      this.state = storage.getState();
    }

    const nextPts = storage.addAffection(evalRes.delta, this.activeChar.id);
    this.charState = storage.getCharacterState(this.activeChar.id);
    const nextInfo = getAffectionLevelInfo(nextPts);
    this._renderAffection();

    if (nextInfo.level > prevInfo.level) {
      this._triggerLevelUpPulse();
      const msg = EVENT_DIALOGUES.levelUp(nextInfo.level, nextInfo.title);
      this.showToast(`💖 호감도 레벨 업! Lv.${nextInfo.level} ${nextInfo.title}`);
      setTimeout(() => this.performResponse(msg, 'dance', 'happy'), 1200);
    }

    return evalRes.delta;
  }

  _triggerLevelUpPulse() {
    const badge = $('affection-badge');
    if (!badge) return;
    badge.classList.remove('level-up-pulse');
    void badge.offsetWidth;
    badge.classList.add('level-up-pulse');
    clearTimeout(this.levelPulseTimer);
    this.levelPulseTimer = setTimeout(() => {
      badge.classList.remove('level-up-pulse');
    }, 1800);
  }

  openKeyboardInput(open) {
    const form = $('chat-input-form');
    form.classList.toggle('hidden', !open);
    $('btn-keyboard').classList.toggle('active', open);
    if (open) {
      // 하단 UI 겹침 방지: 키보드 입력창 열면 포즈 패널 닫기
      $('pose-drawer').classList.add('hidden');
      $('dock-pose').classList.remove('active');
      setTimeout(() => $('chat-input').focus(), 60);
    }
  }

  showSubtitle(text) {
    const bubble = $('subtitle-bubble');
    const textEl = $('subtitle-text');
    if (!bubble || !textEl) return;
    textEl.textContent = text;
    bubble.classList.remove('hidden', 'fading');

    clearTimeout(this.subtitleTimer);
    const fadeMs = Math.max(APP_CONSTANTS.SUBTITLE_FADE_MS, Math.min(18000, String(text || '').length * 95 + 2200));
    this.subtitleTimer = setTimeout(() => {
      bubble.classList.add('fading');
      setTimeout(() => {
        if (bubble.classList.contains('fading')) {
          bubble.classList.add('hidden');
        }
      }, 360);
    }, fadeMs);
  }

  speakAndShow(text, speakOpts = {}) {
    // 실제 TTS 발화 시 수동 립싱크 테스트 모드는 자동 해제하여 종료 시 입술이 정확히 닫히도록 동기화
    if (this.manualLipsyncTest) {
      this.manualLipsyncTest = false;
      const testBtn = $('btn-lipsync-test');
      if (testBtn) {
        testBtn.classList.remove('toggle-on');
        testBtn.textContent = '립싱크 테스트';
      }
    }
    const deferSubtitle = Boolean(speakOpts.queueAfterCurrent && this.voice.isSpeaking && this.voice.ttsEnabled);
    if (!deferSubtitle) {
      this.showSubtitle(text);
    }
    this.voice.speak(
      text,
      { ...this.charState.voice, lang: this.activeChar.voice.lang },
      this.activeChar.voice.preferredNames,
      deferSubtitle
        ? { ...speakOpts, onStart: () => this.showSubtitle(text) }
        : speakOpts
    );
  }

  /**
   * 3D 포즈/모션/표정만 0ms 즉시 적용 (TTS 발화와 분리해 Tier B 1차 즉시 선실행에 활용)
   */
  _applyVisualAction(pose = 'idle', expr = 'smile', motion = null, { updateCamera = false } = {}) {
    this._cancelAutoReturn();
    this.manualPoseLocked = false;

    const prevLow = this.character.isLowPose();
    const resolvedMotion = motion
      ? (motion.type === 'library' ? motion.spec : motion)
      : null;

    if (resolvedMotion && typeof resolvedMotion.compute === 'function') {
      this.character.setCustomMotion(resolvedMotion);
      document.querySelectorAll('#pose-bar button[data-pose]').forEach(b => b.classList.remove('active'));
      if (expr) this.setExprAndSync(expr);

      if (Boolean(resolvedMotion.isLow) !== prevLow || updateCamera) {
        setTimeout(() => this.scene3d.applyCameraPreset(this.scene3d.currentCamMode, this.character), 200);
      }

      const durMs = Math.max(4500, Math.round((resolvedMotion.defaultDuration || 6.0) * 1000));
      this.pendingReturnToIdle = true;
      this.minReturnAt = Date.now() + durMs;
      this._scheduleReturnToIdle(durMs);
      return;
    }

    if (pose !== null) {
      this.character.clearCustomMotion();
      this.setPoseAndSync(pose, prevLow || updateCamera);
    }
    if (expr) this.setExprAndSync(expr);

    // 앉기/눕기 같은 지속 포즈가 아닌 제스처성 반응은 대화 후 자연스럽게 대기 자세로 복귀
    const stayPoses = new Set(['sit_chair', 'sit_floor', 'lie_back', 'lie_side']);
    if (!stayPoses.has(this.character.currentPose)) {
      this.pendingReturnToIdle = true;
      this._scheduleReturnToIdle(4000);
    }
  }

  performResponse(text, pose = 'idle', expr = 'smile', motion = null, opts = {}) {
    this._applyVisualAction(pose, expr, motion, opts);
    this.speakAndShow(text);
  }

  showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
  }

  /**
   * 모닝/스케줄 브리핑 실행
   */
  async runBriefing() {
    this.showToast('브리핑 정보를 가져오고 있어요...');
    const briefing = await generateBriefing();
    this._renderBriefingCard(briefing);
    this.addAffection('briefing');
    this.performResponse(briefing.speech, 'bow', 'smile');
  }

  _renderBriefingCard(briefing) {
    $('briefing-datetime').textContent = `${briefing.dateStr} · ${briefing.timeStr}`;
    $('briefing-weather').textContent = briefing.weather.ok
      ? `🌤️ ${briefing.weather.city}: ${briefing.weather.temp}°C (${briefing.weather.condition}, 습도 ${briefing.weather.humidity}%)`
      : `🌤️ ${briefing.weather.condition}`;

    const ul = $('briefing-todo-list');
    ul.innerHTML = '';
    if (briefing.pendingTodos.length === 0) {
      ul.innerHTML = '<li>남은 할 일이 없습니다. 여유로운 하루 보내세요!</li>';
    } else {
      briefing.pendingTodos.slice(0, 5).forEach(t => {
        const li = document.createElement('li');
        li.textContent = `• ${t.text}`;
        ul.appendChild(li);
      });
    }
    $('briefing-card').classList.remove('hidden');
  }

  /**
   * 사용자 음성/텍스트 입력 통합 파이프라인 (1순위 로컬 0ms · 2순위 경량 풀 · 3순위 심화 풀)
   */
  async handleUserInput(rawText) {
    const text = String(rawText || '').trim();
    if (!text || this.aiBusy) return;

    this.voice.unlockAudio();
    this.state = storage.getState();

    // [1순위] 모든 자체 기능 명령 & 추임새/칭찬 즉답 — API 호출 0회, 0ms 즉시 실행
    const toolResult = await routeAssistantCommand(text, {
      miniGame: this.miniGame,
      pomodoro: this.pomodoro,
      currentMood: this.state.mood || 'day',
      onBriefingReady: briefing => this._renderBriefingCard(briefing),
      onMemoryChanged: () => this._renderMemoryLists(),
      onUIAction: cmd => this._handleVoiceUIAction(cmd)
    });

    if (toolResult && toolResult.handled) {
      this._renderGameBanner();
      if (toolResult.type === 'briefing') {
        this.addAffection('briefing');
      } else {
        this.addAffection('local_cmd');
      }
      this._renderAiStatus({ state: 'ready', label: '1순위 로컬' });
      this.performResponse(
        toolResult.text,
        toolResult.pose,
        toolResult.expr,
        toolResult.motion || null,
        { updateCamera: Boolean(toolResult.updateCamera) }
      );
      return;
    }

    // [2중 실시간 검색 (Tavily 1순위 -> Cloudflare 2순위) 또는 무료 Gemini 2·3순위 일반 대화]
    this.aiBusy = true;
    this.voice.setSuppressHandsFree(true);
    this._setOrbState('thinking');

    const useRealtimeSearch = needsRealtimeSearch(text);
    let searchStillRunning = useRealtimeSearch;
    if (useRealtimeSearch) {
      // 검색 시작 즉시 '생각/검색 중' 포즈 + 선행 대기 멘트 발화 (멘트 종료 후 검색이 남았을 때만 앰비언트 효과음 시작)
      if (!this.character.isLowPose() && !this.character.activeMotion) {
        this.character.setGesture('thinking_search', { duration: 10.0, loop: true });
        this.setExprAndSync('neutral');
      }
      this.speakAndShow(pickSearchFillerLine(), {
        onComplete: () => {
          if (searchStillRunning && this.aiBusy) {
            this.voice.startSearchWaitingSound();
          }
        }
      });
    }

    try {
      let result;
      if (useRealtimeSearch) {
        const searchResult = await performDualRealtimeSearch(text, {
          tavilyApiKey: this.state.tavilyApiKey,
          workerUrl: this.state.searchWorkerUrl
        });
        result = await this.ai.summarizeSearchResults({
          userText: text,
          searchResult,
          apiKey: this.state.apiKey,
          model: this.state.model,
          character: this.activeChar,
          personality: this.charState.personality,
          memoryContext: memory.buildPromptContext()
        });
      } else {
        result = await this.ai.sendMessage({
          userText: text,
          apiKey: this.state.apiKey,
          model: this.state.model,
          character: this.activeChar,
          personality: this.charState.personality,
          memoryContext: memory.buildPromptContext(),
          enableGoogleSearch: false
        });
      }

      searchStillRunning = false;
      this.voice.stopSearchWaitingSound(0.2);

      if (this.character.activeGesture === 'thinking_search') {
        this.character.clearGesture();
      }

      if (!result.isFallback) {
        const affSource = result.tier === 3 ? 'chat_deep' : 'chat_light';
        this.addAffection(affSource, { text });
      }

      if (!result.motion && (!result.pose || result.pose === 'idle') && !this.character.isLowPose()) {
        const ctxGesture = pickContextGestureFromText(result.text, result.expr);
        this.character.setGesture(ctxGesture, { duration: 3.4, loop: false });
      }

      this._applyVisualAction(result.pose, result.expr, result.motion || null);
      this.speakAndShow(result.text, { queueAfterCurrent: useRealtimeSearch });
    } finally {
      searchStillRunning = false;
      this.voice.stopSearchWaitingSound(0.2);
      if (this.character.activeGesture === 'thinking_search') {
        this.character.clearGesture();
      }
      this.aiBusy = false;
      this.voice.setSuppressHandsFree(false);
      if (!this.voice.isSpeaking && !this.voice.isListening) {
        this._setOrbState('standby');
      }
    }
  }

  /**
   * 이미지 비전 인식 처리 (자동 3순위 심화 풀 배정)
   */
  async handleVisionFile(file) {
    if (!file || this.aiBusy) return;
    this.voice.unlockAudio();
    this.state = storage.getState();

    const { base64, mimeType } = await this._compressImageToBase64(file);
    if (!base64) {
      this.showToast('이미지를 읽지 못했습니다.');
      return;
    }

    this.aiBusy = true;
    this.voice.setSuppressHandsFree(true);
    this._setOrbState('thinking');

    try {
      const result = await this.ai.analyzeImage({
        userText: '이 사진을 보고 뭐가 보이는지 다정하고 자연스럽게 설명해 줘.',
        imageBase64: base64,
        imageMimeType: mimeType,
        apiKey: this.state.apiKey,
        model: this.state.model,
        character: this.activeChar,
        personality: this.charState.personality,
        memoryContext: memory.buildPromptContext()
      });

      if (result.isFallback && result.reason === 'no_key') {
        this.performResponse(
          '사진을 자세히 보려면 우측 위 옵션에서 무료 Gemini API 키를 먼저 넣어줘야 해!',
          'wave',
          'smile'
        );
      } else {
        if (!result.isFallback) {
          this.addAffection('vision');
        }
        this.performResponse(result.text, result.pose, result.expr);
      }
    } finally {
      this.aiBusy = false;
      this.voice.setSuppressHandsFree(false);
      if (!this.voice.isSpeaking && !this.voice.isListening) {
        this._setOrbState('standby');
      }
    }
  }

  _compressImageToBase64(file) {
    return new Promise(resolve => {
      const reader = new FileReader();
      reader.onerror = () => resolve({ base64: null, mimeType: 'image/jpeg' });
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => resolve({ base64: null, mimeType: 'image/jpeg' });
        img.onload = () => {
          const maxDim = 1024;
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            const ratio = Math.min(maxDim / w, maxDim / h);
            w = Math.round(w * ratio);
            h = Math.round(h * ratio);
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
          resolve({
            base64: dataUrl.split(',')[1] || null,
            mimeType: 'image/jpeg'
          });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.seheeApp = new SeheeApp();
});
