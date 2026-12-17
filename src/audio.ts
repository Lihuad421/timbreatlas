import { check, clamp, RATE, MIN, LIMIT } from './domain';

export function downmix(channels: Float32Array[], rate: number): Float32Array {
  check(Number.isInteger(rate) && rate >= 4000 && rate <= 192000, '不支持的采样率');
  check(channels.length > 0 && channels.length <= 8, '声道数必须在 1 到 8 之间');
  const n = channels[0].length;
  const size = Math.round((n * RATE) / rate);
  check(size >= MIN && size <= LIMIT.track * RATE, '支持 80 毫秒至 3 分钟的音频');
  const mono = new Float32Array(n);
  for (const c of channels) {
    check(c.length === n, '声道长度不一致');
    for (let i = 0; i < n; i++) {
      check(Number.isFinite(c[i]), '无效的浮点采样');
      mono[i] += clamp(c[i], -1, 1) / channels.length;
    }
  }
  if (rate === RATE) return mono;
  // Windowed sinc; cache the coefficients for each fractional phase.
  const resampled = new Float32Array(size);
  const cutoff = Math.min(1, RATE / rate) * 0.94;
  const radius = Math.ceil(12 / cutoff);
  const phases = new Map<number, Float64Array>();
  for (let i = 0; i < size; i++) {
    const center = Math.floor((i * rate) / RATE);
    const phase = (i * rate) % RATE;
    let taps = phases.get(phase);
    if (!taps) {
      taps = Float64Array.from({ length: radius * 2 + 1 }, (_, j) => {
        const d = j - radius - phase / RATE;
        if (Math.abs(d) >= radius) return 0;
        const arg = Math.PI * d * cutoff;
        return (arg === 0 ? 1 : Math.sin(arg) / arg) * (0.5 + 0.5 * Math.cos((Math.PI * d) / radius));
      });
      phases.set(phase, taps);
    }
    let sum = 0,
      weight = 0;
    for (let j = 0; j < taps.length; j++) {
      const p = center + j - radius;
      if (p >= 0 && p < n) {
        sum += taps[j] * mono[p];
        weight += taps[j];
      }
    }
    resampled[i] = clamp(sum / (weight || 1), -1, 1);
  }
  return resampled;
}
export function decodeWave(bytes: Uint8Array) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = (i: number) => d.getUint32(i, true);
  const u16 = (i: number) => d.getUint16(i, true);
  const name = (i: number) => String.fromCharCode(...bytes.subarray(i, i + 4));
  check(bytes.length >= 44 && name(0) === 'RIFF' && name(8) === 'WAVE', '需要 RIFF/WAVE 文件');
  const limit = 8 + u32(4);
  check(limit >= 44 && limit <= bytes.length, 'WAV 长度无效');
  let fmt = 0,
    data = 0,
    size = 0;
  for (let i = 12; i + 8 <= limit; ) {
    const len = u32(i + 4);
    check(i + 8 + len <= limit, 'WAV 数据块不完整');
    if (name(i) === 'fmt ') {
      check(!fmt && len >= 16, 'WAV 格式块错误');
      fmt = i + 8;
    } else if (name(i) === 'data') {
      check(!data, '不支持多个音频块');
      data = i + 8;
      size = len;
    }
    i += 8 + len + (len & 1);
  }
  check(fmt && data, 'WAV 缺少音频信息');
  const type = u16(fmt),
    nc = u16(fmt + 2),
    rate = u32(fmt + 4),
    block = u16(fmt + 12),
    bits = u16(fmt + 14);
  check(
    (type === 1 && [8, 16, 24, 32].includes(bits)) || (type === 3 && bits === 32),
    '仅支持 PCM 或 float32 WAV',
  );
  check(
    nc >= 1 &&
      nc <= 8 &&
      block === (nc * bits) / 8 &&
      size % block === 0 &&
      rate >= 4000 &&
      rate <= 192000,
    '无效 WAV 参数',
  );
  const frames = size / block;
  check(frames / rate <= LIMIT.track && size <= 48 * 1024 * 1024, '音频文件过大');
  const out = Array.from({ length: nc }, () => new Float32Array(frames));
  for (let i = 0; i < frames; i++)
    for (let k = 0; k < nc; k++) {
      const pos = data + i * block + k * (bits / 8);
      let x: number;
      if (type === 3) x = d.getFloat32(pos, true);
      else if (bits === 8) x = (bytes[pos] - 128) / 128;
      else if (bits === 16) x = d.getInt16(pos, true) / 32768;
      else if (bits === 24) x = (((u16(pos) | (bytes[pos + 2] << 16)) << 8) >> 8) / 8388608;
      else x = d.getInt32(pos, true) / 2147483648;
      out[k][i] = x;
    }
  return downmix(out, rate);
}
export function waveFile(pcm: Float32Array) {
  const bytes = new Uint8Array(44 + 2 * pcm.length),
    d = new DataView(bytes.buffer);
  const str = (i: number, s: string) => {
    for (const v of s) bytes[i++] = v.charCodeAt(0);
  };
  const put = (i: number, v: number) => d.setUint32(i, v, true);
  const short = (i: number, v: number) => d.setUint16(i, v, true);
  str(0, 'RIFF');
  put(4, bytes.length - 8);
  str(8, 'WAVEfmt ');
  put(16, 16);
  short(20, 1);
  short(22, 1);
  put(24, RATE);
  put(28, 2 * RATE);
  short(32, 2);
  short(34, 16);
  str(36, 'data');
  put(40, bytes.length - 44);
  for (let j = 0; j < pcm.length; j++)
    d.setInt16(44 + 2 * j, clamp(Math.round(pcm[j] * 32768), -32768, 32767), true);
  return bytes;
}
export function peaks(pcm: Float32Array, start: number, end: number, n: number) {
  const bins = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(start + ((end - start) * i) / n);
    const b = Math.max(a + 1, Math.floor(start + ((end - start) * (i + 1)) / n));
    let peak = 0;
    for (let j = a; j < b; j++) peak = Math.max(peak, Math.abs(pcm[j] ?? 0));
    bins[i] = peak;
  }
  return bins;
}

export function identical(a: Float32Array, b: Float32Array) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 1 / 32768) return false;
  return true;
}
