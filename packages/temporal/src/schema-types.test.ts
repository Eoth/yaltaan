import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { findCompilers } from '../../../scripts/type-cost.ts';

for (const { bin, version } of findCompilers()) {
  test(`TypeScript ${version} can name a Temporal field and its parent in a declaration`, () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'temporal-types-'));
    try {
      symlinkSync(
        path.resolve(import.meta.dirname, '../../../node_modules'),
        path.join(dir, 'node_modules'),
        'junction',
      );
      const source = `
        import * as s from '@yaltaan/schema';
        import { temporalCodec } from '@yaltaan/temporal/schema';
        export const day = temporalCodec('PlainDate', s);
        export const form = s.object({ day });
        export const read = s.decode(form, {});
        export const written = s.encode(form, {});
        const output: s.Codec<string, Temporal.PlainDate> & s.Leaf<string, Temporal.PlainDate> = day;
        // @ts-expect-error a date has no time of day
        const wrong: s.Codec<string, Temporal.PlainDateTime> = day;
      `;
      writeFileSync(path.join(dir, 'field.mts'), source);
      const args = ['--ignoreConfig', '--strict', '--module', 'nodenext', '--declaration', '--emitDeclarationOnly'];
      const result = spawnSync(process.execPath, [bin, ...args, 'field.mts'], { cwd: dir, encoding: 'utf8' });
      assert.equal(result.status, 0, result.stdout + result.stderr);
      const text = readFileSync(path.join(dir, 'field.d.mts'), 'utf8');
      assert.ok(text.includes('Temporal.PlainDate'));
      assert.ok(!text.includes('/dist/'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
