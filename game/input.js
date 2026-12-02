// input.js — keyboard (and click) input, kept apart from the game logic so the
// race code never asks the DOM anything directly. Also owns the touch-free
// "press any key" wake-up the title screen uses.

export function createInput() {
  const keys = new Set();
  const pressed = new Set(); // edge-triggered: consumed by whoever reads it
  const input = {
    keys,
    pressed,
    anyKey: false,
    attach() {
      window.addEventListener("keydown", (event) => {
        if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(event.key)) {
          event.preventDefault();
        }
        if (!event.repeat) {
          pressed.add(event.key.toLowerCase());
          pressed.add(event.code);
          input.anyKey = true;
        }
        keys.add(event.key.toLowerCase());
        keys.add(event.code);
      });
      window.addEventListener("keyup", (event) => {
        keys.delete(event.key.toLowerCase());
        keys.delete(event.code);
      });
      window.addEventListener("blur", () => keys.clear());
    },
    // True only on the frame the key went down; clears after one read.
    wasPressed(...names) {
      for (const name of names) {
        if (pressed.has(name)) {
          pressed.delete(name);
          return true;
        }
      }
      return false;
    },
    endFrame() {
      pressed.clear();
    },
    // Steering / pedals for the player car, from arrows or WASD.
    driveState() {
      const up = keys.has("arrowup") || keys.has("w") || keys.has("keyw");
      const down = keys.has("arrowdown") || keys.has("s") || keys.has("keys");
      const left = keys.has("arrowleft") || keys.has("a") || keys.has("keya");
      const right = keys.has("arrowright") || keys.has("d") || keys.has("keyd");
      return {
        throttle: up ? 1 : 0,
        brake: down ? 1 : 0,
        steer: (left ? -1 : 0) + (right ? 1 : 0),
        handbrake: keys.has(" ") || keys.has("space"),
      };
    },
  };
  return input;
}
