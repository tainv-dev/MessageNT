// The clip paths of a piece of cloth that falls over a window of this size. Slant and creases
// differ every time. First path: nothing is covered. Last one: everything is.
function curtain(width, height, random = Math.random) {
  const { sin, cos, hypot, PI } = Math;
  const angle = (random() - 0.5) * 1.1; // up to about 30 degrees off straight down
  const reach = hypot(width, height) / 2;
  // [creases along the edge, depth in px, start, how far they travel meanwhile]
  const creases = [[1.5, 38], [4, 20], [9, 9]].map(([n, depth]) =>
    [n * (0.7 + random() * 0.6), depth * (0.7 + random() * 0.6), random() * 2 * PI, (random() - 0.5) * 5]);
  const depth = creases.reduce((sum, c) => sum + c[1], 0);
  const at = (along, down) => {
    const x = width / 2 + along * cos(angle) - down * sin(angle);
    const y = height / 2 + along * sin(angle) + down * cos(angle);
    return `${x.toFixed(1)}px ${y.toFixed(1)}px`;
  };
  const POINTS = 72;
  const STEPS = 30;
  return Array.from({ length: STEPS + 1 }, (_, step) => {
    const t = step / STEPS;
    const eased = t * t * (3 - 2 * t);
    const fall = -(reach + depth) + 2 * (reach + depth) * eased;
    const edge = Array.from({ length: POINTS + 1 }, (_, i) => {
      const u = i / POINTS;
      const wave = creases.reduce((sum, [n, d, start, travel]) => sum + d * sin(2 * PI * n * u + start + travel * t), 0);
      return at((2 * u - 1) * reach, fall + wave);
    });
    const top = -(reach + 2 * depth);
    return `polygon(${[at(-reach, top), ...edge, at(reach, top)].join(", ")})`;
  });
}
