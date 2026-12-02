// opponents.js — the AI field: five night-market regulars, each with their own
// car, racing line and nerve, plus a gentle rubber band so the pack stays close
// for the whole race instead of spreading out by lap two.

import { angleDifference, clamp } from "./util.js";
import { brakingTargetSpeed, linePoint } from "./track.js";

export const OPPONENT_NAMES = ["Siti Cepat", "Budi Ngebut", "Ayu Kilat", "Rizky Turbo", "Dewi Drift"];

// One AI driver: a racing-line offset (their own line through each corner),
// a nerve level (how late they brake), and a base pace that the rubber band
// nudges up or down.
export function makeOpponent(name, car, lineOffset, nerve, pace) {
  return { name, car, lineOffset, nerve, pace };
}

export function buildField(track, defs, rng) {
  const field = [];
  const shuffled = [...defs].sort(() => rng() - 0.5);
  for (let i = 0; i < OPPONENT_NAMES.length; i++) {
    const def = shuffled[i % shuffled.length];
    field.push(makeOpponent(
      OPPONENT_NAMES[i],
      null, // car is attached by race.js once the grid slot is known
      (rng() - 0.5) * 56,      // their own line, left or right of centre
      0.75 + rng() * 0.45,     // nerve: late brakers vs cautious ones
      0.94 + rng() * 0.10,     // base pace spread
    ));
  }
  return field;
}

// Drive one AI car for a frame. Returns a drive object shaped like the player's.
export function aiDrive(driver, track, playerProgress, samplesPerLap) {
  const car = driver.car;
  // Look ahead less in slow corners (a tight line through the hairpin) and
  // further on fast straights: a lookahead longer than a hairpin's radius
  // cuts the corner over the grass. Off the road, aim straight back to the
  // centreline instead of chasing the racing line.
  const look = car.offTrack ? 8 : Math.round(clamp(car.speed * 0.03, 8, 26));
  const offset = car.offTrack ? 0 : driver.lineOffset;
  const target = linePoint(track, car.sampleIndex, look, offset);
  const desired = Math.atan2(target.y - car.y, target.x - car.x);
  const steer = clamp(angleDifference(car.angle, desired) * 2.2, -1, 1);

  // Brake for the corner ahead, late: the braking profile says how fast the
  // car may go now and still slow in time, so straights stay flat out.
  const cornerSpeed = brakingTargetSpeed(track, car.sampleIndex, driver.nerve);
  let targetSpeed = cornerSpeed * driver.pace;

  // Rubber band: a car a long way behind the player finds a little extra pace,
  // a runaway leader lifts slightly. The field stays a race, not a procession.
  const gap = playerProgress - car.progress;
  if (gap > samplesPerLap * 0.25) targetSpeed *= 1.07;
  else if (gap < -samplesPerLap * 0.35) targetSpeed *= 0.96;
  targetSpeed = clamp(targetSpeed, 130, 700);

  const speed = car.speed;
  let throttle = 0;
  let brake = 0;
  if (speed < targetSpeed - 12) throttle = 1;
  else if (speed > targetSpeed + 25) brake = 0.85;

  // If the nose is pointing well away from the target, lift off: no point
  // powering into the stalls. If nearly stopped and facing the wrong way,
  // reverse out instead of sitting there.
  if (Math.abs(angleDifference(car.angle, desired)) > 0.9) throttle = 0;
  if (car.speed < 30 && Math.abs(angleDifference(car.angle, desired)) > 1.2) {
    brake = 1; // rolls the car backwards until it can turn around
  }

  return { throttle, brake, steer, handbrake: false };
}

// The demo driver used by ?autoplay=1 and the title-screen attract mode: the
// same brain, pointed at the player's car, so headless tests can run a real race.
export function autoDrive(car, track, samplesPerLap) {
  const fake = { car, lineOffset: 0, nerve: 1.0, pace: 0.99 };
  return aiDrive(fake, track, car.progress, samplesPerLap);
}
