/**
 * A minimal fake of the Web Audio API for Node tests: enough surface for the audio system to build
 * its graph, schedule automation and start sources. Nothing makes sound; nodes count themselves and
 * parameters remember their last scheduled target, so tests can check what the system asked for.
 */

type ParamEvent = { t: number; kind: 'set' | 'ramp' | 'target'; v: number; tc: number };

export class FakeParam {
  value: number;
  automationRate = 'a-rate';
  events = 0;
  /** The value of the last event scheduled (a target, a ramp's end or a set value). */
  last: number;
  private timeline: ParamEvent[] = [];
  constructor(v: number) {
    this.value = v;
    this.last = v;
  }
  private ev(kind: ParamEvent['kind'], v: number, t: number, tc = 0): this {
    this.events++;
    this.last = v;
    const i = this.timeline.findIndex((e) => e.t > t);
    this.timeline.splice(i < 0 ? this.timeline.length : i, 0, { t, kind, v, tc });
    return this;
  }
  setValueAtTime(v: number, t = 0): this {
    return this.ev('set', v, t);
  }
  linearRampToValueAtTime(v: number, t = 0): this {
    return this.ev('ramp', v, t);
  }
  exponentialRampToValueAtTime(v: number, t = 0): this {
    return this.ev('ramp', v, t);
  }
  setTargetAtTime(v: number, t = 0, tc = 0): this {
    return this.ev('target', v, t, tc);
  }
  cancelScheduledValues(t = 0): this {
    this.events++;
    this.timeline = this.timeline.filter((e) => e.t < t);
    return this;
  }
  cancelAndHoldAtTime(t = 0): this {
    return this.cancelScheduledValues(t);
  }
  /** What it would really be at `time` (s), from everything scheduled so far (a ramp counts from its end). */
  at(time: number): number {
    let v = this.value;
    let toward: ParamEvent | null = null;
    const until = (t: number): void => {
      if (toward) v = toward.v + (v - toward.v) * Math.exp(-(t - toward.t) / Math.max(1e-6, toward.tc));
    };
    for (const e of this.timeline) {
      if (e.t > time) break;
      until(e.t);
      if (e.kind === 'target') toward = e;
      else {
        v = e.v;
        toward = null;
      }
    }
    until(time);
    return v;
  }
}

export class FakeNode {
  readonly outputs: unknown[] = [];
  constructor(readonly context: FakeBaseContext) {}
  connect<T>(dest: T): T {
    this.outputs.push(dest);
    return dest;
  }
  disconnect(): void {
    this.outputs.length = 0;
  }
}

class FakeScheduled extends FakeNode {
  started = -1;
  stopped = -1;
  onended: (() => void) | null = null;
  start(when = 0): void {
    this.started = when;
  }
  stop(when = 0): void {
    this.stopped = when;
  }
}

export class FakeBuffer {
  readonly duration: number;
  private readonly data: Float32Array[];
  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number,
  ) {
    this.duration = length / sampleRate;
    this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  getChannelData(c: number): Float32Array {
    return this.data[c];
  }
}

export class FakeBaseContext {
  currentTime = 0;
  state = 'suspended';
  readonly destination: FakeNode;
  /** Every node created, in order. */
  readonly nodes: FakeNode[] = [];
  onstatechange: (() => void) | null = null;
  constructor(readonly sampleRate = 48000) {
    this.destination = new FakeNode(this);
  }
  private add<T extends FakeNode>(n: T): T {
    this.nodes.push(n);
    return n;
  }
  createGain(): FakeNode & { gain: FakeParam } {
    return this.add(Object.assign(new FakeNode(this), { gain: new FakeParam(1) }));
  }
  createBiquadFilter() {
    return this.add(
      Object.assign(new FakeNode(this), {
        type: 'lowpass',
        frequency: new FakeParam(350),
        Q: new FakeParam(1),
        gain: new FakeParam(0),
        detune: new FakeParam(0),
      }),
    );
  }
  createOscillator() {
    return this.add(Object.assign(new FakeScheduled(this), { type: 'sine', frequency: new FakeParam(440), detune: new FakeParam(0) }));
  }
  createBufferSource() {
    return this.add(
      Object.assign(new FakeScheduled(this), {
        buffer: null as FakeBuffer | null,
        loop: false,
        playbackRate: new FakeParam(1),
        detune: new FakeParam(0),
      }),
    );
  }
  createStereoPanner() {
    return this.add(Object.assign(new FakeNode(this), { pan: new FakeParam(0) }));
  }
  createDynamicsCompressor() {
    return this.add(
      Object.assign(new FakeNode(this), {
        threshold: new FakeParam(-24),
        knee: new FakeParam(30),
        ratio: new FakeParam(12),
        attack: new FakeParam(0.003),
        release: new FakeParam(0.25),
        reduction: 0,
      }),
    );
  }
  createConvolver() {
    return this.add(Object.assign(new FakeNode(this), { buffer: null as FakeBuffer | null, normalize: true }));
  }
  createDelay() {
    return this.add(Object.assign(new FakeNode(this), { delayTime: new FakeParam(0) }));
  }
  createChannelMerger() {
    return this.add(new FakeNode(this));
  }
  createWaveShaper() {
    return this.add(Object.assign(new FakeNode(this), { curve: null as Float32Array | null, oversample: 'none' }));
  }
  createBuffer(channels: number, length: number, sampleRate: number): FakeBuffer {
    return new FakeBuffer(channels, length, sampleRate);
  }
  /** "Decodes" to as many seconds as the data has bytes / 1000, with something to hear from 50 ms on. */
  decodeAudioData(data: ArrayBuffer): Promise<FakeBuffer> {
    const b = new FakeBuffer(1, Math.max(1, Math.round((data.byteLength / 1000) * this.sampleRate)), this.sampleRate);
    b.getChannelData(0).fill(0.5, Math.round(0.05 * this.sampleRate));
    return Promise.resolve(b);
  }
}

/** A fake AudioContext: starts suspended, runs after resume(). */
export class FakeAudioContext extends FakeBaseContext {
  readonly baseLatency = 0.01;
  constructor() {
    super(48000);
  }
  resume(): Promise<void> {
    this.state = 'running';
    this.onstatechange?.();
    return Promise.resolve();
  }
  suspend(): Promise<void> {
    this.state = 'suspended';
    this.onstatechange?.();
    return Promise.resolve();
  }
  close(): Promise<void> {
    this.state = 'closed';
    return Promise.resolve();
  }
}

/** A fake OfflineAudioContext: "renders" silence of the right shape. */
export class FakeOfflineContext extends FakeBaseContext {
  oncomplete: ((e: { renderedBuffer: FakeBuffer }) => void) | null = null;
  constructor(
    readonly channels: number,
    readonly length: number,
    sampleRate: number,
  ) {
    super(sampleRate);
  }
  startRendering(): Promise<FakeBuffer> {
    return Promise.resolve(new FakeBuffer(this.channels, this.length, this.sampleRate));
  }
}
