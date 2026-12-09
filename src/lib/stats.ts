export function crossSectionalPercentile(value: number, population: number[]): number | null {
  const xs = population.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!xs.length || !Number.isFinite(value)) return null;
  let below = 0;
  for (const x of xs) if (x <= value) below += 1;
  return (below / xs.length) * 100;
}
