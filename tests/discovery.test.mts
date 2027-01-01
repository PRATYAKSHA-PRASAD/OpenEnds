import test from 'node:test';
import assert from 'node:assert/strict';
import { paperId, suggest, knownRepo } from '../lib/discovery.mts';
import { githubAccess } from '../lib/router.mts';
test('arXiv links normalize version and PDF suffix', () => {
  for (const s of [
    'arXiv:1810.04805',
    'https://arxiv.org/abs/1810.04805v2',
    'https://arxiv.org/pdf/1810.04805v2.pdf?x=3',
  ])
    assert.equal(knownRepo(paperId(s)), 'google-research/bert');
  assert.equal(knownRepo(paperId('https://doi.org/10.18653/V1/N19-1423')), 'google-research/bert');
  assert.equal(knownRepo(paperId('https://arxiv.org.invalid/abs/1810.04805')), undefined);
});
test('repository discovery respects opt-in and excludes private results', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return Response.json({
      items: [
        { private: false, full_name: 'team/code' },
        { private: true, full_name: 'team/private' },
      ],
    });
  });
  assert.deepEqual((await suggest('10.1000/123', false, githubAccess())).repos, []);
  assert.equal(calls, 0);
  assert.deepEqual((await suggest('10.1000/123', true, githubAccess())).repos, ['team/code']);
});
