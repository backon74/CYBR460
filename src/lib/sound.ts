"use client";
/**
 * Notification sounds, synthesised with the Web Audio API (no audio files to load or host).
 * Soft sine/triangle partials with short attack and exponential decay, like a desk bell.
 * Browsers only allow sound after the person has interacted with the page; sign-in counts.
 */
type Sound = "success" | "info" | "alert" | "soft";
let ctx: AudioContext | null = null;

function ac() {
  if (typeof window === "undefined") return null;
  ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}
if (typeof window !== "undefined") {
  const unlock = () => ac();
  window.addEventListener("pointerdown", unlock, { once: true });
  window.addEventListener("keydown", unlock, { once: true });
}

export function soundOn() {
  try {
    return localStorage.getItem("sras.sound") !== "off";
  } catch {
    return true;
  }
}
export function setSoundOn(on: boolean) {
  try {
    localStorage.setItem("sras.sound", on ? "on" : "off");
  } catch {
    /* storage unavailable: keep default */
  }
}

function bell(c: AudioContext, freq: number, at: number, dur: number, gain: number, type: OscillatorType = "sine") {
  const out = c.createGain();
  out.gain.setValueAtTime(0.0001, at);
  out.gain.exponentialRampToValueAtTime(gain, at + 0.012);
  out.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  out.connect(c.destination);
  for (const [mult, g] of [[1, 1], [2.01, 0.28], [3.02, 0.08]] as const) {
    const o = c.createOscillator();
    const og = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq * mult, at);
    og.gain.value = g;
    o.connect(og).connect(out);
    o.start(at);
    o.stop(at + dur + 0.05);
  }
}

export function play(kind: Sound) {
  if (!soundOn()) return;
  const c = ac();
  if (!c) return;
  const t = c.currentTime + 0.02;
  if (kind === "success") {
    bell(c, 784, t, 0.5, 0.18);
    bell(c, 1175, t + 0.12, 0.7, 0.16);
    bell(c, 1568, t + 0.24, 0.9, 0.12);
  } else if (kind === "info") {
    bell(c, 1047, t, 0.55, 0.14);
    bell(c, 1319, t + 0.1, 0.6, 0.1);
  } else if (kind === "soft") {
    bell(c, 659, t, 0.6, 0.12);
    bell(c, 523, t + 0.14, 0.7, 0.1);
  } else {
    for (let i = 0; i < 2; i++) {
      bell(c, 880, t + i * 0.36, 0.22, 0.13, "triangle");
      bell(c, 659, t + i * 0.36 + 0.14, 0.24, 0.13, "triangle");
    }
  }
}
