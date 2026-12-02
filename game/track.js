// track.js — the Pasar Malam circuit: one closed loop through a Jakarta night market.
// The centreline is a Catmull-Rom spline through hand-placed control points, sampled
// densely so cars can ask "where am I on the lap?" cheaply. Decorations (food stalls,
// string lights, puddles) are placed once, beside the road, never on it.

import { clamp, distance, makeRng } from "./util.js";

// Control points of the loop, in world pixels (world is 2600 x 1700).
// Shape: long start straight along the bottom, a tight right hairpin ("Tikungan
// Becak") at the east end, a fast top straight, then flowing esses down the
// west side into a rounded hairpin that feeds the start straight. The western
// hairpin is drawn as a three-point arc, never a single sharp point: a lone
// apex pinches the spline to a 20 px radius no car can hold.
export const TRACK_POINTS = [
  { x: 520, y: 1300 },
  { x: 800, y: 1290 },
  { x: 1350, y: 1300 },
  { x: 1850, y: 1240 },
  { x: 2200, y: 1080 },
  { x: 2350, y: 850 },
  { x: 2300, y: 600 },
  { x: 2050, y: 430 },
  { x: 1600, y: 360 },
  { x: 1100, y: 350 },
  { x: 700, y: 420 },
  { x: 500, y: 600 },
  { x: 680, y: 850 },
  { x: 560, y: 1080 },
  { x: 400, y: 1150 },
  { x: 380, y: 1250 },
];

export const TRACK_HALF_WIDTH = 62;
export const WORLD_WIDTH = 2600;
export const WORLD_HEIGHT = 1700;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

// Sample the spline into a dense polyline, about one point every 5 px.
export function buildTrackSamples() {
  const raw = [];
  const n = TRACK_POINTS.length;
  const stepsPerSegment = 26;
  for (let i = 0; i < n; i++) {
    const p0 = TRACK_POINTS[(i - 1 + n) % n];
    const p1 = TRACK_POINTS[i];
    const p2 = TRACK_POINTS[(i + 1) % n];
    const p3 = TRACK_POINTS[(i + 2) % n];
    for (let s = 0; s < stepsPerSegment; s++) {
      raw.push(catmullRom(p0, p1, p2, p3, s / stepsPerSegment));
    }
  }
  // Drop near-duplicates, then rotate the loop so sample 0 sits in the middle
  // of the long bottom straight: the start/finish line and the grid belong on
  // a straight, not in the tight western hairpin the loop turns through.
  const samples = [];
  for (const p of raw) {
    const last = samples[samples.length - 1];
    if (!last || distance(last.x, last.y, p.x, p.y) > 3) samples.push({ x: p.x, y: p.y });
  }
  let startIndex = 0;
  let startDist = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const d = distance(samples[i].x, samples[i].y, 900, 1295);
    if (d < startDist) { startDist = d; startIndex = i; }
  }
  const rotated = [...samples.slice(startIndex), ...samples.slice(0, startIndex)];
  samples.length = 0;
  samples.push(...rotated);
  let total = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % samples.length];
    a.heading = Math.atan2(b.y - a.y, b.x - a.x);
    a.arc = total;
    total += distance(a.x, a.y, b.x, b.y);
  }
  for (let i = 0; i < samples.length; i++) {
    const prev = samples[(i - 6 + samples.length) % samples.length];
    const next = samples[(i + 6) % samples.length];
    const here = samples[i];
    let turn = next.heading - prev.heading;
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    // Curvature over the 12-sample window: big values mean a corner worth braking for.
    here.curvature = Math.abs(turn) / Math.max(1, distance(prev.x, prev.y, next.x, next.y));
    here.arcLength = total;
  }
  return { samples, length: total };
}

// Find the nearest sample to (x, y), searching a window around a previous index so
// a car that moves a little each frame never scans the whole loop. Falls back to a
// full scan when the hint is stale (a reset, a teleport, the first frame).
export function nearestSample(track, x, y, hintIndex) {
  const { samples } = track;
  const count = samples.length;
  let best = hintIndex >= 0 ? hintIndex : 0;
  let bestDist = Infinity;
  const scan = (index) => {
    const s = samples[index];
    const d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y);
    if (d < bestDist) {
      bestDist = d;
      best = index;
    }
  };
  if (hintIndex >= 0) {
    for (let k = -60; k <= 60; k++) scan((hintIndex + k + count) % count);
    // If the window's best is still far away, the hint was wrong: scan everything.
    if (bestDist > 220 * 220) {
      for (let i = 0; i < count; i++) scan(i);
    }
  } else {
    for (let i = 0; i < count; i++) scan(i);
  }
  const s = samples[best];
  const dx = x - s.x;
  const dy = y - s.y;
  // Signed distance from the centreline: positive is left of the driving direction.
  const lateral = -dx * Math.sin(s.heading) + dy * Math.cos(s.heading);
  return { index: best, lateral, dist: Math.sqrt(bestDist) };
}

// A point on the racing line: centreline plus a lateral offset, a few samples ahead.
export function linePoint(track, index, ahead, lateralOffset) {
  const s = track.samples[(index + ahead + track.samples.length) % track.samples.length];
  return {
    x: s.x - Math.sin(s.heading) * lateralOffset,
    y: s.y + Math.cos(s.heading) * lateralOffset,
    heading: s.heading,
    curvature: s.curvature,
  };
}

// The speed a corner asks for, from its curvature (1 / radius in px): a
// hairpin (radius ~90 px) asks for ~130 px/s, a sweeper (~600 px) for ~545.
// Nerve decides how much of the corner's demand the driver actually respects.
export function cornerSpeedAt(track, index, nerve = 1) {
  const s = track.samples[index % track.samples.length];
  return clamp(620 - s.curvature * 45000 * (2 - nerve), 150, 700);
}

// The fastest the car may go right now and still slow for every corner ahead:
// each corner's speed, plus what braking can shed over the distance to it.
// This is what makes braking late pay: flat out on the straight, hard on the
// brakes only as the corner arrives, instead of crawling for the whole sector.
export function brakingTargetSpeed(track, index, nerve, decel = 650, maxLook = 70) {
  let best = 700;
  const count = track.samples.length;
  let dist = 0;
  for (let k = 0; k < maxLook; k++) {
    const a = track.samples[(index + k) % count];
    const b = track.samples[(index + k + 1) % count];
    dist += distance(a.x, a.y, b.x, b.y);
    const vc = cornerSpeedAt(track, (index + k) % count, nerve);
    const allowed = Math.sqrt(vc * vc + 2 * decel * dist);
    if (allowed < best) best = allowed;
  }
  return best;
}

// Night-market dressing, placed once with a fixed seed so every run looks the same.
export function buildMarket(track) {
  const rng = makeRng(20261203);
  const stallNames = ["SATE", "ES TEH", "GORENGAN", "BAKSO", "MARTABAK", "KERAK TELOR", "ES CAMPUR", "SOTO", "NASI GORENG", "CILOK"];
  const stallColors = ["#ff2e88", "#19c2b8", "#ffd166", "#ff7a1a", "#7b5cff", "#2ee6a8"];
  const stalls = [];
  const lights = [];
  const puddles = [];
  const count = track.samples.length;
  // Stalls sit just outside the asphalt, every ~90 px of road, alternating sides.
  for (let i = 40; i < count - 40; i += 18) {
    if (rng() < 0.35) continue;
    const s = track.samples[i];
    const side = rng() < 0.5 ? -1 : 1;
    const off = TRACK_HALF_WIDTH + 34 + rng() * 46;
    const x = s.x - Math.sin(s.heading) * off * side;
    const y = s.y + Math.cos(s.heading) * off * side;
    if (x < 40 || x > WORLD_WIDTH - 40 || y < 40 || y > WORLD_HEIGHT - 40) continue;
    stalls.push({
      x, y,
      angle: s.heading + (side > 0 ? 0 : Math.PI),
      name: stallNames[Math.floor(rng() * stallNames.length)],
      color: stallColors[Math.floor(rng() * stallColors.length)],
      width: 52 + rng() * 26,
    });
    // A string of warm bulbs between this stall and the next one along the road.
    for (let b = 0; b < 5; b++) {
      lights.push({ x: x + (rng() - 0.5) * 90, y: y + (rng() - 0.5) * 90, warm: rng() });
    }
  }
  for (let i = 0; i < 46; i++) {
    const s = track.samples[Math.floor(rng() * count)];
    const off = (rng() - 0.5) * TRACK_HALF_WIDTH * 1.4;
    puddles.push({
      x: s.x - Math.sin(s.heading) * off,
      y: s.y + Math.cos(s.heading) * off,
      rx: 14 + rng() * 26,
      ry: 5 + rng() * 9,
    });
  }
  return { stalls, lights, puddles };
}

// Grid slots behind the start line, two columns, for the countdown start.
export function gridSlot(track, slot) {
  const row = Math.floor(slot / 2);
  const col = slot % 2;
  const back = 26 + row * 52;
  const s = track.samples[0];
  const behind = track.samples[(track.samples.length - Math.round(back / 5)) % track.samples.length];
  const lateral = col === 0 ? -30 : 30;
  return {
    x: behind.x - Math.sin(behind.heading) * lateral,
    y: behind.y + Math.cos(behind.heading) * lateral,
    angle: behind.heading,
  };
}
