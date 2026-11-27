/** Display speeds offered by the +/- commands. The slider may use any value in between. */
export const SPEED_STEPS = [10, 20, 40, 80, 150, 300, 600, 1200, 2400, 5000];

export function stepSpeed(current: number, direction: 1 | -1): number {
  if (direction > 0) {
    const next = SPEED_STEPS.find((step) => step > current + 0.5);
    return next ?? SPEED_STEPS[SPEED_STEPS.length - 1];
  }
  const previous = [...SPEED_STEPS].reverse().find((step) => step < current - 0.5);
  return previous ?? SPEED_STEPS[0];
}

/**
 * Turns a chars/second setting into a whole-character budget for each timer tick.
 * Fractional characters carry into the next tick so a slow speed still makes progress.
 * Instant mode returns an infinite budget (write everything currently buffered).
 */
export class SpeedController {
  private carry = 0;

  constructor(
    private charsPerSecond: number,
    private instant = false,
  ) {}

  setCharsPerSecond(charsPerSecond: number): void {
    this.charsPerSecond = Number.isFinite(charsPerSecond) ? Math.max(0, charsPerSecond) : 0;
  }

  setInstant(instant: boolean): void {
    this.instant = instant;
    if (instant) {
      this.carry = 0;
    }
  }

  getCharsPerSecond(): number {
    return this.charsPerSecond;
  }

  isInstant(): boolean {
    return this.instant;
  }

  allowance(elapsedMs: number): number {
    if (this.instant) {
      return Number.POSITIVE_INFINITY;
    }
    if (this.charsPerSecond <= 0 || elapsedMs <= 0) {
      return 0;
    }
    this.carry += (this.charsPerSecond * elapsedMs) / 1000;
    const whole = Math.floor(this.carry);
    this.carry -= whole;
    return whole;
  }

  /** Visible for tests. */
  pendingFraction(): number {
    return this.carry;
  }

  reset(): void {
    this.carry = 0;
  }
}
