import { describe, expect, it } from "vitest";
import { SpeedController, stepSpeed, SPEED_STEPS } from "../src/session/speed";

describe("SpeedController", () => {
  it("carries fractional characters into the next tick", () => {
    const speed = new SpeedController(30);
    expect(speed.allowance(50)).toBe(1);
    expect(speed.pendingFraction()).toBeCloseTo(0.5);
    expect(speed.allowance(50)).toBe(2);
    expect(speed.pendingFraction()).toBeCloseTo(0);
  });

  it("matches a steady rate across one second of ticks", () => {
    const speed = new SpeedController(80);
    let written = 0;
    for (let i = 0; i < 20; i += 1) {
      written += speed.allowance(50);
    }
    expect(written).toBe(80);
  });

  it("writes nothing when paused at zero or time did not pass", () => {
    const speed = new SpeedController(0);
    expect(speed.allowance(50)).toBe(0);
    speed.setCharsPerSecond(100);
    expect(speed.allowance(0)).toBe(0);
    expect(speed.allowance(-5)).toBe(0);
  });

  it("instant mode releases the whole buffer and ignores the carry", () => {
    const speed = new SpeedController(10);
    speed.allowance(50);
    expect(speed.pendingFraction()).toBeGreaterThan(0);
    speed.setInstant(true);
    expect(speed.allowance(1)).toBe(Number.POSITIVE_INFINITY);
    expect(speed.pendingFraction()).toBe(0);
  });

  it("reset drops the fractional carry", () => {
    const speed = new SpeedController(30);
    speed.allowance(50);
    speed.reset();
    expect(speed.pendingFraction()).toBe(0);
  });
});

describe("stepSpeed", () => {
  it("moves to the next preset and stays on the ends", () => {
    expect(stepSpeed(80, 1)).toBe(150);
    expect(stepSpeed(80, -1)).toBe(40);
    expect(stepSpeed(SPEED_STEPS[0], -1)).toBe(SPEED_STEPS[0]);
    expect(stepSpeed(SPEED_STEPS[SPEED_STEPS.length - 1], 1)).toBe(SPEED_STEPS[SPEED_STEPS.length - 1]);
  });

  it("jumps to the following preset when the current value is between steps", () => {
    expect(stepSpeed(100, 1)).toBe(150);
    expect(stepSpeed(100, -1)).toBe(80);
  });
});
