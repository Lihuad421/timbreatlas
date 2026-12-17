/**
 * Screen-space relaxation. Keep stored embeddings untouched and only make
 * neighboring marks easier to hit. An index keeps each pass near linear.
 */
export function spread(points: Record<string, [number, number]>, width: number, height: number) {
  const positions = Object.entries(points).map(([id, [x, y]]) => ({
    id,
    x: (0.08 + x * 0.84) * width,
    y: (0.11 + y * 0.8) * height,
  }));
  const step = Math.min(
    23,
    Math.max(10, Math.sqrt((width * height) / Math.max(positions.length, 1)) * 0.62),
  );
  for (let k = 0; k < 40; k++) {
    const cells = new Map<string, typeof positions>();
    for (const p of positions) {
      const col = Math.floor(p.x / step),
        row = Math.floor(p.y / step);
      for (let a = col - 1; a <= col + 1; a++)
        for (let b = row - 1; b <= row + 1; b++) {
          const bucket = cells.get(a + '/' + b);
          if (bucket)
            for (const q of bucket) {
              const dx = p.x - q.x,
                dy = p.y - q.y,
                d = Math.hypot(dx, dy);
              if (d >= step) continue;
              const amount = (step - d) * 0.48;
              const vx = amount * (d > 1e-6 ? dx / d : Math.cos(k)),
                vy = amount * (d > 1e-6 ? dy / d : Math.sin(k));
              p.x += vx;
              p.y += vy;
              q.x -= vx;
              q.y -= vy;
            }
        }
      const key = col + '/' + row;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key)!.push(p);
    }
    for (const p of positions) {
      p.x = Math.max(12, Math.min(width - 12, p.x));
      p.y = Math.max(40, Math.min(height - 12, p.y));
    }
  }
  return Object.fromEntries(positions.map((p) => [p.id, [(100 * p.x) / width, (100 * p.y) / height]]));
}
