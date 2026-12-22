// 程序化环境声：城市低鸣、海浪、风雨、叮叮车铃、轮船汽笛、烟花
export class Ambience {
  constructor() {
    this.ctx = null;
    this.on = false;
  }

  noise(seconds, colour) {
    const ctx = this.ctx;
    const buf = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      if (colour === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; }
      else d[i] = w * 0.5;
    }
    return buf;
  }

  layer(colour, type, freq, q = 0.7) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise(4, colour);
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(f).connect(g).connect(this.master);
    src.start();
    return { g, f };
  }

  toggle() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0;
      this.master.connect(this.ctx.destination);
      this.city = this.layer('brown', 'lowpass', 340);
      this.sea = this.layer('brown', 'lowpass', 900);
      this.wind = this.layer('white', 'bandpass', 420, 0.8);
      this.rain = this.layer('white', 'highpass', 1800);
      this.crowd = this.layer('brown', 'bandpass', 950, 1.4);
      this.bell = 4;
      this.horn = 9;
    }
    this.on = !this.on;
    this.ctx.resume();
    this.master.gain.setTargetAtTime(this.on ? 0.8 : 0, this.ctx.currentTime, 0.3);
    return this.on;
  }

  tone(freq, dur, gain, type = 'sine', delay = 0) {
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  boom(distance) {
    if (!this.on) return;
    const ctx = this.ctx, t = ctx.currentTime + Math.min(3, distance / 340);
    const src = ctx.createBufferSource();
    src.buffer = this.boomBuffer || (this.boomBuffer = this.noise(1.6, 'brown'));
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.min(1.2, 500 / (distance + 200)), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.5);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + 1.6);
  }

  // info: { height, shore, rain, wind, night, street, tramNear, time }
  update(dt, info) {
    if (!this.ctx || !this.on) return;
    const t = this.ctx.currentTime;
    const low = Math.max(0, 1 - info.height / 900);
    const set = (l, v) => l.g.gain.setTargetAtTime(v, t, 0.4);
    set(this.city, 0.12 + 0.3 * low * info.street);
    set(this.crowd, 0.09 * low * info.street * (info.height < 40 ? 1 : 0.2) * (0.7 + 0.3 * Math.sin(info.time * 2.3)));
    set(this.sea, (0.05 + 0.26 * low * Math.max(0, 1 - info.shore / 40)) * (0.75 + 0.25 * Math.sin(info.time * 0.9)));
    set(this.wind, 0.015 + info.wind * 0.018 + Math.min(0.12, info.height / 6000));
    set(this.rain, info.rain * 0.16);
    this.bell -= dt;
    if (this.bell <= 0) {
      this.bell = 6 + Math.random() * 10;
      if (info.tramNear < 90) {
        const v = 0.16 * (1 - info.tramNear / 90);
        for (const d of [0, 0.22]) { this.tone(1760, 0.7, v, 'triangle', d); this.tone(2637, 0.45, v * 0.5, 'sine', d); }
      }
    }
    this.horn -= dt;
    if (this.horn <= 0) {
      this.horn = 25 + Math.random() * 35;
      const v = 0.09 * low * Math.max(0.15, 1 - info.shore / 300);
      this.tone(110, 2.6, v, 'sawtooth'); this.tone(138.6, 2.6, v * 0.7, 'sawtooth');
    }
  }
}
