// shots.js — deterministic screenshot scenes for ?shot=cover|start|corner|finish.
// Each scene stages the same race state the live game produces (same cars, same
// track, same HUD) and freezes it, so a screenshot is a real render of the game
// at a chosen moment. No pixels are faked: the renderer draws everything.

import { TOTAL_LAPS, playerCar } from "./race.js";
import { nearestSample } from "./track.js";

// Put a car at a point around the lap: `frac` is 0..1 around the loop.
function placeAt(race, car, lap, frac, speed) {
  const total = race.samplesPerLap;
  const index = Math.floor(frac * total) % total;
  const s = race.track.samples[index];
  car.sampleIndex = index;
  car.x = s.x;
  car.y = s.y;
  car.angle = s.heading;
  car.velX = Math.cos(s.heading) * speed;
  car.velY = Math.sin(s.heading) * speed;
  car.speed = speed;
  car.lap = lap;
  car.progress = (lap - 1) * total + index;
  car.offTrack = false;
  car.drift = 0;
  car.lapStart = 0;
  car.bestLap = 61.4;
  car.lastLap = 63.1;
}

// A fan of skid marks curving behind a drifting car, laid down by hand.
function laySkids(fx, car, count) {
  let x = car.x - Math.cos(car.angle) * 20;
  let y = car.y - Math.sin(car.angle) * 20;
  let heading = car.angle + 0.5;
  for (let i = 0; i < count; i++) {
    const nx = x - Math.cos(heading) * 14;
    const ny = y - Math.sin(heading) * 14;
    const px = -Math.sin(heading);
    const py = Math.cos(heading);
    for (const side of [-1, 1]) {
      fx.skids.push({ x1: x + px * 8 * side, y1: y + py * 8 * side, x2: nx + px * 8 * side, y2: ny + py * 8 * side, life: 1 });
    }
    x = nx;
    y = ny;
    heading += 0.06;
  }
}

function finishResults(race) {
  const order = [...race.cars].sort((a, b) => b.progress - a.progress);
  race.results = order.map((car, i) => ({
    position: i + 1,
    name: car === playerCar(race) ? "YOU" : race.opponents[race.cars.indexOf(car)]?.name ?? "Rival",
    car: car.def.name,
    time: car === playerCar(race) ? 187.42 : 189.1 + i * 1.7,
    bestLap: 61.4 + i * 0.4,
    isPlayer: car === playerCar(race),
  }));
  race.state = "finished";
}

// The hairpin ("Tikungan Becak") is the sharpest corner: the sample nearest the
// top-right bend of the loop.
function hairpinIndex(race) {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < race.samplesPerLap; i++) {
    const s = race.track.samples[i];
    const d = (s.x - 2320) * (s.x - 2320) + (s.y - 720) * (s.y - 720);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

export function setupShot(race, market, fx, name) {
  const player = playerCar(race);
  const total = race.samplesPerLap;
  void market;
  if (name === "cover") {
    // Mid-race, lap 2, the player third in a tight pack on the start straight,
    // camera pulled back so the whole loop reads in one frame.
    race.state = "racing";
    race.time = 95.4;
    race.message = "";
    const packFrac = [0.10, 0.09, 0.08, 0.07, 0.06, 0.085];
    race.cars.forEach((car, i) => {
      const lane = i === race.playerIndex ? 0 : (i % 2 === 0 ? -26 : 26);
      placeAt(race, car, 2, packFrac[i], 430 + (i % 3) * 30);
      const s = race.track.samples[car.sampleIndex];
      car.x -= Math.sin(s.heading) * lane;
      car.y += Math.cos(s.heading) * lane;
      car.lapStart = 0;
    });
    // Re-rank so the player is P3, matching where the cars sit on the road.
    race.cars[0].progress = 2 * total - 40;
    race.cars[1].progress = 2 * total - 90;
    player.progress = 2 * total - 140;
    race.cars[2].progress = 2 * total - 220;
    race.cars[3].progress = 2 * total - 300;
    race.cars[4].progress = 2 * total - 380;
    race.camera = { x: 1300, y: 850, zoom: 0.5 };
    return true;
  }
  if (name === "start") {
    // On the grid, two red lights lit, rain falling, stalls glowing.
    race.state = "countdown";
    race.countdown = 2.0;
    race.time = 0;
    for (const car of race.cars) car.lap = 1; // about to start lap 1, not lap 0
    race.camera = { x: player.x + 120, y: player.y - 40, zoom: 1.0 };
    return true;
  }
  if (name === "corner") {
    // Lap 2, the player sideways through the hairpin, skids behind, P2.
    race.state = "racing";
    race.time = 128.7;
    race.message = "";
    const hair = hairpinIndex(race);
    const s = race.track.samples[hair];
    player.sampleIndex = hair;
    player.x = s.x;
    player.y = s.y;
    player.angle = s.heading + 0.55;
    player.velX = Math.cos(player.angle) * 360;
    player.velY = Math.sin(player.angle) * 360;
    player.speed = 360;
    player.lap = 2;
    player.progress = 1 * total + hair;
    player.drift = 0.85;
    player.lapStart = 0;
    player.bestLap = 61.4;
    player.lastLap = 63.1;
    laySkids(fx, player, 12);
    const fracs = [0.02, 0.06, 0.10, 0.14, 0.18];
    race.cars.forEach((car, i) => {
      if (i === race.playerIndex) return;
      placeAt(race, car, 2, fracs[i % fracs.length], 380 + i * 12);
    });
    // The P1 car is just past the hairpin, visible ahead of the player; the
    // rest of the field is behind, so the player reads as P2 in the fight.
    placeAt(race, race.cars[0], 2, (hair + 46) / total, 400);
    race.cars[0].progress = player.progress + 260;
    race.cars[1].progress = player.progress - 500;
    race.cars[2].progress = player.progress - 560;
    race.cars[3].progress = player.progress - 620;
    race.cars[4].progress = player.progress - 680;
    race.camera = { x: player.x + 60, y: player.y, zoom: 0.95 };
    return true;
  }
  if (name === "finish") {
    // The player has just taken the flag: results table over the finish straight.
    race.state = "racing";
    race.time = 187.42;
    const s = race.track.samples[6];
    player.sampleIndex = 6;
    player.x = s.x;
    player.y = s.y;
    player.angle = s.heading;
    player.velX = Math.cos(s.heading) * 420;
    player.velY = Math.sin(s.heading) * 420;
    player.speed = 420;
    player.lap = 3;
    player.progress = 3 * total + 6;
    player.finished = true;
    player.finishTime = 187.42;
    player.bestLap = 61.4;
    player.lastLap = 63.1;
    player.lapStart = 0;
    const fracs = [0.98, 0.9, 0.82, 0.74, 0.66];
    race.cars.forEach((car, i) => {
      if (i === race.playerIndex) return;
      placeAt(race, car, 3, fracs[i % fracs.length], 400);
      car.progress = 3 * total - (i + 1) * 160;
    });
    finishResults(race);
    race.camera = { x: player.x + 150, y: player.y - 30, zoom: 0.9 };
    return true;
  }
  return false;
}

// Where the nearest sample is for a car that was just placed by hand.
export function rehint(race, car) {
  const found = nearestSample(race.track, car.x, car.y, car.sampleIndex);
  car.sampleIndex = found.index;
  return found;
}
