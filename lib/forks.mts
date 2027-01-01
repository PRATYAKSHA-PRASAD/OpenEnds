import { createHash } from 'node:crypto';
import type { ProviderRecord, Lookup } from './router.mts';

const branch = /^(?!.*\.\.)(?!.*\/\/)[\w][\w./-]{0,199}$/;
const project = /^[a-z0-9][a-z0-9-]{0,38}\/[\w.-]{1,100}$/i;
const sensitive =
  /(?:^|[/_.-])(?:eval\w*|test\w*|metrics?|benchmarks?|scor\w*|data\w*|splits?|preprocess\w*|tokeniz\w*|train\w*|run_\w+)(?:[/_.-]|$)/i;

// Use a positive list so an unfamiliar file cannot by itself justify switching.
export function changeKind(path: string) {
  const name = path.split('/').pop()?.toLowerCase() ?? '';
  if (
    /(^|\/)(?:docs?|documentation|\.cursor|\.claude|\.agents|\.codex|\.github\/(?:instructions|agents|prompts))\//i.test(
      path,
    ) ||
    /^(?:llms(?:-full)?\.txt|agents?\.txt|\.cursorrules|readme(?:\..*)?|license(?:\..*)?)$/.test(
      name,
    ) ||
    /\.(md|mdx|rst|adoc)$/.test(name)
  )
    return null;
  if (
    /\.(py|pyi|pyx|ipynb|js|jsx|mjs|cjs|ts|tsx|mts|cts|java|kt|scala|r|jl|lua|go|rs|rb|php|swift|c|cc|cpp|cxx|cu|cuh|h|hpp|cs|m|f90|sh|bash|zsh|bat|ps1|sql|pl|html|css|vue|svelte|proto)$/.test(
      name,
    )
  )
    return 'code';
  if (
    /^(?:dockerfile|makefile|cmakelists\.txt|requirements[\w.-]*\.txt|pipfile|gemfile|\.env(?:\..*)?|\.gitmodules|go\.mod)$/.test(
      name,
    ) ||
    /\.(yaml|yml|toml|ini|cfg|conf|config|lock|jsonc|properties|gradle|cmake|dockerfile)$/.test(
      name,
    )
  )
    return 'config';
  if (
    /\.(json|jsonl|ndjson|csv|tsv|parquet|arrow|feather|h5|hdf5|npy|npz|pkl|tfrecords?|avro|xml|safetensors|pt|pth|onnx|bin|dat)$/.test(
      name,
    ) ||
    (/(^|\/)(data|datasets?|corpus|fixtures?)\//i.test(path) && /\.(txt|wav|png|jpe?g)$/.test(name))
  )
    return 'data';
  return null;
}

type Branch = {
  full_name: string;
  archived?: boolean;
  disabled?: unknown;
  pushed_at: string;
  default_branch: string;
  html_url?: string;
};
type Comparison = Pick<ProviderRecord, 'files' | 'base_commit' | 'merge_base_commit'> & {
  truncated?: boolean;
  files_truncated?: boolean;
  total_files?: number;
  ahead_by: number;
  behind_by: number;
};
type Changed = { path: string; status: string; kind: string | null; diff: string; review: boolean };
type Fork = {
  name: string;
  url?: string;
  date: string;
  base: string;
  head: string;
  comparison: null | {
    link: string;
    via: string;
    ahead: number;
    behind: number;
    files: Changed[] | null;
    incomplete: boolean;
    baseSha?: string;
    mergeBase?: string;
  };
};
export function archivedTask(original: string, forks: Fork[], listed: boolean) {
  if (!listed || forks.some((f) => !f.comparison || f.comparison.incomplete)) {
    return {
      title: 'Fork comparison incomplete',
      link: original,
      detail: 'At least one lookup failed or a file list may be incomplete. No fork recommended.',
      done: 'Retry missing comparisons or inspect the full diffs before selecting a fork.',
    };
  }
  if (!forks.length)
    return {
      title: 'No eligible forks shortlisted',
      link: original,
      detail: 'Start with the original repository. There were no eligible forks in this sample.',
      done: 'Record the original revision and any missing setup instructions.',
    };
  for (const f of forks) {
    const file = f.comparison!.files!.find((file) => file.kind);
    if (file)
      return {
        title: 'Review ' + f.name + ' against the original',
        link: f.comparison!.link,
        detail:
          'Changed ' +
          file.kind +
          ' file · ' +
          file.path +
          '. Check its effect on the paper’s protocol before switching.',
        done: 'Inspect ' + file.path + ' and record whether the change affects reproducibility.',
      };
  }
  return {
    title: 'No code changes found in the shortlisted forks; start from the original',
    link: original,
    detail:
      'No recognized code, configuration or data changes appeared in the compared files. Documentation and agent instructions are excluded.',
    done: 'Pin the original revision and document the original setup.',
  };
}

export async function compareForks(
  repo: string,
  base: string,
  records: Branch[],
  read: (op: 'compare', id: string) => Promise<Lookup<Comparison>>,
) {
  const selected = records
    .filter((f) => f.archived === false && !f.disabled && f.pushed_at && project.test(f.full_name))
    .sort((a, b) => b.pushed_at.localeCompare(a.pushed_at))
    .slice(0, 3);
  async function inspect(f: Branch) {
    const row: Fork = {
      name: f.full_name,
      url: f.html_url,
      date: f.pushed_at,
      base,
      head: f.default_branch,
      comparison: null,
    };
    if (!base || !f.default_branch || !branch.test(base) || !branch.test(f.default_branch))
      return row;
    const ref =
      repo.split('/')[0] + ':' + base + '...' + f.full_name.split('/')[0] + ':' + f.default_branch;
    const link = 'https://github.com/' + repo + '/compare/' + encodeURIComponent(ref);
    const result = await read('compare', repo + '/' + ref);
    if (!result) return row;
    const data = result.data;
    const files =
      data.files?.map((file) => {
        const kind = changeKind(file.filename);
        const diff = link + '#diff-' + createHash('sha256').update(file.filename).digest('hex');
        return {
          path: file.filename,
          status: file.status,
          kind,
          diff,
          review:
            !!kind &&
            (sensitive.test(file.filename) || sensitive.test(file.previous_filename ?? '')),
        };
      }) ?? null;
    const incomplete =
      !files ||
      files.length >= 300 ||
      data.truncated === true ||
      data.files_truncated === true ||
      data.total_files! > files.length;
    row.comparison = {
      link,
      via: result.via,
      ahead: data.ahead_by,
      behind: data.behind_by,
      files,
      incomplete,
      baseSha: data.base_commit?.sha,
      mergeBase: data.merge_base_commit?.sha,
    };
    return row;
  }
  const forks: Fork[] = [];
  for (const f of selected) forks.push(await inspect(f));
  // Put potentially consequential differences first for human review.
  const priority = (f: Fork) =>
    !f.comparison || f.comparison.incomplete
      ? 0
      : f.comparison!.files!.some((file) => file.review)
        ? 3
        : f.comparison!.files!.some((file) => file.kind)
          ? 2
          : 1;
  return forks.sort((a, b) => priority(b) - priority(a));
}
