/** Python 3 round(): half to even. ndigits=0 returns a Number (possibly non-int, like Python's float round). */

export function pyRound(x, ndigits = 0) {
  if (x == null || Number.isNaN(x)) return x;
  if (ndigits === 0) {
    // Match Python round(x) → int (as Number).
    const sign = x < 0 ? -1 : 1;
    const abs = Math.abs(x);
    const floor = Math.floor(abs);
    const frac = abs - floor;
    let n;
    if (frac > 0.5) n = floor + 1;
    else if (frac < 0.5) n = floor;
    else n = floor % 2 === 0 ? floor : floor + 1;
    return sign * n;
  }
  const p = 10 ** ndigits;
  // Scale, then round-half-even. Correct for binary float noise around *.5
  const y = x * p;
  const sign = y < 0 ? -1 : 1;
  const abs = Math.abs(y);
  const nearest = Math.round(abs); // half away from 0 for positives… we override .5
  const floor = Math.floor(abs);
  const frac = abs - floor;
  const eps = 1e-10;
  let n;
  if (frac > 0.5 + eps) n = floor + 1;
  else if (frac < 0.5 - eps) n = floor;
  else if (Math.abs(frac - 0.5) <= eps) n = floor % 2 === 0 ? floor : floor + 1;
  else n = nearest;
  return sign * n / p;
}

export function pyMod(a, n) {
  return ((a % n) + n) % n;
}
