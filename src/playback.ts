import { useEffect, useRef, useState } from 'react';
import { RATE, clamp, type Track } from './domain';
import type { Region } from './spectrum';

export type Deck = ReturnType<typeof useDeck>;
export function useDeck(error: (message: string) => void) {
  const context = useRef<AudioContext | null>(null);
  const node = useRef<AudioBufferSourceNode | null>(null);
  const volume = useRef<GainNode | null>(null);
  const [level, setLevel] = useState(0.76),
    [loop, setLoop] = useState(false);
  const [cursor, setCursor] = useState(0),
    [playing, setPlaying] = useState(false);
  const frame = useRef(0),
    generation = useRef(0);
  function stop() {
    generation.current++;
    cancelAnimationFrame(frame.current);
    if (node.current) {
      node.current.onended = null;
      node.current.stop();
      node.current.disconnect();
      node.current = null;
    }
    volume.current?.disconnect();
    volume.current = null;
  }
  useEffect(
    () => () => {
      stop();
      void context.current?.close();
      context.current = null;
    },
    [],
  );
  function seek(position: number) {
    stop();
    setPlaying(false);
    setCursor(Math.round(position));
  }
  function adjust(next: number) {
    setLevel(next);
    if (volume.current && context.current)
      volume.current.gain.setTargetAtTime(next, context.current.currentTime, 0.016);
  }
  async function play(track: Track, region?: Region, from?: number) {
    stop();
    const seq = generation.current;
    try {
      const ctx = (context.current ??= new AudioContext());
      if (ctx.state === 'suspended') await ctx.resume();
      if (generation.current !== seq) return;
      const end = region?.end ?? track.pcm.length,
        start = region?.start ?? 0;
      const at = from !== undefined && from >= start && from < end ? Math.round(from) : start;
      const buffer = ctx.createBuffer(1, track.pcm.length, RATE);
      buffer.getChannelData(0).set(track.pcm);
      const source = ctx.createBufferSource(),
        gain = ctx.createGain();
      node.current = source;
      volume.current = gain;
      gain.gain.value = level;
      source.buffer = buffer;
      source.loop = loop;
      source.loopStart = start / RATE;
      source.loopEnd = end / RATE;
      source.connect(gain);
      gain.connect(ctx.destination);
      source.onended = () => {
        if (seq !== generation.current) return;
        cancelAnimationFrame(frame.current);
        source.disconnect();
        gain.disconnect();
        setPlaying(false);
        setCursor(start);
        node.current = null;
        volume.current = null;
      };
      const now = ctx.currentTime;
      if (loop) source.start(now, at / RATE);
      else source.start(now, at / RATE, (end - at) / RATE);
      setPlaying(true);
      setCursor(at);
      let last = 0;
      const animate = (timestamp: number) => {
        if (seq !== generation.current) return;
        if (timestamp - last >= 34) {
          const played = at + Math.floor((ctx.currentTime - now) * RATE);
          setCursor(loop ? start + ((played - start) % (end - start)) : clamp(played, start, end));
          last = timestamp;
        }
        frame.current = requestAnimationFrame(animate);
      };
      frame.current = requestAnimationFrame(animate);
    } catch (e) {
      if (seq === generation.current) {
        seek(0);
        error('无法播放音频，请检查浏览器的音频权限');
      }
    }
  }
  return {
    cursor,
    playing,
    play,
    seek,
    pause: () => seek(cursor),
    level,
    adjust,
    loop,
    toggleLoop: () => {
      seek(cursor);
      setLoop(!loop);
    },
  };
}
