const router = 'https://agentic.tryproduck.com/api/v1/';
const operations = {
  citing: ['openalex', 'listWorks', '/works'],
  related: ['openalex', 'listWorks', '/works'],
  paper: ['openalex', 'getWork', '/works/{id}'],
  repo: ['github', 'repos/get', '/repos/{owner}/{repo}'],
  releases: ['github', 'repos/list-releases', '/repos/{owner}/{repo}/releases'],
  compare: ['github', 'repos/compare-commits', '/repos/{owner}/{repo}/compare/{basehead}'],
  forks: ['github', 'repos/list-forks', '/repos/{owner}/{repo}/forks'],
  issues: ['github', 'issues/list-for-repo', '/repos/{owner}/{repo}/issues'],
  timeline: [
    'github',
    'issues/list-events-for-timeline',
    '/repos/{owner}/{repo}/issues/{issue_number}/timeline',
  ],
  pulls: ['github', 'pulls/list', '/repos/{owner}/{repo}/pulls'],
  tree: ['github', 'git/get-tree', '/repos/{owner}/{repo}/git/trees/{tree_sha}'],
  blob: ['github', 'git/get-blob', '/repos/{owner}/{repo}/git/blobs/{file_sha}'],
  docs: ['github', 'repos/get-readme', '/repos/{owner}/{repo}/readme'],
} as const;
export type Operation = keyof typeof operations;
export type Row = Record<string, unknown>;
export type ProviderRecord = {
  [key: string]: unknown;
  ahead_by: number;
  behind_by: number;
  truncated?: boolean;
  files_truncated?: boolean;
  archived?: boolean;
  assets?: Row[];
  id: string;
  title: string;
  display_name: string;
  publication_date: string;
  publication_year: number;
  authors: string[];
  authorships: { author: { display_name: string } }[];
  full_name: string;
  default_branch: string;
  pushed_at: string;
  license?: { spdx_id: string };
  name: string;
  html_url: string;
  tree: FileEntry[];
  files?: { filename: string; status: string; previous_filename?: string }[];
  total_files: number;
  base_commit?: { sha: string };
  merge_base_commit?: { sha: string };
  comments: number;
  number: number;
  assignees?: unknown[];
  body?: string;
  labels?: { name: string }[];
  tag_name: string;
};
export type FileEntry = { type: string; mode?: string; size: number; path: string; sha: string };
type Route = { path: string; method: string; providerId?: string; routeId: string };
type Schema = Route & {
  deprecated?: boolean;
  auth_policy?: unknown;
  auth_status?: unknown;
  schema?: {
    parameters?: { name: string; in: string; required?: boolean; schema?: { maximum?: number } }[];
  };
};
type ListOp = 'forks' | 'pulls' | 'issues' | 'timeline' | 'releases' | 'citing' | 'related';
type RecordFor<O extends Operation> = O extends ListOp ? ProviderRecord[] : ProviderRecord;
export type Lookup<T> = { via: string; data: T } | null;

class Problem extends Error {}
export function unwrap<O extends Operation>(
  value: unknown,
  op: O,
  identity: string,
  depth = 0,
): RecordFor<O> | undefined {
  return validate(value, op, identity, depth) as RecordFor<O> | undefined;
}
function validate(raw: unknown, op: Operation, identity: string, depth: number): unknown {
  const value = raw as
    | (Row & {
        html_url?: string;
        full_name?: string;
        doi?: string;
        url?: string;
        results?: unknown[];
        meta?: { count: number };
        ahead_by: number;
        behind_by: number;
      })
    | string;
  if (!value || depth > 7) return;
  if (typeof value === 'string' && /^[[{]/.test(value.trim())) {
    try {
      return unwrap(JSON.parse(value), op, identity, depth + 1);
    } catch {
      return;
    }
  }
  if (typeof value !== 'object') return;
  if (Array.isArray(value)) {
    if (op === 'timeline' && value.every((v) => typeof v?.event === 'string')) return value;
    if (op === 'citing' || op === 'related') {
      const works = value.filter(
        (v) =>
          /^https:\/\/openalex\.org\/W\d+$/i.test(v?.id) &&
          typeof v.title === 'string' &&
          (op === 'related' || v.referenced_works?.includes(identity)),
      );
      if (works.length) return works;
    }
    if (['issues', 'pulls', 'forks', 'releases'].includes(op)) {
      if (!value.length) return [];
      const valid = value.filter(
        (v) =>
          typeof v?.html_url === 'string' &&
          (op === 'forks'
            ? v.fork === true &&
              v.private === false &&
              v.full_name &&
              v.html_url === 'https://github.com/' + v.full_name
            : v.html_url
                .toLowerCase()
                .startsWith('https://github.com/' + identity.toLowerCase() + '/') &&
              (op === 'releases' ? v.tag_name : v.number)),
      );
      if (valid.length === value.length) return valid;
    }
    for (const v of value) {
      const found = unwrap(v, op, identity, depth + 1);
      if (found) return found;
    }
    return;
  }
  if (
    op === 'compare' &&
    [value.ahead_by, value.behind_by].every((n) => Number.isSafeInteger(n) && n >= 0)
  ) {
    const repo = identity.split('/').slice(0, 2).join('/');
    const link = 'https://github.com/' + repo + '/compare/' + identity.slice(repo.length + 1);
    if (typeof value.html_url !== 'string') return;
    try {
      if (decodeURIComponent(value.html_url).toLowerCase() !== link.toLowerCase()) return;
    } catch {
      return;
    }
    if (
      value.files != null &&
      (!Array.isArray(value.files) ||
        !value.files.every((f: Row) => typeof f?.filename === 'string'))
    )
      return;
    return value;
  }
  if (
    op === 'paper' &&
    typeof value.doi === 'string' &&
    value.doi.toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '') ===
      identity.toLowerCase() &&
    (value.title || value.display_name)
  )
    return value;
  if (
    op === 'repo' &&
    value.private === false &&
    value.full_name?.toLowerCase() === identity.toLowerCase()
  )
    return value;
  if (op === 'tree' || op === 'blob') {
    const [owner, repo, ref] = identity.split('/');
    const base = 'https://api.github.com/repos/' + owner + '/' + repo + '/git/';
    if (typeof value.sha === 'string' && /^[a-f0-9]{40}$/.test(value.sha)) {
      if (
        op === 'tree' &&
        Array.isArray(value.tree) &&
        value.url?.toLowerCase() === (base + 'trees/' + value.sha).toLowerCase()
      )
        return value;
      if (
        op === 'blob' &&
        value.sha === ref &&
        value.url?.toLowerCase() === (base + 'blobs/' + ref).toLowerCase() &&
        value.encoding === 'base64'
      )
        return value;
    }
  }
  if (
    op === 'docs' &&
    value.type === 'file' &&
    value.html_url?.toLowerCase().startsWith('https://github.com/' + identity.toLowerCase() + '/')
  )
    return value;
  if (
    (op === 'citing' || op === 'related') &&
    value.results?.length === 0 &&
    value.meta?.count === 0
  )
    return [];
  for (const k of [
    'body',
    'data',
    'result',
    'response',
    'json',
    'payload',
    'content',
    'text',
    'items',
    'results',
    'output',
  ]) {
    if (
      Array.isArray(value[k]) &&
      !value[k].length &&
      !['body', 'data', 'result', 'items', 'results'].includes(k)
    )
      continue;
    const found = unwrap(value[k], op, identity, depth + 1);
    if (found !== undefined) return found;
  }
}

export function githubAccess(token = '', now = Date.now) {
  const records = new Map<string, { until: number; data: ProviderRecord | ProviderRecord[] }>();
  return {
    headers(url: string) {
      return token && new URL(url).origin === 'https://api.github.com'
        ? { Authorization: 'Bearer ' + token }
        : ({} as Record<string, string>);
    },
    get(id: string) {
      const entry = records.get(id);
      if (entry && entry.until > now()) return structuredClone(entry.data);
      records.delete(id);
    },
    put(id: string, data: ProviderRecord | ProviderRecord[]) {
      if (JSON.stringify(data).length > 500_000) return;
      if (records.size >= 32) records.delete(records.keys().next().value!);
      records.set(id, { until: now() + 120_000, data: structuredClone(data) });
    },
  };
}
export function createRouter(
  key: string,
  fallback: boolean,
  emit: (e: Row) => void,
  signal: AbortSignal,
  deep = false,
  github = githubAccess(),
) {
  const maxCalls = deep ? 22 : 12,
    maxRequests = deep ? 55 : 40;
  let calls = 0,
    requests = 0,
    githubLimit = '';
  async function request(url: string, label: string, body?: Row, retry = true): Promise<unknown> {
    if (signal.aborted || requests >= maxRequests)
      throw new Problem('Request budget reached or cancelled');
    requests++;
    const start = Date.now(),
      via = url.startsWith(router);
    const send = (outcome: string) =>
      emit({
        label,
        via: via ? 'Produck' : new URL(url).hostname,
        outcome,
        ms: Date.now() - start,
        calls,
      });
    try {
      const response = await fetch(url, {
        method: body ? 'POST' : 'GET',
        redirect: 'error',
        headers: {
          Accept: 'application/json',
          ...github.headers(url),
          'User-Agent': 'OpenEnds/0.1',
          ...(via ? { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' } : {}),
        },
        signal: AbortSignal.any([signal, AbortSignal.timeout(14000)]),
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!response.ok) {
        if (via && retry && !url.endsWith('/call') && [502, 503, 504].includes(response.status)) {
          send('HTTP ' + response.status + ' · retry');
          await new Promise((resolve) => setTimeout(resolve, 1200));
          return request(url, label, body, false);
        }
        if (
          url.startsWith('https://api.github.com/') &&
          (response.status === 429 ||
            (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0'))
        ) {
          const reset = Number(response.headers.get('x-ratelimit-reset'));
          const when =
            Number.isSafeInteger(reset) && reset > 0 && reset < 8640000000000
              ? new Date(reset * 1000).toISOString()
              : null;
          githubLimit = 'GitHub rate limit reached' + (when ? ' · reset ' + when : '');
          throw new Problem('HTTP ' + response.status + ' · ' + githubLimit);
        }
        let hint = '';
        if (via) {
          const err = (await response.json().catch(() => ({}))) as {
            error?: { code?: unknown };
            code?: unknown;
          };
          const code = err.error?.code ?? err.code ?? err.error;
          if (typeof code === 'string' && /^[a-z_ -]{3,55}$/i.test(code)) hint = ' · ' + code;
          const words = JSON.stringify(err).toLowerCase();
          for (const term of ['unrecognized', 'missing required', 'unsupported']) {
            if (words.includes(term)) hint += ' · ' + term;
          }
        }
        throw new Problem('HTTP ' + response.status + hint);
      }
      const data = await response.json();
      send('HTTP ' + response.status);
      return data;
    } catch (e) {
      const message =
        e instanceof Problem ? e.message : signal.aborted ? 'Stopped' : 'Network or format error';
      send(message);
      throw new Problem(message);
    }
  }
  const note = (label: string, outcome: string) => emit({ label, outcome, calls, via: 'OpenEnds' });
  function spend() {
    if (calls >= maxCalls || signal.aborted) throw new Problem('Call limit or cancelled');
    calls++;
  }
  // Citing and related searches share a schema, but execute different queries.
  const routes = new Map<string, Promise<{ route: Route; schema: Schema }>>();
  async function discover(op: Operation): Promise<{ route: Route; schema: Schema }> {
    const [provider, query, path] = operations[op];
    for (const q of [query, path]) {
      const found = (await request(router + 'search', 'Discover ' + provider + ' · ' + q, {
        provider,
        query: q,
      })) as { candidates?: Route[] };
      const route = found.candidates?.find(
        (r: Route) =>
          r.path === path && r.method === 'GET' && (r.providerId ?? provider) === provider,
      );
      if (!route?.routeId) continue;
      const schema = (await request(
        router + 'routes/' + encodeURIComponent(route.routeId),
        'Inspect ' + path,
      )) as Schema;
      if (
        schema.path !== path ||
        schema.method !== 'GET' ||
        schema.providerId !== provider ||
        schema.deprecated === true
      )
        throw new Problem('Schema mismatch');
      if (provider === 'github') {
        const auth = JSON.stringify([schema.auth_policy, schema.auth_status]).toLowerCase();
        const flags = auth.match(
          /\b(?:public|optional|required|anonymous|authenticated|unauthenticated|unconnected|missing|connected|available|none|oauth2?|bearer|api_key|not_connected|configured|unavailable|user_required|platform|managed|provider_required|blocked|ready|allowed|denied|unsupported|no_auth|user|shared)\b/g,
        );
        const policy = [...new Set(flags ?? [])].join(', ') || 'Unspecified';
        note('Access · ' + op, policy);
      }
      return { route, schema };
    }
    throw new Problem('No compatible GET route');
  }
  async function routed(op: Operation, params: Row, queryParams: Row) {
    const [provider, , path] = operations[op];
    if (!routes.has(path)) routes.set(path, discover(op));
    const { route, schema } = await routes.get(path)!;
    const fields = Object.keys(params);
    if (fields.some((k) => !path.includes('{' + k + '}')))
      throw new Problem('Unexpected parameter');
    const parameters = schema.schema?.parameters;
    if (
      !Array.isArray(parameters) ||
      fields.some((name) => !parameters.some((arg: Row) => arg.in === 'path' && arg.name === name))
    )
      throw new Problem('Parameter schema unavailable');
    queryParams = { ...queryParams };
    const page = parameters.find((p: Row) => p.in === 'query' && p.name === 'per_page');
    if (queryParams.per_page && !page) {
      delete queryParams.per_page;
      note(op, 'Using provider default page size');
    } else if (
      queryParams.per_page &&
      Number.isInteger(page?.schema?.maximum) &&
      page &&
      (page.schema?.maximum ?? 0) > 0
    ) {
      queryParams.per_page = Math.min(100, page.schema!.maximum!);
    }
    for (const name of Object.keys(queryParams)) {
      if (!parameters.some((arg: Row) => arg.in === 'query' && arg.name === name))
        throw new Problem('Query field unavailable');
    }
    const required = parameters.filter((p: Row) => p.required);
    for (const arg of required) {
      if (arg.in === 'query' && Object.hasOwn(queryParams, arg.name)) continue;
      if (arg.in === 'path' && fields.includes(arg.name)) continue;
      if (arg.in === 'query' && /^api_?key$/i.test(arg.name)) {
        note('Provider credential declared', 'Requesting Produck authentication');
        continue;
      }
      throw new Problem('Additional required parameter · ' + String(arg.name).slice(0, 40));
    }
    spend();
    const result = await request(router + 'call', 'Read ' + provider + ' · ' + op, {
      route_id: route.routeId,
      path_params: params,
      ...(Object.keys(queryParams).length ? { query: queryParams } : {}),
    });
    const status =
      (result as Row)?.status_code ?? (result as Row)?.statusCode ?? (result as Row)?.status;
    if (Number(status) >= 400) throw new Problem('Upstream HTTP ' + Number(status));
    return result;
  }
  const denied = new Set<Operation>();
  async function read<O extends Operation>(op: O, identity: string): Promise<Lookup<RecordFor<O>>>;
  async function read(op: Operation, identity: string) {
    const [provider, , path] = operations[op];
    const [owner, repo, number] = identity.split('/');
    if (op === 'timeline' && !/^[1-9][0-9]{0,9}$/.test(number ?? '')) return null;
    const search = op === 'citing' || op === 'related';
    if (op === 'tree' && !/^[\w.-]{1,150}$/.test(number ?? '')) return null;
    if (op === 'blob' && !/^[0-9a-f]{40}$/.test(number ?? '')) return null;
    const queryParams: Row =
      op === 'tree'
        ? { recursive: '1' }
        : op === 'citing'
          ? { filter: 'cites:' + identity.split('/').pop() }
          : op === 'related'
            ? { search: identity }
            : ['pulls', 'timeline', 'issues', 'forks'].includes(op)
              ? { per_page: 100 }
              : {};
    const ref = identity.slice(owner.length + (repo?.length ?? 0) + 2);
    const params =
      op === 'tree'
        ? { owner, repo, tree_sha: number }
        : op === 'blob'
          ? { owner, repo, file_sha: number }
          : op === 'compare'
            ? { owner, repo, basehead: ref }
            : op === 'timeline'
              ? { owner, repo, issue_number: Number(number) }
              : search
                ? {}
                : op === 'paper'
                  ? { id: 'doi:' + identity }
                  : { owner, repo };
    if (key && !denied.has(op)) {
      try {
        const data = unwrap(await routed(op, params, queryParams), op, identity);
        if (data === undefined) throw new Problem('Unrecognized or unmatched record');
        note(op, 'Validated via Produck');
        return { via: 'Produck · ' + provider, data };
      } catch (e) {
        if (
          ['compare', 'blob', 'timeline'].includes(op) &&
          e instanceof Problem &&
          e.message.startsWith('HTTP 401')
        )
          denied.add(op);
        note('Produck · ' + op, e instanceof Problem ? e.message : 'Unresolved');
        if (e instanceof Problem && e.message.startsWith('HTTP 401') && provider === 'github')
          note(
            'GitHub · ' + op,
            fallback
              ? 'Access denied · trying public GitHub'
              : 'Access denied · check Produck access or opt into direct GitHub',
          );
      }
    }
    if (!fallback || signal.aborted) return null;
    // Issue and pull request state can change while someone is choosing work.
    const canCache =
      provider === 'github' &&
      ['docs', 'tree', 'blob', 'releases', 'compare', 'forks'].includes(op);
    const cacheId = op + ' ' + identity;
    const cached = canCache ? github.get(cacheId) : undefined;
    if (cached) {
      note(op, 'GitHub cache hit · under 2 minutes old');
      return { via: 'Cached · GitHub', data: cached };
    }
    if (githubLimit && provider === 'github') {
      note(op, githubLimit);
      return null;
    }
    if (calls >= maxCalls) {
      note(op, 'Provider attempt limit reached');
      return null;
    }
    try {
      spend();
      if (search) {
        const data = unwrap(
          await request(
            'https://api.openalex.org/works?' +
              new URLSearchParams(queryParams as Record<string, string>),
            'Direct OpenAlex · ' + op,
          ),
          op,
          identity,
        );
        if (!data) throw new Problem('Unmatched works');
        return { via: 'Direct · OpenAlex', data };
      }
      if (op === 'paper') {
        try {
          const work = unwrap(
            await request(
              'https://api.openalex.org/works/doi:' + encodeURI(identity),
              'Direct OpenAlex · DOI',
            ),
            op,
            identity,
          );
          if (work) return { via: 'Direct · OpenAlex', data: work };
        } catch {
          note('Paper', 'Trying Crossref');
        }
        spend();
        const { message: m } = (await request(
          'https://api.crossref.org/works/' + encodeURIComponent(identity),
          'Direct DOI lookup',
        )) as {
          message: {
            DOI: string;
            title: string[];
            published?: { 'date-parts': number[][] };
            author?: Row[];
          };
        };
        if (m?.DOI?.toLowerCase() !== identity.toLowerCase() || !m.title?.[0])
          throw new Problem('DOI mismatch');
        return {
          via: 'Direct · Crossref',
          data: {
            title: m.title[0],
            doi: m.DOI,
            publication_year: m.published?.['date-parts']?.[0]?.[0],
            authors: m.author
              ?.slice(0, 6)
              .map((a: Row) => [a.given, a.family].filter(Boolean).join(' ')),
          },
        };
      }
      const url =
        'https://api.github.com' +
        path
          .replace('{owner}', owner)
          .replace('{repo}', repo)
          .replace('{issue_number}', number)
          .replace('{basehead}', encodeURIComponent(ref))
          .replace('{tree_sha}', number)
          .replace('{file_sha}', number) +
        (op === 'tree' ? '?recursive=1' : '') +
        (['pulls', 'timeline', 'issues', 'forks'].includes(op) ? '?per_page=100' : '');
      const data = unwrap(await request(url, 'Direct GitHub · ' + op), op, identity);
      if (data === undefined) throw new Problem('Unmatched response');
      if (canCache) github.put(cacheId, data);
      return { via: 'Direct · GitHub', data };
    } catch (e) {
      note(op, e instanceof Problem ? e.message : 'Unresolved');
      return null;
    }
  }
  return { read, note, count: () => calls, requests: () => requests };
}
