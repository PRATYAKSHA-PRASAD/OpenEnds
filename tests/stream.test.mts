import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInput, investigate } from '../lib/investigate.mts';
import type { Row } from '../lib/router.mts';

const input = parseInput({ doi: '10.1234/abc', repo: 'org/test' });
const router = (records: Row) =>
  ({
    read: async (op: string) => (records[op] ? { via: 'fixture', data: records[op] } : null),
    count: () => 0,
    requests: () => 0,
    note: () => {},
  }) as unknown as Parameters<typeof investigate>[1];

test('partial findings arrive in order and match the final report', async () => {
  const parts: Row[] = [];
  const report = await investigate(
    input,
    router({ repo: { archived: true, full_name: 'org/test' }, forks: [] }),
    (p) => parts.push(structuredClone(p)),
  );
  assert.deepEqual(Object.keys(parts[0]), ['paper', 'project', 'repo']);
  assert.ok(!('repro' in parts[0]));
  assert.deepEqual(parts.at(-1)!.repro, report.repro);
});
test('a missing repository streams an unresolved state, never an invented one', async () => {
  const parts: Row[] = [];
  await investigate(input, router({}), (p) => parts.push(p));
  assert.equal(parts[0].project, null);
  assert.equal(parts[0].paper, null);
});
