/**
 * Exact closed-form planar D5 four-bar + master-arm kinematic solver.
 * Direct 1:1 port of D:\techfest\CYCLOPROP_STAGE2_FINAL_SUBMISSION_D51\01_EVIDENCE\05_Kinematics_control\d5_model.py.
 * Lengths in mm, internal angles in radians, outputs documented where degrees.
 */

export const KIN_CONST = {
  R: 160.0,
  RHUB: 25.0,
  RH: 7.0,
  E0: 4.0,
  ESTOP: 4.5,
  LROD: Math.hypot(160.0 - 25.0, 7.0), // 135.1813596617522 mm
  CHORD: 45.0,
  SPAN: 200.0,
  XP: 0.30,
  RPM_NOM: 2369.0,
  RPM_MAX: 2500.0,
  SERVO_R: 6.0,
  LINK_Y: 33.0,
  LINK_X: 36.0,
} as const;

export interface Vec2 {
  x: number;
  y: number;
}

export interface D5State {
  phi: number;
  ex: number;
  ey: number;
  psi: number;
  a0: number;
  thetaRad: [number, number, number, number];
  thetaDeg: [number, number, number, number];
  muDeg: [number, number, number, number];
  tips: [Vec2, Vec2, Vec2, Vec2];
  pins: [Vec2, Vec2, Vec2, Vec2];
  pivots: [Vec2, Vec2, Vec2, Vec2];
  ax: number; // Servo X shaft rotation (rad, positive drives +X per ex_of)
  ay: number; // Servo Y shaft rotation (rad, positive drives +Y per ey_of)
  hornPinX: Vec2;
  hornPinY: Vec2;
  lugPinX: Vec2;
  lugPinY: Vec2;
}

function tip(p: number, a: number): Vec2 {
  const ang = p + Math.PI / 2 + a;
  return {
    x: KIN_CONST.R * Math.cos(p) + KIN_CONST.RH * Math.cos(ang),
    y: KIN_CONST.R * Math.sin(p) + KIN_CONST.RH * Math.sin(ang),
  };
}

function rot2(v: Vec2, angle: number): Vec2 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: c * v.x - s * v.y, y: s * v.x + c * v.y };
}

function wrapPi(x: number): number {
  return Math.atan2(Math.sin(x), Math.cos(x));
}

function tipAngle(p: number, pin: Vec2): number {
  const px = KIN_CONST.R * Math.cos(p);
  const py = KIN_CONST.R * Math.sin(p);
  const dx = pin.x - px;
  const dy = pin.y - py;
  const D = Math.hypot(dx, dy);
  const cRaw = (KIN_CONST.RH ** 2 + D ** 2 - KIN_CONST.LROD ** 2) / (2 * KIN_CONST.RH * D);
  const c = Math.max(-1.0, Math.min(1.0, cRaw));
  const base = Math.atan2(dy, dx);
  const ac = Math.acos(c);
  const a1 = wrapPi(base + ac - p - Math.PI / 2);
  const a2 = wrapPi(base - ac - p - Math.PI / 2);
  return Math.abs(a1) <= Math.abs(a2) ? a1 : a2;
}

function solveMasterPair(phi: number, ex: number, ey: number, aInit: number, psiInit: number): [number, number, number] {
  const Q0: Vec2 = { x: KIN_CONST.R, y: KIN_CONST.RH };
  let a = aInit;
  let psi = psiInit;
  let maxStep = 1.0;

  for (let iter = 0; iter < 50; iter++) {
    const t = tip(phi, a);
    const rq = rot2(Q0, psi);
    const fx = t.x - (ex + rq.x);
    const fy = t.y - (ey + rq.y);

    const dq = rot2(Q0, psi + Math.PI / 2);
    const j00 = -KIN_CONST.RH * Math.sin(phi + Math.PI / 2 + a);
    const j01 = -dq.x;
    const j10 = KIN_CONST.RH * Math.cos(phi + Math.PI / 2 + a);
    const j11 = -dq.y;

    const det = j00 * j11 - j01 * j10;
    if (Math.abs(det) < 1e-12) break;
    const da = (-fx * j11 - -fy * j01) / det;
    const dpsi = (j00 * -fy - j10 * -fx) / det;

    a += da;
    psi += dpsi;
    maxStep = Math.max(Math.abs(da), Math.abs(dpsi));
    if (maxStep < 1e-12) break;
  }
  return [wrapPi(a), psi, maxStep];
}

function masterSolve(phi: number, ex: number, ey: number, guess?: [number, number]): [number, number] {
  // Always guard branch selection: a valid cyclic pitch horn remains well inside (-90 deg, +90 deg)
  if (guess && Math.abs(wrapPi(guess[1] - phi)) < 0.25 && Math.abs(wrapPi(guess[0])) < 1.2) {
    const [a, psi, err] = solveMasterPair(phi, ex, ey, wrapPi(guess[0]), phi + wrapPi(guess[1] - phi));
    if (err < 1e-8 && Math.abs(a) < 1.2) {
      return [a, psi];
    }
  }
  const [aFresh, psiFresh] = solveMasterPair(phi, ex, ey, 0.0, phi);
  return [aFresh, psiFresh];
}

export function eyOf(ay: number, r = KIN_CONST.SERVO_R): number {
  const term = r * (Math.cos(ay) - 1);
  return -60 + r * Math.sin(ay) + Math.sqrt(Math.max(0, KIN_CONST.LINK_Y ** 2 - term * term)) + 27;
}

export function exOf(ax: number, ey: number, r = KIN_CONST.SERVO_R): number {
  const term = r * (Math.cos(ax) - 1) - ey;
  return 68 + r * Math.sin(ax) - 32 - Math.sqrt(Math.max(0, KIN_CONST.LINK_X ** 2 - term * term));
}

function bisect(fn: (v: number) => number, lo = -1.45, hi = 1.45): number {
  let a = fn(lo);
  let b = fn(hi);
  if (a * b > 0) {
    return Math.abs(a) < Math.abs(b) ? lo : hi;
  }
  for (let i = 0; i < 60; i++) {
    const m = 0.5 * (lo + hi);
    const c = fn(m);
    if (a * c <= 0) {
      hi = m;
      b = c;
    } else {
      lo = m;
      a = c;
    }
  }
  return 0.5 * (lo + hi);
}

export function solveServoAngles(ex: number, ey: number, r = KIN_CONST.SERVO_R): { ax: number; ay: number } {
  const ay = bisect((a) => eyOf(a, r) - ey);
  const ax = bisect((a) => exOf(a, ey, r) - ex);
  return { ax, ay };
}

export function solveD5State(phiRad: number, vectorDeg: number, eMm: number = KIN_CONST.E0, guess?: [number, number]): D5State {
  const vRad = (vectorDeg * Math.PI) / 180.0;
  const ex = eMm * Math.cos(vRad);
  const ey = eMm * Math.sin(vRad);

  const [a0, psi] = masterSolve(phiRad, ex, ey, guess);

  const thetaRad: [number, number, number, number] = [0, 0, 0, 0];
  const thetaDeg: [number, number, number, number] = [0, 0, 0, 0];
  const muDeg: [number, number, number, number] = [0, 0, 0, 0];
  const tips: [Vec2, Vec2, Vec2, Vec2] = [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }];
  const pins: [Vec2, Vec2, Vec2, Vec2] = [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }];
  const pivots: [Vec2, Vec2, Vec2, Vec2] = [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }];

  for (let k = 0; k < 4; k++) {
    const p = phiRad + (k * Math.PI) / 2;
    pivots[k] = { x: KIN_CONST.R * Math.cos(p), y: KIN_CONST.R * Math.sin(p) };
    const pin: Vec2 = {
      x: ex + KIN_CONST.RHUB * Math.cos(psi + (k * Math.PI) / 2),
      y: ey + KIN_CONST.RHUB * Math.sin(psi + (k * Math.PI) / 2),
    };
    const a = k === 0 ? a0 : tipAngle(p, pin);
    const t = tip(p, a);
    thetaRad[k] = -a;
    thetaDeg[k] = (-a * 180.0) / Math.PI;
    tips[k] = t;
    pins[k] = pin;

    const hx = Math.cos(p + Math.PI / 2 + a);
    const hy = Math.sin(p + Math.PI / 2 + a);
    let rx: number;
    let ry: number;
    if (k === 0) {
      const len = Math.hypot(t.x - ex, t.y - ey);
      rx = (t.x - ex) / len;
      ry = (t.y - ey) / len;
    } else {
      rx = (pin.x - t.x) / KIN_CONST.LROD;
      ry = (pin.y - t.y) / KIN_CONST.LROD;
    }
    const dot = Math.min(1.0, Math.abs(hx * rx + hy * ry));
    muDeg[k] = (Math.acos(dot) * 180.0) / Math.PI;
  }

  const { ax, ay } = solveServoAngles(ex, ey);
  // Servo Y horn spline is (-10, -60), pin rotates CCW by +ay from (6, 0) -> (-10 + 6 cos ay, -60 + 6 sin ay)
  const hornPinY: Vec2 = { x: -10.0 + KIN_CONST.SERVO_R * Math.cos(ay), y: -60.0 + KIN_CONST.SERVO_R * Math.sin(ay) };
  // Servo X horn spline is (68, -6), pin rotates CW by -ax from (0, 6) -> (68 + 6 sin ax, -6 + 6 cos ax)
  const hornPinX: Vec2 = { x: 68.0 + KIN_CONST.SERVO_R * Math.sin(ax), y: -6.0 + KIN_CONST.SERVO_R * Math.cos(ax) };
  const lugPinY: Vec2 = { x: -4.0, y: -27.0 + ey };
  const lugPinX: Vec2 = { x: 32.0 + ex, y: ey };

  return {
    phi: phiRad,
    ex,
    ey,
    psi,
    a0,
    thetaRad,
    thetaDeg,
    muDeg,
    tips,
    pins,
    pivots,
    ax,
    ay,
    hornPinX,
    hornPinY,
    lugPinX,
    lugPinY,
  };
}
