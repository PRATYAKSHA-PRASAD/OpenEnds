import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { archivedTask } from '../lib/forks.mts';

const evidence = JSON.parse(
  await readFile(new URL('../submission/evidence.json', import.meta.url), 'utf8'),
);
test('published examples retain sources, plan decisions and measured request counts', () => {
  assert.equal(evidence.length, 3);
  for (const run of evidence) {
    assert.equal(run.task.title, run.plan.at(-1).title);
    assert.equal(run.task.link, run.plan.at(-1).link);
    assert.ok(run.calls > 0 && run.calls <= (run.target ? 22 : 12));
    assert.equal(
      run.requests,
      run.events.filter((event: { ms?: number }) => event.ms !== undefined).length,
    );
    assert.ok(run.requests <= (run.target ? 55 : 40));
    assert.ok(run.checks.every((item: { link: string }) => item.link.startsWith('https://')));
  }
});
test('BERT evidence includes the paper title, a source line and the archived decision', () => {
  const bert = evidence[0];
  const mention = bert.checks.find((c: { label: string }) => c.label === 'Paper and code link');
  assert.equal(mention.value, 'README mentions this paper');
  assert.equal(mention.source, 'Produck · github');
  assert.ok(mention.link.endsWith('#L' + mention.line));
  assert.ok(mention.excerpt.includes('BERT: Pre-training of Deep Bidirectional Transformers'));
  assert.equal(bert.forks.length, 3);
  assert.deepEqual(archivedTask('https://github.com/' + bert.repo, bert.forks, true), bert.task);
});
test('the unresolved example retains the upstream error and successful GitHub lookup', () => {
  const run = evidence[2];
  assert.ok(run.events.some((e: { outcome: string }) => e.outcome === 'Upstream HTTP 404'));
  assert.ok(
    run.events.some(
      (e: { label: string; outcome: string }) =>
        e.label === 'repo' && e.outcome === 'Validated via Produck',
    ),
  );
  assert.match(run.task.title, /incomplete/i);
});

test('the recorded Transformers run vetoes #52527 from the original post', () => {
  const run = evidence[1];
  const check = run.checks.find((c: { label: string }) => c.label === 'Issue #52527');
  assert.equal(check.value, 'Possible claim in description');
  assert.equal(check.link, 'https://github.com/huggingface/transformers/issues/52527');
  assert.equal(run.task.title, 'Audit the setup instructions');
  assert.ok(!run.events.some((e: { label: string }) => e.label === 'Review #52527'));
});
test('the recorded BERT plan covers each unresolved result check', () => {
  const { target, repro, plan } = evidence[0];
  assert.match(target, /SQuAD 1\.1 Test F1 93\.2/);
  assert.equal(repro.rows.length, 8);
  assert.ok(repro.inspected.some((f: { path: string }) => f.path === 'run_squad.py'));
  for (const row of repro.rows) {
    if (row.missing.length) assert.ok(plan.some((p: { title: string }) => p.title === row.step));
    if (row.status === 'Found') assert.ok(row.evidence.length);
    assert.ok(row.evidence.every((e: { link: string }) => !e.link.endsWith('#L916')));
  }
});

test('offline examples distinguish the two publications from an unresolved DOI', () => {
  assert.ok(evidence[0].paper.title.includes('BERT') && evidence[0].project.archived);
  assert.ok(evidence[1].paper.title.includes('Transformers') && !evidence[1].project.archived);
  assert.equal(evidence[2].paper, null);
  assert.equal(new Set(evidence.map((run: { date: string }) => run.date)).size, 3);
});
