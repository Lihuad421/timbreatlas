import { memo, useId, type ReactNode } from 'react';
import {
  Activity,
  AudioLines,
  Bird,
  CloudRain,
  Footprints,
  CarFront,
  BellRing,
  Music2,
  ListMusic,
  AudioWaveform,
  type LucideIcon,
} from 'lucide-react';
import { random, type Tag } from './domain';
import { peaks } from './audio';

export function Mark() {
  return (
    <svg width="33" height="33" viewBox="0 0 36 36" aria-hidden="true">
      <rect width="36" height="36" rx="11" fill="#b8a2ff" />
      <path
        d="M6 16v5m5-9v12m5-18v23m5-17v12m5-10v7m5-5v3"
        stroke="#201b2f"
        strokeWidth="2.8"
        strokeLinecap="round"
        transform="rotate(8 18 18)"
      />
    </svg>
  );
}

const palettes = [
  ['#16183e', '#ab81ee', '#ffb68a', '#fdde94', '#272050'],
  ['#131932', '#369593', '#f2d490', '#ffedba', '#122742'],
  ['#18322a', '#67a970', '#d3db83', '#ffe4ba', '#112934'],
  ['#1e255a', '#526bcc', '#fc918b', '#ffe6b6', '#251744'],
  ['#1f3863', '#60a4d4', '#f9dbbe', '#f6fbff', '#162e43'],
  ['#43253e', '#bf6179', '#ffbb74', '#fcd598', '#301d35'],
  ['#1e2243', '#5c72c6', '#78e4da', '#fffac6', '#10244f'],
];
function mountain(rand: () => number, y: number, index: number) {
  let path = `M0 102 L0 ${y}`;
  for (let i = 0; i <= 100; i += 2)
    path += ` L${i} ${y - (Math.sin(i * 0.076 + index) * 0.32 + 0.53 + rand() * 0.17) * Math.abs(54 - i) * 0.6}`;
  return path + ' V102 Z';
}
/** Deterministic miniature record sleeves. Each is drawn as an independent SVG. */
export const Sleeve = memo(function Sleeve({ index, size = 42 }: { index: number; size?: number }) {
  const uid = useId().replace(/[^A-Za-z0-9]/g, '');
  const [sky, tone, sunset, sun, shore] = palettes[((index % 7) + 7) % 7];
  const rand = random(135 + index * 17);
  const x = 57 + rand() * 21,
    y = 33 + rand() * 14;
  const urban = index % 3 === 1;
  const reflection = Array.from({ length: 22 }, (_, i) => {
    const w = rand() * (4 + 15 * (1 - i / 26));
    return (
      <path
        key={i}
        d={`M${x - w + rand() * 4} ${68 + i * 1.42}h${w * 1.8}`}
        stroke={sun}
        opacity={0.25 + rand() * 0.52}
        strokeWidth=".75"
      />
    );
  });
  return (
    <svg
      aria-hidden="true"
      className="sleeve"
      viewBox="0 0 100 100"
      style={{ width: size, height: size }}
    >
      <defs>
        <linearGradient id={uid + 'a'} x2="0" y2="1">
          <stop stopColor={sky} />
          <stop offset=".42" stopColor={tone} />
          <stop offset=".65" stopColor={sunset} />
          <stop offset=".66" stopColor={tone} />
          <stop offset="1" stopColor={sky} />
        </linearGradient>
        <radialGradient id={uid + 'b'}>
          <stop stopColor={sun} stopOpacity=".57" />
          <stop offset="1" stopColor={sunset} stopOpacity="0" />
        </radialGradient>
      </defs>
      <path d="M0 0h100v100H0Z" fill={`url(#${uid}a)`} />
      <circle cx={x} cy={y} r="44" fill={`url(#${uid}b)`} />
      <circle cx={x} cy={y} r="13" fill={sun} />
      {Array.from({ length: 16 }, (_, i) => (
        <circle
          key={i}
          cx={rand() * 100}
          cy={rand() * 24}
          r={0.12 + rand() * 0.6}
          fill="white"
          opacity=".7"
        />
      ))}
      {urban ? (
        Array.from({ length: 17 }, (_, i) => (
          <rect
            key={i}
            x={6 * i}
            y={22 + rand() * 32}
            width={4 + rand() * 7}
            height="55"
            fill={shore}
            opacity=".9"
          />
        ))
      ) : (
        <>
          <path d={mountain(rand, 65, index)} fill={tone} opacity=".75" />
          <path d={mountain(rand, 71, index + 2)} fill={shore} opacity=".77" />
        </>
      )}
      <path d="M0 67H100V100H0Z" fill={sky} />
      <path d="M0 67H100V93L0 100Z" fill={tone} opacity=".51" />
      {reflection}
      <path d="M0 45L22 65L42 72L24 76L38 81L0 89M100 59L81 67L98 70L100 72" fill={shore} />
      {Array.from({ length: 6 }, (_, i) => {
        const h = 16 + rand() * 26;
        return <path key={i} d={`M${i * 4} 68l5 -${h}l5 ${h}Z`} fill={shore} />;
      })}
      <path d="M0 84Q55 98 100 85V100H0Z" fill={shore} />
      <path
        d="M36 28q2 -2 4 0q2 -3 4 -2 M29 24q2 -2 4 0q1 -2 3 -2"
        stroke={shore}
        strokeWidth="1.3"
        fill="none"
      />
    </svg>
  );
});

const pictures: Record<string, LucideIcon> = {
  鸟鸣: Bird,
  雨声: CloudRain,
  车流: CarFront,
  风铃: BellRing,
  脚步: Footprints,
};
export function TagIcon({ tag, size = 16 }: { tag: Tag; size?: number }) {
  const Icon =
    pictures[tag.name] ??
    [AudioLines, Music2, Activity, AudioWaveform, ListMusic][tag.name.codePointAt(0)! % 5];
  return <Icon size={size} color={tag.color} aria-hidden />;
}
export const MiniWave = memo(function MiniWave({
  pcm,
  start = 0,
  end = pcm.length,
  color = 'currentColor',
}: {
  pcm: Float32Array;
  start?: number;
  end?: number;
  color?: string;
}) {
  const data = peaks(pcm, start, end, 57);
  const max = Math.max(...data, 0.0001);
  const path = data.map((v) => v / max);
  return (
    <svg className="miniwave" viewBox="0 0 172 30" preserveAspectRatio="none" aria-hidden>
      <path
        d={Array.from(path, (v, i) => `M${1.5 + 3 * i} ${15 - (0.6 + v * 13)}v${1.2 + 26 * v}`).join(
          ' ',
        )}
        stroke={color}
        strokeWidth="1.65"
        strokeLinecap="round"
      />
    </svg>
  );
});
export function Tip({
  title,
  children,
  active,
  disabled,
  onClick,
  small = false,
}: {
  title: string;
  children: ReactNode;
  active?: boolean;
  disabled?: boolean;
  small?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      className={'icon ' + (active ? 'toggled ' : '') + (small ? 'small' : '')}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
