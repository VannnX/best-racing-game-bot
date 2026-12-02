// render.js — everything the player sees: the wet night-market circuit, the cars,
// the rain, and the HUD (lap, speed, position, minimap). All drawing is canvas 2D,
// no images, so the game has zero network requests and zero assets to load.

import { clamp, formatLapTime, formatRaceTime, lerp, makeRng } from "./util.js";
import { TRACK_HALF_WIDTH, WORLD_HEIGHT, WORLD_WIDTH, buildMarket } from "./track.js";
import { drawCar } from "./car.js";
import { TOTAL_LAPS, playerCar, playerPosition, positions } from "./race.js";

const VIEW_W = 1280;
const VIEW_H = 800;

// Effects state: skid marks that fade, spray puffs, rain streaks. Reset per race.
export function createFx() {
  return {
    skids: [],   // {x1,y1,x2,y2,life}
    puffs: [],   // {x,y,vx,vy,life,size}
    drops: [],   // screen-space rain {x,y,len,speed}
    groundSpecks: [],
  };
}

export function resetFx(fx, rngSeed = 77) {
  fx.skids.length = 0;
  fx.puffs.length = 0;
  const rng = makeRng(rngSeed);
  fx.drops = [];
  for (let i = 0; i < 90; i++) {
    fx.drops.push({ x: rng() * VIEW_W, y: rng() * VIEW_H, len: 9 + rng() * 12, speed: 620 + rng() * 260 });
  }
  fx.groundSpecks = [];
  for (let i = 0; i < 260; i++) {
    fx.groundSpecks.push({ x: rng() * WORLD_WIDTH, y: rng() * WORLD_HEIGHT, r: 1 + rng() * 2, a: 0.05 + rng() * 0.16 });
  }
}

export function addSkid(fx, car) {
  const back = 14;
  const bx = car.x - Math.cos(car.angle) * back;
  const by = car.y - Math.sin(car.angle) * back;
  const px = -Math.sin(car.angle);
  const py = Math.cos(car.angle);
  for (const side of [-1, 1]) {
    fx.skids.push({
      x1: bx + px * 8 * side, y1: by + py * 8 * side,
      x2: bx + px * 8 * side - car.velX * 0.03, y2: by + py * 8 * side - car.velY * 0.03,
      life: 1,
    });
  }
  if (fx.skids.length > 700) fx.skids.splice(0, fx.skids.length - 700);
}

export function addSpray(fx, car, count) {
  for (let i = 0; i < count; i++) {
    fx.puffs.push({
      x: car.x - Math.cos(car.angle) * 16 + (Math.random() - 0.5) * 14,
      y: car.y - Math.sin(car.angle) * 16 + (Math.random() - 0.5) * 14,
      vx: -car.velX * 0.12 + (Math.random() - 0.5) * 40,
      vy: -car.velY * 0.12 + (Math.random() - 0.5) * 40,
      life: 0.5 + Math.random() * 0.4,
      size: 5 + Math.random() * 9,
    });
  }
  if (fx.puffs.length > 260) fx.puffs.splice(0, fx.puffs.length - 260);
}

// Camera: follows the player with a little look-ahead; eases out as speed rises
// so fast straights feel fast and tight corners stay readable.
export function updateCamera(race, dt, time) {
  const cam = race.camera;
  if (race.state === "title") {
    const t = time * 0.05;
    const cx = 1300 + Math.cos(t) * 620;
    const cy = 850 + Math.sin(t * 1.3) * 380;
    cam.x = lerp(cam.x, cx, 1 - Math.exp(-dt * 1.2));
    cam.y = lerp(cam.y, cy, 1 - Math.exp(-dt * 1.2));
    cam.zoom = lerp(cam.zoom, 0.5, 1 - Math.exp(-dt * 1.2));
    return;
  }
  const car = playerCar(race);
  const look = 90;
  const tx = car.x + Math.cos(car.angle) * look;
  const ty = car.y + Math.sin(car.angle) * look;
  const k = 1 - Math.exp(-dt * 5);
  cam.x = lerp(cam.x, tx, k);
  cam.y = lerp(cam.y, ty, k);
  const targetZoom = clamp(1.05 - car.speed / 2400, 0.82, 1.05);
  cam.zoom = lerp(cam.zoom, targetZoom, 1 - Math.exp(-dt * 2));
}

function traceSamples(ctx, samples) {
  ctx.beginPath();
  ctx.moveTo(samples[0].x, samples[0].y);
  for (let i = 1; i < samples.length; i++) ctx.lineTo(samples[i].x, samples[i].y);
  ctx.closePath();
}

function drawGround(ctx, fx, cam) {
  const grad = ctx.createRadialGradient(cam.x, cam.y, 100, cam.x, cam.y, 1400);
  grad.addColorStop(0, "#1b1038");
  grad.addColorStop(1, "#0a0618");
  ctx.fillStyle = grad;
  ctx.fillRect(cam.x - 1400, cam.y - 1000, 2800, 2000);
  ctx.fillStyle = "#ffffff";
  for (const s of fx.groundSpecks) {
    ctx.globalAlpha = s.a;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawTrack(ctx, race, market) {
  const { samples } = race.track;
  // Asphalt: one wide stroke, then a slightly narrower darker one for the
  // rain-slick centre, then neon edges that read at any zoom.
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  traceSamples(ctx, samples);
  ctx.strokeStyle = "#221a33";
  ctx.lineWidth = TRACK_HALF_WIDTH * 2 + 14;
  ctx.stroke();
  traceSamples(ctx, samples);
  ctx.strokeStyle = "#33284e";
  ctx.lineWidth = TRACK_HALF_WIDTH * 2;
  ctx.stroke();
  traceSamples(ctx, samples);
  ctx.strokeStyle = "#2a2140";
  ctx.lineWidth = TRACK_HALF_WIDTH * 2 - 16;
  ctx.stroke();
  // Centre dashes, gold like the market lights.
  ctx.setLineDash([26, 34]);
  traceSamples(ctx, samples);
  ctx.strokeStyle = "rgba(255, 209, 102, 0.5)";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.setLineDash([]);
  // Neon edges: pink outside, teal inside.
  traceSamples(ctx, samples);
  ctx.strokeStyle = "#ff2e88";
  ctx.lineWidth = 4;
  ctx.stroke();
  // Red-white curbs on the sharp corners only: a corner you can see coming.
  ctx.save();
  for (let i = 0; i < samples.length; i += 3) {
    const s = samples[i];
    if (s.curvature < 0.0016) continue;
    const nx = -Math.sin(s.heading);
    const ny = Math.cos(s.heading);
    const red = Math.floor(i / 3) % 2 === 0;
    ctx.fillStyle = red ? "#e63946" : "#f4f1de";
    ctx.fillRect(s.x + nx * (TRACK_HALF_WIDTH + 2) - 3, s.y + ny * (TRACK_HALF_WIDTH + 2) - 3, 7, 7);
  }
  ctx.restore();
  // Puddles catch the neon.
  for (const p of market.puddles) {
    ctx.fillStyle = "rgba(120, 180, 255, 0.14)";
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, p.rx, p.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255, 46, 136, 0.10)";
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, p.rx * 0.5, p.ry * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  drawFinishLine(ctx, race);
  drawMarket(ctx, market);
}

function drawFinishLine(ctx, race) {
  const s0 = race.track.samples[0];
  const s1 = race.track.samples[8];
  const nx = -Math.sin(s0.heading);
  const ny = Math.cos(s0.heading);
  const along = 26;
  const squares = 8;
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < squares; c++) {
      const across = -TRACK_HALF_WIDTH + (c + 0.5) * (TRACK_HALF_WIDTH * 2 / squares);
      const forward = (r - 0.5) * along + along / 2;
      const x = s0.x + nx * across + Math.cos(s0.heading) * forward;
      const y = s0.y + ny * across + Math.sin(s0.heading) * forward;
      ctx.fillStyle = (r + c) % 2 === 0 ? "#ffffff" : "#111111";
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(s0.heading);
      ctx.fillRect(-along / 2, -(TRACK_HALF_WIDTH * 2 / squares) / 2, along, TRACK_HALF_WIDTH * 2 / squares);
      ctx.restore();
    }
  }
  void s1;
  // Chequered gantry poles + banner so the line means something from a distance.
  ctx.strokeStyle = "#ffd166";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(s0.x + nx * (TRACK_HALF_WIDTH + 10), s0.y + ny * (TRACK_HALF_WIDTH + 10));
  ctx.lineTo(s0.x + nx * (TRACK_HALF_WIDTH + 10), s0.y + ny * (TRACK_HALF_WIDTH + 10) - 70);
  ctx.moveTo(s0.x - nx * (TRACK_HALF_WIDTH + 10), s0.y - ny * (TRACK_HALF_WIDTH + 10));
  ctx.lineTo(s0.x - nx * (TRACK_HALF_WIDTH + 10), s0.y - ny * (TRACK_HALF_WIDTH + 10) - 70);
  ctx.stroke();
  ctx.fillStyle = "#ffd166";
  ctx.font = "bold 22px Verdana, sans-serif";
  ctx.textAlign = "center";
  ctx.save();
  ctx.translate(s0.x, s0.y - 152);
  ctx.rotate(0);
  ctx.fillText("FINISH", 0, 0);
  ctx.restore();
}

function drawMarket(ctx, market) {
  for (const stall of market.stalls) {
    ctx.save();
    ctx.translate(stall.x, stall.y);
    ctx.rotate(stall.angle);
    // Warm glow spilling onto the street.
    const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, 70);
    glow.addColorStop(0, stall.color + "55");
    glow.addColorStop(1, stall.color + "00");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 70, 0, Math.PI * 2);
    ctx.fill();
    // Stall body + striped awning.
    ctx.fillStyle = "#241a2e";
    ctx.fillRect(-stall.width / 2, -16, stall.width, 32);
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = i % 2 === 0 ? stall.color : "#fff3d6";
      ctx.fillRect(-stall.width / 2 + (i * stall.width) / 5, -24, stall.width / 5, 10);
    }
    ctx.fillStyle = stall.color;
    ctx.fillRect(-stall.width / 2, -16, stall.width, 5);
    ctx.restore();
    // The stall's name stays level with the screen: a name rotated with the
    // road reads upside-down on the far side of the loop.
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 13px Verdana, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(stall.name, stall.x, stall.y + 4);
  }
  // String lights between the stalls.
  for (const light of market.lights) {
    ctx.fillStyle = light.warm > 0.5 ? "#ffd166" : "#ff9ecf";
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.arc(light.x, light.y, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawSkidsAndPuffs(ctx, fx, dt) {
  for (const s of fx.skids) {
    ctx.strokeStyle = `rgba(8, 6, 16, ${0.55 * s.life})`;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(s.x1, s.y1);
    ctx.lineTo(s.x2, s.y2);
    ctx.stroke();
    s.life -= dt * 0.12;
  }
  fx.skids = fx.skids.filter((s) => s.life > 0);
  for (const p of fx.puffs) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
    ctx.fillStyle = `rgba(200, 205, 230, ${Math.max(0, p.life) * 0.4})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * (1.6 - p.life), 0, Math.PI * 2);
    ctx.fill();
  }
  fx.puffs = fx.puffs.filter((p) => p.life > 0);
}

function drawRain(ctx, fx, dt) {
  ctx.strokeStyle = "rgba(180, 200, 255, 0.28)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (const d of fx.drops) {
    d.y += d.speed * dt;
    d.x += d.speed * dt * 0.18;
    if (d.y > VIEW_H + 20) { d.y = -20; d.x = Math.random() * VIEW_W; }
    if (d.x > VIEW_W + 20) d.x = -20;
    ctx.moveTo(d.x, d.y);
    ctx.lineTo(d.x - d.len * 0.18, d.y - d.len);
  }
  ctx.stroke();
}

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = "rgba(10, 6, 24, 0.72)";
  ctx.strokeStyle = "rgba(255, 209, 102, 0.55)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.stroke();
}

function drawHud(ctx, race, time) {
  const car = playerCar(race);
  const pos = playerPosition(race);
  const kmh = Math.round(car.speed * 0.32);
  ctx.textBaseline = "alphabetic";

  // Top-left: lap + race time.
  panel(ctx, 18, 16, 250, 84);
  ctx.fillStyle = "#ffd166";
  ctx.font = "bold 15px Verdana, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("LAP", 34, 40);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 34px Verdana, sans-serif";
  ctx.fillText(`${Math.min(car.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`, 34, 76);
  ctx.fillStyle = "#b9b3d6";
  ctx.font = "bold 20px Verdana, sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(formatRaceTime(race.time), 250, 74);

  // Top-centre: position.
  panel(ctx, VIEW_W / 2 - 95, 16, 190, 84);
  ctx.fillStyle = "#ffd166";
  ctx.font = "bold 15px Verdana, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("POSITION", VIEW_W / 2, 40);
  ctx.fillStyle = pos === 1 ? "#2ee6a8" : "#ffffff";
  ctx.font = "bold 34px Verdana, sans-serif";
  ctx.fillText(`P${pos}/6`, VIEW_W / 2, 76);

  // Top-right: speed.
  panel(ctx, VIEW_W - 268, 16, 250, 84);
  ctx.fillStyle = "#ffd166";
  ctx.font = "bold 15px Verdana, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("SPEED", VIEW_W - 252, 40);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 34px Verdana, sans-serif";
  ctx.fillText(`${kmh}`, VIEW_W - 252, 76);
  ctx.fillStyle = "#b9b3d6";
  ctx.font = "bold 18px Verdana, sans-serif";
  ctx.fillText("km/h", VIEW_W - 182, 74);
  const frac = clamp(car.speed / car.def.topSpeed, 0, 1);
  ctx.fillStyle = "rgba(255,255,255,0.18)";
  ctx.fillRect(VIEW_W - 252, 84, 218, 6);
  ctx.fillStyle = frac > 0.85 ? "#ff2e88" : "#2ee6a8";
  ctx.fillRect(VIEW_W - 252, 84, 218 * frac, 6);

  drawMinimap(ctx, race);

  // Bottom-right: lap times.
  panel(ctx, VIEW_W - 268, VIEW_H - 100, 250, 84);
  ctx.fillStyle = "#ffd166";
  ctx.font = "bold 14px Verdana, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("BEST LAP", VIEW_W - 252, VIEW_H - 74);
  ctx.fillText("LAST LAP", VIEW_W - 252, VIEW_H - 40);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 18px Verdana, sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(formatLapTime(car.bestLap), VIEW_W - 34, VIEW_H - 74);
  ctx.fillText(formatLapTime(car.lastLap), VIEW_W - 34, VIEW_H - 40);

  // Centre message (GO! / LAP 2 / FINAL LAP). messageUntil runs on race time.
  if (race.message && race.time < race.messageUntil && race.state === "racing") {
    ctx.font = "bold 52px Verdana, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(10,6,24,0.6)";
    const w = ctx.measureText(race.message).width + 60;
    ctx.fillRect(VIEW_W / 2 - w / 2, 128, w, 72);
    ctx.fillStyle = race.message === "GO!" ? "#2ee6a8" : "#ffd166";
    ctx.fillText(race.message, VIEW_W / 2, 180);
  }

  // Off-track warning.
  if (car.offTrack && race.state === "racing") {
    ctx.font = "bold 22px Verdana, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "#ff7a1a";
    ctx.fillText("OFF TRACK — SLOWING!", VIEW_W / 2, VIEW_H - 130);
  }

  // Controls reminder while waiting at the lights.
  if (race.state === "countdown" || race.state === "title") {
    ctx.font = "bold 17px Verdana, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.fillText("↑ / W accelerate    ↓ / S brake    ← → steer    SPACE handbrake drift    R reset", VIEW_W / 2, VIEW_H - 24);
  }
}

function drawMinimap(ctx, race) {
  const boxX = 18;
  const boxY = VIEW_H - 168;
  const boxW = 218;
  const boxH = 152;
  panel(ctx, boxX, boxY, boxW, boxH);
  ctx.fillStyle = "#ffd166";
  ctx.font = "bold 13px Verdana, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("PASAR MALAM CIRCUIT", boxX + 12, boxY + 20);
  const samples = race.track.samples;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const s of samples) {
    if (s.x < minX) minX = s.x;
    if (s.x > maxX) maxX = s.x;
    if (s.y < minY) minY = s.y;
    if (s.y > maxY) maxY = s.y;
  }
  const scale = Math.min((boxW - 28) / (maxX - minX), (boxH - 40) / (maxY - minY));
  const ox = boxX + 14 + ((boxW - 28) - (maxX - minX) * scale) / 2;
  const oy = boxY + 30 + ((boxH - 40) - (maxY - minY) * scale) / 2;
  const map = (x, y) => [ox + (x - minX) * scale, oy + (y - minY) * scale];
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.lineWidth = 7;
  ctx.beginPath();
  for (let i = 0; i < samples.length; i++) {
    const [x, y] = map(samples[i].x, samples[i].y);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.strokeStyle = "#ff2e88";
  ctx.lineWidth = 3;
  ctx.stroke();
  // Finish marker on the minimap.
  const [fx0, fy0] = map(samples[0].x, samples[0].y);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(fx0 - 4, fy0 - 4, 8, 8);
  for (const c of race.cars) {
    const [x, y] = map(c.x, c.y);
    const isPlayer = c === playerCar(race);
    ctx.fillStyle = isPlayer ? "#ffffff" : c.def.color;
    ctx.beginPath();
    ctx.arc(x, y, isPlayer ? 6 : 4.5, 0, Math.PI * 2);
    ctx.fill();
    if (isPlayer) {
      ctx.strokeStyle = "#141021";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
}

function drawCountdownLights(ctx, race) {
  if (race.state !== "countdown") return;
  const lit = race.countdown > 2.6 ? 3 : race.countdown > 1.6 ? 2 : race.countdown > 0.6 ? 1 : 0;
  const cx = VIEW_W / 2;
  const cy = 210;
  ctx.fillStyle = "rgba(10,6,24,0.75)";
  ctx.beginPath();
  ctx.roundRect(cx - 150, cy - 42, 300, 84, 12);
  ctx.fill();
  ctx.strokeStyle = "#ffd166";
  ctx.lineWidth = 2;
  ctx.stroke();
  for (let i = 0; i < 3; i++) {
    const x = cx - 90 + i * 90;
    const on = i < lit;
    ctx.fillStyle = on ? "#ff2a2a" : "rgba(255,255,255,0.18)";
    ctx.beginPath();
    ctx.arc(x, cy, 28, 0, Math.PI * 2);
    ctx.fill();
    if (on) {
      ctx.fillStyle = "rgba(255,42,42,0.35)";
      ctx.beginPath();
      ctx.arc(x, cy, 36, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 20px Verdana, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("WAIT FOR GREEN…", cx, cy + 68);
}

function drawTitle(ctx, race, time) {
  ctx.fillStyle = "rgba(8, 4, 20, 0.62)";
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffd166";
  ctx.font = "bold 22px Verdana, sans-serif";
  ctx.fillText("JAKARTA  •  NIGHT MARKET  •  3 LAPS  •  6 CARS", VIEW_W / 2, 118);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 74px Verdana, sans-serif";
  ctx.fillText("PASAR MALAM", VIEW_W / 2, 200);
  ctx.fillStyle = "#ff2e88";
  ctx.font = "bold 74px Verdana, sans-serif";
  ctx.fillText("GRAND PRIX", VIEW_W / 2, 278);
  ctx.fillStyle = "#b9b3d6";
  ctx.font = "20px Verdana, sans-serif";
  ctx.fillText("Rain-slick streets, satay smoke and six cars fighting for the same stalls.", VIEW_W / 2, 318);

  // Car select: three cards, arrow keys move, the chosen one glows.
  const cards = race.carCards;
  const cardW = 300;
  const gap = 30;
  const totalW = cards.length * cardW + (cards.length - 1) * gap;
  let x = (VIEW_W - totalW) / 2;
  const y = 360;
  cards.forEach((def, i) => {
    const selected = i === race.selectedCar;
    ctx.fillStyle = selected ? "rgba(255, 209, 102, 0.16)" : "rgba(10, 6, 24, 0.72)";
    ctx.strokeStyle = selected ? "#ffd166" : "rgba(255,255,255,0.25)";
    ctx.lineWidth = selected ? 3 : 2;
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, 190, 12);
    ctx.fill();
    ctx.stroke();
    // Paint swatch + name.
    ctx.fillStyle = def.color;
    ctx.beginPath();
    ctx.roundRect(x + 20, y + 18, 56, 30, 6);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 21px Verdana, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(def.name, x + 88, y + 42);
    ctx.fillStyle = "#b9b3d6";
    ctx.font = "15px Verdana, sans-serif";
    wrapText(ctx, def.blurb, x + 20, y + 74, cardW - 40, 20);
    // Stat bars: top speed / accel / grip.
    const stats = [
      ["TOP SPEED", def.topSpeed / 680],
      ["ACCEL", def.accel / 430],
      ["GRIP", def.grip / 3.4],
    ];
    stats.forEach(([label, frac], row) => {
      const by = y + 128 + row * 18;
      ctx.fillStyle = "#b9b3d6";
      ctx.font = "bold 11px Verdana, sans-serif";
      ctx.fillText(label, x + 20, by);
      ctx.fillStyle = "rgba(255,255,255,0.15)";
      ctx.fillRect(x + 110, by - 9, 150, 8);
      ctx.fillStyle = def.color;
      ctx.fillRect(x + 110, by - 9, 150 * clamp(frac, 0, 1), 8);
    });
    if (selected) {
      ctx.fillStyle = "#ffd166";
      ctx.font = "bold 15px Verdana, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("◀  SELECTED  ▶", x + cardW / 2, y + 176);
    }
    x += cardW + gap;
  });

  const blink = Math.sin(time * 4) > 0;
  if (blink) {
    ctx.fillStyle = "#2ee6a8";
    ctx.font = "bold 26px Verdana, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("PRESS ENTER TO RACE", VIEW_W / 2, 610);
  }
  ctx.fillStyle = "rgba(255,255,255,0.7)";
  ctx.font = "17px Verdana, sans-serif";
  ctx.fillText("← → choose your car   •   ↑ accelerate   ↓ brake   ← → steer   SPACE drift", VIEW_W / 2, 650);
  ctx.fillText("Brake early for the hairpin. The field stays close — win it on the last lap.", VIEW_W / 2, 678);
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
  const words = text.split(" ");
  let line = "";
  let cy = y;
  for (const word of words) {
    const test = line ? line + " " + word : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, cy);
      line = word;
      cy += lineHeight;
    } else {
      line = test;
    }
  }
  ctx.fillText(line, x, cy);
}

function drawResults(ctx, race) {
  ctx.fillStyle = "rgba(8, 4, 20, 0.66)";
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = "center";
  const player = playerCar(race);
  const pos = race.results ? race.results.find((r) => r.isPlayer)?.position ?? 6 : 6;
  ctx.fillStyle = pos === 1 ? "#2ee6a8" : "#ffd166";
  ctx.font = "bold 54px Verdana, sans-serif";
  ctx.fillText(pos === 1 ? "YOU WIN THE PASAR!" : `P${pos} — RACE OVER`, VIEW_W / 2, 120);
  ctx.fillStyle = "#ffffff";
  ctx.font = "20px Verdana, sans-serif";
  ctx.fillText(`Best lap ${formatLapTime(player.bestLap)}  •  ${race.playerCarDef.name}`, VIEW_W / 2, 158);

  const rows = race.results || [];
  const tableW = 640;
  const rowH = 44;
  const top = 200;
  ctx.fillStyle = "rgba(10, 6, 24, 0.78)";
  ctx.beginPath();
  ctx.roundRect(VIEW_W / 2 - tableW / 2, top, tableW, rows.length * rowH + 56, 12);
  ctx.fill();
  ctx.strokeStyle = "#ffd166";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#ffd166";
  ctx.font = "bold 15px Verdana, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("POS", VIEW_W / 2 - tableW / 2 + 22, top + 30);
  ctx.fillText("DRIVER", VIEW_W / 2 - tableW / 2 + 90, top + 30);
  ctx.fillText("CAR", VIEW_W / 2 - tableW / 2 + 330, top + 30);
  ctx.textAlign = "right";
  ctx.fillText("TIME / BEST LAP", VIEW_W / 2 + tableW / 2 - 22, top + 30);
  rows.forEach((row, i) => {
    const y = top + 56 + i * rowH;
    if (row.isPlayer) {
      ctx.fillStyle = "rgba(255, 209, 102, 0.16)";
      ctx.fillRect(VIEW_W / 2 - tableW / 2 + 6, y - 28, tableW - 12, rowH - 4);
    }
    ctx.fillStyle = row.isPlayer ? "#ffd166" : "#ffffff";
    ctx.font = "bold 19px Verdana, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`P${row.position}`, VIEW_W / 2 - tableW / 2 + 22, y);
    ctx.fillText(row.name, VIEW_W / 2 - tableW / 2 + 90, y);
    ctx.fillStyle = "#b9b3d6";
    ctx.font = "17px Verdana, sans-serif";
    ctx.fillText(row.car, VIEW_W / 2 - tableW / 2 + 330, y);
    ctx.textAlign = "right";
    ctx.fillStyle = "#ffffff";
    ctx.font = "17px Verdana, sans-serif";
    ctx.fillText(row.time > 0 ? formatLapTime(row.time) : "—", VIEW_W / 2 + tableW / 2 - 22, y);
  });
  ctx.fillStyle = "#2ee6a8";
  ctx.font = "bold 22px Verdana, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("PRESS ENTER TO RACE AGAIN", VIEW_W / 2, top + rows.length * rowH + 92);
}

// The one entry point: draw a whole frame for the race's current state.
export function renderGame(ctx, race, market, fx, dt, time) {
  const cam = race.camera;
  ctx.clearRect(0, 0, VIEW_W, VIEW_H);
  ctx.save();
  ctx.translate(VIEW_W / 2, VIEW_H / 2);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);
  drawGround(ctx, fx, cam);
  drawTrack(ctx, race, market);
  drawSkidsAndPuffs(ctx, fx, dt);
  // Cars, slowest first so the leader draws on top in a pile-up.
  const ordered = [...race.cars].sort((a, b) => a.progress - b.progress);
  for (const car of ordered) {
    drawCar(ctx, car, car === playerCar(race), time);
  }
  ctx.restore();
  // Speed streaks at the screen edge when flat out.
  const car = playerCar(race);
  if (race.state === "racing" && car.speed > 480) {
    ctx.strokeStyle = `rgba(255,255,255,${clamp((car.speed - 480) / 500, 0, 0.35)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    const rng = makeRng(Math.floor(time * 24));
    for (let i = 0; i < 10; i++) {
      const edge = rng();
      const y = rng() * VIEW_H;
      const len = 40 + rng() * 90;
      if (edge < 0.5) {
        ctx.moveTo(0, y);
        ctx.lineTo(len, y);
      } else {
        ctx.moveTo(VIEW_W, y);
        ctx.lineTo(VIEW_W - len, y);
      }
    }
    ctx.stroke();
  }
  drawRain(ctx, fx, dt);
  if (race.state === "title") drawTitle(ctx, race, time);
  else if (race.state !== "finished") drawHud(ctx, race, time);
  drawCountdownLights(ctx, race);
  if (race.state === "finished") drawResults(ctx, race);
}
