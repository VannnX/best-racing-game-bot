// race.js — the race itself: laps, positions, timing, the countdown start and
// the finish. Pure state, no drawing: render.js reads this, main.js steps it.

import { angleDifference, clamp } from "./util.js";
import { buildTrackSamples, brakingTargetSpeed, gridSlot, linePoint, nearestSample } from "./track.js";
import { CAR_DEFS, collideCars, makeCar, stepCar } from "./car.js";
import { aiDrive, buildField } from "./opponents.js";

export const TOTAL_LAPS = 3;
export const CAR_COUNT = 6;

export function createRace(carDefIndex = 1) {
  const track = buildTrackSamples();
  const race = {
    track,
    samplesPerLap: track.samples.length,
    state: "title", // title | countdown | racing | finished
    countdown: 0,
    countdownShown: 3,
    time: 0,
    cars: [],
    opponents: [],
    playerIndex: 0,
    playerCarDef: CAR_DEFS[carDefIndex],
    selectedCar: carDefIndex,
    results: null,
    message: "",
    messageUntil: 0,
    camera: { x: 1300, y: 850, zoom: 0.55 },
    attractTime: 0,
  };
  resetGrid(race);
  return race;
}

// Put all six cars on the grid, player last (P6) so the first lap is a fight
// forward, and the field in front to chase.
export function resetGrid(race) {
  const rngState = { seed: 20261203 };
  const rng = () => {
    rngState.seed = (rngState.seed * 1664525 + 1013904223) >>> 0;
    return rngState.seed / 4294967296;
  };
  race.cars = [];
  race.opponents = buildField(race.track, CAR_DEFS, rng);
  // Player takes the back row; opponents fill the rows ahead, mixed cars.
  const allDefs = [];
  const pool = [...CAR_DEFS];
  for (let i = 0; i < CAR_COUNT; i++) {
    if (i === CAR_COUNT - 1) allDefs.push(race.playerCarDef);
    else allDefs.push(pool[Math.floor(rng() * pool.length)]);
  }
  for (let slot = 0; slot < CAR_COUNT; slot++) {
    const pos = gridSlot(race.track, slot);
    const car = makeCar(allDefs[slot], pos.x, pos.y, pos.angle);
    car.number = slot + 1;
    car.sampleIndex = 0;
    race.cars.push(car);
  }
  race.playerIndex = CAR_COUNT - 1;
  race.cars[race.playerIndex].number = 7;
  for (let i = 0; i < race.opponents.length; i++) {
    race.opponents[i].car = race.cars[i];
  }
  race.state = "title";
  race.countdown = 0;
  race.time = 0;
  race.results = null;
}

export function startCountdown(race) {
  resetGrid(race);
  race.state = "countdown";
  race.countdown = 3.6; // three red lights, then green
  race.countdownShown = 3;
  race.time = 0;
  for (const car of race.cars) {
    car.lapStart = 0;
    car.lap = 1; // sitting on the grid about to start lap 1
    car.progress = 0;
    car.finished = false;
  }
}

// The number of the light currently lit during the countdown (3, 2, 1, 0 = go).
export function countdownLights(race) {
  if (race.state !== "countdown") return 0;
  if (race.countdown > 2.6) return 3;
  if (race.countdown > 1.6) return 2;
  if (race.countdown > 0.6) return 1;
  return 0;
}

function noteLap(car, race, crossed, crossedAt) {
  car.lap += 1;
  const lapTime = crossedAt - car.lapStart;
  car.lastLap = lapTime;
  if (car.bestLap === 0 || lapTime < car.bestLap) car.bestLap = lapTime;
  car.lapStart = crossedAt;
  // Lap numbers are 1-based and the grid sits just behind the line: the first
  // crossing starts lap 1's timing, the fourth crossing ends lap 3.
  if (car.lap > TOTAL_LAPS) {
    car.finished = true;
    car.finishTime = crossedAt;
  }
  return crossed;
}

// Step the whole race one frame. `playerDrive` is the player's input; when
// `autoplay` is set the AI drives the player car too (headless tests, attract).
export function stepRace(race, playerDrive, dt, autoplay) {
  if (race.state === "countdown") {
    race.countdown -= dt;
    if (race.countdown <= 0) {
      race.state = "racing";
      race.time = 0;
      for (const car of race.cars) car.lapStart = 0;
      race.message = "GO!";
      race.messageUntil = 1.2;
    }
    return;
  }
  if (race.state !== "racing") return;
  race.time += dt;
  const player = race.cars[race.playerIndex];

  for (let i = 0; i < race.cars.length; i++) {
    const car = race.cars[i];
    if (car.finished) continue;
    const isPlayer = i === race.playerIndex;
    const drive = isPlayer
      ? (autoplay ? autoPlayerDrive(race, car) : playerDrive)
      : aiDrive(race.opponents[i], race.track, player.progress, race.samplesPerLap);
    car.braking = drive.brake > 0;
    const before = car.sampleIndex;
    const lapsBefore = car.lap;
    stepCar(car, drive, dt, race.track, nearestSample);
    // Lap counting: the sample index wrapped from the end of the loop back to
    // the start while moving forward.
    const total = race.samplesPerLap;
    if (before > total * 0.8 && car.sampleIndex < total * 0.2) {
      noteLap(car, race, true, race.time);
      if (isPlayer && !car.finished) {
        if (car.lap === TOTAL_LAPS) {
          race.message = "FINAL LAP!";
          race.messageUntil = race.time + 1.6;
        } else {
          race.message = `LAP ${car.lap}/${TOTAL_LAPS}`;
          race.messageUntil = race.time + 1.6;
        }
      }
    } else if (before < total * 0.2 && car.sampleIndex > total * 0.8) {
      // Went backwards across the line: undo a lap rather than reward it.
      car.lap = Math.max(1, lapsBefore - 1);
    }
    car.progress = car.lap * total + car.sampleIndex;
    if (car.skid > 0) car.skid -= 1;
  }

  // The pack can touch: resolve every pair, cheapest first.
  for (let i = 0; i < race.cars.length; i++) {
    for (let j = i + 1; j < race.cars.length; j++) {
      collideCars(race.cars[i], race.cars[j]);
    }
  }

  // Race over when the player finishes, or when everyone else already has and
  // the player is on the final lap's last stretch.
  if (player.finished && !race.results) {
    finishRace(race);
  }
}

// The autoplay brain: the same corner-braking logic the opponents use, pointed
// at the racing line. Headless tests and the attract mode drive through this.
export function autoPlayerDrive(race, car) {
  const look = car.offTrack ? 8 : Math.round(clamp(car.speed * 0.03, 8, 26));
  const target = linePoint(race.track, car.sampleIndex, look, 0);
  const desired = Math.atan2(target.y - car.y, target.x - car.x);
  const steer = clamp(angleDifference(car.angle, desired) * 2.2, -1, 1);
  const targetSpeed = clamp(brakingTargetSpeed(race.track, car.sampleIndex, 1.0), 150, 660);
  let throttle = 0;
  let brake = 0;
  if (car.speed < targetSpeed - 12) throttle = 1;
  else if (car.speed > targetSpeed + 25) brake = 0.85;
  if (Math.abs(angleDifference(car.angle, desired)) > 0.9) throttle = 0;
  return { throttle, brake, steer, handbrake: false };
}

function finishRace(race) {
  const order = [...race.cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  race.results = order.map((car, i) => ({
    position: i + 1,
    name: car === race.cars[race.playerIndex] ? "YOU" : race.opponents[race.cars.indexOf(car)]?.name ?? "Rival",
    car: car.def.name,
    time: car.finished ? car.finishTime : 0,
    bestLap: car.bestLap,
    isPlayer: car === race.cars[race.playerIndex],
  }));
  race.state = "finished";
  race.message = "";
}

// Positions right now, best first: finished cars by finish time, the rest by
// how far around the lap they are.
export function positions(race) {
  const order = [...race.cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  return order.map((car, i) => ({ car, position: i + 1 }));
}

export function playerPosition(race) {
  return positions(race).find((p) => p.car === race.cars[race.playerIndex]).position;
}

export function playerCar(race) {
  return race.cars[race.playerIndex];
}
