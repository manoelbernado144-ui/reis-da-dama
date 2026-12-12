/**
 * Deterministic 2D 8-Ball Pool (Sinuca 1v1) Physics & Official Rules Engine.
 * Canonical cloth dimensions: 1000 x 500 (2:1 tournament ratio).
 * Supports both horizontal (desktop) and 90°-rotated vertical (mobile) views
 * while keeping physics math 100% identical and deterministic across clients.
 */

export type SinucaSide = 'p1' | 'p2';
export type SinucaGroup = 'solids' | 'stripes';
export type SinucaWinReason =
  | 'eight_ball_win'
  | 'early_eight'
  | 'scratch_on_eight'
  | 'foul_on_eight'
  | 'wo'
  | 'resign';

export interface PoolBall {
  id: number; // 0 = cue ball, 1-7 = solids, 8 = eight ball, 9-15 = stripes
  x: number;
  y: number;
  vx: number;
  vy: number;
  pocketed: boolean;
}

export interface PoolPocket {
  x: number;
  y: number;
  radius: number;
  isCorner: boolean;
}

export interface SinucaShotInput {
  angle: number; // radians in canonical horizontal space
  power: number; // 0.05 .. 1.0
  cueX?: number;
  cueY?: number;
}

export interface SinucaShotEvent {
  type:
    | 'break'
    | 'assigned'
    | 'pocketed'
    | 'miss'
    | 'foul_scratch'
    | 'foul_wrong_ball'
    | 'foul_no_hit'
    | 'timeout'
    | 'win'
    | 'resign';
  actor: SinucaSide;
  assignedGroup?: SinucaGroup;
  pocketedIds?: number[];
  winReason?: SinucaWinReason;
  seq: number;
}

export interface SinucaGameState {
  balls: PoolBall[];
  currentTurn: SinucaSide;
  groups: Record<SinucaSide, SinucaGroup | null>;
  isBreakShot: boolean;
  ballInHand: boolean;
  breakOnlyKitchen: boolean;
  pocketedOrder: number[];
  winner: SinucaSide | null;
  winReason: SinucaWinReason | null;
  timeouts: Record<SinucaSide, number>;
  shotCount: number;
  lastEvent: SinucaShotEvent | null;
}

export interface PhysicsStepAudioEvent {
  kind: 'ball' | 'cushion' | 'pocket';
  intensity: number; // 0..1
  ballId?: number;
}

export interface AimGuideResult {
  cueX: number;
  cueY: number;
  ghostX: number;
  ghostY: number;
  hitBallId: number | null;
  hitBallIsLegal: boolean;
  objectEndX: number | null;
  objectEndY: number | null;
  cueDeflectX: number | null;
  cueDeflectY: number | null;
  railBounceX: number | null;
  railBounceY: number | null;
}

export const TABLE_W = 1000;
export const TABLE_H = 500;
export const BALL_R = 14.2;
export const HEAD_STRING_X = 250;
export const FOOT_SPOT_X = 735;
export const FOOT_SPOT_Y = 250;

export const MAX_SHOT_SPEED = 1480; // canonical units / second
export const MIN_SHOT_SPEED = 120;
export const PHYSICS_DT = 1 / 120; // fixed deterministic 120Hz timestep
export const BALL_RESTITUTION = 0.94;
export const CUSHION_RESTITUTION = 0.80;
export const CLOTH_DRAG_PER_STEP = 0.9922;
export const CLOTH_LINEAR_DECEL = 115; // units / s^2 gentle stop drag
export const STOP_SPEED_SQ = 28; // speed < ~5.3 u/s snaps cleanly to 0

export const SINUCA_TURN_SECONDS = 25;
export const SINUCA_MAX_TIMEOUTS = 3;

export const TABLE_POCKETS: PoolPocket[] = [
  { x: 10, y: 10, radius: 27.5, isCorner: true },
  { x: TABLE_W / 2, y: 2, radius: 24.5, isCorner: false },
  { x: TABLE_W - 10, y: 10, radius: 27.5, isCorner: true },
  { x: 10, y: TABLE_H - 10, radius: 27.5, isCorner: true },
  { x: TABLE_W / 2, y: TABLE_H - 2, radius: 24.5, isCorner: false },
  { x: TABLE_W - 10, y: TABLE_H - 10, radius: 27.5, isCorner: true },
];

export const BALL_COLORS: Record<number, string> = {
  0: '#F8FAFC',
  1: '#FACC15', // Gold Yellow
  2: '#2563EB', // Royal Blue
  3: '#DC2626', // Crimson Red
  4: '#7C3AED', // Royal Purple
  5: '#F97316', // Bright Orange
  6: '#16A34A', // Tournament Green
  7: '#991B1B', // Deep Maroon
  8: '#111114', // Obsidian 8-Ball
  9: '#FACC15',
  10: '#2563EB',
  11: '#DC2626',
  12: '#7C3AED',
  13: '#F97316',
  14: '#16A34A',
  15: '#991B1B',
};

export function isSolidBall(id: number): boolean {
  return id >= 1 && id <= 7;
}

export function isStripeBall(id: number): boolean {
  return id >= 9 && id <= 15;
}

export function getBallGroup(id: number): SinucaGroup | null {
  if (isSolidBall(id)) return 'solids';
  if (isStripeBall(id)) return 'stripes';
  return null;
}

export function getOppositeSide(side: SinucaSide): SinucaSide {
  return side === 'p1' ? 'p2' : 'p1';
}

export function getOppositeGroup(group: SinucaGroup): SinucaGroup {
  return group === 'solids' ? 'stripes' : 'solids';
}

export function cloneBalls(balls: PoolBall[]): PoolBall[] {
  return balls.map((b) => ({ ...b }));
}

export function createInitialRackBalls(): PoolBall[] {
  // Official 8-Ball triangle order: apex=1, center=8, back corners=one solid & one stripe
  const rackIds = [
    1, // Row 0 (apex)
    9, 2, // Row 1
    3, 8, 10, // Row 2 (center is 8)
    11, 4, 12, 5, // Row 3
    6, 13, 7, 14, 15, // Row 4 (corners: 6 solid, 15 stripe)
  ];

  const balls: PoolBall[] = [
    {
      id: 0,
      x: HEAD_STRING_X,
      y: FOOT_SPOT_Y,
      vx: 0,
      vy: 0,
      pocketed: false,
    },
  ];

  const spacing = BALL_R * 2 + 0.55;
  const dx = spacing * Math.cos(Math.PI / 6);
  let idx = 0;

  for (let row = 0; row < 5; row++) {
    const startY = FOOT_SPOT_Y - (row * spacing) / 2;
    const x = FOOT_SPOT_X + row * dx;
    for (let col = 0; col <= row; col++) {
      const y = startY + col * spacing;
      balls.push({
        id: rackIds[idx++],
        x: Math.round(x * 100) / 100,
        y: Math.round(y * 100) / 100,
        vx: 0,
        vy: 0,
        pocketed: false,
      });
    }
  }

  return balls;
}

export function createInitialSinucaState(startingTurn: SinucaSide = 'p1'): SinucaGameState {
  return {
    balls: createInitialRackBalls(),
    currentTurn: startingTurn,
    groups: { p1: null, p2: null },
    isBreakShot: true,
    ballInHand: false,
    breakOnlyKitchen: false,
    pocketedOrder: [],
    winner: null,
    winReason: null,
    timeouts: { p1: 0, p2: 0 },
    shotCount: 0,
    lastEvent: null,
  };
}

export function getRemainingBallsForGroup(balls: PoolBall[], group: SinucaGroup): number[] {
  return balls
    .filter((b) => !b.pocketed && getBallGroup(b.id) === group)
    .map((b) => b.id)
    .sort((a, b) => a - b);
}

export function getRemainingBallsForSide(state: SinucaGameState, side: SinucaSide): number[] {
  const group = state.groups[side];
  if (!group) return [];
  return getRemainingBallsForGroup(state.balls, group);
}

export function isPlayerOnEightBall(state: SinucaGameState, side: SinucaSide): boolean {
  const group = state.groups[side];
  if (!group) return false;
  return getRemainingBallsForGroup(state.balls, group).length === 0;
}

export function isTargetBallLegal(state: SinucaGameState, side: SinucaSide, ballId: number): boolean {
  if (ballId <= 0) return false;
  const group = state.groups[side];
  if (!group) {
    // Open table: any non-8 ball is legal first contact
    return ballId !== 8;
  }
  const remaining = getRemainingBallsForGroup(state.balls, group);
  if (remaining.length === 0) {
    return ballId === 8;
  }
  return getBallGroup(ballId) === group;
}

export function isValidCuePlacement(
  balls: PoolBall[],
  x: number,
  y: number,
  onlyKitchen = false,
): boolean {
  const minX = BALL_R + 4;
  const maxX = onlyKitchen ? HEAD_STRING_X : TABLE_W - BALL_R - 4;
  const minY = BALL_R + 4;
  const maxY = TABLE_H - BALL_R - 4;
  if (x < minX || x > maxX || y < minY || y > maxY) return false;

  // Avoid placing inside a pocket mouth
  for (const p of TABLE_POCKETS) {
    const dx = x - p.x;
    const dy = y - p.y;
    if (dx * dx + dy * dy < (p.radius + BALL_R * 0.7) ** 2) return false;
  }

  // Avoid overlapping any active object ball
  const minDistSq = (BALL_R * 2 + 1.5) ** 2;
  for (const b of balls) {
    if (b.id === 0 || b.pocketed) continue;
    const dx = x - b.x;
    const dy = y - b.y;
    if (dx * dx + dy * dy < minDistSq) return false;
  }
  return true;
}

export function findSafeBallSpot(
  balls: PoolBall[],
  preferredX: number,
  preferredY: number,
  ignoreId: number,
): { x: number; y: number } {
  const check = (cx: number, cy: number): boolean => {
    if (
      cx < BALL_R + 6 ||
      cx > TABLE_W - BALL_R - 6 ||
      cy < BALL_R + 6 ||
      cy > TABLE_H - BALL_R - 6
    ) {
      return false;
    }
    const minDistSq = (BALL_R * 2 + 2) ** 2;
    for (const b of balls) {
      if (b.id === ignoreId || b.pocketed) continue;
      const dx = cx - b.x;
      const dy = cy - b.y;
      if (dx * dx + dy * dy < minDistSq) return false;
    }
    return true;
  };

  if (check(preferredX, preferredY)) {
    return { x: preferredX, y: preferredY };
  }

  // Spiral search around preferred spot
  for (let radius = BALL_R * 2.2; radius <= 280; radius += BALL_R * 0.9) {
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const cx = preferredX + Math.cos(ang) * radius;
      const cy = preferredY + Math.sin(ang) * radius;
      if (check(cx, cy)) {
        return { x: Math.round(cx * 100) / 100, y: Math.round(cy * 100) / 100 };
      }
    }
  }
  return { x: HEAD_STRING_X, y: FOOT_SPOT_Y };
}

/**
 * Checks if a ball coordinate is inside a pocket mouth opening so cushion
 * reflections don't artificially block balls entering pockets.
 */
function isNearPocketMouth(x: number, y: number): boolean {
  for (const p of TABLE_POCKETS) {
    const dx = x - p.x;
    const dy = y - p.y;
    const mouthR = p.isCorner ? p.radius + 10 : p.radius + 7;
    if (dx * dx + dy * dy <= mouthR * mouthR) {
      return true;
    }
  }
  return false;
}

export interface StepTracker {
  firstHitBallId: number | null;
  pocketedThisShot: number[];
}

/**
 * Advances all balls by one deterministic fixed timestep (PHYSICS_DT).
 * Mutates `balls` in place for high-performance 60fps Canvas loops and fast pre-simulation.
 * Returns true if any ball is still moving, plus audio impact events for this substep.
 */
export function stepPoolPhysics(
  balls: PoolBall[],
  tracker: StepTracker,
  audioEvents?: PhysicsStepAudioEvent[],
): boolean {
  const dt = PHYSICS_DT;

  // 1) Integrate positions + check pocket capture + cushion bounces
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.pocketed) continue;

    b.x += b.vx * dt;
    b.y += b.vy * dt;

    // Check pocket capture
    let fellIn = false;
    for (let pIdx = 0; pIdx < TABLE_POCKETS.length; pIdx++) {
      const p = TABLE_POCKETS[pIdx];
      const dx = b.x - p.x;
      const dy = b.y - p.y;
      const distSq = dx * dx + dy * dy;
      if (distSq < p.radius * p.radius) {
        b.pocketed = true;
        b.vx = 0;
        b.vy = 0;
        b.x = p.x;
        b.y = p.y;
        tracker.pocketedThisShot.push(b.id);
        audioEvents?.push({ kind: 'pocket', intensity: 1, ballId: b.id });
        fellIn = true;
        break;
      }
      // Subtle pocket lip gravity pull when ball is right over the drop edge
      const lipR = p.radius + BALL_R * 0.48;
      if (distSq < lipR * lipR && distSq > 1) {
        const dist = Math.sqrt(distSq);
        const pull = 360 * dt;
        b.vx -= (dx / dist) * pull;
        b.vy -= (dy / dist) * pull;
      }
    }
    if (fellIn) continue;

    // Cushion bounce (skipped right inside pocket openings)
    if (!isNearPocketMouth(b.x, b.y)) {
      if (b.x < BALL_R) {
        b.x = BALL_R;
        const speed = Math.abs(b.vx);
        b.vx = Math.abs(b.vx) * CUSHION_RESTITUTION;
        if (speed > 25) {
          audioEvents?.push({ kind: 'cushion', intensity: Math.min(1, speed / 750) });
        }
      } else if (b.x > TABLE_W - BALL_R) {
        b.x = TABLE_W - BALL_R;
        const speed = Math.abs(b.vx);
        b.vx = -Math.abs(b.vx) * CUSHION_RESTITUTION;
        if (speed > 25) {
          audioEvents?.push({ kind: 'cushion', intensity: Math.min(1, speed / 750) });
        }
      }

      if (b.y < BALL_R) {
        b.y = BALL_R;
        const speed = Math.abs(b.vy);
        b.vy = Math.abs(b.vy) * CUSHION_RESTITUTION;
        if (speed > 25) {
          audioEvents?.push({ kind: 'cushion', intensity: Math.min(1, speed / 750) });
        }
      } else if (b.y > TABLE_H - BALL_R) {
        b.y = TABLE_H - BALL_R;
        const speed = Math.abs(b.vy);
        b.vy = -Math.abs(b.vy) * CUSHION_RESTITUTION;
        if (speed > 25) {
          audioEvents?.push({ kind: 'cushion', intensity: Math.min(1, speed / 750) });
        }
      }
    } else {
      // Safety outer clamp so balls never escape through pocket mouth corner
      if (b.x < -10 || b.x > TABLE_W + 10 || b.y < -10 || b.y > TABLE_H + 10) {
        b.pocketed = true;
        b.vx = 0;
        b.vy = 0;
        tracker.pocketedThisShot.push(b.id);
        audioEvents?.push({ kind: 'pocket', intensity: 1, ballId: b.id });
      }
    }
  }

  // 2) Elastic ball-to-ball collisions
  const minDist = BALL_R * 2;
  const minDistSq = minDist * minDist;

  for (let i = 0; i < balls.length; i++) {
    const a = balls[i];
    if (a.pocketed) continue;

    for (let j = i + 1; j < balls.length; j++) {
      const b = balls[j];
      if (b.pocketed) continue;

      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distSq = dx * dx + dy * dy;

      if (distSq < minDistSq && distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const ny = dy / dist;

        // Track first ball contacted by the cue ball
        if (tracker.firstHitBallId === null) {
          if (a.id === 0) tracker.firstHitBallId = b.id;
          else if (b.id === 0) tracker.firstHitBallId = a.id;
        }

        // Separate overlap symmetrically
        const overlap = (minDist - dist) * 0.505;
        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;

        // Relative velocity along normal
        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const velAlongNormal = rvx * nx + rvy * ny;

        if (velAlongNormal < 0) {
          const impulse = (-(1 + BALL_RESTITUTION) * velAlongNormal) / 2;
          const ix = impulse * nx;
          const iy = impulse * ny;
          a.vx -= ix;
          a.vy -= iy;
          b.vx += ix;
          b.vy += iy;

          const impact = Math.abs(velAlongNormal);
          if (impact > 18) {
            audioEvents?.push({
              kind: 'ball',
              intensity: Math.min(1, impact / 850),
            });
          }
        }
      }
    }
  }

  // 3) Cloth friction & settling
  let anyMoving = false;
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.pocketed) continue;

    b.vx *= CLOTH_DRAG_PER_STEP;
    b.vy *= CLOTH_DRAG_PER_STEP;

    const speedSq = b.vx * b.vx + b.vy * b.vy;
    if (speedSq <= STOP_SPEED_SQ) {
      b.vx = 0;
      b.vy = 0;
    } else {
      const speed = Math.sqrt(speedSq);
      const nextSpeed = Math.max(0, speed - CLOTH_LINEAR_DECEL * dt);
      const ratio = nextSpeed / speed;
      b.vx *= ratio;
      b.vy *= ratio;
      if (nextSpeed > 2.5) {
        anyMoving = true;
      } else {
        b.vx = 0;
        b.vy = 0;
      }
    }
  }

  return anyMoving;
}

/**
 * Applies shot velocity to the cue ball in a cloned balls array.
 */
export function launchCueBall(balls: PoolBall[], shot: SinucaShotInput): PoolBall[] {
  const next = cloneBalls(balls);
  const cue = next.find((b) => b.id === 0);
  if (!cue) return next;

  const clampedPower = Math.max(0.05, Math.min(1, shot.power));
  // Non-linear power curve feels much better for soft touch & full break shots
  const speed = MIN_SHOT_SPEED + Math.pow(clampedPower, 1.35) * (MAX_SHOT_SPEED - MIN_SHOT_SPEED);

  if (typeof shot.cueX === 'number' && typeof shot.cueY === 'number') {
    cue.x = shot.cueX;
    cue.y = shot.cueY;
  }
  cue.pocketed = false;
  cue.vx = Math.cos(shot.angle) * speed;
  cue.vy = Math.sin(shot.angle) * speed;
  return next;
}

/**
 * Evaluates Official 8-Ball Pool rules after all balls come to rest.
 */
export function resolveSinucaShotOutcome(
  prevState: SinucaGameState,
  settledBalls: PoolBall[],
  tracker: StepTracker,
): SinucaGameState {
  const shooter = prevState.currentTurn;
  const opponent = getOppositeSide(shooter);
  const balls = cloneBalls(settledBalls).map((b) => ({
    ...b,
    x: Math.round(b.x * 100) / 100,
    y: Math.round(b.y * 100) / 100,
    vx: 0,
    vy: 0,
  }));

  const scratch = tracker.pocketedThisShot.includes(0);
  const eightPocketed = tracker.pocketedThisShot.includes(8);
  const objectPocketed = tracker.pocketedThisShot.filter((id) => id !== 0 && id !== 8);

  const nextPocketedOrder = [...prevState.pocketedOrder];
  for (const id of tracker.pocketedThisShot) {
    if (id !== 0 && !nextPocketedOrder.includes(id)) {
      nextPocketedOrder.push(id);
    }
  }

  const groups: Record<SinucaSide, SinucaGroup | null> = { ...prevState.groups };
  const nextSeq = (prevState.lastEvent?.seq ?? 0) + 1;
  const nextTimeouts: Record<SinucaSide, number> = {
    ...prevState.timeouts,
    [shooter]: 0, // Active shot resets shooter's inactivity streak
  };

  // Helper to respawn cue ball safely after a scratch
  const respawnCueBall = () => {
    const cue = balls.find((b) => b.id === 0);
    if (cue) {
      const spot = findSafeBallSpot(balls, HEAD_STRING_X, FOOT_SPOT_Y, 0);
      cue.x = spot.x;
      cue.y = spot.y;
      cue.vx = 0;
      cue.vy = 0;
      cue.pocketed = false;
    }
  };

  // Helper to re-spot 8-ball if pocketed cleanly on the break
  const respotEightBall = () => {
    const eight = balls.find((b) => b.id === 8);
    if (eight) {
      const spot = findSafeBallSpot(balls, FOOT_SPOT_X, FOOT_SPOT_Y, 8);
      eight.x = spot.x;
      eight.y = spot.y;
      eight.vx = 0;
      eight.vy = 0;
      eight.pocketed = false;
    }
    const idx = nextPocketedOrder.indexOf(8);
    if (idx !== -1) nextPocketedOrder.splice(idx, 1);
  };

  // --- CASE 1: BREAK SHOT ---
  if (prevState.isBreakShot) {
    if (eightPocketed && scratch) {
      respawnCueBall();
      return {
        ...prevState,
        balls,
        currentTurn: opponent,
        groups,
        isBreakShot: false,
        ballInHand: false,
        breakOnlyKitchen: false,
        pocketedOrder: nextPocketedOrder,
        winner: opponent,
        winReason: 'scratch_on_eight',
        timeouts: nextTimeouts,
        shotCount: prevState.shotCount + 1,
        lastEvent: {
          type: 'win',
          actor: opponent,
          winReason: 'scratch_on_eight',
          seq: nextSeq,
        },
      };
    }

    if (eightPocketed && !scratch) {
      respotEightBall();
    }

    if (scratch) {
      respawnCueBall();
      return {
        ...prevState,
        balls,
        currentTurn: opponent,
        groups,
        isBreakShot: false,
        ballInHand: true,
        breakOnlyKitchen: false,
        pocketedOrder: nextPocketedOrder,
        winner: null,
        winReason: null,
        timeouts: nextTimeouts,
        shotCount: prevState.shotCount + 1,
        lastEvent: {
          type: 'foul_scratch',
          actor: shooter,
          pocketedIds: objectPocketed,
          seq: nextSeq,
        },
      };
    }

    if (tracker.firstHitBallId === null) {
      return {
        ...prevState,
        balls,
        currentTurn: opponent,
        groups,
        isBreakShot: false,
        ballInHand: true,
        breakOnlyKitchen: false,
        pocketedOrder: nextPocketedOrder,
        winner: null,
        winReason: null,
        timeouts: nextTimeouts,
        shotCount: prevState.shotCount + 1,
        lastEvent: {
          type: 'foul_no_hit',
          actor: shooter,
          seq: nextSeq,
        },
      };
    }

    // Break clean: if at least one object ball pocketed, breaker continues (table stays OPEN!)
    const keepTurn = objectPocketed.length > 0;
    return {
      ...prevState,
      balls,
      currentTurn: keepTurn ? shooter : opponent,
      groups,
      isBreakShot: false,
      ballInHand: false,
      breakOnlyKitchen: false,
      pocketedOrder: nextPocketedOrder,
      winner: null,
      winReason: null,
      timeouts: nextTimeouts,
      shotCount: prevState.shotCount + 1,
      lastEvent: {
        type: 'break',
        actor: shooter,
        pocketedIds: objectPocketed,
        seq: nextSeq,
      },
    };
  }

  // --- CASE 2: POST-BREAK SHOTS ---
  const shooterGroup = groups[shooter];
  const wasOnEightBall =
    shooterGroup !== null && getRemainingBallsForGroup(prevState.balls, shooterGroup).length === 0;

  // Check first-hit legality against BEFORE-shot board state
  const firstHit = tracker.firstHitBallId;
  const noHitFoul = firstHit === null;
  const wrongBallFoul =
    firstHit !== null && !isTargetBallLegal(prevState, shooter, firstHit);

  // Check 8-ball pocketed (always ends match immediately!)
  if (eightPocketed) {
    if (scratch) {
      respawnCueBall();
      return {
        ...prevState,
        balls,
        currentTurn: opponent,
        groups,
        isBreakShot: false,
        ballInHand: false,
        breakOnlyKitchen: false,
        pocketedOrder: nextPocketedOrder,
        winner: opponent,
        winReason: 'scratch_on_eight',
        timeouts: nextTimeouts,
        shotCount: prevState.shotCount + 1,
        lastEvent: {
          type: 'win',
          actor: opponent,
          winReason: 'scratch_on_eight',
          seq: nextSeq,
        },
      };
    }

    if (!wasOnEightBall) {
      return {
        ...prevState,
        balls,
        currentTurn: opponent,
        groups,
        isBreakShot: false,
        ballInHand: false,
        breakOnlyKitchen: false,
        pocketedOrder: nextPocketedOrder,
        winner: opponent,
        winReason: 'early_eight',
        timeouts: nextTimeouts,
        shotCount: prevState.shotCount + 1,
        lastEvent: {
          type: 'win',
          actor: opponent,
          winReason: 'early_eight',
          seq: nextSeq,
        },
      };
    }

    if (wrongBallFoul || noHitFoul) {
      return {
        ...prevState,
        balls,
        currentTurn: opponent,
        groups,
        isBreakShot: false,
        ballInHand: false,
        breakOnlyKitchen: false,
        pocketedOrder: nextPocketedOrder,
        winner: opponent,
        winReason: 'foul_on_eight',
        timeouts: nextTimeouts,
        shotCount: prevState.shotCount + 1,
        lastEvent: {
          type: 'win',
          actor: opponent,
          winReason: 'foul_on_eight',
          seq: nextSeq,
        },
      };
    }

    // Legal 8-Ball Victory!
    return {
      ...prevState,
      balls,
      currentTurn: shooter,
      groups,
      isBreakShot: false,
      ballInHand: false,
      breakOnlyKitchen: false,
      pocketedOrder: nextPocketedOrder,
      winner: shooter,
      winReason: 'eight_ball_win',
      timeouts: nextTimeouts,
      shotCount: prevState.shotCount + 1,
      lastEvent: {
        type: 'win',
        actor: shooter,
        winReason: 'eight_ball_win',
        seq: nextSeq,
      },
    };
  }

  // Handle non-8-ball fouls -> Ball in Hand for opponent
  if (scratch || noHitFoul || wrongBallFoul) {
    if (scratch) respawnCueBall();
    const foulType = scratch
      ? 'foul_scratch'
      : noHitFoul
        ? 'foul_no_hit'
        : 'foul_wrong_ball';

    return {
      ...prevState,
      balls,
      currentTurn: opponent,
      groups,
      isBreakShot: false,
      ballInHand: true,
      breakOnlyKitchen: false,
      pocketedOrder: nextPocketedOrder,
      winner: null,
      winReason: null,
      timeouts: nextTimeouts,
      shotCount: prevState.shotCount + 1,
      lastEvent: {
        type: foulType,
        actor: shooter,
        pocketedIds: objectPocketed,
        seq: nextSeq,
      },
    };
  }

  // Clean legal shot: assign groups if table was still open and an object ball dropped
  if (shooterGroup === null && objectPocketed.length > 0) {
    const assigned = getBallGroup(objectPocketed[0]);
    if (assigned) {
      groups[shooter] = assigned;
      groups[opponent] = getOppositeGroup(assigned);
      return {
        ...prevState,
        balls,
        currentTurn: shooter,
        groups,
        isBreakShot: false,
        ballInHand: false,
        breakOnlyKitchen: false,
        pocketedOrder: nextPocketedOrder,
        winner: null,
        winReason: null,
        timeouts: nextTimeouts,
        shotCount: prevState.shotCount + 1,
        lastEvent: {
          type: 'assigned',
          actor: shooter,
          assignedGroup: assigned,
          pocketedIds: objectPocketed,
          seq: nextSeq,
        },
      };
    }
  }

  // Groups already assigned: did shooter sink at least one of their own balls?
  const pocketedOwn =
    shooterGroup !== null
      ? objectPocketed.filter((id) => getBallGroup(id) === shooterGroup)
      : [];

  if (pocketedOwn.length > 0) {
    return {
      ...prevState,
      balls,
      currentTurn: shooter,
      groups,
      isBreakShot: false,
      ballInHand: false,
      breakOnlyKitchen: false,
      pocketedOrder: nextPocketedOrder,
      winner: null,
      winReason: null,
      timeouts: nextTimeouts,
      shotCount: prevState.shotCount + 1,
      lastEvent: {
        type: 'pocketed',
        actor: shooter,
        pocketedIds: pocketedOwn,
        seq: nextSeq,
      },
    };
  }

  // Legal shot, no own ball pocketed -> pass turn
  return {
    ...prevState,
    balls,
    currentTurn: opponent,
    groups,
    isBreakShot: false,
    ballInHand: false,
    breakOnlyKitchen: false,
    pocketedOrder: nextPocketedOrder,
    winner: null,
    winReason: null,
    timeouts: nextTimeouts,
    shotCount: prevState.shotCount + 1,
    lastEvent: {
      type: 'miss',
      actor: shooter,
      pocketedIds: objectPocketed,
      seq: nextSeq,
    },
  };
}

/**
 * Runs a full deterministic shot simulation instantaneously (typically < 3ms)
 * so the active player can transmit exact final positions alongside angle/power
 * via Supabase Realtime Broadcast for zero desync.
 */
export function simulateFullSinucaShot(
  state: SinucaGameState,
  shot: SinucaShotInput,
): SinucaGameState {
  const balls = launchCueBall(state.balls, shot);
  const tracker: StepTracker = {
    firstHitBallId: null,
    pocketedThisShot: [],
  };

  // Max ~12 seconds of physics simulation (1440 steps at 120Hz)
  const MAX_STEPS = 1600;
  for (let step = 0; step < MAX_STEPS; step++) {
    const moving = stepPoolPhysics(balls, tracker);
    if (!moving) break;
  }

  return resolveSinucaShotOutcome(state, balls, tracker);
}

/**
 * Applies a 25-second turn timeout. Passes the turn to opponent; 3 consecutive
 * timeouts result in immediate W.O. defeat.
 */
export function applySinucaTurnTimeout(state: SinucaGameState): SinucaGameState {
  if (state.winner) return state;
  const timedOutSide = state.currentTurn;
  const opponent = getOppositeSide(timedOutSide);
  const nextCount = (state.timeouts[timedOutSide] ?? 0) + 1;
  const nextTimeouts: Record<SinucaSide, number> = {
    ...state.timeouts,
    [timedOutSide]: nextCount,
  };
  const nextSeq = (state.lastEvent?.seq ?? 0) + 1;

  if (nextCount >= SINUCA_MAX_TIMEOUTS) {
    return {
      ...state,
      winner: opponent,
      winReason: 'wo',
      timeouts: nextTimeouts,
      lastEvent: {
        type: 'win',
        actor: opponent,
        winReason: 'wo',
        seq: nextSeq,
      },
    };
  }

  return {
    ...state,
    currentTurn: opponent,
    ballInHand: false,
    timeouts: nextTimeouts,
    lastEvent: {
      type: 'timeout',
      actor: timedOutSide,
      seq: nextSeq,
    },
  };
}

/**
 * Swept-circle raycast for the dotted aiming line, ghost ball ring,
 * object ball deflection vector, and cue ball tangent line.
 */
export function computeAimGuide(
  state: SinucaGameState,
  angle: number,
  side: SinucaSide,
): AimGuideResult | null {
  const cue = state.balls.find((b) => b.id === 0 && !b.pocketed);
  if (!cue) return null;

  const dx = Math.cos(angle);
  const dy = Math.sin(angle);

  // 1) Distance to cushion walls (for ball center)
  let tWall = Infinity;
  let wallNormalX = 0;
  let wallNormalY = 0;

  if (dx > 1e-6) {
    const t = (TABLE_W - BALL_R - cue.x) / dx;
    if (t > 0 && t < tWall) {
      tWall = t;
      wallNormalX = -1;
      wallNormalY = 0;
    }
  } else if (dx < -1e-6) {
    const t = (BALL_R - cue.x) / dx;
    if (t > 0 && t < tWall) {
      tWall = t;
      wallNormalX = 1;
      wallNormalY = 0;
    }
  }

  if (dy > 1e-6) {
    const t = (TABLE_H - BALL_R - cue.y) / dy;
    if (t > 0 && t < tWall) {
      tWall = t;
      wallNormalX = 0;
      wallNormalY = -1;
    }
  } else if (dy < -1e-6) {
    const t = (BALL_R - cue.y) / dy;
    if (t > 0 && t < tWall) {
      tWall = t;
      wallNormalX = 0;
      wallNormalY = 1;
    }
  }

  // 2) Earliest swept-circle intersection with any object ball (radius 2 * BALL_R)
  const combinedR = BALL_R * 2;
  const combinedRSq = combinedR * combinedR;
  let bestT = tWall;
  let hitBall: PoolBall | null = null;

  for (const b of state.balls) {
    if (b.id === 0 || b.pocketed) continue;
    const fx = cue.x - b.x;
    const fy = cue.y - b.y;
    // Ray: P(t) = cue + t * d; |P(t) - b|^2 = (2R)^2
    // t^2 + 2*(f·d)*t + (f·f - (2R)^2) = 0
    const bCoef = fx * dx + fy * dy;
    if (bCoef >= 0) continue; // Ball is behind the aim direction
    const cCoef = fx * fx + fy * fy - combinedRSq;
    const disc = bCoef * bCoef - cCoef;
    if (disc < 0) continue;
    const t = -bCoef - Math.sqrt(disc);
    if (t >= 0 && t < bestT) {
      bestT = t;
      hitBall = b;
    }
  }

  const ghostX = cue.x + dx * bestT;
  const ghostY = cue.y + dy * bestT;

  if (hitBall) {
    // Impact normal from ghost cue center to target ball center
    const nx = (hitBall.x - ghostX) / combinedR;
    const ny = (hitBall.y - ghostY) / combinedR;
    const align = Math.max(0.15, dx * nx + dy * ny);

    // Object ball deflection vector length scales with how full the hit is
    const objLen = 78 + align * 95;
    const objectEndX = hitBall.x + nx * objLen;
    const objectEndY = hitBall.y + ny * objLen;

    // Cue ball tangent deflection direction
    const dot = dx * nx + dy * ny;
    let tx = dx - dot * nx;
    let ty = dy - dot * ny;
    const tLen = Math.hypot(tx, ty);
    let cueDeflectX: number | null = null;
    let cueDeflectY: number | null = null;
    if (tLen > 0.08) {
      tx /= tLen;
      ty /= tLen;
      const cueLineLen = 42 + tLen * 55;
      cueDeflectX = ghostX + tx * cueLineLen;
      cueDeflectY = ghostY + ty * cueLineLen;
    }

    return {
      cueX: cue.x,
      cueY: cue.y,
      ghostX,
      ghostY,
      hitBallId: hitBall.id,
      hitBallIsLegal: isTargetBallLegal(state, side, hitBall.id),
      objectEndX,
      objectEndY,
      cueDeflectX,
      cueDeflectY,
      railBounceX: null,
      railBounceY: null,
    };
  }

  // Direct rail bounce preview
  const rx = wallNormalX !== 0 ? -dx : dx;
  const ry = wallNormalY !== 0 ? -dy : dy;
  const bounceLen = 85;

  return {
    cueX: cue.x,
    cueY: cue.y,
    ghostX,
    ghostY,
    hitBallId: null,
    hitBallIsLegal: true,
    objectEndX: null,
    objectEndY: null,
    cueDeflectX: null,
    cueDeflectY: null,
    railBounceX: ghostX + rx * bounceLen,
    railBounceY: ghostY + ry * bounceLen,
  };
}

/**
 * Practice Bot AI: computes a strong, natural shot (and cue ball placement if Ball in Hand).
 */
export function computeAiPoolShot(state: SinucaGameState, side: SinucaSide): SinucaShotInput {
  const cue = state.balls.find((b) => b.id === 0);
  if (!cue) return { angle: 0, power: 0.7 };

  // Break shot
  if (state.isBreakShot) {
    return {
      angle: (Math.random() - 0.5) * 0.035,
      power: 0.94,
      cueX: HEAD_STRING_X,
      cueY: FOOT_SPOT_Y + (Math.random() - 0.5) * 14,
    };
  }

  const legalBalls = state.balls.filter(
    (b) => !b.pocketed && isTargetBallLegal(state, side, b.id),
  );
  if (legalBalls.length === 0) {
    return { angle: 0, power: 0.5 };
  }

  // If AI has Ball in Hand, try placing cue ball cleanly behind an easy shot
  let bestCueX = cue.x;
  let bestCueY = cue.y;
  let bestAngle = 0;
  let bestPower = 0.65;
  let bestScore = -Infinity;

  const isPathClear = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    ignoreIds: number[],
  ): boolean => {
    const vx = x2 - x1;
    const vy = y2 - y1;
    const lenSq = vx * vx + vy * vy;
    if (lenSq < 1) return true;
    const clearDistSq = (BALL_R * 2.02) ** 2;

    for (const b of state.balls) {
      if (b.pocketed || ignoreIds.includes(b.id)) continue;
      const t = Math.max(0, Math.min(1, ((b.x - x1) * vx + (b.y - y1) * vy) / lenSq));
      const px = x1 + t * vx;
      const py = y1 + t * vy;
      const dx = b.x - px;
      const dy = b.y - py;
      if (dx * dx + dy * dy < clearDistSq) return false;
    }
    return true;
  };

  for (const target of legalBalls) {
    for (const pocket of TABLE_POCKETS) {
      const toPocketX = pocket.x - target.x;
      const toPocketY = pocket.y - target.y;
      const distToPocket = Math.hypot(toPocketX, toPocketY);
      if (distToPocket < 1) continue;

      const dirX = toPocketX / distToPocket;
      const dirY = toPocketY / distToPocket;

      // Ghost ball position to sink `target` into `pocket`
      const ghostX = target.x - dirX * (BALL_R * 2);
      const ghostY = target.y - dirY * (BALL_R * 2);

      let testCueX = cue.x;
      let testCueY = cue.y;

      if (state.ballInHand) {
        const idealX = ghostX - dirX * 145;
        const idealY = ghostY - dirY * 145;
        if (isValidCuePlacement(state.balls, idealX, idealY)) {
          testCueX = idealX;
          testCueY = idealY;
        } else {
          const spot = findSafeBallSpot(state.balls, HEAD_STRING_X, FOOT_SPOT_Y, 0);
          testCueX = spot.x;
          testCueY = spot.y;
        }
      }

      const toGhostX = ghostX - testCueX;
      const toGhostY = ghostY - testCueY;
      const distCueToGhost = Math.hypot(toGhostX, toGhostY);
      if (distCueToGhost < BALL_R) continue;

      const cueDirX = toGhostX / distCueToGhost;
      const cueDirY = toGhostY / distCueToGhost;

      // Cut alignment (1 = straight in, 0 = 90° impossible cut)
      const cutCos = cueDirX * dirX + cueDirY * dirY;
      if (cutCos < 0.28) continue;

      const clearToGhost = isPathClear(testCueX, testCueY, ghostX, ghostY, [0, target.id]);
      const clearToPocket = isPathClear(target.x, target.y, pocket.x, pocket.y, [0, target.id]);

      let score = cutCos * 120 - distToPocket * 0.08 - distCueToGhost * 0.05;
      if (!clearToGhost) score -= 220;
      if (!clearToPocket) score -= 180;

      if (score > bestScore) {
        bestScore = score;
        bestCueX = testCueX;
        bestCueY = testCueY;
        bestAngle = Math.atan2(toGhostY, toGhostX);
        bestPower = Math.max(
          0.38,
          Math.min(0.86, (distCueToGhost + distToPocket) / 1150 + 0.24),
        );
      }
    }
  }

  // Fallback: direct hit on closest legal ball
  if (bestScore < -150) {
    const target = legalBalls[0];
    bestAngle = Math.atan2(target.y - bestCueY, target.x - bestCueX);
    bestPower = 0.62;
  } else {
    // Tiny human-like imperfection so AI feels authentic and beatable
    bestAngle += (Math.random() - 0.5) * 0.022;
  }

  return {
    angle: bestAngle,
    power: bestPower,
    ...(state.ballInHand ? { cueX: bestCueX, cueY: bestCueY } : {}),
  };
}
