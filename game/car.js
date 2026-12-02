// car.js — the cars: three selectable player cars that play differently, plus the
// arcade physics every car (player and AI) shares. Top-down, no sprites: each car is
// drawn from its silhouette so the three read apart at a glance.

import { clamp, wrapAngle } from "./util.js";

// The three cars on the title screen. Same track, different trade-offs:
// grip decides how late you can brake, accel how fast you recover, top speed
// how the straights pay. Names and paint are original.
export const CAR_DEFS = [
  {
    id: "blitz",
    name: "Bajaj Blitz",
    blurb: "Tiny tuk-tuk rocket. Darts out of corners, tops out early.",
    color: "#19c2b8",
    dark: "#0e7d78",
    roof: "#e8fff9",
    topSpeed: 560,
    accel: 430,
    brake: 760,
    grip: 3.4,
    steer: 2.9,
    length: 34,
    width: 22,
    shape: "hatch",
  },
  {
    id: "kilat",
    name: "Kijang Kilat",
    blurb: "The balanced family MPV. Quick everywhere, wild nowhere.",
    color: "#ff7a1a",
    dark: "#b34d05",
    roof: "#fff3e0",
    topSpeed: 620,
    accel: 370,
    brake: 700,
    grip: 3.0,
    steer: 2.6,
    length: 42,
    width: 22,
    shape: "mpv",
  },
  {
    id: "aero",
    name: "Angkot Aero",
    blurb: "Long boxy van, huge top speed. Brake early or meet the stalls.",
    color: "#ff2e88",
    dark: "#a3135a",
    roof: "#ffe3f0",
    topSpeed: 680,
    accel: 310,
    brake: 640,
    grip: 2.6,
    steer: 2.3,
    length: 48,
    width: 24,
    shape: "van",
  },
];

export function makeCar(def, x, y, angle) {
  return {
    def,
    x, y,
    angle,
    speed: 0,
    // Velocity split into forward / sideways parts: sideways velocity is what
    // grip bleeds away, so a handbrake slide feels like a slide.
    velX: 0,
    velY: 0,
    drift: 0,          // 0..1, how sideways the car is travelling right now
    offTrack: false,
    lap: 0,
    sampleIndex: 0,
    progress: 0,       // lap * samples + sampleIndex: the single ordering number
    finished: false,
    finishTime: 0,
    lapStart: 0,
    lastLap: 0,
    bestLap: 0,
    skid: 0,           // frames of skid left, for sound + smoke
  };
}

// One physics step. `drive` is { throttle 0..1, brake 0..1, steer -1..1, handbrake }.
// dt is seconds. Returns nothing; the car is mutated.
export function stepCar(car, drive, dt, track, findNearest) {
  const def = car.def;
  const forwardX = Math.cos(car.angle);
  const forwardY = Math.sin(car.angle);
  const rightX = -forwardY;
  const rightY = forwardX;
  const forwardSpeed = car.velX * forwardX + car.velY * forwardY;
  let sideSpeed = car.velX * rightX + car.velY * rightY;

  // Longitudinal: throttle, braking, drag, and the rain-slick runoff penalty.
  let accel = 0;
  if (drive.throttle > 0) accel += def.accel * drive.throttle;
  if (drive.brake > 0) accel -= def.brake * drive.brake;
  accel -= forwardSpeed * 0.35; // drag grows with speed
  if (car.offTrack) accel -= forwardSpeed * 0.9; // grass and gravel bite
  let newForward = forwardSpeed + accel * dt;
  const cap = car.offTrack ? def.topSpeed * 0.45 : def.topSpeed;
  newForward = clamp(newForward, -90, cap);
  if (drive.brake > 0 && newForward < 0) newForward = Math.max(newForward, -90);

  // Steering: sharper when slow, lazier when fast; handbrake throws the tail out.
  const steerAuthority = def.steer * clamp(1 - Math.abs(newForward) / (def.topSpeed * 1.6), 0.35, 1);
  const yaw = drive.steer * steerAuthority * (newForward >= 0 ? 1 : -1) * dt
    * clamp(Math.abs(newForward) / 60, 0.15, 1);
  car.angle = wrapAngle(car.angle + yaw + (drive.handbrake ? drive.steer * 1.9 * dt : 0));

  // Lateral grip: the handbrake (and high speed) lets the tail step out.
  const gripRate = drive.handbrake ? 1.6 : def.grip * (car.offTrack ? 1.6 : 1);
  sideSpeed *= Math.exp(-gripRate * dt);
  car.drift = clamp(Math.abs(sideSpeed) / 160, 0, 1);
  if (drive.handbrake && Math.abs(newForward) > 140) car.skid = 6;

  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  const rx = -fy;
  const ry = fx;
  car.velX = fx * newForward + rx * sideSpeed;
  car.velY = fy * newForward + ry * sideSpeed;
  car.x += car.velX * dt;
  car.y += car.velY * dt;
  car.speed = Math.hypot(car.velX, car.velY);

  // Where on the lap are we now? nearest-sample tracking, hinted by last frame.
  const found = trackNearest(car, track, findNearest);
  car.sampleIndex = found.index;
  car.offTrack = found.dist > 62 + 8;
  return found;
}

function trackNearest(car, track, nearestFn) {
  return nearestFn(track, car.x, car.y, car.sampleIndex);
}

// Two cars bumping: push apart and trade a little speed, so the pack can jostle
// without cars ever driving through each other.
export function collideCars(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const min = (a.def.length + b.def.length) / 2 - 4;
  if (d <= 0.01 || d >= min) return;
  const push = (min - d) / 2;
  const nx = dx / d;
  const ny = dy / d;
  a.x -= nx * push;
  a.y -= ny * push;
  b.x += nx * push;
  b.y += ny * push;
  const along = (b.velX - a.velX) * nx + (b.velY - a.velY) * ny;
  if (along < 0) {
    const impulse = -along * 0.4;
    a.velX -= nx * impulse;
    a.velY -= ny * impulse;
    b.velX += nx * impulse;
    b.velY += ny * impulse;
  }
}

// Draw one car top-down. `isPlayer` gets a white ring so your car is findable in
// the pack. Silhouettes differ by shape: hatch (short, round nose), mpv (long,
// roof box), van (boxy, wide windshield band).
export function drawCar(ctx, car, isPlayer, time) {
  const def = car.def;
  const L = def.length;
  const W = def.width;
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle);
  // Soft shadow on the wet asphalt.
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.beginPath();
  ctx.ellipse(2, 3, L * 0.55, W * 0.62, 0, 0, Math.PI * 2);
  ctx.fill();
  // Body.
  ctx.fillStyle = def.color;
  ctx.strokeStyle = def.dark;
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (def.shape === "hatch") {
    ctx.moveTo(L / 2, -W / 2 + 4);
    ctx.quadraticCurveTo(L / 2 + 3, 0, L / 2, W / 2 - 4);
    ctx.lineTo(-L / 2 + 6, W / 2);
    ctx.quadraticCurveTo(-L / 2 - 2, 0, -L / 2 + 6, -W / 2);
    ctx.closePath();
  } else if (def.shape === "mpv") {
    ctx.moveTo(L / 2 - 2, -W / 2);
    ctx.lineTo(L / 2, -W / 2 + 6);
    ctx.lineTo(L / 2, W / 2 - 6);
    ctx.lineTo(L / 2 - 2, W / 2);
    ctx.lineTo(-L / 2, W / 2 - 2);
    ctx.lineTo(-L / 2, -W / 2 + 2);
    ctx.closePath();
  } else {
    ctx.rect(-L / 2, -W / 2, L, W);
  }
  ctx.fill();
  ctx.stroke();
  // Windshield + roof, placed by shape so the silhouettes stay distinct.
  ctx.fillStyle = "#10182e";
  if (def.shape === "hatch") {
    ctx.beginPath();
    ctx.ellipse(L * 0.08, 0, 9, W / 2 - 5, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (def.shape === "mpv") {
    ctx.fillRect(L * 0.05, -W / 2 + 3, 12, W - 6);
  } else {
    ctx.fillRect(L * 0.28, -W / 2 + 3, 8, W - 6);
  }
  ctx.fillStyle = def.roof;
  if (def.shape === "van") {
    ctx.fillRect(-L / 2 + 6, -W / 2 + 4, L - 18, W - 8);
    ctx.fillStyle = "#10182e";
    ctx.fillRect(-L / 2 + 6, -W / 2 + 4, 5, W - 8);
  } else {
    ctx.beginPath();
    ctx.ellipse(-L * 0.16, 0, 8, W / 2 - 6, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Headlights cut the rain ahead; brake lights flare when slowing.
  ctx.fillStyle = "#fff6c9";
  ctx.fillRect(L / 2 - 2, -W / 2 + 2, 3, 5);
  ctx.fillRect(L / 2 - 2, W / 2 - 7, 3, 5);
  if (car.braking) {
    ctx.fillStyle = "#ff2a2a";
    ctx.fillRect(-L / 2 - 1, -W / 2 + 2, 3, 5);
    ctx.fillRect(-L / 2 - 1, W / 2 - 7, 3, 5);
  }
  // Number roundel on the roof.
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.beginPath();
  ctx.arc(0, 0, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#141021";
  ctx.font = "bold 9px Verdana, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(car.number || 1), 0, 0.5);
  ctx.restore();

  if (isPlayer) {
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(car.x, car.y, Math.max(L, W) * 0.72 + 3 + Math.sin(time * 5) * 1.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}
