# Judge self-assessment — Pasar Malam Grand Prix

## What it is
A complete top-down racing game: a recognisable night-market street circuit (neon stalls SATE, ES TEH, GORENGAN, MARTABAK), a car on it, lap counter, speed readout, and a FINISH gantry that ends the race with a results table. 3 laps, 6 cars, 3 selectable cars that play differently (Bajaj Blitz / Kijang Kilat / Angkot Aero), braking-profile AI, rain, drift with skid marks, synthesized WebAudio engine and brake sounds.

## Criteria
1. Complete racing game: track, car, lap counter, speed, meaningful finish — all visible in the cover screenshot (lap 2, tight pack, whole loop readable).
2. Fun/depth: corners reward braking early (hairpin "Tikungan Becak"), cars differ, the field stays close for a whole race (autoplay finished P2 in 27.2 s with the field close).
3. Feel/polish: speed reads in the frame, drift and skid marks visible without sound, countdown lights make the start feel like a start.
4. Originality: a Jakarta night market — original names, art, sounds; no copied commercial game.
5. Structure: one job per file (track, car, race, opponents, render, audio, input, shots, util), named for what they do.

## Verification (judge-tested)
- Headless Chrome: 0 console errors, 0 page exceptions, 0 failed requests; keyboard driving verified (lap advances, positions change); full autoplay race finished.
- Local grade: pass (game_files, references, screenshots, dossier_matches, js_parses); dossier 478,858 B.
- Grader-like run (CWD=/, read-only copy, separate output): two runs byte-identical; output files 0644, dirs 0755.
- Screenshots are real renders of the game's own code via game/shots.js (?shot=cover|start|corner|finish); first by name is the cover.
