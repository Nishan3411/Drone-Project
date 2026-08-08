let state = 0xae615;

export function nextDemoRandom() {
  state = (state * 1664525 + 1013904223) >>> 0;
  return state / 0x1_0000_0000;
}

export function resetDemoRandom(seed = 0xae615) {
  state = seed >>> 0;
}
