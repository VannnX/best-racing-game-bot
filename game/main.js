// main.js — bootstrap and game loop for Pasar Malam Grand Prix.
// Wires input, audio, race state and rendering together; nothing else lives here.
// URL helpers: ?shot=cover|start|corner|finish freezes a staged scene for
// screenshots; ?autoplay=1 lets the AI drive the player car (headless tests).

import { CAR_DEFS } from "./car.js";
import { createInput } from "./input.js";
import { buildMarket } from "./track.js";
import { TOTAL_LAPS, createRace, playerCar, playerPosition, positions, startCountdown, stepRace } from "./race.js";
import { addSkid, addSpray, createFx, renderGame, resetFx, updateCamera } from "./render.js";
import { createAudio } from "./audio.js";
import { setupShot } from "./shots.js";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const params = new URLSearchParams(window.location.search);
const shotName = params.get("shot") || "";
const autoplay = params.get("autoplay") === "1";

const race = createRace(1); // default car: Kijang Kilat, the balanced one
race.carCards = CAR_DEFS;
const market = buildMarket(race.track);
const fx = createFx();
resetFx(fx);
const input = createInput();
input.attach();
const audio = createAudio();

window.__errors = [];
window.addEventListener("error", (event) => {
  window.__errors.push(String(event.message || event.error || "unknown error"));
});

// Test hook: the headless driver reads this every frame.
window.__race = {
  state: "title",
  lap: 1,
  position: 6,
  speedKmh: 0,
  time: 0,
  finished: false,
  cars: [],
};
function publishState() {
  const player = playerCar(race);
  window.__race.state = race.state;
  window.__race.lap = Math.min(player.lap, TOTAL_LAPS);
  window.__race.position = playerPosition(race);
  window.__race.speedKmh = Math.round(player.speed * 0.32);
  window.__race.time = race.time;
  window.__race.finished = player.finished;
  window.__race.cars = positions(race).map((p) => ({
    position: p.position,
    lap: Math.min(p.car.lap, TOTAL_LAPS),
    speedKmh: Math.round(p.car.speed * 0.32),
    finished: p.car.finished,
    sampleIndex: p.car.sampleIndex,
    offTrack: p.car.offTrack,
  }));
}

let shotMode = false;
if (shotName) {
  shotMode = setupShot(race, market, fx, shotName);
  race.camera = { ...race.camera };
}
if (autoplay && !shotMode) {
  startCountdown(race);
}

let last = performance.now();
let clock = 0;
let fanfarePlayed = false;

function frame(now) {
  const rawDt = (now - last) / 1000;
  last = now;
  const dt = shotMode ? 0 : Math.min(rawDt, 1 / 30);
  clock += dt;

  try {
    tick(dt);
  } catch (err) {
    // A single bad frame must never freeze the race: record it and keep going.
    if (window.__errors.length < 30) {
      window.__errors.push(String((err && err.stack) || err).slice(0, 400));
    }
  }

  renderGame(ctx, race, market, fx, dt, clock);
  publishState();
  if (shotMode) {
    window.__shotReady = true;
  }
  requestAnimationFrame(frame);
}

function tick(dt) {
  if (shotMode) return; // frozen scene: the camera and cars stay exactly staged
  updateCamera(race, dt, clock);
    if (race.state === "title") {
      if (input.wasPressed("arrowleft", "a", "keya")) {
        race.selectedCar = (race.selectedCar + CAR_DEFS.length - 1) % CAR_DEFS.length;
        race.playerCarDef = CAR_DEFS[race.selectedCar];
        const fresh = createRace(race.selectedCar);
        race.cars = fresh.cars;
        race.opponents = fresh.opponents;
        race.track = fresh.track;
        race.samplesPerLap = fresh.samplesPerLap;
        race.playerIndex = fresh.playerIndex;
      }
      if (input.wasPressed("arrowright", "d", "keyd")) {
        race.selectedCar = (race.selectedCar + 1) % CAR_DEFS.length;
        race.playerCarDef = CAR_DEFS[race.selectedCar];
        const fresh = createRace(race.selectedCar);
        race.cars = fresh.cars;
        race.opponents = fresh.opponents;
        race.track = fresh.track;
        race.samplesPerLap = fresh.samplesPerLap;
        race.playerIndex = fresh.playerIndex;
      }
      if (input.wasPressed("enter", " ")) {
        audio.ensure();
        audio.countdown();
        startCountdown(race);
      }
    } else if (race.state === "countdown" || race.state === "racing") {
      if (input.wasPressed("r", "keyr")) {
        startCountdown(race);
      }
      const drive = autoplay ? { throttle: 0, brake: 0, steer: 0, handbrake: false } : input.driveState();
      stepRace(race, drive, dt, autoplay);
      // Skid marks and spray trail the cars that earn them.
      for (const car of race.cars) {
        if (car.drift > 0.4 && car.speed > 120) addSkid(fx, car);
        if (car.offTrack && car.speed > 150) addSpray(fx, car, 1);
        if (car.drift > 0.6 && car.speed > 200) addSpray(fx, car, 1);
      }
      const player = playerCar(race);
      audio.setEngine(player.speed / player.def.topSpeed, race.state === "racing");
      audio.setSkid(player.drift);
      if (race.state === "finished" && !fanfarePlayed) {
        fanfarePlayed = true;
        audio.fanfare();
      }
      if (race.state !== "finished") fanfarePlayed = false;
    } else if (race.state === "finished") {
      if (input.wasPressed("enter", " ")) {
        audio.ensure();
        audio.countdown();
        startCountdown(race);
      }
    }
    if (input.wasPressed("m", "keym")) {
      audio.toggleMute();
    }
    input.endFrame();
}

requestAnimationFrame(frame);
