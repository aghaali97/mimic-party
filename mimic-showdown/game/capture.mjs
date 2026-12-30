// Audio-thread gate. A window is armed only after an explicit user gesture.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.port.onmessage = ({ data }) => {
      if (!data) {
        this.buffer = null;
        return;
      }
      this.start = Math.round(data.start * sampleRate);
      this.id = data.id;
      this.buffer = new Float32Array(Math.round(data.seconds * sampleRate));
    };
  }
  process(inputs) {
    const input = inputs[0]?.[0];
    if (input && this.buffer) {
      const k = currentFrame - this.start;
      for (let i = 0; i < input.length; i++)
        if (k + i >= 0 && k + i < this.buffer.length)
          this.buffer[k + i] = input[i];
      if (k + input.length >= this.buffer.length) {
        this.port.postMessage({ id: this.id, pcm: this.buffer }, [
          this.buffer.buffer,
        ]);
        this.buffer = null;
      }
    }
    return true;
  }
}
registerProcessor("capture", Capture);
