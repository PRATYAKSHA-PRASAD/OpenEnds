import { githubAccess } from './router.mts';

export function paperId(value: unknown) {
  const raw = String(value ?? '').trim();
  const arxiv = raw.match(
    /^(?:https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf|html)\/|arxiv:\s*)(\d{4}\.\d{4,5}|[a-z.-]+\/\d{7})(?:v\d+)?(?:\.pdf)?(?:[?#].*)?$/i,
  );
  return arxiv ? '10.48550/arXiv.' + arxiv[1] : raw.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
}

export const catalog = [
  ['1810.04805', 'google-research/bert', '10.18653/v1/N19-1423'],
  ['1910.03771', 'huggingface/transformers', '10.18653/v1/2020.emnlp-demos.6'],
  ['2103.00020', 'openai/CLIP'],
  ['2212.04356', 'openai/whisper'],
  ['2304.02643', 'facebookresearch/segment-anything'],
  ['2304.07193', 'facebookresearch/dinov2'],
  ['2005.12872', 'facebookresearch/detr'],
  ['2111.06377', 'facebookresearch/mae'],
  ['2201.03545', 'facebookresearch/ConvNeXt'],
  ['2010.11929', 'google-research/vision_transformer'],
  ['2207.02696', 'facebookresearch/esm'],
];
export function knownRepo(doi: string) {
  return catalog.find(([id, , paper]) =>
    [paper?.toLowerCase(), '10.48550/arxiv.' + id].includes(doi.toLowerCase()),
  )?.[1];
}
export async function suggest(
  doi: string,
  direct: boolean,
  github: ReturnType<typeof githubAccess>,
) {
  const known = knownRepo(doi);
  if (known) return { source: 'OpenEnds catalog', repos: [known] };
  if (!direct)
    return { source: 'Enable direct lookups to search public GitHub READMEs.', repos: [] };
  const q = doi.replace(/^10\.48550\/arxiv\./i, '');
  const url =
    'https://api.github.com/search/repositories?' +
    new URLSearchParams({ q: '"' + q + '" in:readme is:public', per_page: '5' });
  const response = await fetch(url, {
    headers: { 'User-Agent': 'OpenEnds', ...github.headers(url) },
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error('Search unavailable');
  const data = (await response.json()) as { items: { private: boolean; full_name: string }[] };
  return {
    source: 'GitHub README search',
    repos: data.items
      .filter((item) => item.private === false && /^[\w-]+\/[\w.-]+$/.test(item.full_name))
      .map((item) => item.full_name),
  };
}
