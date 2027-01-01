type Entry = { line: number; name: string; pinned: boolean };
const version = /^\d+(?:\.\d+)+(?:[a-z]+\d+)?(?:\+[\w.-]+)?$/i;
export function dependencies(path: string, lines: string[]) {
  const rows: Entry[] = [];
  let pipIndent = -1;
  let section = '',
    array = false;
  const file = path.split('/').pop()!.toLowerCase();
  function spec(value: string, line: number, conda = false) {
    const text = value.trim().split(';')[0].trim();
    if (!text || text.startsWith('--')) return;
    const match = text.match(/^(?:[\w.-]+::)?([\w.-]+)(?:\[[^\]]+\])?\s*(.*)$/);
    const constraint = match?.[2] || '';
    const exact = conda ? /^(?:==|=)([^=]+)(?:=[\w.-]+)?$/ : /^==\s*([^=]+)$/;
    rows.push({
      line,
      name: match?.[1] || 'unresolved reference',
      pinned: !!match && version.test(constraint.match(exact)?.[1] || ''),
    });
  }
  for (const [i, raw] of lines.entries()) {
    const text = raw.replace(/\s*#.*$/, '').trim();
    if (!text) continue;
    if (file === 'dockerfile') {
      const image = text.match(/^FROM\s+(?:--platform=\S+\s+)?(\S+)/i)?.[1];
      if (image)
        rows.push({ name: 'base image', line: i, pinned: /@sha256:[0-9a-f]{64}$/i.test(image) });
    } else if (file.endsWith('.txt')) {
      spec(text, i);
    } else if (/\.ya?ml$/.test(file)) {
      if (/^[^\s-]/.test(raw)) {
        section = /^dependencies\s*:/.test(text) ? 'conda' : '';
        if (section && /^dependencies\s*:\s*\[/.test(text)) {
          const items = text.slice(text.indexOf('[') + 1, -1);
          if (text.endsWith(']') && !/[{}]/.test(items))
            for (const item of items.split(/,(?=(?:[^"']*["'][^"']*["'])*[^"']*$)/))
              spec(item.trim().replace(/^['"]|['"]$/g, ''), i, true);
          else rows.push({ line: i, name: 'unresolved list', pinned: false });
        }
      }
      const indent = raw.search(/\S/);
      if (section === 'pip' && indent <= pipIndent) section = 'conda';
      if (section && /^-\s+pip\s*:/.test(text)) {
        pipIndent = indent;
        section = 'pip';
        continue;
      }
      if (section && /^-\s+/.test(text))
        spec(
          text
            .slice(1)
            .trim()
            .replace(/^['"]|['"]$/g, ''),
          i,
          section === 'conda',
        );
    } else if (file === 'pipfile' || file === 'pyproject.toml') {
      const head = text.match(/^\[([^\]]+)\]$/);
      if (head && !array) {
        section = head[1];
        continue;
      }
      if (section === 'project' && (array || /^dependencies\s*=\s*\[/.test(text))) {
        for (const m of text.matchAll(/["']([^'"]+)["']/g)) spec(m[1], i);
        array = !text.endsWith(']');
        continue;
      }
      if (['packages', 'dev-packages', 'tool.poetry.dependencies'].includes(section)) {
        const m = text.match(/^["']?([\w.-]+)["']?\s*=\s*(.*)$/);
        if (m)
          rows.push({
            line: i,
            name: m[1],
            pinned: version.test(
              m[2]
                .replace(/^\{\s*version\s*=\s*(["'][^"']+["'])\s*(?:,.*)?\}$/, '$1')
                .match(/^["'](?:==)?([\w.+-]+)["']$/)?.[1] || '',
            ),
          });
      }
    }
  }
  return rows;
}
