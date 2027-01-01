import type { Row } from './router.mts';

function normalize(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function readmeMention(doc: Row | undefined, doi: string, title?: string) {
  if (
    doc?.encoding !== 'base64' ||
    typeof doc.content !== 'string' ||
    doc.content.length > 1_500_000
  )
    return null;
  const bytes = Buffer.from(doc.content, 'base64');
  if (bytes.includes(0) || bytes.length !== doc.size) return null;
  const lines = bytes.toString('utf8').split(/\r?\n/);
  const arxiv = doi.match(/^10\.48550\/arxiv\.(\d{4}\.\d{4,5}|[a-z.-]+\/\d{7})$/i)?.[1];
  const candidates = [
    ['DOI', doi],
    ['arXiv ID', arxiv],
    ['exact title', title],
  ] as const;
  for (const [kind, term] of candidates) {
    if (!term?.trim()) continue;
    const needle = normalize(term);
    const escaped = needle.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&');
    const end = kind === 'exact title' ? '(?![\\p{L}\\p{N}])' : '(?![\\w/;-]|\\.[\\w])';
    const pattern = new RegExp('(?<![\\p{L}\\p{N}])' + escaped + end, 'u');
    for (const [i, raw] of lines.entries()) {
      const line = normalize(raw);
      const match = pattern.exec(line);
      if (!match) continue;
      if (
        kind === 'arXiv ID' &&
        !/(arxiv[:\s]+|arxiv\.org\/(abs|pdf)\/)$/i.test(line.slice(0, match.index))
      )
        continue;
      return {
        kind,
        line: i + 1,
        excerpt: raw.length <= 360 ? raw.trim() : match[0],
        link: (doc.html_url as string).split('#')[0] + '#L' + (i + 1),
      };
    }
  }
  return null;
}
