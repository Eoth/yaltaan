// The parts of Node's globals the tests use, for the engines without them: an environment with nothing in it, the time
// the processor spent, a clock, and the next turn of the event loop. Beyond them, a use of `process` needs Node.
import { lacks, offer } from './needs.ts';
import { later } from './runner.ts';

interface Usage {
  readonly user: number;
  readonly system: number;
}

const given = (globalThis as { readonly process?: { cpuUsage?(since?: Usage): Usage } }).process;

/**
 * The time the processor spent, which a page is never told. Its clock would stand in badly: on a loaded machine, a cost
 * in proportion to the text read thirty times as long for a text eight times as long.
 */
const cpuUsage = (since?: Usage): Usage => given?.cpuUsage?.(since) ?? lacks('process.cpuUsage');

export const process = offer('node:process', {
  env: {},
  cpuUsage,
  hrtime: { bigint: () => BigInt(Math.round(performance.now() * 1e6)) },
});

export const setImmediate = later;
