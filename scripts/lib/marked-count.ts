// Counts what a process of Node does between two marks. A mark is a call of `os.getPriority`, whose function Callgrind
// is told to stop at: it then writes what it counted since the last one. One process gives as many counts as it makes
// pairs of marks, where a process for each would spend its time starting Node.
//
// Only the thread of the marks is counted: Node compiles the WebAssembly of its own start on other threads, at a moment
// that the load of the machine decides, and one call out of ten was then charged for millions of instructions of it.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { callgrindTotal, v8Flags } from './perf-count.ts';

const MARK = 'node::os::GetPriority*';

export interface MarkedRun {
  readonly stdout: string;
  /** The instructions between the marks of each pair, in their order. */
  readonly counts: readonly number[];
}

/** Runs Node in `cwd` with `args`, its flags first, and counts between each two marks. Rejects when it fails. */
export async function countMarked(cwd: string, args: readonly string[]): Promise<MarkedRun> {
  const profiles = fs.mkdtempSync(path.join(os.tmpdir(), 'yaltaan-marked-'));
  try {
    const callgrind = [
      '--tool=callgrind',
      '--separate-threads=yes',
      '--dump-line=no',
      `--dump-before=${MARK}`,
      `--callgrind-out-file=${path.join(profiles, 'count')}`,
      process.execPath,
      ...v8Flags(0),
      ...args,
    ];
    const { status, stdout, stderr } = await new Promise<{ status: number | null; stdout: string; stderr: string }>(
      (resolve, reject) => {
        const child = spawn('valgrind', callgrind, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
        const output = { stdout: '', stderr: '' };
        child.stdout.on('data', (chunk: Buffer) => (output.stdout += chunk.toString()));
        child.stderr.on('data', (chunk: Buffer) => (output.stderr += chunk.toString()));
        child.on('error', reject);
        child.on('close', (code) => resolve({ status: code, ...output }));
      },
    );
    if (status !== 0) {
      throw new Error(`the counted process exited with ${String(status)}:\n${stderr.slice(-2000)}`);
    }
    const marks = fs.readdirSync(profiles).filter((name) => /^count\.\d+-01$/.test(name)).length;
    if (marks === 0 || marks % 2 !== 0) {
      throw new Error(`${marks} marks, where each count takes two: Callgrind does not see ${MARK} in this Node`);
    }
    // The profile that the second mark of a pair writes holds what ran between them.
    const counts = Array.from({ length: marks / 2 }, (_, index) =>
      callgrindTotal(fs.readFileSync(path.join(profiles, `count.${String(2 * index + 2)}-01`), 'utf8')),
    );
    return { stdout, counts };
  } finally {
    fs.rmSync(profiles, { recursive: true, force: true });
  }
}
