class FakeParam {
  constructor(value = 0) { this.value = value; this.events = []; }
  cancelScheduledValues(time) { this.events.push(['cancel', time]); }
  setValueAtTime(value, time) { this.value = value; this.events.push(['value', value, time]); }
  linearRampToValueAtTime(value, time) { this.events.push(['ramp', value, time]); }
  setTargetAtTime(value, time, constant) {
    this.value = value;
    this.events.push(['target', value, time, constant]);
  }
}

class FakeNode {
  constructor(kind) { this.kind = kind; this.outputs = []; this.disconnects = 0; }
  connect(target) { this.outputs.push(target); return target; }
  disconnect(target) {
    this.disconnects++;
    this.outputs = target ? this.outputs.filter((output) => output !== target) : [];
  }
}

export class FakeContext {
  constructor() {
    this.state = 'suspended';
    this.currentTime = 1.25;
    this.sampleRate = 48000;
    this.destination = new FakeNode('destination');
    this.gains = [];
    this.filters = [];
    this.sources = [];
    this.sourceElements = new Set();
    this.compressor = null;
    this.analyser = null;
  }
  createGain() {
    const node = new FakeNode('gain');
    node.gain = new FakeParam(1);
    this.gains.push(node);
    return node;
  }
  createBiquadFilter() {
    const node = new FakeNode('biquad');
    node.frequency = new FakeParam();
    node.Q = new FakeParam();
    node.gain = new FakeParam();
    this.filters.push(node);
    return node;
  }
  createDelay() {
    const node = new FakeNode('delay');
    node.delayTime = new FakeParam();
    return node;
  }
  createDynamicsCompressor() {
    const node = new FakeNode('compressor');
    for (const name of ['threshold', 'knee', 'ratio', 'attack', 'release']) node[name] = new FakeParam();
    this.compressor = node;
    return node;
  }
  createAnalyser() {
    const node = new FakeNode('analyser');
    node.fftSize = 0;
    node.smoothingTimeConstant = 0;
    node.sampleValue = 0;
    node.getFloatTimeDomainData = (data) => data.fill(node.sampleValue);
    this.analyser = node;
    return node;
  }
  createMediaElementSource(element) {
    if (this.sourceElements.has(element)) throw new Error('duplicate media source');
    this.sourceElements.add(element);
    const node = new FakeNode('source');
    node.element = element;
    this.sources.push(node);
    return node;
  }
  async resume() { this.state = 'running'; }
  async suspend() { this.state = 'suspended'; }
  async close() { this.state = 'closed'; }
}

export const media = (id) => Object.assign(new EventTarget(), {
  id, paused: false, ended: false,
  pause() {
    this.paused = true;
    this.dispatchEvent(new Event('pause'));
  },
});
