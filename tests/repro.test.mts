import test from 'node:test';
import assert from 'node:assert/strict';
import { assess, makePlan, decodeFile, selectFiles } from '../lib/repro.mts';
import { parseInput } from '../lib/investigate.mts';
import { unwrap } from '../lib/router.mts';

const input = parseInput({
  doi: '10.1234/xyz',
  repo: 'org/repo',
  target: 'Table 2 SQuAD 1.1 Test F1 93.2',
});
const doc = (text: string) => ({
  size: Buffer.byteLength(text),
  encoding: 'base64',
  content: Buffer.from(text).toString('base64'),
  html_url: 'https://github.com/org/repo/blob/main/README.md',
});
const sha = 'b'.repeat(40);
const file = (path: string) => ({ sha, path, type: 'blob', size: 104, mode: '100644' });
async function inspect(text: string, path: string, source: string) {
  return assess(
    input,
    { default_branch: 'main' },
    { via: 'fixture', data: doc(text) },
    null,
    async (op) => ({ via: 'fixture', data: op === 'tree' ? { tree: [file(path)] } : doc(source) }),
    () => {},
  );
}
test('a link to weights and a command are separate from a verified result', async () => {
  const r = await inspect(
    'SQuAD 1.1 test split\npython run_squad.py\nhttps://example.org/bert_model.zip\n--seed 42\n--learning_rate 0.001\nGPU memory 16 GB',
    'eval.py',
    'def f1_score(a,b):',
  );
  const byName = Object.fromEntries(r.rows.map((v) => [v.label, v]));
  assert.equal(r.rows.length, 8);
  for (const name of [
    'Dataset and split',
    'Model weights',
    'Run command',
    'Settings',
    'Metric',
    'Hardware',
  ]) {
    assert.equal(byName[name].status, 'Found', name);
    assert.ok(
      byName[name].evidence.every((e: { link: string }) =>
        e.link.startsWith('https://github.com/org/repo/blob/main/'),
      ),
    );
  }
  assert.equal(byName.Dependencies.status, "Couldn't check");
  assert.equal(byName.Metric.evidence[0].path, 'eval.py');
});
test('missing test split and wrong scoring function stay unresolved', async () => {
  const r = await inspect(
    'SQuAD 1.1 validation set',
    'eval.py',
    'def accuracy_score(predictions):',
  );
  assert.deepEqual(r.rows.find((v) => v.label === 'Dataset and split')?.missing, [
    'test or validation split',
  ]);
  assert.equal(r.rows.find((v) => v.label === 'Metric')?.status, 'Not found in inspected files');
  const plan = makePlan(
    { hours: 1, hardware: 'CPU', paper: {}, task: { title: 'Inspect original' }, repro: r },
    'Verify',
  );
  assert.ok(plan[0].title.includes('test split'));
  assert.equal(
    plan.reduce((n, m) => n + m.minutes, 0),
    60,
  );
});
test('a lower bound is not an exact pin', async () => {
  for (const [text, expected] of [
    ['numpy>=1.20', 'Not found in inspected files'],
    ['numpy==1.20.1', 'Found'],
  ]) {
    const r = await inspect('Example', 'requirements.txt', text);
    assert.equal(r.rows.find((v) => v.label === 'Dependencies')?.status, expected);
  }
});
test('missing target avoids extra calls and unreadable files are not negative evidence', async () => {
  const r = await assess(
    { ...input, target: '' },
    { default_branch: 'main' },
    null,
    null,
    async () => {
      throw Error('unexpected');
    },
    () => {},
  );
  assert.ok(r.rows.every((v) => v.status === "Couldn't check"));
  assert.equal(decodeFile({ ...doc('x'), size: 5 }), undefined);
  assert.throws(() => parseInput({ ...input, target: 'x'.repeat(181) }));
});
test('sample excludes symlinks, oversized and unrelated files and validates blob identity', () => {
  assert.equal(
    selectFiles([
      { ...file('requirements.txt'), mode: '120000' },
      { ...file('run.py'), size: 1e7 },
      file('photo.png'),
    ]).length,
    0,
  );
  const blob = {
    ...doc('foo'),
    sha,
    url: 'https://api.github.com/repos/org/repo/git/blobs/' + sha,
  };
  assert.equal(unwrap(blob, 'blob', 'org/repo/' + sha), blob);
  assert.equal(unwrap(blob, 'blob', 'other/repo/' + sha), undefined);
});

test('pretraining settings do not establish the SQuAD seed or the ensemble checkpoint', async () => {
  const r = await assess(
    { ...input, target: 'SQuAD 1.1 ensemble Test F1 93.2' },
    undefined,
    {
      via: 'fixture',
      data: doc(
        '### SQuAD 1.1\n--train_batch_size=12\n### Pretraining\n--seed=123\nhttps://example.org/weights.pt',
      ),
    },
    null,
    async () => null,
    () => {},
  );
  assert.deepEqual(r.rows.find((v) => v.label === 'Settings')?.missing, ['seed value']);
  assert.deepEqual(r.rows.find((v) => v.label === 'Model weights')?.missing, ['checkpoint link']);
});

test('a different SQuAD version and an unrelated task script cannot fill target gaps', async () => {
  const r = await inspect(
    '### SQuAD 1.10\ntest split\npython run_squad.py\n--seed=5',
    'run_mnli.py',
    'def f1_score(predictions):',
  );
  for (const label of ['Dataset and split', 'Run command', 'Settings', 'Metric']) {
    assert.notEqual(r.rows.find((v) => v.label === label)?.status, 'Found', label);
  }
});

async function reviewText(target: string, text: string) {
  const result = await assess(
    { ...input, target },
    undefined,
    { via: 'fixture', data: doc(text) },
    null,
    async () => null,
    () => {},
  );
  return Object.fromEntries(result.rows.map((row) => [row.label, row]));
}
test('recognizes dataset aliases and preserves the source line', async () => {
  for (const [target, heading] of [
    ['WMT14', 'WMT 14'],
    ['COCO 2017', 'MS COCO 2017'],
    ['WikiText-103', 'WikiText 103'],
    ['MultiNLI v1.0', 'MNLI 1.0'],
    ['Fashion-MNIST v1', 'fashion_mnist v1'],
    ['AG News v2', 'AG_NEWS v2'],
    ['LibriSpeech v2', 'LibriSpeech v2'],
    ['SuperGLUE v2', 'SuperGLUE 2'],
  ]) {
    const row = (await reviewText(target + ' Test accuracy', '## ' + heading + '\ntest split'))[
      'Dataset and split'
    ];
    assert.equal(row.status, 'Found', target);
    assert.ok(row.evidence.at(-1)!.link.endsWith('#L2'));
  }
});
test('similar dataset names and integer variants do not leak evidence', async () => {
  for (const [target, other] of [
    ['MNIST', 'Fashion-MNIST'],
    ['GLUE', 'SuperGLUE'],
    ['CIFAR-10', 'CIFAR-100'],
    ['WikiText-2', 'WikiText-103'],
    ['SQuAD 1.1', 'SQuAD 2.0 (library 1.1)'],
  ]) {
    const rows = await reviewText(
      target + ' Test accuracy',
      '## ' + other + '\ntest split\n--seed 23\n--epochs 4\npython train.py',
    );
    assert.deepEqual(rows.Settings.evidence, [], target);
    assert.deepEqual(rows['Dataset and split'].evidence, [], target);
    assert.deepEqual(rows['Run command'].evidence, [], target);
  }
});
test('negative statements and validation-only evidence cannot fill a test gap', async () => {
  for (const text of [
    'No test split available',
    'test set is unavailable',
    'validation split for the test benchmark',
    'test split not provided',
  ]) {
    const rows = await reviewText('SQuAD 1.1 Test F1', '## SQuAD 1.1\n' + text);
    assert.deepEqual(rows['Dataset and split'].missing, ['test or validation split'], text);
  }
});
test('a generic heading accepts an explicit matching version in the body', async () => {
  const rows = await reviewText('SQuAD 1.1 Test F1', '## SQuAD\nSQuAD v1.1\ntest split');
  assert.equal(rows['Dataset and split'].status, 'Found');
});

test('a nested section for another benchmark cannot supply a split or a seed', async () => {
  const rows = await reviewText(
    'MNIST v1 Test accuracy',
    '## MNIST v1\n### Fashion-MNIST v1\ntest set\n--seed 42\n--epochs 8\n### Evaluation\npython run_mnist.py',
  );
  assert.deepEqual(rows['Dataset and split'].missing, ['test or validation split']);
  assert.deepEqual(rows.Settings.evidence, []);
  assert.equal(rows['Run command'].status, 'Found');
});
test('a requested validation split cannot be satisfied by a test set', async () => {
  const rows = await reviewText('SQuAD 1.1 validation F1', '## SQuAD 1.1\ntest set');
  assert.deepEqual(rows['Dataset and split'].missing, ['test or validation split']);
});
test('multiple unheaded versions do not share the last split', async () => {
  const rows = await reviewText('SQuAD 1.1 Test F1', 'SQuAD 1.1\nSQuAD 2.0\ntest split');
  assert.deepEqual(rows['Dataset and split'].missing, ['test or validation split']);
});

test('checkpoint filenames and section headings must agree with the dataset', async () => {
  const rows = await reviewText(
    'MNIST v1 Test accuracy',
    '## Fashion-MNIST v1\nhttps://example.org/weights.pt\n## MNIST v1\nhttps://example.org/fashion_mnist.pt\nhttps://example.org/mnist.pt',
  );
  assert.ok(rows['Model weights'].evidence[0].link.endsWith('#L5'));
});
test('a checkpoint extension inside a document name cannot establish downloadable weights', async () => {
  const rows = await reviewText('MNIST Test accuracy', '## MNIST\nhttps://example.org/model.pt.md');
  assert.equal(rows['Model weights'].status, 'Not found in inspected files');
});
test('a metric name in a comment cannot turn accuracy into F1', async () => {
  const r = await inspect(
    'SQuAD 1.1 test split',
    'eval.py',
    'def accuracy_score(predictions): # F1 later',
  );
  assert.equal(r.rows.find((v) => v.label === 'Metric')?.status, 'Not found in inspected files');
});
