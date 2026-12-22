// Fits POLL_DIALS (js/polls.js) to the real polls by coordinate search:
//   PEAR_RAW=<dir> node tools/poll_fit/tune.mjs '{"rounds":2}'
// Fits on 2021-2024 and reports 2025-2026, which the search doesn't see.
// Put the values you keep into POLL_DIALS by hand.
const B = await import('./bench.mjs');
const P = await import('../../js/polls.js');
const D = P.POLL_DIALS;
const TRAIN = [2021, 2022, 2023, 2024], TEST = [2025, 2026];
const spec = JSON.parse(process.argv[2] || '{}');
Object.assign(D, spec.start || {});
const keys = spec.keys || Object.keys(D);
const fixed = { holdLosers: [0, 1] };
const score = ys => B.run(ys).mae;
let best = score(TRAIN);
console.log('start train', best.toFixed(3), 'test', score(TEST).toFixed(3));
for (let round = 0; round < (spec.rounds || 3); round++) {
  for (const k of keys) {
    const cands = fixed[k] || (k === "memory" ? [0.6, 0.7, 0.8, 0.85] : [0.5, 0.75, 1.33, 2]).map(f => D[k] * f).concat(D[k] === 0 ? [0.05, 0.2, 1] : []);
    for (const v of cands) {
      const old = D[k]; D[k] = +v.toFixed(4);
      const sc = score(TRAIN);
      if (sc < best - 1e-4) { best = sc; console.log('  ', k, old, '->', D[k], 'train', sc.toFixed(3)); } else D[k] = old;
    }
  }
  console.log('round', round, 'train', best.toFixed(3), 'test', score(TEST).toFixed(3), JSON.stringify(D));
}
