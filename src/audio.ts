// Sound, made in the browser (Web Audio): no sound files, so the game stays small and works offline.
// - The tank: a diesel engine that idles, revs up while driving (more with the boost) and gets a
//   grinding drill on top while drilling.
// - Music: on the title screen a stately march in D minor with a trumpet-like tune; while playing a calm
//   loop in A minor (pads, bass, a soft arpeggio and light percussion). Switching fades from one to the other.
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

export type TrackName = "title" | "game";

interface Track {
  bpm: number;
  /** One chord per bar, as MIDI note numbers. */
  chords: number[][];
  /** Which chord tone the arpeggio plays on each sixteenth (-1 = rest); patterns take turns per bar. */
  arps: number[][];
  /** A melody: one note per quarter (null = rest, 0 = hold the last note), four per bar. */
  lead?: (number | null)[];
  /** A snare on beats 2 and 4 (a march), and how loud the pads are. */
  snare: boolean;
  pad: number;
}

const TRACKS: Record<TrackName, Track> = {
  // while playing: Am, F, C, G, then Am, F, G, E
  game: {
    bpm: 84,
    chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62], [57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 56, 59]],
    arps: [
      [0, -1, 1, -1, 2, -1, 1, -1, 0, -1, 2, 1, -1, 2, -1, -1],
      [2, -1, 1, 0, -1, -1, 1, -1, 2, -1, -1, 1, 0, -1, 1, -1],
    ],
    snare: false,
    pad: 0.05,
  },
  // the title screen: a march in D minor, Dm Bb F C | Dm Gm A A
  title: {
    bpm: 100,
    chords: [[62, 65, 69], [58, 62, 65], [53, 57, 60], [60, 64, 67], [62, 65, 69], [55, 58, 62], [57, 61, 64], [57, 61, 64]],
    arps: [[0, -1, -1, -1, 2, -1, -1, -1, 1, -1, -1, -1, 2, -1, -1, -1]],
    lead: [
      74, 77, 81, 77, 74, 70, 74, 77, 72, 77, 81, 84, 79, 76, 72, null,
      74, 77, 81, 86, 82, 79, 74, 79, 76, 73, 76, 81, 81, 0, 0, null,
    ],
    snare: true,
    pad: 0.04,
  },
};
const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);
/** Volume sliders feel more even when squared. */
const curve = (v: number) => v * v;

class Sound {
  private ctx: AudioContext | null = null;
  /** Little sound effects (the find pings). */
  private fx!: GainNode;
  /** The horn, with its own volume slider. */
  private hornOut!: GainNode;
  private music!: GainNode;
  private engineOut!: GainNode;
  private noise!: AudioBuffer;
  private eng: {
    body: OscillatorNode; sub: OscillatorNode; chug: OscillatorNode; chugDepth: GainNode;
    level: GainNode; filter: BiquadFilterNode; rumble: GainNode; drill: GainNode; drillFilter: BiquadFilterNode;
  } | null = null;
  private nextStep = 0;
  private step = 0;
  private track: TrackName = "title";
  private get T() { return TRACKS[this.track]; }
  private get STEP() { return 60 / this.T.bpm / 4; }

  /** Switches the music: the old song fades out and the new one starts from its first bar. */
  setTrack(name: TrackName) {
    if (name === this.track) return;
    this.track = name;
    this.step = 0;
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime, g = this.music.gain, v = curve(settings.music) * 1.6;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0, t + 0.25);
    g.linearRampToValueAtTime(v, t + 1.2);
    this.nextStep = t + 0.35;
  }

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
    delay.delayTime.value = 0.53;
    feedback.gain.value = 0.28;
    wet.gain.value = 0.22;
    this.music.connect(out);
    this.music.connect(delay);
    delay.connect(feedback).connect(delay);
    delay.connect(wet).connect(out);
    this.engineOut.connect(out);
    this.fx = ctx.createGain();
    this.fx.connect(out);
    this.hornOut = ctx.createGain();
    this.hornOut.connect(out);
    this.applyVolumes();
    this.buildEngine(ctx);
    this.nextStep = ctx.currentTime + 0.1;
  }

  private applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.music.gain.setTargetAtTime(curve(settings.music) * 1.6, t, 0.05);
    this.engineOut.gain.setTargetAtTime(curve(settings.engine) * 1.3, t, 0.05);
    this.fx.gain.setTargetAtTime(curve(Math.max(settings.engine, settings.music)) * 1.1, t, 0.05);
    this.hornOut.gain.setTargetAtTime(curve(settings.horn) * 1.2, t, 0.05);
  }

  /**
   * A clear little ping: a bell for a fossil or relic (two notes going up), a coin-like chime for a crate.
   * Sine tones with a quiet overtone and a quick, soft fade, so it sounds clean over the engine.
   */
  /** The tank's horn: a two-tone classic, a deep truck horn, a clown's double honk or a little tune. */
  horn(kind: string) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    const tone = (f: number, at: number, len: number, type: OscillatorType, level: number, bend = 1) => {
      const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
      o.type = type;
      o.frequency.setValueAtTime(f, t);
      if (bend !== 1) o.frequency.exponentialRampToValueAtTime(f * bend, t + len);
      lp.type = "lowpass";
      lp.frequency.value = 2400;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(level, t + 0.02);
      g.gain.setValueAtTime(level, t + len - 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(lp).connect(g).connect(this.hornOut);
      o.start(t);
      o.stop(t + len + 0.05);
    };
    if (kind === "truck") for (const f of [174.6, 220, 261.6]) tone(f, 0, 0.75, "sawtooth", 0.07, 0.97);
    else if (kind === "clown") { tone(523, 0, 0.18, "square", 0.08, 0.6); tone(523, 0.24, 0.24, "square", 0.08, 0.55); }
    else if (kind === "tune") [392, 392, 523, 659].forEach((f, i) => tone(f, i * 0.13, i === 3 ? 0.35 : 0.11, "square", 0.07));
    else { tone(440, 0, 0.35, "square", 0.06); tone(554, 0, 0.35, "square", 0.06); }
  }

  ping(kind: "relic" | "crate") {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    const notes = kind === "relic" ? [[1318.5, 0], [1975.5, 0.11]] : [[1568, 0], [2093, 0.07], [2637, 0.14]];
    for (const [f, at] of notes) {
      const t = ctx.currentTime + at;
      for (const [mult, level] of [[1, 0.22], [2.76, 0.05]]) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = "sine";
        o.frequency.value = f * mult;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(level, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t + (kind === "relic" ? 1.1 : 0.6));
        o.connect(g).connect(this.fx);
        o.start(t);
        o.stop(t + 1.2);
      }
    }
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
      this.nextStep += this.STEP;
      this.step = (this.step + 1) % (16 * this.T.chords.length * 2);
    }
  }

  private playStep(step: number, t: number) {
    const T = this.T, STEP = this.STEP;
    const bar = Math.floor(step / 16) % T.chords.length, s = step % 16, chord = T.chords[bar];
    const round = Math.floor(step / (16 * T.chords.length)); // the second time round the arpeggio goes up an octave
    if (s === 0) {
      // the pad: the whole chord, slowly swelling for a bar
      for (const n of chord) this.pad(hz(n), t, STEP * 16, T.pad);
    }
    if (s === 0 || s === 8) this.bass(hz(chord[0] - 24), t, STEP * (s === 0 ? 6 : 4));
    const a = T.arps[bar % T.arps.length][s];
    if (a >= 0) this.pluck(hz(chord[a] + 12 + (round && bar % 4 !== 3 ? 12 : 0)), t);
    if (T.lead && s % 4 === 0) {
      // the tune: a quarter note, held on while the next ones are 0
      const i = (bar * 4 + s / 4) % T.lead.length, n = T.lead[i];
      if (n) {
        let len = 1;
        while (T.lead[(i + len) % T.lead.length] === 0) len++;
        this.lead(hz(n), t, STEP * 4 * len);
      }
    }
    if (s === 0 || s === 8) this.kick(t);
    if (T.snare ? s === 4 || s === 12 : s % 4 === 2) (T.snare ? this.snare(t) : this.hat(t));
  }

  /** A brassy melody voice: a sawtooth with a little vibrato through a soft filter. */
  private lead(f: number, t: number, len: number) {
    const o = this.voice("sawtooth", f, t, 0.03, len * 0.7, len * 0.4, 0.07, 1500);
    const ctx = this.ctx!, lfo = ctx.createOscillator(), depth = ctx.createGain();
    lfo.frequency.value = 5.5;
    depth.gain.value = 4;
    lfo.connect(depth).connect(o.detune);
    lfo.start(t);
    lfo.stop(t + len * 1.2 + 0.1);
  }

  /** A marching snare: a burst of filtered noise. */
  private snare(t: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this.noise;
    bp.type = "bandpass";
    bp.frequency.value = 2200;
    bp.Q.value = 0.8;
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    src.connect(bp).connect(g).connect(this.music);
    src.start(t, Math.random());
    src.stop(t + 0.16);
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

  private pad(f: number, t: number, len: number, peak: number) {
    // two slightly detuned voices make it shimmer
    this.voice("triangle", f, t, len * 0.35, len * 0.35, len * 0.5, peak, 1200).detune.value = -6;
    this.voice("triangle", f, t, len * 0.35, len * 0.35, len * 0.5, peak, 1200).detune.value = 6;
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
