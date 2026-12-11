type Note = [
  freq: number,
  at: number,
  dur: number,
  wave?: OscillatorType,
  slideTo?: number,
];

let ctx: AudioContext | null = null;
let muted = false;

export function setMuted(value: boolean): void {
  muted = value;
}

function audio(): AudioContext | null {
  if (muted) return null;
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

function play(notes: Note[], volume = 0.08): void {
  const a = audio();
  if (!a) return;
  const t0 = a.currentTime + 0.01;
  for (const [freq, at, dur, wave = "square", slideTo] of notes) {
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, t0 + at);
    if (slideTo)
      osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + at + dur);
    gain.gain.setValueAtTime(volume, t0 + at);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
    osc.connect(gain).connect(a.destination);
    osc.start(t0 + at);
    osc.stop(t0 + at + dur + 0.02);
  }
}

export const sfx = {
  tap: () => play([[440, 0, 0.06, "square", 660]]),
  sprout: () =>
    play([
      [523, 0, 0.07],
      [659, 0.05, 0.07],
      [784, 0.1, 0.1],
    ]),
  rare: (tier: number) =>
    play(
      Array.from(
        { length: tier + 1 },
        (_, i): Note => [880 * 1.12 ** i, i * 0.04, 0.12, "triangle"],
      ),
      0.06,
    ),
  nope: () => play([[180, 0, 0.18, "sawtooth", 90]], 0.05),
  win: () =>
    play(
      [
        [523, 0, 0.12],
        [659, 0.12, 0.12],
        [784, 0.24, 0.12],
        [1047, 0.36, 0.3, "triangle"],
        [784, 0.36, 0.3, "square"],
      ],
      0.07,
    ),
};
