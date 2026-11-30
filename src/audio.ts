// Sound, made in the browser (Web Audio): no sound files, so the game stays small and works offline.
// - The tank: a diesel engine that idles, revs up while driving (more with the boost) and gets a
//   grinding drill on top while drilling.
// - Music: a calm loop in A minor (pads, bass, a soft arpeggio and light percussion).
// Browsers only allow sound after the player has clicked or pressed something, so it starts then.
import { settings } from "./settings";

/** What the tanks on this computer are doing right now. */
export interface EngineState {
  /** The engine is heard at all (not in a menu, not blown up). */
  on: boolean;
  moving: boolean;
  digging: boolean;
  boost: boolean;
  /** Overdrive: the drill screams higher. */
  overdrive: boolean;
}

const BPM = 84;
const STEP = 60 / BPM / 4; // a sixteenth note
/** The chords, one bar each: Am, F, C, G, then Am, F, G, E. Notes as MIDI numbers. */
const CHORDS = [
  [57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62],
  [57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 56, 59],
];
/** Which chord tone the arpeggio plays on each sixteenth (-1 = rest), two patterns that take turns. */
const ARPS = [
  [0, -1, 1, -1, 2, -1, 1, -1, 0, -1, 2, 1, -1, 2, -1, -1],
  [2, -1, 1, 0, -1, -1, 1, -1, 2, -1, -1, 1, 0, -1, 1, -1],
];
const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);
/** Volume sliders feel more even when squared. */
const curve = (v: number) => v * v;

class Sound {
  private ctx: AudioContext | null = null;
  private music!: GainNode;
  private engineOut!: GainNode;
  private noise!: AudioBuffer;
  private eng: {
    body: OscillatorNode; sub: OscillatorNode; chug: OscillatorNode; chugDepth: GainNode;
    level: GainNode; filter: BiquadFilterNode; rumble: GainNode; drill: GainNode; drillFilter: BiquadFilterNode;
  } | null = null;
  private nextStep = 0;
  private step = 0;

  constructor() {
    // the first click, key or touch unlocks sound
    const unlock = () => {
      this.start();
      if (this.ctx?.state === "running") {
        removeEventListener("pointerdown", unlock);
        removeEventListener("keydown", unlock);
      }
    };
    addEventListener("pointerdown", unlock);
    addEventListener("keydown", unlock);
    addEventListener("dscminer:sound", () => this.applyVolumes());
    // no sound in a hidden tab
    document.addEventListener("visibilitychange", () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else void this.ctx.resume();
    });
  }

  /** A controller button also counts as the first press. */
  start() {
    if (this.ctx) {
      if (this.ctx.state === "suspended" && !document.hidden) void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    // two seconds of white noise, looped, for the rumble, the drill and the hi-hat
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    this.music = ctx.createGain();
    this.engineOut = ctx.createGain();
    // a limiter at the end, so music and engine at full volume together never crackle
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 4;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    limiter.connect(ctx.destination);
    const out = limiter;
    // a little echo gives the music some room
    const delay = ctx.createDelay(1), feedback = ctx.createGain(), wet = ctx.createGain();
    delay.delayTime.value = STEP * 3;
    feedback.gain.value = 0.28;
    wet.gain.value = 0.22;
    this.music.connect(out);
    this.music.connect(delay);
    delay.connect(feedback).connect(delay);
    delay.connect(wet).connect(out);
    this.engineOut.connect(out);
    this.applyVolumes();
    this.buildEngine(ctx);
    this.nextStep = ctx.currentTime + 0.1;
  }

  private applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.music.gain.setTargetAtTime(curve(settings.music) * 1.6, t, 0.05);
    this.engineOut.gain.setTargetAtTime(curve(settings.engine) * 1.3, t, 0.05);
  }

  // ---------------------------------------------------------------- the tank

  private buildEngine(ctx: AudioContext) {
    // the engine note: a sawtooth with a square an octave below, through a low-pass filter
    const body = ctx.createOscillator(), sub = ctx.createOscillator();
    body.type = "sawtooth";
    sub.type = "square";
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 320;
    filter.Q.value = 2;
    const mix = ctx.createGain();
    mix.gain.value = 0.5;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.6;
    body.connect(mix);
    sub.connect(subGain).connect(mix);
    mix.connect(filter);
    // the diesel chug: the volume pulses with the pistons
    const level = ctx.createGain();
    level.gain.value = 0;
    const chug = ctx.createOscillator(), chugDepth = ctx.createGain();
    chug.type = "sine";
    chugDepth.gain.value = 0;
    chug.connect(chugDepth).connect(level.gain);
    filter.connect(level).connect(this.engineOut);
    // a low rumble of noise under it, and a grinding drill on top
    const rumbleSrc = ctx.createBufferSource(), rumbleFilter = ctx.createBiquadFilter(), rumble = ctx.createGain();
    rumbleSrc.buffer = this.noise;
    rumbleSrc.loop = true;
    rumbleFilter.type = "lowpass";
    rumbleFilter.frequency.value = 160;
    rumble.gain.value = 0;
    rumbleSrc.connect(rumbleFilter).connect(rumble).connect(this.engineOut);
    const drillSrc = ctx.createBufferSource(), drillFilter = ctx.createBiquadFilter(), drill = ctx.createGain();
    drillSrc.buffer = this.noise;
    drillSrc.loop = true;
    drillFilter.type = "bandpass";
    drillFilter.frequency.value = 900;
    drillFilter.Q.value = 3;
    drill.gain.value = 0;
    drillSrc.connect(drillFilter).connect(drill).connect(this.engineOut);
    for (const n of [body, sub, chug, rumbleSrc, drillSrc]) n.start();
    this.eng = { body, sub, chug, chugDepth, level, filter, rumble, drill, drillFilter };
  }

  /** Called every frame with what the tanks are doing; the sound glides to match. */
  engine(s: EngineState) {
    const e = this.eng, ctx = this.ctx;
    if (!e || !ctx) return;
    const t = ctx.currentTime, k = 0.12;
    const busy = s.moving || s.digging;
    // revs: idle, driving, boosting
    const f = !s.on ? 30 : s.boost && s.moving ? 78 : s.moving ? 56 : s.digging ? 48 : 36;
    e.body.frequency.setTargetAtTime(f, t, k);
    e.sub.frequency.setTargetAtTime(f / 2, t, k);
    e.chug.frequency.setTargetAtTime(f / 4, t, k);
    e.filter.frequency.setTargetAtTime(busy ? 650 : 320, t, k);
    const level = !s.on ? 0 : busy ? 0.32 : 0.16;
    e.level.gain.setTargetAtTime(level, t, k);
    e.chugDepth.gain.setTargetAtTime(level * 0.8, t, k);
    e.rumble.gain.setTargetAtTime(!s.on ? 0 : busy ? 0.5 : 0.18, t, k);
    e.drill.gain.setTargetAtTime(s.on && s.digging ? (s.overdrive ? 0.38 : 0.25) : 0, t, 0.05);
    e.drillFilter.frequency.setTargetAtTime(s.overdrive ? 1800 : 900, t, 0.1);
  }

  // ---------------------------------------------------------------- music

  /** Called every frame: schedules the notes of the next quarter second. */
  tick() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    if (this.nextStep < ctx.currentTime - 0.5) this.nextStep = ctx.currentTime + 0.05; // after a pause
    while (this.nextStep < ctx.currentTime + 0.25) {
      this.playStep(this.step, this.nextStep);
      this.nextStep += STEP;
      this.step = (this.step + 1) % (16 * CHORDS.length * 2);
    }
  }

  private playStep(step: number, t: number) {
    const bar = Math.floor(step / 16) % CHORDS.length, s = step % 16, chord = CHORDS[bar];
    const round = Math.floor(step / (16 * CHORDS.length)); // the second time round the arpeggio goes up an octave
    if (s === 0) {
      // the pad: the whole chord, slowly swelling for a bar
      for (const n of chord) this.pad(hz(n), t, STEP * 16);
    }
    if (s === 0 || s === 8) this.bass(hz(chord[0] - 24), t, STEP * (s === 0 ? 6 : 4));
    const a = ARPS[bar % 2][s];
    if (a >= 0) this.pluck(hz(chord[a] + 12 + (round ? 12 : 0) * (bar % 4 === 3 ? 0 : 1)), t);
    if (s === 0 || s === 8) this.kick(t);
    if (s % 4 === 2) this.hat(t);
  }

  private voice(type: OscillatorType, f: number, t: number, attack: number, hold: number, release: number, peak: number, cutoff = 2400) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
    o.type = type;
    o.frequency.value = f;
    lp.type = "lowpass";
    lp.frequency.value = cutoff;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.setValueAtTime(peak, t + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
    o.connect(lp).connect(g).connect(this.music);
    o.start(t);
    o.stop(t + attack + hold + release + 0.05);
    return o;
  }

  private pad(f: number, t: number, len: number) {
    // two slightly detuned voices make it shimmer
    this.voice("triangle", f, t, len * 0.35, len * 0.35, len * 0.5, 0.05, 1200).detune.value = -6;
    this.voice("triangle", f, t, len * 0.35, len * 0.35, len * 0.5, 0.05, 1200).detune.value = 6;
  }

  private bass(f: number, t: number, len: number) {
    this.voice("triangle", f, t, 0.02, len * 0.5, len * 0.5, 0.22, 600);
  }

  private pluck(f: number, t: number) {
    this.voice("square", f, t, 0.005, 0.02, 0.28, 0.035, 1800);
  }

  private kick(t: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
    g.gain.setValueAtTime(0.25, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    o.connect(g).connect(this.music);
    o.start(t);
    o.stop(t + 0.25);
  }

  private hat(t: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this.noise;
    hp.type = "highpass";
    hp.frequency.value = 7000;
    g.gain.setValueAtTime(0.05, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    src.connect(hp).connect(g).connect(this.music);
    src.start(t, Math.random());
    src.stop(t + 0.06);
  }
}

export const sound = new Sound();
