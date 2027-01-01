// A local process has one shared provider budget. No client IP or identifiers are stored.
export function rollingLimit(max: number, windowMs: number) {
  const accepted: number[] = [];
  return (now = Date.now()) => {
    while (accepted.length && accepted[0] <= now - windowMs) accepted.shift();
    if (accepted.length >= max) return Math.ceil((accepted[0] + windowMs - now) / 1000);
    accepted.push(now);
    return 0;
  };
}
