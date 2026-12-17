import { PALETTE, RATE, random, validate, type Corpus } from './domain';

// Procedural training material, never represented as a field recording.
// Each file has its own tempo, colour, noise floor and room response.
const scenes = [
  '雾港清晨',
  '潮湿站台',
  '林间栈道',
  '灯塔以北',
  '风过旧桥',
  '雨落天台',
  '海岸公路',
  '回廊钟声',
  '远山来信',
  '慢车进站',
  '芦苇湾',
  '午后步道',
  '沿江骑楼',
  '南岸码头',
  '北坡茶室',
  '盐田小径',
];
export function example(): Corpus {
  const tags = ['鸟鸣', '雨声', '车流', '风铃', '脚步'].map((name, i) => ({
    id: 'tag' + i,
    name,
    color: PALETTE[i],
  }));
  const c: Corpus = { id: 'demo-port', name: '雾港声音档案', tags, tracks: [], clips: [] };
  for (let k = 0; k < scenes.length; k++) {
    const rand = random(67419 + k * 351);
    const track = 'field' + k;
    const offsets = [0];
    const ids: number[] = [];
    for (let s = 0; s < 7; s++) {
      offsets.push(offsets[s] + Math.round((1.25 + 0.9 * rand()) * RATE));
      ids.push(k === 0 ? [3, 0, 1, 2, 4, 3, 1][s] : (s * 3 + k) % 5);
    }
    const pcm = new Float32Array(offsets.at(-1)!);
    const tone = 0.87 + 0.28 * rand(),
      tempo = 0.88 + 0.28 * rand();
    // A distant moving engine, variable wind and a reverberant high bell
    // overlap several target events in the latter part of the collection.
    const rain = 0.004 + 0.014 * rand() + (k > 8 ? 0.036 * (k - 8) : 0);
    const delay = Math.floor((0.037 + 0.11 * rand()) * RATE);
    let low = 0,
      air = 0,
      drift = 0;
    for (let s = 0; s < ids.length; s++) {
      const kind = ids[s],
        start = offsets[s],
        end = offsets[s + 1];
      const f = tone * (0.94 + rand() * 0.17);
      const level = 0.74 + 0.2 * rand();
      const t0 = rand() * 0.1;
      let rumble = 0,
        last = 0;
      for (let i = start; i < end; i++) {
        const white = rand() * 2 - 1;
        low += 0.024 * (white - low);
        air += 0.24 * (white - air);
        drift += 0.003 * (white - drift);
        const t = (i - start) / RATE;
        const u = t * tempo;
        const time = t * 2 * Math.PI;
        let v = 0;
        switch (kind) {
          case 0: {
            const a = (u + t0) % 0.38;
            const chirp = 2 * Math.PI * f * (1800 * a + 4800 * a * a - 12500 * a ** 3);
            v =
              (Math.sin(chirp) + 0.12 * Math.sin(2 * chirp)) *
              Math.sin(Math.PI * Math.min(1, a / 0.22)) ** 2 *
              0.54;
            if (a > 0.24)
              v += 0.16 * Math.sin(3800 * time * f) * Math.sin((Math.PI * (a - 0.24)) / 0.14) ** 4;
            break;
          }
          case 1: {
            const hit = (u + 0.1) % (0.19 + t0);
            v = (white * 0.14 + air * 0.25 + low * 0.2) * (0.8 + 0.17 * Math.sin(1.3 * time));
            v += 0.31 * Math.exp(-hit * 125) * Math.sin(f * (2350 * hit + 4700 * hit * hit) * 6.28);
            break;
          }
          case 2: {
            rumble += 0.061 * (low - rumble);
            const detune = (94 * t - 8 * t * t) * f * 6.28;
            v =
              (rumble * 1.85 + 0.13 * Math.sin(detune) + 0.1 * Math.sin(detune * 1.97) + 0.11 * air) *
              Math.sin(0.35 + Math.min(2.5, t * 1.65));
            break;
          }
          case 3: {
            for (let j = 0; j < 4; j++) {
              const position = u - j * (0.3 + t0);
              if (position < 0) break;
              const p = position * 6.28 * f * [627, 930, 784, 1254][j];
              v +=
                (Math.sin(p) + 0.51 * Math.sin(2.15 * p) + 0.16 * Math.sin(3.28 * p)) *
                Math.exp(-3.9 * position) *
                0.34;
            }
            break;
          }
          case 4: {
            const a = (u + t0) % 0.446;
            last += 0.19 * (white - last);
            v = (last * 0.87 + 0.65 * Math.sin(a * (165 - 380 * a) * 6.28 * f)) * Math.exp(-a * 30);
            if (a > 0.09) v += (air * 0.53 + white * 0.08) * Math.exp(-(a - 0.09) * 16);
          }
        }
        const edge = Math.min(1, (i - start) / 135, (end - i) / 320);
        const echo = i < delay ? 0 : pcm[i - delay] * 0.16;
        const phase = i / RATE;
        const hum = Math.sin(phase * 580 + 8 * Math.sin(phase * 13));
        const weather =
          k > 8
            ? 0.17 * hum + 0.6 * low + 0.11 * Math.sin(phase * 4344) * Math.exp(-(phase % 0.94) * 5)
            : 0;
        const attenuation = k > 8 ? 0.12 + 0.81 * Math.abs(Math.sin((0.49 * i) / RATE + k)) : 1;
        pcm[i] = Math.tanh(
          edge * v * level * attenuation + rain * (air + 0.64 * white) + drift * 0.34 + echo + weather,
        );
      }
      const labeled =
        k === 0 ? [true, false, true, false, true, true, false][s] : (k * 7 + s * 13) % 11 < 6;
      c.clips.push({
        id: `c${k}_${s}`,
        track,
        start,
        end,
        label: labeled ? tags[kind].id : null,
        starred: (k + s * 2) % 19 === 0,
      });
    }
    c.tracks.push({ id: track, name: scenes[k], pcm, synthetic: true });
  }
  return validate(c);
}
