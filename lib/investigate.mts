import { paperId } from './discovery.mts';
import { assess, makePlan } from './repro.mts';
import { archivedTask, compareForks } from './forks.mts';
import { readmeMention } from './readme.mts';
import { createRouter, type Row, type ProviderRecord, type Lookup } from './router.mts';
export function parseInput(raw: Row) {
  const doi = paperId(raw.doi);
  const repo = String(raw.repo ?? '')
    .trim()
    .replace(/^https:\/\/github\.com\//i, '')
    .replace(/\/$/, '')
    .replace(/\.git$/, '');
  if (!/^10\.\d{4,9}\/[-._;()/:A-Z0-9]+$/i.test(doi) || doi.length > 220 || doi.includes('..'))
    throw Error('Enter a DOI such as 10.18653/v1/N19-1423.');
  if (
    !/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i.test(repo) ||
    ['.', '..'].includes(repo.split('/')[1])
  )
    throw Error('Use a public github.com/owner/repository URL.');
  const idea = String(raw.idea ?? '').trim(),
    hours = Number(raw.hours ?? 4);
  if (idea.length > 150 || !Number.isInteger(hours) || hours < 1 || hours > 48)
    throw Error('Use up to 150 characters and 1–48 whole hours.');
  const skill = ['documentation', 'testing', 'python', 'modeling'].includes(String(raw.skill))
    ? String(raw.skill)
    : 'any';
  const hardware = raw.hardware === 'GPU' ? 'GPU' : 'CPU';
  const target = String(raw.target ?? '').trim();
  if (target.length > 180) throw Error('Use at most 180 characters for the target result.');
  return { doi, repo, idea, target, skill, hours, hardware, fallback: raw.fallback === true };
}
export function descriptionRisk(body: unknown) {
  if (typeof body !== 'string' || !body.trim()) return 'Description unavailable';
  const text = body
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return 'Description unavailable';
  if (/\/pull\/\d+|\b(?:PR|pull request)\s*#\d+/i.test(text)) return 'PR referenced in description';
  if (
    /\b(?:on hold|hold off|please wait|do not (?:start|work)|waiting for maintainer|blocked by|deferred|not planned)\b/i.test(
      text,
    )
  )
    return 'Hold in description';
  const claims = [
    /\b(?:i|we)(?:['’]ve| have| already| am|['’]m| are|['’]re| will|['’]ll| can| would like to|['’]d like to| want to| plan to)? (?:already )?(?:a |an |my )?(?:working |local |draft |proposed )?(?:fix|patch|version locally|working version|implementation|solution|PR ready|branch ready)\b/i,
    /\b(?:i|we)(?:['’]ve| have| am|['’]m| are|['’]re| will|['’]ll| can| would like to|['’]d like to| want to| plan to)? (?:already |currently )?(?:implementing|implemented|working on|work on|take this|claim this|fixed|solved|submitted|opened|prepared a fix)\b/i,
    /\b(?:happy to|willing to|ready to|planning to|intend to|like to|i can|i will|i['’]ll|i['’]m going to|we can|we will) (?:open|send|submit|make|raise|create) (?:a |the |my )?(?:PR|pull request)\b/i,
    /\b(?:i|we)(?:['’]ve| have) (?:already )?(?:created|developed|written|built|got) (?:a |an )?(?:local |working |draft )?(?:fix|patch|implementation|solution|version|pr|pull request)\b/i,
    /\b(?:my|our) (?:draft )?(?:pr|pull request|patch|implementation) (?:is|will be) (?:ready|open|submitted|in progress)\b/i,
    /\b(?:please )?assign (?:it |this )?(?:to )?me\b/i,
  ];
  if (claims.some((pattern) => pattern.test(text))) return 'Possible claim in description';
  return null;
}
const focus: Record<string, RegExp> = {
  documentation: /\b(?:doc[s]?|documentation|readme|example[s]?|tutorial[s]?|typo)\b/i,
  testing: /\b(?:test[s]?|testing|regression|reproduce|coverage|unit test|ci)\b/i,
  python: /\b(?:python|pytorch|pip|numpy|torch|type hints|typing)\b/i,
  modeling: /\b(?:architecture|inference|training|model[s]?|fine.tuning|transformer[s]?)\b/i,
};
type Issue = Row & {
  title: string;
  number: number;
  labels?: { name: string }[];
  assignees?: unknown[];
  comments?: number;
  html_url?: string;
};
export function chooseTask<T extends Issue>(
  issues: T[],
  pulls: { title?: string; body?: string }[],
  skill = 'any',
  hours = 4,
) {
  const tokens = (s: string) => new Set(s.toLowerCase().match(/[a-z0-9]{4,}/g) ?? []);
  function score(i: Issue) {
    const labels = i.labels?.map((l: Row) => l.name).join(' ') ?? '';
    const description = labels + ' ' + i.title;
    const matches = focus[skill]?.test(description);
    const small = /good first issue|typo|documentation|example/i.test(description);
    return (
      (matches ? 8 : 0) +
      (hours <= 2 && small ? 4 : 0) +
      (/good first issue/i.test(labels) ? 4 : 0) +
      (/help wanted/i.test(labels) ? 2 : 0) +
      (focus.documentation.test(description) ? 1 : 0)
    );
  }
  return issues
    .filter(
      (i) =>
        i.state === 'open' &&
        !descriptionRisk(i.body) &&
        !i.pull_request &&
        !i.locked &&
        !i.assignee &&
        !i.assignees?.length &&
        i.title &&
        !/collaboration request|sponsorship|promotion|advertis/i.test(i.title),
    )
    .filter(
      (i) =>
        !pulls.some((p) => {
          const mention = new RegExp('#' + i.number + '\\b|/issues/' + i.number + '\\b');
          const a = tokens(i.title),
            b = tokens(p.title ?? '');
          return (
            mention.test((p.title ?? '') + ' ' + (p.body ?? '')) ||
            [...a].filter((t) => b.has(t)).length >= Math.min(3, Math.max(1, a.size))
          );
        }),
    )
    .sort((a, b) => score(b) - score(a) || b.number - a.number)[0];
}
export function reviewDiscussion(
  events: (Row & {
    source?: { issue?: { pull_request?: unknown; html_url?: string } };
    body?: string | null;
    event?: string;
  })[],
  expected: number,
) {
  if (
    events.some(
      (e) =>
        e.source?.issue?.pull_request ||
        e.source?.issue?.html_url?.includes('/pull/') ||
        e.event === 'connected',
    )
  )
    return 'Linked work';
  const comments = events.filter((e) => e.event === 'commented');
  const signals = comments.map((e) => descriptionRisk(e.body));
  if (
    signals.includes('Hold in description') ||
    comments.some((e) =>
      /\b(?:let['’]s wait|hold off|on hold|blocked by|do not work|defer(?:red)?|wait for|please wait|not planned)\b/i.test(
        e.body!,
      ),
    )
  )
    return 'Work deferred';
  if (signals.includes('Description unavailable')) return 'Needs review';
  if (
    signals.some(Boolean) ||
    comments.some((e) =>
      /\b(?:assign (?:it |this )?(?:to )?me|working on|work on this|take this|claim this|opened a PR)\b|\/pull\/\d+/i.test(
        e.body!,
      ),
    )
  )
    return 'Possible claim';
  if (
    events.length >= 100 ||
    comments.length !== expected ||
    events.some((e) => ['assigned', 'closed', 'locked'].includes(e.event!))
  )
    return 'Needs review';
  return 'No overlap detected in sample';
}
export async function investigate(
  input: ReturnType<typeof parseInput>,
  router: ReturnType<typeof createRouter>,
  progress: (partial: Row) => void = () => {},
) {
  const { read, note } = router;
  const { doi, repo } = input,
    url = 'https://github.com/' + repo;
  const [article, repository] = await Promise.all([read('paper', doi), read('repo', repo)]);
  const p = article?.data,
    r = repository?.data;
  const citations =
    p?.publication_date && /^https:\/\/openalex\.org\/W\d+$/.test(p?.id)
      ? read('citing', p.id)
      : null;
  const related = input.idea ? read('related', input.idea) : null;
  let readme, release;
  type Task = { title: string; detail: string; link: string; done?: string };
  type Papers = { via: string; works: { title: string; date: string; url: string }[] } | null;
  const initial = {
    doi,
    repo,
    target: input.target,
    skill: input.skill,
    idea: input.idea,
    hours: input.hours,
    hardware: input.hardware,
    date: new Date().toISOString(),
    paper: p
      ? {
          via: article?.via,
          id: p.id,
          title: p.title || p.display_name,
          year: p.publication_year,
          authors:
            p.authors ??
            p.authorships
              ?.slice(0, 6)
              .map((a) => a.author?.display_name)
              .filter(Boolean),
        }
      : null,
    project: r
      ? {
          via: repository?.via,
          disabled: r.disabled,
          archived: r.archived,
          pushed: r.pushed_at,
          license: r.license?.spdx_id,
          description: r.description,
        }
      : null,
    checks: [] as {
      label: string;
      value: string;
      link: string;
      source: string;
      line?: number;
      kind?: string;
      excerpt?: string;
    }[],
    plan: [] as ReturnType<typeof makePlan>,
    forks: [] as Awaited<ReturnType<typeof compareForks>>,
  };
  const report = initial as typeof initial & {
    task: Task;
    fit?: Row;
    citations: Papers;
    related: Papers;
    citationNote?: string;
    repro: Awaited<ReturnType<typeof assess>>;
    calls: number;
    requests: number;
  };

  function check(label: string, value: string | undefined, link: string, source?: string) {
    report.checks.push({ label, value: value || 'Unresolved', link, source: source ?? '' });
  }
  check('Paper identity', p ? 'DOI matched' : '', 'https://doi.org/' + doi, article?.via);
  check('Public repository', r ? r.full_name : '', url, repository?.via);
  check('Paper and code link', 'User supplied · unverified', url);
  progress({ paper: report.paper, project: report.project, repo });
  if (!r) {
    report.task = {
      title: 'Confirm the repository address',
      detail:
        'The public repository could not be verified. Check its owner and name against the paper before selecting an issue.',
      link: url,
    };
  } else {
    const branch = r.archived || r.disabled;
    note(
      'Choose investigation',
      branch ? 'Archived or disabled · inspect forks' : 'Active path · skip fork search',
    );
    const [rel, doc, forks, issues, pulls] = await Promise.all([
      read('releases', repo),
      read('docs', repo),
      branch ? read('forks', repo) : null,
      !branch && r.has_issues !== false ? read('issues', repo) : null,
      !branch && r.has_issues !== false ? read('pulls', repo) : null,
    ]);
    readme = doc;
    release = rel;
    const mention = readmeMention(doc?.data, doi, p?.title ?? p?.display_name);
    if (mention) {
      const association = report.checks.find((c: Row) => c.label === 'Paper and code link');
      Object.assign(association!, {
        value: 'README mentions this paper',
        source: doc?.via,
        ...mention,
      });
    }
    const tag = rel?.data?.find((t: Row) => !t.draft && !t.prerelease);
    check(
      'Repository status',
      r.archived
        ? 'Archived'
        : r.disabled
          ? 'Disabled'
          : r.archived === false
            ? 'Not archived'
            : '',
      url,
      repository?.via,
    );
    check(
      'License',
      r.license?.spdx_id === 'NOASSERTION' ? '' : r.license?.spdx_id,
      url,
      repository?.via,
    );
    check('Stable release', tag?.tag_name, tag?.html_url ?? url + '/releases', rel?.via);
    check('README', doc?.data?.name, doc?.data?.html_url ?? url + '#readme', doc?.via);
    if (branch) {
      report.forks = await compareForks(repo, r.default_branch, forks?.data ?? [], read);
      report.task = archivedTask(url, report.forks, !!forks);
      progress({ forks: report.forks, task: report.task });
      check(
        'Forks sampled',
        forks ? forks.data.length + ' returned · ' + report.forks.length + ' shortlisted' : '',
        url + '/forks',
        forks?.via,
      );
    } else {
      const issuesOnly = issues?.data?.filter((i: Row) => !i.pull_request && i.state === 'open');
      const skipped = (issuesOnly ?? []).filter(
        (i) => !i.assignee && !i.assignees?.length && !i.locked && descriptionRisk(i.body),
      );
      for (const i of skipped) {
        const reason = descriptionRisk(i.body)!;
        check('Issue #' + i.number, reason, i.html_url, issues?.via);
        note('Review description #' + i.number, reason);
      }
      let issue: Issue | undefined;
      let candidates = (issuesOnly ?? []) as Issue[];
      if (pulls && r.archived === false) {
        for (let n = 0; n < 3 && router.count() < 12; n++) {
          const candidate = chooseTask(candidates, pulls.data, input.skill, input.hours);
          if (!candidate) break;
          const timeline = await read('timeline', repo + '/' + candidate.number);
          const verdict = timeline
            ? reviewDiscussion(timeline.data, candidate.comments!)
            : 'Discussion unavailable';
          check('Issue #' + candidate.number, verdict, candidate.html_url!, timeline?.via);
          note('Review #' + candidate.number, verdict);
          if (verdict === 'No overlap detected in sample') {
            issue = candidate;
            break;
          }
          if (!timeline) break;
          candidates = candidates.filter((i: Row) => i.number !== candidate.number);
        }
      }
      check(
        'Issue feed records',
        issues ? issues.data.length + ' including PRs' : '',
        url + '/issues',
        issues?.via,
      );
      check(
        'Open issues sampled',
        issuesOnly ? String(issuesOnly.length) : '',
        url + '/issues',
        issues?.via,
      );
      check(
        'Pull requests sampled',
        pulls?.data ? String(pulls.data.length) : '',
        url + '/pulls',
        pulls?.via,
      );
      if (issue) {
        const tags = (issue.labels ?? []).map((l: Row) => l.name).join(' ');
        const fit = focus[input.skill]?.test(issue.title + ' ' + tags);
        report.fit = {
          skill: input.skill,
          matched: !!fit,
          scope:
            input.hours <= 2
              ? 'Start with a minimal example or a documentation note.'
              : 'Reproduce the issue and propose a bounded change.',
        };
      }
      report.task = issue
        ? {
            title: '#' + issue.number + ' · ' + issue.title,
            link: issue.html_url!,
            detail:
              'Unassigned when checked. No obvious claim, hold or linked PR appeared in the original description, sampled discussion and open pull requests. Recheck with maintainers before starting.',
          }
        : {
            title: 'Audit the setup instructions',
            detail:
              'No issue could be confidently recommended from this sample. Compare the README with the paper’s environment and dataset requirements. Record a specific missing step before proposing a change.',
            link: doc?.data?.html_url ?? url,
          };
    }
  }
  const [later, matches] = await Promise.all([citations, related]);
  function summarize(response: Lookup<ProviderRecord[]>, chronological: boolean) {
    if (!response) return null;
    const unique = new Map<string, { title: string; url: string; date: string }>();
    for (const w of response.data) {
      if (
        w.id === p?.id ||
        (chronological && (!p?.publication_date || !(w.publication_date > p.publication_date)))
      )
        continue;
      unique.set(w.id, { title: w.title, url: w.id, date: w.publication_date });
    }
    const works = [...unique.values()];
    if (chronological) works.sort((a, b) => b.date.localeCompare(a.date));
    return { via: response.via, works: works.slice(0, 6) };
  }
  report.citations = summarize(later, true);
  if (!report.citations) {
    report.citationNote = !p
      ? 'The DOI lookup did not verify a paper. Check the DOI with the publisher.'
      : !p.id
        ? 'No OpenAlex work ID was available for this paper.'
        : !p.publication_date
          ? 'The paper has no verified publication date. Later works cannot be dated relative to it.'
          : 'The citation lookup did not return a verified response. See the activity log.';
  }
  report.related = summarize(matches, false);
  progress({ task: report.task, checks: report.checks });
  report.repro = await assess(input, r, readme, release, read, note);
  const outcome = !r
    ? 'Save the verified repository URL or record which source is missing.'
    : r.archived || r.disabled
      ? report.task.done
      : report.task.title.startsWith('#')
        ? 'Recheck the discussion and linked PRs. Draft one test case for the issue.'
        : 'Document a missing setup step or confirm the README covers it.';
  progress({ repro: report.repro });
  report.plan = makePlan(report, outcome!);
  report.calls = router.count();
  report.requests = router.requests();
  return report;
}
