import assert from 'node:assert/strict';
import { parse } from '@yaltaan/schema';
import { applicationSchema, serverIssue } from '../pilot/form.ts';
import { submitLive } from '../pilot/live.ts';
import { fields, pathPattern, rules, type PilotPath } from '../pilot/model.ts';
import type { Placed } from '../pilot/replay.ts';
import { scenarios, type Scenario } from '../pilot/scenarios.ts';

export const possible = scenarios.filter((each) => !each.request);
export const answer = (scenario: Scenario): Placed[] =>
  scenario.server === 'accepted' ? [] : [serverIssue(scenario.server) as Placed];

function entered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(entered);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, v]) => v !== '' && v != null)
      .map(([k, v]) => [k, entered(v)]),
  );
}

const key = (code: string, path: PilotPath) => code + ' ' + JSON.stringify(path);

export function judge(scenario: Scenario, found: readonly Placed[], sent: readonly unknown[], page = false): void {
  const expected = scenario.issues.flatMap(({ rule, path }) => {
    if (page && fields[pathPattern(path)]?.identity) return [];
    const parent = path.slice(0, -1);
    return [key(rules[rule]!.code, page && fields[pathPattern(parent)]?.kind === 'choices' ? parent : path)];
  });
  assert.deepEqual(found.map((issue) => key(issue.code, issue.path)).sort(), expected.sort(), scenario.name);
  const blocked = scenario.issues.some((issue) => rules[issue.rule]!.source !== 'server');
  assert.equal(sent.length, blocked ? 0 : 1, scenario.name);
  if (!blocked) {
    const read = parse(applicationSchema, sent[0]);
    assert.ok(read.ok, scenario.name);
    const live = submitLive(scenario.values as Readonly<Record<string, unknown>>, () => 'accepted', scenario.today);
    assert.deepEqual(entered(read.value), entered(live.sent), scenario.name);
  }
}
