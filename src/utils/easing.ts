export function easeOutQuad(t: number): number {
  return t * (2 - t)
}

// The time at which easeOutQuad reaches `progress`.
export function easeOutQuadInverse(progress: number): number {
  return 1 - Math.sqrt(1 - Math.min(1, Math.max(0, progress)))
}
