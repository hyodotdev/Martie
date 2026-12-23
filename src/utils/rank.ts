/** Equal scores share a rank, as on the My tab. */
export function rankPositions(scores: readonly number[]): number[] {
  const positions: number[] = [];
  scores.forEach((score, i) => {
    positions.push(i > 0 && score === scores[i - 1] ? positions[i - 1] : i + 1);
  });
  return positions;
}
