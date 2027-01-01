import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseInput,
  investigate,
  chooseTask,
  reviewDiscussion,
  descriptionRisk,
} from '../lib/investigate.mts';
import { createRouter, unwrap, type Row } from '../lib/router.mts';

const input = parseInput({
  doi: 'https://doi.org/10.1234/abc',
  repo: 'https://github.com/org/test.git',
  hours: 6,
  hardware: 'GPU',
  idea: 'text classification',
});
test('normalize URLs and reject bad identifiers and resource limits', () => {
  assert.equal(input.repo, 'org/test');
  assert.equal(input.doi, '10.1234/abc');
  for (const patch of [
    { repo: 'org/..' },
    { doi: 'bad' },
    { hours: 0 },
    { repo: 'other.com/name/repo' },
    { idea: 'a'.repeat(151) },
  ])
    assert.throws(() => parseInput({ ...input, ...patch }));
});
test('match only requested public identities and verified references', () => {
  assert.equal(unwrap({ private: true, full_name: input.repo }, 'repo', input.repo), undefined);
  assert.equal(unwrap({ doi: '10.1234/other', title: 'Hi' }, 'paper', input.doi), undefined);
  const work = {
    title: 'Later',
    id: 'https://openalex.org/W2',
    referenced_works: ['https://openalex.org/W1'],
  };
  assert.deepEqual(unwrap({ results: [work] }, 'citing', work.referenced_works[0]), [work]);
  assert.equal(unwrap({ results: [work] }, 'citing', 'https://openalex.org/W3'), undefined);
});
test('assigned, overlapping and locked issues are excluded', () => {
  const i = {
    body: 'The evaluation example fails.',
    title: 'Update evaluation scripts',
    state: 'open',
    number: 7,
  };
  for (const p of [{ body: 'Closes #7' }, { title: i.title }])
    assert.equal(chooseTask([i], [p]), undefined);
  assert.equal(
    chooseTask(
      [
        { ...i, locked: true },
        { ...i, assignees: [{}] },
        { ...i, pull_request: {} },
      ],
      [],
    ),
    undefined,
  );
  assert.equal(chooseTask([i], []), i);
});
function fixture(records: Row) {
  const calls: string[] = [];
  const router = {
    read: async (op: string) => {
      calls.push(op);
      return records[op] ? { via: 'fixture', data: records[op] } : null;
    },
    count: () => calls.length,
    requests: () => calls.length,
    note: () => {},
  };
  return { router: router as unknown as ReturnType<typeof createRouter>, calls };
}
test('archive changes route and preserves original without endorsing fork', async () => {
  const { router, calls } = fixture({
    repo: { archived: true, full_name: input.repo },
    forks: [{ archived: false, pushed_at: '2026-01-01', full_name: 'new/test' }],
  });
  const r = await investigate(input, router);
  assert.ok(calls.includes('forks') && !calls.includes('issues') && !calls.includes('citing'));
  assert.equal(r.repo, input.repo);
  assert.match(r.task.title, /incomplete/);
  assert.equal(r.paper, null);
  assert.equal(
    r.plan.reduce((n: number, m: { minutes: number }) => n + m.minutes, 0),
    360,
  );
});
test('missing PR evidence blocks issue selection and dated works are deduplicated', async () => {
  const later = { title: 'A', publication_date: '2025-02-01', id: 'W2' };
  const { router, calls } = fixture({
    repo: { archived: false },
    paper: { id: 'https://openalex.org/W1', publication_date: '2024-01-01' },
    citing: [later, later, { ...later, id: 'W3', publication_date: '2023-01-01' }],
    issues: [{ state: 'open', number: 2, title: 'docs' }],
  });
  const r = await investigate(input, router);
  assert.ok(!calls.includes('forks') && calls.includes('pulls'));
  assert.match(r.task.title, /Audit/);
  assert.equal(r.citations!.works.length, 1);
});
test('no implicit fallback or credential in activity on failure', async (t) => {
  const events: Row[] = [];
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: 'fixture_secret_123' }, { status: 401 }),
  );
  const router = createRouter(
    'fixture_secret_123',
    false,
    (e) => events.push(e),
    new AbortController().signal,
  );
  assert.equal(await router.read('repo', input.repo), null);
  assert.equal(router.requests(), 1);
  assert.equal(router.count(), 0);
  assert.ok(!JSON.stringify(events).includes('fixture_secret'));
});
test('reject missing route parameters before calling a provider', async (t) => {
  const route = {
    providerId: 'github',
    method: 'GET',
    path: '/repos/{owner}/{repo}',
    routeId: '1',
  };
  t.mock.method(globalThis, 'fetch', async (url: string) =>
    Response.json(url.endsWith('/search') ? { candidates: [route] } : route),
  );
  const router = createRouter('fixture', false, () => {}, new AbortController().signal);
  assert.equal(await router.read('repo', input.repo), null);
  assert.equal(router.count(), 0);
});

test('managed GitHub denial stays unresolved unless direct access is explicit', async (t) => {
  const route = {
    providerId: 'github',
    method: 'GET',
    path: '/repos/{owner}/{repo}/forks',
    routeId: 'forks',
    auth_policy: 'managed',
    schema: { parameters: ['owner', 'repo'].map((name) => ({ in: 'path', name, required: true })) },
  };
  let direct = 0;
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    if (url.startsWith('https://api.github.com/')) {
      assert.equal(new Headers(options.headers).has('authorization'), false);
      direct++;
      return Response.json([]);
    }
    if (url.endsWith('/call'))
      return Response.json({ error: 'unauthenticated_access' }, { status: 401 });
    return Response.json(url.endsWith('/search') ? { candidates: [route] } : route);
  });
  for (const allow of [false, true]) {
    const events: Row[] = [];
    const router = createRouter(
      'fixture',
      allow,
      (e) => events.push(e),
      new AbortController().signal,
    );
    const result = await router.read('forks', 'org/test');
    assert.equal(result?.via, allow ? 'Direct · GitHub' : undefined);
    assert.equal(direct, Number(allow));
    assert.ok(events.some((e) => e.outcome === 'managed'));
    assert.ok(events.some((e) => String(e.outcome).includes('401')));
  }
});

test('discussion gates catch deferred work, claims, linked PRs and incomplete pages', () => {
  const comment = (body: string) => ({ event: 'commented', body });
  assert.equal(reviewDiscussion([comment("Let's wait for the shared fix.")], 1), 'Work deferred');
  assert.equal(reviewDiscussion([comment('Could you assign it to me?')], 1), 'Possible claim');
  assert.equal(
    reviewDiscussion([{ event: 'cross-referenced', source: { issue: { pull_request: {} } } }], 0),
    'Linked work',
  );
  assert.equal(reviewDiscussion([], 2), 'Needs review');
  assert.equal(reviewDiscussion(Array(100).fill(comment('OK')), 100), 'Needs review');
  assert.equal(reviewDiscussion([], 0), 'No overlap detected in sample');
});
test('skip a deferred issue and inspect the next candidate', async () => {
  const issues = [2, 1].map((number) => ({
    state: 'open',
    number,
    title: 'Improve docs',
    body: 'Missing manual.',
    comments: 1,
    html_url: 'https://github.com/org/test/issues/' + number,
  }));
  const { router } = fixture({ repo: { archived: false }, issues, pulls: [] });
  const read = router.read;
  const r = await investigate(input, {
    ...router,
    read: (async (op: string, id: string) =>
      op === 'timeline'
        ? {
            via: 'fixture',
            data: [{ event: 'commented', body: id.endsWith('/2') ? 'Hold off' : 'Thanks' }],
          }
        : read(op as Parameters<typeof read>[0], id)) as typeof router.read,
  });
  assert.match(r.task.title, /^#1 /);
  assert.ok(r.checks.some((c: Row) => c.value === 'Work deferred'));
});
test('an unreadable comment cannot clear an issue for work', () => {
  assert.equal(reviewDiscussion([{ event: 'commented', body: null }], 1), 'Needs review');
  assert.equal(reviewDiscussion([{ event: 'commented', body: '  ' }], 1), 'Needs review');
});
test('missing publication dates leave chronology unresolved but retain topic matches', async () => {
  const { router, calls } = fixture({
    paper: { title: 'Undated', id: 'https://openalex.org/W1' },
    related: [{ id: 'W2', title: 'A' }],
  });
  const r = await investigate(input, router);
  assert.equal(r.citations, null);
  assert.match(r.citationNote!, /publication date/);
  assert.ok(!calls.includes('citing'));
  assert.equal(r.related!.works.length, 1);
});
test('an empty metadata field is not evidence of an empty timeline', () => {
  assert.equal(unwrap({ content: [], output: [] }, 'timeline', 'org/test/1'), undefined);
  assert.deepEqual(unwrap({ body: [] }, 'timeline', 'org/test/1'), []);
});

test('list sampling uses direct page size 100 and respects Produck limits', async (t) => {
  const sizes: number[] = [];
  let cap: number | undefined = 75;
  const route = {
    routeId: 'f',
    path: '/repos/{owner}/{repo}/forks',
    method: 'GET',
    providerId: 'github',
  };
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    if (url.startsWith('https://api.github.com/')) {
      sizes.push(Number(new URL(url).searchParams.get('per_page')));
      return Response.json([]);
    }
    if (url.endsWith('/search')) return Response.json({ candidates: [route] });
    if (url.endsWith('/call')) {
      sizes.push(JSON.parse(String(options.body)).query?.per_page ?? 0);
      return Response.json({ body: [] });
    }
    return Response.json({
      ...route,
      schema: {
        parameters: [
          { name: 'owner', in: 'path' },
          { name: 'repo', in: 'path' },
          ...(cap ? [{ name: 'per_page', in: 'query', schema: { maximum: cap } }] : []),
        ],
      },
    });
  });
  for (const op of ['issues', 'pulls', 'forks'] as const)
    await createRouter('', true, () => {}, new AbortController().signal).read(op, input.repo);
  for (cap of [75, 150, undefined])
    await createRouter('fixture', false, () => {}, new AbortController().signal).read(
      'forks',
      input.repo,
    );
  assert.deepEqual(sizes, [100, 100, 100, 75, 100, 0]);
});
test('separate feed size from open issues and fork shortlist size', async () => {
  const active = await investigate(
    input,
    fixture({
      repo: { archived: false },
      issues: [{ state: 'open' }, { pull_request: {} }],
      pulls: [],
    }).router,
  );
  assert.equal(active.checks.find((c: Row) => c.label === 'Open issues sampled')!.value, '1');
  const archived = await investigate(
    input,
    fixture({ repo: { archived: true }, forks: [] }).router,
  );
  assert.equal(
    archived.checks.find((c: Row) => c.label === 'Forks sampled')!.value,
    '0 returned · 0 shortlisted',
  );
});
import { readmeMention } from '../lib/readme.mts';
function readme(text: string) {
  return {
    encoding: 'base64',
    size: Buffer.byteLength(text),
    content: Buffer.from(text).toString('base64'),
    html_url: 'https://github.com/org/test/blob/main/README.md',
  };
}
test('prefer DOI evidence and retain a source line', async () => {
  const docs = readme('A Study\nSee https://doi.org/10.1234/ABC.');
  const result = await investigate(
    input,
    fixture({ docs, repo: { archived: false }, paper: { title: 'A Study' } }).router,
  );
  const c = result.checks.find((c: Row) => c.label === 'Paper and code link')!;
  assert.equal(c.kind, 'DOI');
  assert.equal(c.line, 2);
  assert.equal(c.link, docs.html_url + '#L2');
  assert.equal(c.excerpt, 'See https://doi.org/10.1234/ABC.');
});
test('link arXiv and normalized titles, reject identifiers with extra digits', () => {
  assert.equal(
    readmeMention(readme('https://arxiv.org/abs/1810.04805'), '10.48550/arXiv.1810.04805')?.kind,
    'arXiv ID',
  );
  assert.equal(readmeMention(readme('See A   STUDY.'), input.doi, 'A Study')?.kind, 'exact title');
  assert.equal(readmeMention(readme('10.1234/abc123'), input.doi), null);
  assert.equal(readmeMention({ ...readme(input.doi), size: 999 }, input.doi), null);
  assert.equal(readmeMention(undefined, input.doi), null);
});
import { compareForks } from '../lib/forks.mts';
test('limit fork comparisons and prioritize review of evaluation changes', async () => {
  const rows = ['a', 'b', 'c', 'd'].map((owner, i) => ({
    full_name: owner + '/test',
    archived: false,
    pushed_at: '2026-01-0' + (4 - i),
    default_branch: 'main',
  }));
  const calls: string[] = [];
  const forks = await compareForks('org/test', 'main', rows, async (op, id) => {
    calls.push(id);
    if (id.includes('...b:')) return null;
    return {
      via: 'fixture',
      data: {
        ahead_by: 2,
        behind_by: 1,
        files: [
          { filename: id.includes('...c:') ? 'src/evaluate.py' : 'README.md', status: 'modified' },
        ],
      },
    };
  });
  assert.equal(calls.length, 3);
  assert.equal(calls[0], 'org/test/org:main...a:main');
  assert.equal(forks[0].name, 'c/test');
  assert.equal(forks[0].comparison!.files![0].review, true);
  assert.ok(forks[0].comparison!.files![0].diff.includes('#diff-'));
  assert.equal(forks[0].comparison!.behind, 1);
  assert.equal(forks[2].comparison, null);
});
test('reject comparison records for the wrong fork and negative distances', () => {
  const id = 'org/test/org:main...user:main';
  const data = {
    html_url: 'https://github.com/org/test/compare/org:main...user:main',
    ahead_by: 0,
    behind_by: 0,
    files: [],
  };
  assert.equal(unwrap(data, 'compare', id), data);
  assert.equal(unwrap({ ...data, ahead_by: -1 }, 'compare', id), undefined);
  assert.equal(unwrap(data, 'compare', id + '2'), undefined);
});
test('a denied comparison route is tried only once per investigation', async (t) => {
  const route = {
    routeId: 'c',
    path: '/repos/{owner}/{repo}/compare/{basehead}',
    method: 'GET',
    providerId: 'github',
  };
  let attempts = 0;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.endsWith('/search')) return Response.json({ candidates: [route] });
    if (url.endsWith('/call')) {
      attempts++;
      return Response.json({}, { status: 401 });
    }
    if (url.startsWith('https://api.github.com/'))
      return Response.json({
        html_url: url.replace('api.github.com/repos/', 'github.com/'),
        ahead_by: 1,
        behind_by: 0,
        files: [],
      });
    return Response.json({
      ...route,
      schema: { parameters: ['owner', 'repo', 'basehead'].map((name) => ({ name, in: 'path' })) },
    });
  });
  const router = createRouter('fixture', true, () => {}, new AbortController().signal);
  for (const name of ['a', 'b', 'c'])
    assert.equal(
      (await router.read('compare', 'org/test/org:main...' + name + ':main'))?.via,
      'Direct · GitHub',
    );
  assert.equal(attempts, 1);
  assert.equal(router.count(), 4);
});

const original = 'https://github.com/' + input.repo;
const noChanges = 'No code changes found in the shortlisted forks; start from the original';
function diff(...paths: string[]) {
  return {
    ahead_by: 1,
    behind_by: 0,
    files: paths.map((filename) => ({ filename, status: 'modified' })),
  };
}
async function archive(...diffs: (Row | null)[]) {
  const forks = diffs.map((_, i) => ({
    full_name: 'fork' + i + '/test',
    html_url: 'https://github.com/fork' + i + '/test',
    archived: false,
    default_branch: 'main',
    pushed_at: '2026-01-0' + (9 - i),
  }));
  const { router } = fixture({ repo: { archived: true, default_branch: 'main' }, forks });
  const r = await investigate(input, {
    ...router,
    read: (async (op: string, id: string) => {
      if (op !== 'compare') return router.read(op as Parameters<typeof router.read>[0], id);
      const index = Number(id.match(/fork(\d+)/)?.[1]);
      return diffs[index] ? { data: diffs[index], via: 'fixture' } : null;
    }) as typeof router.read,
  });
  const step = r.plan.at(-1)!;
  assert.equal(step.title, r.task.title);
  assert.equal(step.link, r.task.link);
  assert.ok(step.done.startsWith(r.task.done!));
  return r.task;
}
for (const path of ['src/model.py', 'config/params.yaml', 'datasets/train.csv']) {
  test('recommend a fork with a verified change to ' + path, async () => {
    const task = await archive(diff('readme.md'), diff(path), diff('llms.txt'));
    assert.match(task.title, /fork1\/test/);
    assert.match(task.link, /compare\/.*fork1/);
    assert.ok(task.done!.includes(path));
  });
}
test('documentation and agent instructions only point to the original', async () => {
  const task = await archive(
    diff('README.md', 'src/AGENTS.MD'),
    diff('sub/LLMS.txt', 'docs/example.py'),
    diff('.github/instructions/test.yml', 'guide.rst'),
  );
  assert.equal(task.title, noChanges);
  assert.equal(task.link, original);
  assert.match(task.done!, /original revision/);
});
test('successful identical forks point to the original', async () => {
  const task = await archive({ ...diff(), ahead_by: 0 });
  assert.equal(task.title, noChanges);
  assert.equal(task.link, original);
});
for (const [name, bad] of Object.entries({
  failed: null,
  missingFiles: { ahead_by: 1, behind_by: 0 },
  capped: diff(...Array.from({ length: 300 }, (_, i) => i + '.py')),
  flagged: { ...diff('test.py'), truncated: true },
  partial: { ...diff('README.md'), total_files: 2 },
})) {
  test(name + ' comparison prevents a recommendation even with another code change', async () => {
    const task = await archive(diff('model.py'), bad);
    assert.match(task.title, /incomplete/i);
    assert.equal(task.link, original);
    assert.match(task.done!, /Retry/);
  });
}
test('an empty shortlist is distinct from completed comparisons', async () => {
  const task = await archive();
  assert.match(task.title, /No eligible/);
  assert.equal(task.link, original);
});
test('failed fork listing is incomplete', async () => {
  const r = await investigate(input, fixture({ repo: { archived: true } }).router);
  assert.match(r.task.title, /incomplete/i);
  assert.equal(r.plan.at(-1)!.title, r.task.title);
});

test('original description excludes claimed work before requesting timelines', async () => {
  const first = {
    number: 52527,
    title: 'Forecasting',
    state: 'open',
    comments: 0,
    body: 'I have a working version locally: an optional argument.',
    html_url: 'https://github.com/org/test/issues/52527',
  };
  const next = {
    ...first,
    number: 51,
    body: 'The manual is missing installation steps.',
    html_url: 'https://github.com/org/test/issues/51',
  };
  assert.equal(chooseTask([first, next], []), next);
  const { router, calls } = fixture({
    repo: { archived: false },
    issues: [first, next],
    pulls: [],
    timeline: [],
  });
  const r = await investigate(input, router);
  assert.match(r.task.title, /^#51 /);
  assert.equal(calls.filter((c) => c === 'timeline').length, 1);
  assert.ok(
    r.checks.some(
      (c: Row) => c.label === 'Issue #52527' && c.value === 'Possible claim in description',
    ),
  );
});
test('description signals include offers, holds and links but exclude ordinary problem statements', () => {
  for (const body of [
    'Happy to open a PR either way',
    'I am working on this',
    'Please assign this to me',
    'I have a patch',
    'I’ve already written a fix',
    'Our draft PR is ready',
    'I can submit a pull request',
    'See PR #501',
    'Please hold off',
    null,
    '<!-- instructions -->',
  ])
    assert.ok(descriptionRisk(body), String(body));
  for (const body of [
    'I have a question about the model.',
    'I cannot find a working version.',
    'Could someone submit a PR?',
    'The model is not working on Windows.',
  ])
    assert.equal(descriptionRisk(body), null);
});

test('rate limit stops further direct GitHub calls and keeps other providers available', async (t) => {
  const events: Row[] = [];
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    calls++;
    if (url.includes('openalex')) return Response.json({ doi: input.doi, title: 'Paper' });
    return Response.json(
      {},
      { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1798750800' } },
    );
  });
  const router = createRouter('', true, (e) => events.push(e), new AbortController().signal);
  assert.equal(await router.read('forks', input.repo), null);
  assert.equal(await router.read('tree', input.repo + '/main'), null);
  assert.ok(events.some((e) => String(e.outcome).includes('GitHub rate limit reached · reset')));
  assert.equal((await router.read('paper', input.doi))?.data.title, 'Paper');
  assert.equal(calls, 2);
});

test('skill and short time preference rank eligible issues without overriding ownership', () => {
  const issue = (number: number, title: string) => ({
    number,
    title,
    body: 'Steps missing',
    state: 'open',
  });
  const docs = issue(1, 'Improve documentation');
  const test = issue(2, 'Missing regression test');
  assert.equal(chooseTask([docs, test], [], 'testing', 6), test);
  assert.equal(chooseTask([docs, test], [], 'any', 1), docs);
  assert.equal(
    chooseTask([docs, { ...test, body: 'I have a working version locally' }], [], 'testing', 6),
    docs,
  );
});

test('offers in a later comment trigger the same caution as the original issue', () => {
  const check = (body: string) => reviewDiscussion([{ event: 'commented', body }], 1);
  assert.equal(check('Happy to submit a PR.'), 'Possible claim');
  assert.equal(check('I have a working version locally.'), 'Possible claim');
  assert.equal(check('<!-- template -->'), 'Needs review');
  assert.equal(check('This is deferred.'), 'Work deferred');
  assert.equal(check('Here are the steps to reproduce.'), 'No overlap detected in sample');
});

test('server GitHub credentials stay on GitHub and validated reads are cached briefly', async (t) => {
  const { githubAccess } = await import('../lib/router.mts');
  let time = 0,
    requests = 0;
  const access = githubAccess('fixture', () => time);
  assert.deepEqual(access.headers('https://api.github.com.example.org/'), {});
  t.mock.method(globalThis, 'fetch', async (url: string, opts: RequestInit) => {
    assert.equal(new Headers(opts.headers).get('Authorization'), 'Bearer fixture');
    requests++;
    return Response.json({
      type: 'file',
      html_url: 'https://github.com/org/test/blob/main/README.md',
    });
  });
  const run = () =>
    createRouter('', true, () => {}, new AbortController().signal, false, access).read(
      'docs',
      'org/test',
    );
  await run();
  assert.equal((await run())?.via, 'Cached · GitHub');
  assert.equal(requests, 1);
  time = 120001;
  await run();
  assert.equal(requests, 2);
});
test('failed GitHub reads are never cached', async (t) => {
  const { githubAccess } = await import('../lib/router.mts');
  const access = githubAccess();
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return Response.json({}, { status: 404 });
  });
  for (let i = 0; i < 2; i++)
    await createRouter('', true, () => {}, new AbortController().signal, false, access).read(
      'docs',
      'org/test',
    );
  assert.equal(requests, 2);
});
