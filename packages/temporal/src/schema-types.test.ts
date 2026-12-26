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
        import { temporalCodec, type TemporalCodec } from '@yaltaan/temporal/schema';
        export const day = temporalCodec('PlainDate', s);
        export const form = s.object({ day });
        export const read = s.decode(form, {});
        export const written = s.encode(form, {});
        const named: TemporalCodec<s.Codec<string, string> & s.Leaf<string, string>, Temporal.PlainDate> = day;
        const partial: { day?: Temporal.PlainDate } = {} as s.InferOutput<ReturnType<typeof partialOf>>;
        const partialOf = () => s.deepPartial(s.object({ day: named }));
        export const later = new Temporal.Interval().a;
        const output: s.Codec<string, Temporal.PlainDate> & s.Leaf<string, Temporal.PlainDate> = day;
        // @ts-expect-error a date has no time of day
        const wrong: s.Codec<string, Temporal.PlainDateTime> = day;
        // @ts-expect-error a class that these types may gain has no text here
        temporalCodec('Interval', s);
      `;
      writeFileSync(path.join(dir, 'field.mts'), source);
      // The types of a later platform.
      writeFileSync(path.join(dir, 'later.d.ts'), 'declare namespace Temporal { class Interval { readonly a: 1 } }');
      const args = ['--ignoreConfig', '--strict', '--module', 'nodenext', '--declaration', '--emitDeclarationOnly'];
      const result = spawnSync(process.execPath, [bin, ...args, 'field.mts', 'later.d.ts'], {
        cwd: dir,
        encoding: 'utf8',
      });
      assert.equal(result.status, 0, result.stdout + result.stderr);
      const text = readFileSync(path.join(dir, 'field.d.mts'), 'utf8');
      assert.ok(text.includes('Temporal.PlainDate'));
      assert.ok(!text.includes('/dist/'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
