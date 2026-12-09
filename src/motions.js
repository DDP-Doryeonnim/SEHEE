/**
 * SEHEE-3D 자유 행동 프로시저럴 모션 엔진 (Universal Motion Engine)
 * 1) 고품질 내장 자유 행동 라이브러리 16종 (점프, 강아지 자세/기기, 벤치프레스, 신전운동/코브라,
 *    스쿼트, 푸쉬업, 플랭크, 팔벌려뛰기, 발차기, 복싱, 요가 나무자세, 턴/회전, 달리기,
 *    하트 포즈, 슈퍼맨 신전, 만세 환호) — 오프라인/429에서도 100% 즉각 동작
 * 2) AI 실시간 자유 관절 JSON(LLM-to-Rig) 해석기 + 인체 관절 가동범위 Clamp + 점프/회전 물리 엔진
 */

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const num = (v, fb = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);

/**
 * 1) 고품질 내장 자유 행동 라이브러리 (16종)
 * 각 함수는 (t, elapsed, base)를 받아 18개 관절 목표치 오버라이드를 반환
 */
export const MOTION_LIBRARY = {
  // 1. 점프 (도약 준비 -> 공중 체공 -> 착지 무릎 반동)
  jump: {
    label: '점프',
    hold: false,
    defaultDuration: 4.2,
    expr: 'happy',
    isLow: false,
    compute(t, elapsed) {
      const cycle = (elapsed * 1.15) % 1;
      let y = 0.945;
      let knee = 0.04;
      let hip = 0;
      let armZ = 0.2;
      let armX = 0.04;
      let chX = 0;

      if (cycle < 0.22) {
        // 준비 웅크림
        const p = Math.sin((cycle / 0.22) * (Math.PI / 2));
        y = 0.945 - p * 0.20;
        knee = 0.04 + p * 0.85;
        hip = -p * 0.55;
        armX = 0.55 * p;
        armZ = 0.22;
        chX = 0.16 * p;
      } else if (cycle < 0.76) {
        // 공중 도약 & 체공 포물선
        const air = (cycle - 0.22) / 0.54;
        const arc = Math.sin(air * Math.PI);
        y = 0.945 + arc * 0.52;
        knee = 0.10 + arc * 0.65;
        hip = -0.08 - arc * 0.35;
        armZ = 0.25 + arc * 2.35;
        armX = -0.25 * arc;
        chX = -0.10 * arc;
      } else {
        // 착지 충격 흡수
        const land = (cycle - 0.76) / 0.24;
        const dip = Math.sin(land * Math.PI);
        y = 0.945 - dip * 0.16;
        knee = 0.04 + dip * 0.68;
        hip = -dip * 0.42;
        armX = -0.35 * dip;
        armZ = 0.45 * dip + 0.18;
        chX = 0.12 * dip;
      }

      return {
        hPos: [0, y, 0],
        hRot: [0, Math.sin(t * 2) * 0.05, 0],
        abRot: [chX * 0.4, 0, 0],
        chRot: [chX, 0, 0],
        hdRot: [-chX * 0.5, 0, Math.sin(t * 3) * 0.06],
        shL: [armX, 0, -armZ], elL: [-0.28, 0, 0.12],
        shR: [armX, 0,  armZ], elR: [-0.28, 0, -0.12],
        hpL: [hip, 0,  0.06], knL: [knee, 0, 0], anL: [knee > 0.3 ? -knee * 0.35 : 0.28, 0, -0.04],
        hpR: [hip, 0, -0.06], knR: [knee, 0, 0], anR: [knee > 0.3 ? -knee * 0.35 : 0.28, 0,  0.04]
      };
    }
  },

  // 2. 강아지 자세 / 네 발로 기어가기
  dog_crawl: {
    label: '강아지 자세 (네 발 기기)',
    hold: true,
    defaultDuration: 7.0,
    expr: 'happy',
    isLow: true,
    compute(t) {
      const step = Math.sin(t * 4.4);
      const stepAlt = Math.cos(t * 4.4);
      const wag = Math.sin(t * 8.5) * 0.12;
      return {
        hPos: [wag * 0.15, 0.44 + Math.abs(step) * 0.02, Math.sin(t * 2.2) * 0.12],
        hRot: [1.38, wag, wag * 0.6],
        abRot: [0.06, -wag * 0.4, 0],
        chRot: [0.08, 0, 0],
        nkRot: [-0.52, Math.sin(t * 2.4) * 0.12, 0],
        hdRot: [-0.62, Math.sin(t * 2.4) * 0.16, Math.sin(t * 3.5) * 0.10],
        // 왼팔 + 오른다리, 오른팔 + 왼다리 대각선 교차 기어가기
        shL: [-1.36 + step * 0.28, 0, -0.08], elL: [-0.08 - Math.max(0, stepAlt) * 0.28, 0, 0.05], wrL: [-1.15, 0, 0],
        shR: [-1.36 - step * 0.28, 0,  0.08], elR: [-0.08 - Math.max(0, -stepAlt) * 0.28, 0, -0.05], wrR: [-1.15, 0, 0],
        hpL: [-1.36 - step * 0.26, 0,  0.05], knL: [1.54 + Math.max(0, -stepAlt) * 0.22, 0, 0], anL: [0.85, 0, 0],
        hpR: [-1.36 + step * 0.26, 0, -0.05], knR: [1.54 + Math.max(0, stepAlt) * 0.22, 0, 0], anR: [0.85, 0, 0]
      };
    }
  },

  // 3. 신전운동 / 요가 코브라 스트레칭
  cobra_stretch: {
    label: '신전운동 (코브라 스트레칭)',
    hold: true,
    defaultDuration: 6.5,
    expr: 'smile',
    isLow: true,
    compute(t) {
      const arch = 0.82 + Math.sin(t * 1.8) * 0.18;
      return {
        hPos: [0, 0.11, -0.10],
        hRot: [1.48, 0, 0],
        abRot: [-0.46 * arch, 0, 0],
        chRot: [-0.68 * arch, 0, 0],
        nkRot: [-0.26 * arch, 0, 0],
        hdRot: [-0.26 * arch, Math.sin(t * 0.9) * 0.08, 0],
        // 양팔 바닥 지지하며 가슴 쭉 펴기
        shL: [-0.36, 0, -0.18], elL: [-0.22, 0, 0.08], wrL: [-1.15, 0, 0],
        shR: [-0.36, 0,  0.18], elR: [-0.22, 0, -0.08], wrR: [-1.15, 0, 0],
        hpL: [0.06, 0,  0.05], knL: [0.08, 0, 0], anL: [0.85, 0, 0],
        hpR: [0.06, 0, -0.05], knR: [0.08, 0, 0], anR: [0.85, 0, 0]
      };
    }
  },

  // 4. 슈퍼맨 등 신전운동 (엎드려 팔다리 동시에 들어올리기)
  superman_extension: {
    label: '슈퍼맨 신전운동',
    hold: true,
    defaultDuration: 6.0,
    expr: 'happy',
    isLow: true,
    compute(t) {
      const lift = (Math.sin(t * 2.6) + 1) * 0.5;
      return {
        hPos: [0, 0.12, -0.05],
        hRot: [1.52, 0, 0],
        abRot: [-0.28 * lift, 0, 0],
        chRot: [-0.38 * lift, 0, 0],
        nkRot: [-0.24 * lift, 0, 0],
        hdRot: [-0.24 * lift, 0, 0],
        shL: [-2.82 - 0.18 * lift, 0, -0.22], elL: [-0.12, 0, 0],
        shR: [-2.82 - 0.18 * lift, 0,  0.22], elR: [-0.12, 0, 0],
        hpL: [0.38 * lift, 0,  0.06], knL: [0.10, 0, 0], anL: [0.65, 0, 0],
        hpR: [0.38 * lift, 0, -0.06], knR: [0.10, 0, 0], anR: [0.65, 0, 0]
      };
    }
  },

  // 5. 벤치프레스 (천장 보고 누워 바벨 밀어 올리고 내리기)
  bench_press: {
    label: '벤치프레스',
    hold: true,
    defaultDuration: 6.5,
    expr: 'neutral',
    isLow: true,
    compute(t) {
      // 0 = 가슴까지 내림, 1 = 천장으로 쭉 밀어올림
      const press = (Math.sin(t * 3.1) + 1) * 0.5;
      const shX = -0.32 - press * 1.20;
      const shZ = 1.28 - press * 1.05;
      const elX = -1.52 + press * 1.42;
      const elZ = 0.25 * (1 - press);
      return {
        hPos: [0, 0.12, -0.10],
        hRot: [-1.52, 0, 0],
        abRot: [-0.05, 0, 0],
        chRot: [-0.06 + press * 0.05, 0, 0],
        nkRot: [0.06, 0, 0],
        hdRot: [0.05, 0, 0],
        shL: [shX, 0, -shZ], elL: [elX, 0,  elZ], wrL: [0.1, 0, 0],
        shR: [shX, 0,  shZ], elR: [elX, 0, -elZ], wrR: [0.1, 0, 0],
        hpL: [-0.88, 0,  0.08], knL: [1.56, 0, 0], anL: [0.68, 0, 0],
        hpR: [-0.88, 0, -0.08], knR: [1.56, 0, 0], anR: [0.68, 0, 0]
      };
    }
  },

  // 6. 스쿼트
  squat: {
    label: '스쿼트',
    hold: true,
    defaultDuration: 6.0,
    expr: 'smile',
    isLow: false,
    compute(t) {
      const d = (Math.sin(t * 2.8) + 1) * 0.5;
      return {
        hPos: [0, 0.945 - d * 0.36, -d * 0.14],
        hRot: [d * 0.18, 0, 0],
        abRot: [d * 0.12, 0, 0],
        chRot: [d * 0.16, 0, 0],
        hdRot: [-d * 0.22, 0, 0],
        shL: [-0.10 - d * 1.25, 0, -0.14], elL: [-0.22, 0, 0.15],
        shR: [-0.10 - d * 1.25, 0,  0.14], elR: [-0.22, 0, -0.15],
        hpL: [-d * 1.38, 0.12,  0.10], knL: [d * 1.56, 0, 0], anL: [-d * 0.34, 0, -0.06],
        hpR: [-d * 1.38, -0.12, -0.10], knR: [d * 1.56, 0, 0], anR: [-d * 0.34, 0,  0.06]
      };
    }
  },

  // 7. 팔굽혀펴기 (푸쉬업)
  pushup: {
    label: '팔굽혀펴기',
    hold: true,
    defaultDuration: 6.0,
    expr: 'neutral',
    isLow: true,
    compute(t) {
      const up = (Math.sin(t * 3.2) + 1) * 0.5;
      return {
        hPos: [0, 0.20 + up * 0.20, -0.06],
        hRot: [1.34 - up * 0.16, 0, 0],
        abRot: [0.02, 0, 0],
        chRot: [0.02, 0, 0],
        nkRot: [-0.36, 0, 0],
        hdRot: [-0.38, 0, 0],
        shL: [-1.15 - up * 0.24, 0, -0.45 + up * 0.28], elL: [-1.42 + up * 1.30, 0, 0.12], wrL: [-1.15, 0, 0],
        shR: [-1.15 - up * 0.24, 0,  0.45 - up * 0.28], elR: [-1.42 + up * 1.30, 0, -0.12], wrR: [-1.15, 0, 0],
        hpL: [0.04, 0,  0.05], knL: [0.06, 0, 0], anL: [-0.85, 0, 0],
        hpR: [0.04, 0, -0.05], knR: [0.06, 0, 0], anR: [-0.85, 0, 0]
      };
    }
  },

  // 8. 플랭크 (코어 버티기)
  plank: {
    label: '플랭크',
    hold: true,
    defaultDuration: 6.5,
    expr: 'neutral',
    isLow: true,
    compute(t) {
      const micro = Math.sin(t * 14) * 0.004;
      return {
        hPos: [micro, 0.30, -0.06],
        hRot: [1.46, 0, 0],
        abRot: [0.02, 0, 0],
        chRot: [0.02, 0, 0],
        nkRot: [-0.28, 0, 0],
        hdRot: [-0.30, 0, 0],
        shL: [-1.42, 0, -0.06], elL: [-1.48, 0, 0.10], wrL: [0, 0.3, 0],
        shR: [-1.42, 0,  0.06], elR: [-1.48, 0, -0.10], wrR: [0, -0.3, 0],
        hpL: [0.03, 0,  0.05], knL: [0.05, 0, 0], anL: [-0.85, 0, 0],
        hpR: [0.03, 0, -0.05], knR: [0.05, 0, 0], anR: [-0.85, 0, 0]
      };
    }
  },

  // 9. 팔벌려뛰기 (점핑잭)
  jumping_jack: {
    label: '팔벌려뛰기',
    hold: true,
    defaultDuration: 5.5,
    expr: 'happy',
    isLow: false,
    compute(t) {
      const phase = (Math.sin(t * 5.6) + 1) * 0.5;
      const hop = Math.sin(phase * Math.PI) * 0.14;
      return {
        hPos: [0, 0.945 + hop, 0],
        chRot: [-0.04 * phase, 0, 0],
        hdRot: [0, 0, Math.sin(t * 2.8) * 0.08],
        shL: [-0.08, 0, -0.18 - phase * 2.55], elL: [-0.15, 0, 0.08],
        shR: [-0.08, 0,  0.18 + phase * 2.55], elR: [-0.15, 0, -0.08],
        hpL: [0, 0,  0.03 + phase * 0.34], knL: [0.05, 0, 0], anL: [0, 0, -phase * 0.25],
        hpR: [0, 0, -0.03 - phase * 0.34], knR: [0.05, 0, 0], anR: [0, 0,  phase * 0.25]
      };
    }
  },

  // 10. 하이 킥 (태권도/발차기)
  kick: {
    label: '발차기',
    hold: false,
    defaultDuration: 3.6,
    expr: 'wink',
    isLow: false,
    compute(t, elapsed) {
      const k = Math.max(0, Math.sin(elapsed * 3.8));
      return {
        hPos: [-0.06 * k, 0.945, 0],
        hRot: [-0.18 * k, -0.22 * k, 0.14 * k],
        chRot: [-0.12 * k, 0.18 * k, -0.10 * k],
        hdRot: [0.05, 0.06, 0.08 * k],
        shL: [-0.55 * k, 0, -0.45 * k - 0.15], elL: [-1.15 * k - 0.2, 0, 0.25],
        shR: [-0.45 * k, 0,  0.55 * k + 0.15], elR: [-1.05 * k - 0.2, 0, -0.25],
        hpL: [0.04, 0,  0.04], knL: [0.06, 0, 0], anL: [-0.04, 0, -0.04],
        hpR: [-1.75 * k, 0.08 * k, -0.10 * k], knR: [0.12 + 0.65 * (1 - k) * k, 0, 0], anR: [0.35 * k, 0, 0]
      };
    }
  },

  // 11. 복싱 펀치 (원투 잽)
  punch: {
    label: '복싱 펀치',
    hold: false,
    defaultDuration: 4.5,
    expr: 'angry',
    isLow: false,
    compute(t) {
      const jabL = Math.max(0, Math.sin(t * 7.2));
      const jabR = Math.max(0, -Math.sin(t * 7.2));
      const bounce = Math.abs(Math.sin(t * 3.6)) * 0.03;
      return {
        hPos: [0, 0.92 + bounce, 0],
        hRot: [0, 0.28 + (jabR - jabL) * 0.26, 0],
        chRot: [0.08, (jabR - jabL) * 0.32, 0],
        hdRot: [-0.04, -0.18, 0],
        shL: [-0.65 - jabL * 0.85, 0, -0.18], elL: [-1.65 + jabL * 1.52, 0, 0.24],
        shR: [-0.65 - jabR * 0.85, 0,  0.18], elR: [-1.65 + jabR * 1.52, 0, -0.24],
        hpL: [-0.26, 0,  0.08], knL: [0.32, 0, 0], anL: [-0.06, 0, 0],
        hpR: [0.16, 0, -0.08], knR: [0.18, 0, 0], anR: [-0.14, 0, 0]
      };
    }
  },

  // 12. 요가 나무 자세 (한 발 서기 균형)
  yoga_tree: {
    label: '요가 나무자세',
    hold: true,
    defaultDuration: 6.5,
    expr: 'smile',
    isLow: false,
    compute(t) {
      const sway = Math.sin(t * 1.5) * 0.025;
      return {
        hPos: [-0.02 + sway, 0.95, 0],
        hRot: [0, 0, sway],
        chRot: [-0.03, 0, -sway],
        hdRot: [0, 0, -sway * 0.5],
        // 양손 머리 위 합장
        shL: [-0.14, 0, -2.78], elL: [-0.22, 0, -0.38], wrL: [0, 0.5, -0.2],
        shR: [-0.14, 0,  2.78], elR: [-0.22, 0,  0.38], wrR: [0, -0.5,  0.2],
        hpL: [0, 0,  0.02], knL: [0.02, 0, 0], anL: [0, 0, -0.02],
        hpR: [-0.72, -0.88, -0.45], knR: [1.72, 0, 0], anR: [0.45, 0, 0]
      };
    }
  },

  // 13. 한 바퀴 빙그르르 돌기 (발레 턴)
  spin: {
    label: '빙그르르 턴',
    hold: false,
    defaultDuration: 3.4,
    expr: 'happy',
    isLow: false,
    compute(t, elapsed) {
      const rotY = elapsed * 3.8;
      return {
        hPos: [0, 0.96 + Math.sin(elapsed * 4) * 0.02, 0],
        hRot: [0, rotY, 0.04],
        chRot: [-0.04, 0, 0],
        hdRot: [0, 0, -0.08],
        shL: [-0.16, 0, -1.35], elL: [-0.25, 0, 0.15],
        shR: [-0.16, 0,  1.35], elR: [-0.25, 0, -0.15],
        hpL: [0, 0,  0.03], knL: [0.04, 0, 0], anL: [0.18, 0, 0],
        hpR: [-0.28, -0.2, -0.12], knR: [0.55, 0, 0], anR: [0.45, 0, 0]
      };
    }
  },

  // 14. 제자리 달리기 / 조깅
  run: {
    label: '달리기',
    hold: true,
    defaultDuration: 5.5,
    expr: 'happy',
    isLow: false,
    compute(t) {
      const s = Math.sin(t * 8.2);
      const bounce = Math.abs(Math.cos(t * 8.2)) * 0.075;
      return {
        hPos: [0, 0.92 + bounce, 0],
        hRot: [0.08, s * 0.14, 0],
        chRot: [0.12, -s * 0.18, 0],
        hdRot: [-0.08, 0, 0],
        shL: [-0.10 - s * 0.85, 0, -0.18], elL: [-1.35, 0, 0.12],
        shR: [-0.10 + s * 0.85, 0,  0.18], elR: [-1.35, 0, -0.12],
        hpL: [s * 0.78 - 0.18, 0,  0.04], knL: [Math.max(0.08, -s * 1.15 + 0.45), 0, 0], anL: [0.15, 0, 0],
        hpR: [-s * 0.78 - 0.18, 0, -0.04], knR: [Math.max(0.08,  s * 1.15 + 0.45), 0, 0], anR: [0.15, 0, 0]
      };
    }
  },

  // 15. 머리 위 큰 하트 포즈
  heart: {
    label: '머리 위 하트',
    hold: false,
    defaultDuration: 4.5,
    expr: 'happy',
    isLow: false,
    compute(t) {
      const pulse = Math.sin(t * 4.0) * 0.04;
      return {
        hPos: [0, 0.945, 0],
        hRot: [0, 0, Math.sin(t * 2) * 0.04],
        chRot: [-0.05, 0, 0],
        hdRot: [0.02, 0, 0.08],
        shL: [-0.18, 0, -2.35 - pulse], elL: [-0.12, 0, -1.25], wrL: [0, 0, -0.3],
        shR: [-0.18, 0,  2.35 + pulse], elR: [-0.12, 0,  1.25], wrR: [0, 0,  0.3],
        hpL: [0, 0,  0.04], knL: [0.03, 0, 0],
        hpR: [-0.12, 0.1, -0.05], knR: [0.14, 0, 0]
      };
    }
  },

  // 16. 만세 환호 점프
  cheer: {
    label: '만세 환호',
    hold: false,
    defaultDuration: 4.0,
    expr: 'happy',
    isLow: false,
    compute(t) {
      const hop = Math.abs(Math.sin(t * 5.0)) * 0.16;
      const wave = Math.sin(t * 9.0) * 0.18;
      return {
        hPos: [0, 0.945 + hop, 0],
        chRot: [-0.08, 0, 0],
        hdRot: [-0.06, 0, wave * 0.3],
        shL: [-0.15, 0, -2.75 + wave], elL: [-0.22, 0, 0.10],
        shR: [-0.15, 0,  2.75 - wave], elR: [-0.22, 0, -0.10],
        hpL: [-hop * 0.8, 0,  0.05], knL: [hop * 1.4, 0, 0],
        hpR: [-hop * 0.8, 0, -0.05], knR: [hop * 1.4, 0, 0]
      };
    }
  }
};

/**
 * 한국어 자연어 -> 내장 고품질 모션 매칭 키워드 테이블
 */
const KEYWORD_MOTION_MAP = [
  { id: 'jumping_jack', re: /(팔\s*벌려\s*뛰|점핑\s*잭|제자리\s*팔벌려)/ },
  { id: 'jump',         re: /(점프|뛰어\s*봐|높이\s*뛰|폴짝|깡총|점핑)/ },
  { id: 'dog_crawl',    re: /(강아지\s*자세|개\s*자세|네\s*발|기어\s*가|기어\s*봐|엎드려\s*기)/ },
  { id: 'superman_extension', re: /(슈퍼맨\s*(?:자세|운동|신전)|등\s*신전)/ },
  { id: 'cobra_stretch', re: /(신전\s*운동|신전\s*자세|코브라\s*자세|허리\s*신전|척추\s*신전)/ },
  { id: 'bench_press',  re: /(벤치\s*프레스|벤츠\s*프레스|바벨\s*들|가슴\s*운동)/ },
  { id: 'squat',        re: /(스쿼트|스쾃|앉았다\s*일어나)/ },
  { id: 'pushup',       re: /(팔굽혀\s*펴기|푸쉬\s*업|푸시\s*업)/ },
  { id: 'plank',        re: /(플랭크|코어\s*버티)/ },
  { id: 'kick',         re: /(발차기|하이\s*킥|태권도|차\s*봐)/ },
  { id: 'punch',        re: /(펀치|복싱|주먹|원투|섀도우)/ },
  { id: 'yoga_tree',    re: /(나무\s*자세|한\s*발\s*(?:서|균형)|요가\s*자세)/ },
  { id: 'spin',         re: /(한\s*바퀴\s*돌|빙그르|턴\s*해|피겨|돌아\s*봐)/ },
  { id: 'run',          re: /(달려\s*봐|달리기|조깅|러닝)/ },
  { id: 'heart',        re: /(하트\s*(?:해|그려|만들|포즈)|사랑해\s*포즈)/ },
  { id: 'cheer',        re: /(만세|환호|파이팅\s*점프)/ }
];

/**
 * 사용자 발화에서 내장 고품질 모션 매칭 조회
 */
export function matchLibraryMotion(text) {
  const clean = String(text || '').trim();
  for (const entry of KEYWORD_MOTION_MAP) {
    if (entry.re.test(clean)) {
      return { id: entry.id, spec: MOTION_LIBRARY[entry.id] };
    }
  }
  return null;
}

/**
 * 2) AI 생성 자유 관절 JSON (LLM-to-Rig) 검증 · 정규화 · 인체 가동범위 Clamp
 */
const JOINT_KEYS = [
  'ab', 'ch', 'nk', 'hd',
  'shL', 'elL', 'wrL',
  'shR', 'elR', 'wrR',
  'hpL', 'knL', 'anL',
  'hpR', 'knR', 'anR'
];

export function sanitizeCustomMotion(raw) {
  if (!raw || typeof raw !== 'object') return null;

  // AI가 내장 라이브러리 이름을 추천한 경우 즉시 고품질 라이브러리 연결
  if (typeof raw.preset === 'string' && MOTION_LIBRARY[raw.preset]) {
    return { type: 'library', id: raw.preset, spec: MOTION_LIBRARY[raw.preset] };
  }

  const hArr = Array.isArray(raw.hips) ? raw.hips : [0, 0.945, 0, 0, 0, 0];
  const hipsPos = [
    clamp(num(hArr[0], 0), -0.6, 0.6),
    clamp(num(hArr[1], 0.945), 0.10, 1.75),
    clamp(num(hArr[2], 0), -0.6, 0.6)
  ];
  const hipsRot = [
    clamp(num(hArr[3], 0), -1.65, 1.65),
    clamp(num(hArr[4], 0), -3.14, 3.14),
    clamp(num(hArr[5], 0), -1.65, 1.65)
  ];

  const joints = {};
  for (const k of JOINT_KEYS) {
    const a = Array.isArray(raw[k]) ? raw[k] : [0, 0, 0];
    let rx = clamp(num(a[0], 0), -2.9, 2.9);
    let ry = clamp(num(a[1], 0), -2.2, 2.2);
    let rz = clamp(num(a[2], 0), -2.9, 2.9);

    // 인체 역학 안전 Clamp (무릎·팔꿈치 역관절 방지)
    if (k === 'knL' || k === 'knR') rx = clamp(rx, 0, 2.45);
    if (k === 'elL' || k === 'elR') rx = clamp(rx, -2.45, 0.15);
    if (k === 'nk' || k === 'hd') {
      rx = clamp(rx, -0.95, 0.95);
      ry = clamp(ry, -1.15, 1.15);
      rz = clamp(rz, -0.75, 0.75);
    }
    joints[k] = [rx, ry, rz];
  }

  // 주기적 진동(osc) 배열 정규화: [["shL","x",0.6,0], ...]
  const osc = [];
  if (Array.isArray(raw.osc)) {
    for (const item of raw.osc.slice(0, 12)) {
      if (!Array.isArray(item) || item.length < 3) continue;
      const target = String(item[0]);
      const axis = String(item[1]);
      if (!JOINT_KEYS.includes(target) && target !== 'hips') continue;
      if (!['x', 'y', 'z', 'rx', 'ry', 'rz'].includes(axis)) continue;
      osc.push([
        target,
        axis,
        clamp(num(item[2], 0), -1.6, 1.6),
        num(item[3], 0)
      ]);
    }
  }

  const jump = clamp(num(raw.jump, 0), 0, 0.65);
  const speed = clamp(num(raw.speed, 3.2), 0.5, 12.0);
  const spin = clamp(num(raw.spin, 0), -6.0, 6.0);
  const moveZ = clamp(num(raw.moveZ, 0), 0, 0.25);
  const hold = Boolean(raw.hold);
  const isLow = hipsPos[1] < 0.55;

  return {
    type: 'custom',
    name: String(raw.name || '자유 동작').slice(0, 28),
    hold,
    isLow,
    defaultDuration: hold ? 7.0 : 4.8,
    compute(t, elapsed) {
      const phase = elapsed * speed;
      const hPos = hipsPos.slice();
      const hRot = hipsRot.slice();

      // 점프 물리 곡선 합성
      let jumpKnee = 0;
      if (jump > 0.02) {
        const cyc = (elapsed * Math.max(0.8, speed * 0.32)) % 1;
        if (cyc < 0.2) {
          const d = Math.sin((cyc / 0.2) * (Math.PI / 2));
          hPos[1] = Math.max(0.10, hPos[1] - d * 0.16);
          jumpKnee = d * 0.65;
        } else if (cyc < 0.8) {
          const arc = Math.sin(((cyc - 0.2) / 0.6) * Math.PI);
          hPos[1] += arc * jump;
          jumpKnee = arc * 0.45;
        } else {
          const l = Math.sin(((cyc - 0.8) / 0.2) * Math.PI);
          hPos[1] = Math.max(0.10, hPos[1] - l * 0.12);
          jumpKnee = l * 0.52;
        }
      }

      if (moveZ > 0) {
        hPos[2] += Math.sin(phase * 0.5) * moveZ;
      }
      if (spin !== 0) {
        hRot[1] += elapsed * spin;
      }

      const out = {
        hPos,
        hRot,
        abRot: joints.ab.slice(),
        chRot: joints.ch.slice(),
        nkRot: joints.nk.slice(),
        hdRot: joints.hd.slice(),
        shL: joints.shL.slice(), elL: joints.elL.slice(), wrL: joints.wrL.slice(),
        shR: joints.shR.slice(), elR: joints.elR.slice(), wrR: joints.wrR.slice(),
        hpL: joints.hpL.slice(), knL: joints.knL.slice(), anL: joints.anL.slice(),
        hpR: joints.hpR.slice(), knR: joints.knR.slice(), anR: joints.anR.slice()
      };

      if (jumpKnee > 0) {
        out.knL[0] = clamp(out.knL[0] + jumpKnee, 0, 2.45);
        out.knR[0] = clamp(out.knR[0] + jumpKnee, 0, 2.45);
        out.hpL[0] -= jumpKnee * 0.5;
        out.hpR[0] -= jumpKnee * 0.5;
      }

      const mapKey = {
        ab: 'abRot', ch: 'chRot', nk: 'nkRot', hd: 'hdRot'
      };
      const axisIdx = { x: 0, y: 1, z: 2, rx: 0, ry: 1, rz: 2 };

      for (const [target, axis, amp, offset] of osc) {
        const wave = Math.sin(phase + offset) * amp;
        if (target === 'hips') {
          if (axis === 'x' || axis === 'y' || axis === 'z') {
            out.hPos[axisIdx[axis]] += wave * 0.2;
          } else {
            out.hRot[axisIdx[axis]] += wave;
          }
          continue;
        }
        const key = mapKey[target] || target;
        if (out[key]) {
          out[key][axisIdx[axis]] += wave;
        }
      }

      // 최종 무릎/팔꿈치 안전 Clamp
      out.knL[0] = clamp(out.knL[0], 0, 2.45);
      out.knR[0] = clamp(out.knR[0], 0, 2.45);
      out.elL[0] = clamp(out.elL[0], -2.45, 0.15);
      out.elR[0] = clamp(out.elR[0], -2.45, 0.15);
      out.hPos[1] = clamp(out.hPos[1], 0.09, 1.95);

      return out;
    }
  };
}
