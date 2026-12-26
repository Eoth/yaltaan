// Loaded before a test file that a campaign runs (scripts/fuzz.ts): every property of fast-check draws many more inputs
// than on a commit, from a seed of the campaign, whatever the ones its test asks for. The clocks stand still, as for
// the faults (mutation-preload.ts): a test that bounds a time says nothing beside others.
import { registerHooks } from 'node:module';

/** What the campaign gives a run, in its environment: the seed, and by how much to multiply the draws. */
export const SEED = 'YALTAAN_FUZZ_SEED';
export const FACTOR = 'YALTAAN_FUZZ_FACTOR';

const WRAPPED = 'yaltaan-fuzz:fast-check';
const real = import.meta.resolve('fast-check');

// Each property its own seed, by its rank in the file: two that draw alike would otherwise draw the same.
const source = `
import real from ${JSON.stringify(real)};
export * from ${JSON.stringify(real)};
const seed = Number(process.env.${SEED});
const factor = Number(process.env.${FACTOR});
let rank = 0;
export const assert = (property, { numRuns = 100, path, examples, ...asked } = {}) => {
  rank += 1;
  const drawn = Math.imul(seed ^ Math.imul(rank, 0x9e3779b1), 0x85ebca6b) | 0;
  return real.assert(property, { ...asked, examples, seed: drawn, numRuns: numRuns * factor });
};
// A sample asked by its seed, as the programs that TypeScript judges, takes one of the campaign, not more inputs.
export const sample = (arbitrary, asked) =>
  real.sample(arbitrary, asked?.seed === undefined ? asked : { ...asked, seed: Math.imul(seed, 0x85ebca6b) | 0 });
export default { ...real, assert, sample };
`;

if (process.env[SEED] !== undefined) {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      return specifier === 'fast-check' && context.parentURL !== WRAPPED
        ? { url: WRAPPED, format: 'module', shortCircuit: true }
        : nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      return url === WRAPPED ? { format: 'module', source, shortCircuit: true } : nextLoad(url, context);
    },
  });
  performance.now = () => 0;
  process.hrtime.bigint = () => 0n;
}
