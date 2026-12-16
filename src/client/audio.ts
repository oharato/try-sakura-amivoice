export interface RecordedAudio {
  blob: Blob;
  durationSec: number;
  waveformPeaks: number[];
}

export interface MicRecorder {
  stop: () => Promise<RecordedAudio>;
  cancel: () => void;
}

function downsampleBuffer(
  buffer: Float32Array,
  inputSampleRate: number,
  targetSampleRate: number,
): Float32Array {
  if (targetSampleRate >= inputSampleRate) {
    return buffer;
  }
  const ratio = inputSampleRate / targetSampleRate;
  const newLength = Math.round(buffer.length / ratio);
  const result = new Float32Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (
      let i = offsetBuffer;
      i < nextOffsetBuffer && i < buffer.length;
      i++
    ) {
      accum += buffer[i] ?? 0;
      count++;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function encodeWav16kMono(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

export async function startMicRecording(
  onLevel: (level: number, bars: number[]) => void,
): Promise<MicRecorder> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    const httpsHint =
      window.location.protocol === "http:"
        ? `https://${window.location.hostname}:3001 でアクセスしてください。`
        : "ブラウザのマイク権限を確認してください。";
    throw new Error(
      `この接続ではマイクAPIが利用できません（HTTPS必須）。${httpsHint}`,
    );
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
    },
  });

  const audioCtx = new AudioContext();
  const source = audioCtx.createMediaStreamSource(stream);
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 64;
  const freqData = new Uint8Array(analyser.frequencyBinCount);

  // ScriptProcessorNode is deprecated but universally supported without extra worker files
  const processor = audioCtx.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];
  const startedAt = Date.now();
  let stopped = false;

  processor.onaudioprocess = (ev) => {
    if (stopped) return;
    const input = ev.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(input));
  };

  source.connect(analyser);
  analyser.connect(processor);
  processor.connect(audioCtx.destination);

  let rafId = 0;
  const tick = () => {
    if (stopped) return;
    analyser.getByteFrequencyData(freqData);
    let sum = 0;
    const bars: number[] = [];
    for (let i = 0; i < 16; i++) {
      const v = freqData[i] ?? 0;
      sum += v;
      bars.push(Math.round((v / 255) * 100));
    }
    const level = Math.round((sum / (16 * 255)) * 100);
    onLevel(level, bars);
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);

  const cleanup = () => {
    stopped = true;
    cancelAnimationFrame(rafId);
    processor.disconnect();
    analyser.disconnect();
    source.disconnect();
    for (const track of stream.getTracks()) {
      track.stop();
    }
    void audioCtx.close();
  };

  return {
    stop: async () => {
      const inputRate = audioCtx.sampleRate;
      const durationSec = Math.max(
        0.5,
        Math.round(((Date.now() - startedAt) / 1000) * 10) / 10,
      );
      cleanup();

      const totalLength = chunks.reduce((acc, c) => acc + c.length, 0);
      const merged = new Float32Array(totalLength);
      let pos = 0;
      for (const c of chunks) {
        merged.set(c, pos);
        pos += c.length;
      }
      const targetRate = 16000;
      const downsampled = downsampleBuffer(merged, inputRate, targetRate);
      const blob = encodeWav16kMono(downsampled, targetRate);

      // Compute 36 normalized amplitude bars for playback waveform visualization
      const barCount = 36;
      const waveformPeaks: number[] = [];
      const step = Math.max(1, Math.floor(downsampled.length / barCount));
      for (let i = 0; i < barCount; i++) {
        let maxAbs = 0;
        const start = i * step;
        const end = Math.min(downsampled.length, start + step);
        for (let j = start; j < end; j++) {
          const v = Math.abs(downsampled[j] ?? 0);
          if (v > maxAbs) maxAbs = v;
        }
        waveformPeaks.push(Math.max(12, Math.min(100, Math.round(maxAbs * 220))));
      }

      return { blob, durationSec, waveformPeaks };
    },
    cancel: () => {
      cleanup();
    },
  };
}
