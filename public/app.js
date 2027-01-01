const $ = (id) => document.getElementById(id),
  form = $('form'),
  fields = form.elements;
let current,
  events = [],
  controller,
  online = false,
  configured = false,
  library = [];
try {
  library = JSON.parse(localStorage.getItem('openends') || '[]');
} catch {
  /* Browser storage may be unavailable. */
}
$('count').textContent = library.length;
function el(tag, parent, text, cls) {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text;
  if (cls) e.className = cls;
  parent.append(e);
  return e;
}
function link(parent, text, url) {
  if (!/^https:\/\/(github\.com|doi\.org|openalex\.org)\//i.test(url))
    return el('span', parent, text);
  const a = el('a', parent, text + ' ↗');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}
function settings() {
  $('targetNote').hidden = !fields.target.value.trim();
  $('defaults').textContent = fields.hours.value + ' h · ' + fields.hardware.value;
  const search = !fields.repo.value.trim();
  $('submit').textContent = search ? 'Find repositories' : 'Investigate';
  $('submit').disabled = !online || (!search && !configured && !fields.fallback.checked);
}
form.oninput = settings;
fields.hours.oninvalid = () => {
  $('options').open = true;
};
let retry;
function disconnected() {
  clearTimeout(retry);
  retry = setTimeout(connect, 5000);
  online = false;
  $('status').textContent = 'Offline';
  $('status').classList.remove('on');
  $('offline').hidden = false;
  settings();
}
const privacy = $('privacy').textContent;
function connect() {
  clearTimeout(retry);
  return fetch('/api/status')
    .then((r) => r.json())
    .then(({ configured: c, demo }) => {
      clearTimeout(retry);
      if (demo) {
        online = false;
        $('offline').hidden = true;
        $('status').textContent = 'Recorded demo';
        $('privacy').textContent =
          'Open Library for recorded examples. Live requests are disabled.';
        $('submit').disabled = true;
        if (!current && !document.querySelector('dialog[open]')) $('library').click();
        return;
      }
      online = true;
      $('offline').hidden = true;
      $('privacy').textContent = privacy;
      configured = c;
      $('status').textContent = c ? 'Produck configured' : 'Public APIs only';
      $('status').classList.toggle('on', c);
      if (!c)
        $('privacy').textContent =
          'Enable to send lookups to OpenAlex, Crossref and GitHub, or restart with a Produck key.';
      settings();
    })
    .catch(disconnected);
}
addEventListener('offline', disconnected);
addEventListener('online', connect);
addEventListener('focus', () => {
  if (!online) connect();
});
connect();
if ('serviceWorker' in navigator)
  navigator.serviceWorker.register('/sw.js').catch(() => {
    $('offline').textContent = 'Offline mode unavailable in this browser.';
    $('offline').hidden = false;
  });
addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  $('install').hidden = false;
  $('install').onclick = async () => {
    $('install').hidden = true;
    await event.prompt();
  };
});
addEventListener('appinstalled', () => {
  $('install').hidden = true;
});
settings();
function fill(data) {
  for (const name of ['doi', 'repo', 'idea', 'target', 'hours', 'hardware'])
    fields[name].value = data[name] ?? '';
  fields.skill.value = data.skill || 'any';
  settings();
}
for (const button of document.querySelectorAll('[data-example]'))
  button.onclick = () => {
    const bert = button.dataset.example === 'bert';
    fields.target.value = '';
    settings();
    fields.doi.value = bert ? '10.18653/v1/N19-1423' : '10.18653/v1/2020.emnlp-demos.6';
    fields.repo.value = bert ? 'google-research/bert' : 'huggingface/transformers';
    $('suggestions').replaceChildren();
    settings();
    fields.doi.focus();
  };
$('clear').onclick = () => {
  form.reset();
  $('suggestions').replaceChildren();
  settings();
  $('error').textContent = '';
  fields.doi.focus();
};
function showScreen(run) {
  $('home').hidden = run;
  $('run').hidden = !run;
  $('error').textContent = '';
  window.scrollTo(0, 0);
}
function busy(on) {
  for (const id of ['save', 'export', 'markdown', 'pdf']) $(id).hidden = on;
  $('library').disabled = on;
  $('back').disabled = on;
  $('cancel').hidden = !on;
}
function log(event) {
  events.push(event);
  el(
    'li',
    $('events'),
    [event.via, event.label, event.outcome, event.ms != null ? event.ms + ' ms' : '']
      .filter(Boolean)
      .join(' · '),
  );
  $('total').textContent = events.length + ' events';
  if (!current && $('progress')) $('progress').textContent = event.label + ' · ' + event.outcome;
}
const date = (s) =>
  s
    ? new Date(s).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : 'Date unknown';
function comparison(parent, r) {
  const citing = new Set((r.citations?.works || []).map((w) => w.url));
  const references = new Map();
  for (const w of [...(r.citations?.works || []), ...(r.related?.works || [])])
    references.set(w.url, w.title);
  if (!references.size) return;
  const panel = el('details', parent, null, 'matrix');
  el('summary', panel, 'Compare papers · your notes');
  el(
    'p',
    panel,
    'Open each source and record what it actually reports. Classify citations after reading the paper. Save to keep your notes locally. JSON exports include them.',
  );
  if (r.target) el('p', panel, 'Target · ' + r.target);
  const table = el('table', panel);
  const head = el('tr', el('thead', table));
  for (const heading of ['Paper', 'Method', 'Dataset', 'Metric', 'Citation role'])
    el('th', head, heading).scope = 'col';
  const body = el('tbody', table);
  const original = 'https://doi.org/' + r.doi;
  for (const [url, title] of [[original, r.paper?.title || r.doi], ...references]) {
    const row = el('tr', body);
    const header = el('th', row);
    header.scope = 'row';
    link(header, title, url);
    const notes = r.notes?.[url] || {};
    for (const field of ['Method', 'Dataset', 'Metric', 'Citation role']) {
      const cell = el('td', row);
      const role = field === 'Citation role';
      if (role && !citing.has(url)) {
        el('small', cell, url === original ? 'Original' : 'Search result');
        continue;
      }
      const label = el('label', cell);
      el('span', label, field);
      const control = el(role ? 'select' : 'input', label);
      if (role) {
        for (const option of ['Unreviewed', 'Extends', 'Tests', 'Only cites', 'Unclear'])
          el('option', control, option);
      } else {
        control.placeholder = 'Add note';
        control.maxLength = 120;
      }
      control.setAttribute('aria-label', field + ' for ' + title);
      control.value = notes[field] ?? (role ? 'Unreviewed' : '');
      control.oninput = () => {
        r.notes ??= {};
        r.notes[url] ??= {};
        r.notes[url][field] = control.value;
        $('save').textContent = 'Save changes';
      };
    }
  }
}
function renderNextStep(r, section) {
  const next = section('Repository next step', 'next');
  el('h3', next, r.task.title);
  el('p', next, r.task.detail);
  link(next, 'Inspect on GitHub', r.task.link);
  if (r.fit) {
    const reason =
      r.fit.skill === 'any'
        ? ''
        : (r.fit.matched ? 'Title or labels match ' : 'No title or label match for ') +
          r.fit.skill +
          '. ';
    el('p', next, reason + r.fit.scope + ' Completion time is unknown.');
  }
}

function renderChecklist(r, section) {
  let readiness;
  if (r.repro) {
    readiness = section('Reproducibility checklist');
    el(
      'p',
      readiness,
      'Found means a source contains a clue. Verify it against the selected result. No experiment was run.',
    );
    const scope = el('details', readiness, null, 'scope');
    el('summary', scope, r.repro.coverage + ' · ' + r.repro.inspected.length + ' sources');
    for (const file of r.repro.inspected)
      link(el('div', scope), file.path + ' · ' + file.via, file.link);
    if (r.repro.unavailable.length)
      el('p', scope, 'Unavailable · ' + r.repro.unavailable.join(', '));
    for (const row of r.repro.rows) {
      const line = el('div', readiness, null, 'item');
      const name = el('div', line);
      el('strong', name, row.label);
      const content = el('div', line);
      el('span', content, row.status, row.status === 'Found' ? 'found' : 'missing');
      if (row.missing.length) el('small', content, 'Still needed · ' + row.missing.join(', '));
      for (const ev of row.evidence) {
        if (ev.via === 'User supplied') el('p', content, ev.text + ' · user supplied');
        else {
          const source = el('details', content, null, 'source');
          el('summary', source, ev.name + ' · ' + ev.path);
          el('blockquote', source, ev.text);
          link(source, 'View source · ' + ev.via, ev.link);
        }
      }
    }
  }
  return readiness;
}

function renderEvidence(r, section, item) {
  const evidence = section('Repository and paper evidence');
  el(
    'p',
    evidence,
    'The paper and repository were supplied together. Check the authors’ link, dataset split and metric before comparing results.',
  );
  for (const c of r.checks) {
    const cell = item(evidence, c.label, c.value, c.link, c.source);
    if (c.excerpt) {
      el('small', cell, c.kind + ' · line ' + c.line + ' · author endorsement unverified');
      el('blockquote', cell, c.excerpt);
    }
  }
  if (r.project?.pushed)
    item(
      evidence,
      'Last push',
      date(r.project.pushed),
      'https://github.com/' + r.repo,
      r.project.via,
    );
  return evidence;
}

function renderForks(r, section, item) {
  if (r.forks.length) {
    const forks = section('Fork candidates');
    el(
      'p',
      forks,
      'Ahead and behind count commits relative to the original default branch. File flags use filenames and need review.',
    );
    for (const f of r.forks) {
      const cell = item(forks, 'Pushed ' + date(f.date), f.name, f.url);
      const c = f.comparison;
      if (!c) {
        el('small', cell, 'Branch comparison unresolved');
        continue;
      }
      el('small', cell, r.repo + ' @ ' + f.base + ' → ' + f.name + ' @ ' + f.head + ' · ' + c.via);
      link(el('div', cell), c.ahead + ' ahead · ' + c.behind + ' behind', c.link);
      if (!c.files) {
        el('small', cell, 'Changed files unresolved');
        continue;
      }
      if (!c.files.length) {
        el('small', cell, c.incomplete ? 'File list incomplete' : 'No changed files returned');
        continue;
      }
      const details = el('details', cell, null, 'changes');
      const flags = c.files.filter((file) => file.review).length;
      el('summary', details, c.files.length + ' files returned · ' + flags + ' flagged for review');
      if (c.incomplete || c.files.length >= 300)
        el('small', details, 'The file list may be incomplete.');
      for (const file of c.files) {
        const caption =
          (file.review ? 'Review · ' : '') +
          (file.kind ? file.kind + ' · ' : '') +
          file.path +
          ' · ' +
          file.status;
        const row = el('div', details);
        if (file.diff) link(row, caption + ' · view diff', file.diff);
        else row.textContent = caption;
      }
    }
  }
}

function renderResearch(r, root, section, item) {
  const papers = el('div', root, null, r.idea ? 'papers' : '');
  const works = (title, list, desc, reason) => {
    const a = section(title);
    papers.append(a);
    el('p', a, reason || desc);
    if (reason) return;
    if (!list) el('p', a, 'Unresolved. Review the source and lookup status in the activity log.');
    else if (!list.works.length) el('p', a, 'No qualifying records in the inspected sample.');
    else for (const w of list.works) item(a, date(w.date), w.title, w.url, list.via);
  };
  if ('citations' in r)
    works(
      'Later citations',
      r.citations,
      r.paper?.id
        ? 'Citation only · cites:' +
            r.paper.id.split('/').pop() +
            '. A reference alone cannot confirm or challenge the result.'
        : 'A verified OpenAlex work ID is needed.',
      r.citationNote,
    );
  if (r.idea)
    works(
      'Related work',
      r.related,
      'OpenAlex search for “' +
        r.idea +
        '”. Compare the method, dataset and metric. This search cannot establish novelty.',
    );
  comparison(papers, r);
  return papers;
}

function show(r, saved = false) {
  current = r;
  busy(false);
  $('trace').open = false;
  const root = $('report');
  root.replaceChildren();
  const section = (title, cls) => {
    const a = el('article', root, null, cls);
    el('h2', a, title);
    return a;
  };
  const item = (a, label, value, href, source) => {
    const row = el('div', a, null, 'item');
    el('span', row, label);
    const d = el('div', row);
    link(d, value, href);
    if (source) el('small', d, source);
    return d;
  };
  el(
    'div',
    root,
    (r.example ? 'Recorded example' : saved ? 'Saved report' : 'Investigation') +
      ' · ' +
      date(r.date) +
      ' UTC',
    'kicker',
  );
  el('h1', root, r.paper?.title || 'Paper unresolved · ' + r.doi);
  el('p', root, [r.paper?.authors?.join(', '), r.paper?.year, r.repo].filter(Boolean).join(' · '));
  const coverage = el('div', root, null, 'coverage');
  const sources = new Set(
    [
      r.paper?.via,
      r.project?.via,
      ...r.checks.map((c) => c.source),
      ...r.forks.map((f) => f.comparison?.via),
      r.citations?.via,
      r.related?.via,
    ].filter(Boolean),
  );
  for (const source of sources) el('span', coverage, source);
  if (!r.paper)
    el(
      'p',
      root,
      'The DOI could not be verified. Repository findings are independent of the paper.',
    );
  if (!r.project)
    el(
      'p',
      root,
      'Repository unavailable. Check the address or review access in the activity log.',
    );
  const limit = events.find((e) => e.outcome.includes('GitHub rate limit reached'));
  if (limit) el('p', root, limit.outcome + '. Direct GitHub checks are incomplete.');
  if (events.some((e) => /HTTP 401/.test(e.outcome)))
    el(
      'p',
      root,
      'Some routes denied access. Check each source label and the activity log for direct lookups.',
    );
  else if (
    events.some((e) =>
      /HTTP [45]|Network or format|Unrecognized|unavailable|No compatible/.test(e.outcome),
    )
  )
    el('p', root, 'Some requests failed. Check the activity log for retries and direct lookups.');
  let threads;
  startHere(root, r, () => threads);
  threads = renderThreads(root, r);
  renderNextStep(r, section);
  const jumps = el('div', root, null, 'jumps');
  const readiness = renderChecklist(r, section);
  const evidence = renderEvidence(r, section, item);
  renderForks(r, section, item);
  const papers = renderResearch(r, root, section, item);
  const plan = section('Exploration plan · ' + (r.hours || 4) + ' h · ' + (r.hardware || 'CPU'));
  const journal = experimentLog(section('Reproduction log'), r);
  for (const [target, label] of [
    [$('threads'), 'Map'],
    [readiness, 'Checklist'],
    [evidence, 'Evidence'],
    [papers, 'Research'],
    [plan, 'Plan'],
    [journal, 'Log'],
    [$('trace'), 'Activity'],
  ]) {
    if (!target) continue;
    target.id ||= label.toLowerCase();
    const button = el('button', jumps, label);
    button.onclick = () => {
      if (target.id === 'trace') target.open = true;
      target.scrollIntoView();
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
    };
  }
  r.completed ??= [];
  r.plan.forEach((m, i) => {
    const label = el('label', plan, null, 'step'),
      box = el('input', label);
    box.type = 'checkbox';
    box.checked = !!r.completed[i];
    box.onchange = () => {
      r.completed[i] = box.checked;
      $('save').textContent = 'Save changes';
    };
    const d = el('span', label, typeof m === 'string' ? m : m.minutes + ' min · ' + m.title);
    if (m.done) el('small', d, m.done);
  });
  el('small', plan, 'Suggested time limits. Save to keep your checklist on this device.');
  $('total').textContent =
    r.calls + ' provider attempts' + (r.requests ? ' · ' + r.requests + ' total requests' : '');
  $('save').textContent = library.some((x) => x.report.date === r.date)
    ? 'Saved'
    : 'Save to library';
}
$('back').onclick = () => showScreen(false);
$('cancel').onclick = () => controller?.abort();
form.onsubmit = async (e) => {
  e.preventDefault();
  if (!online) return disconnected();
  const body = Object.fromEntries(new FormData(form));
  body.fallback = fields.fallback.checked;
  if (!body.repo.trim()) return findRepos(body);
  controller = new AbortController();
  events = [];
  current = null;
  showScreen(true);
  busy(true);
  $('trace').open = true;
  $('events').replaceChildren();
  $('total').textContent = '';
  $('report').replaceChildren();
  el('h2', $('report'), 'Checking sources…');
  el('article', $('report'), null, 'threads').id = 'live';
  const live = { doi: body.doi, repo: body.repo };
  el('p', $('report'), 'Matching the DOI and public repository…').id = 'progress';
  try {
    const res = await fetch('/api/investigate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) throw Error(await res.text());
    let buffer = '';
    for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        const msg = JSON.parse(line);
        if (msg.activity) log(msg.activity);
        if (msg.partial) {
          Object.assign(live, msg.partial);
          $('live').replaceChildren();
          el('h2', $('live'), 'Threads so far');
          drawMap($('live'), live);
        }
        if (msg.error) throw Error(msg.error);
        if (msg.result) show(msg.result);
      }
    }
    if (!current) throw Error('The stream ended before a report arrived.');
  } catch (err) {
    busy(false);
    $('markdown').hidden = $('pdf').hidden = $('save').hidden = $('export').hidden = true;
    $('report').replaceChildren();
    if (!events.length) showScreen(false);
    $('error').textContent = controller.signal.aborted ? 'Investigation cancelled.' : err.message;
  }
};
function persist(rows) {
  try {
    localStorage.setItem('openends', JSON.stringify(rows));
    library = rows;
    $('count').textContent = rows.length;
    return true;
  } catch {
    alert('Storage unavailable. Export your report instead.');
    return false;
  }
}
$('save').onclick = () => {
  if (
    persist([
      structuredClone({ report: current, events }),
      ...library.filter((x) => x.report.date !== current.date),
    ])
  )
    $('save').textContent = 'Saved';
};
$('export').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify({ report: current, events }, null, 2)], { type: 'application/json' }),
  );
  a.download =
    'OpenEnds-' +
    current.repo.replace('/', '-') +
    '-' +
    current.date.slice(0, 19).replaceAll(':', '-') +
    '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
const dialog = document.querySelector('dialog');
function openSnapshot(entry) {
  dialog.close();
  showScreen(true);
  fill(entry.report);
  events = [];
  $('events').replaceChildren();
  entry.events.forEach(log);
  show(structuredClone(entry.report), true);
}
async function loadExamples() {
  const pane = $('samples');
  if (pane.childElementCount) return;
  pane.textContent = 'Loading recorded examples…';
  try {
    const response = await fetch('/examples.json');
    if (!response.ok) throw Error();
    const records = await response.json();
    pane.replaceChildren();
    for (const { events: history, ...report } of records) {
      const name = !report.paper
        ? 'Missing DOI'
        : report.project.archived
          ? 'BERT'
          : 'Transformers';
      const button = el('button', pane, name);
      button.onclick = () => {
        const existing = library.find((entry) => entry.report.date === report.date);
        openSnapshot(existing ?? { report: { ...report, example: true }, events: history });
      };
    }
  } catch {
    pane.textContent = 'Examples unavailable. Reconnect and reopen the library.';
  }
}
$('close').onclick = () => dialog.close();
$('library').onclick = function openLibrary() {
  loadExamples();
  const list = $('saved');
  list.replaceChildren();
  if (!library.length) el('p', list, 'Save a report to revisit it here.');
  for (const entry of library) {
    const row = el('div', list, null, 'row'),
      r = entry.report;
    el(
      'button',
      row,
      (r.example ? 'Example · ' : '') +
        r.repo +
        ' · ' +
        date(r.date) +
        ' · ' +
        r.date.slice(11, 16) +
        ' UTC',
    ).onclick = () => openSnapshot(entry);
    el('button', row, 'Delete').onclick = () => {
      if (
        confirm('Delete this saved investigation?') &&
        persist(library.filter((x) => x !== entry))
      ) {
        openLibrary();
        if (current?.date === r.date) $('save').textContent = 'Save to library';
      }
    };
  }
  if (!dialog.open) dialog.showModal();
};

function markdownReport(r) {
  const clean = (s) =>
    String(s ?? '')
      .replace(/\s+/g, ' ')
      .replace(/[\\[\]*_<>#\x60]/g, '\\$&');
  const ref = (name, url) =>
    /^https:\/\/(?:github\.com|doi\.org|openalex\.org)\//.test(url)
      ? '[' + clean(name) + '](' + url.replaceAll(')', '%29').replaceAll('(', '%28') + ')'
      : clean(name);
  const lines = [
    '# ' + clean(r.paper?.title || 'Unresolved paper'),
    '',
    (r.example ? 'Recorded example' : 'OpenEnds investigation') + ' · ' + clean(r.date),
    '',
    ref(r.doi, 'https://doi.org/' + r.doi) + ' · ' + ref(r.repo, 'https://github.com/' + r.repo),
    '',
    '## ' + clean(r.task.title),
    clean(r.task.detail),
    '',
    '## Reproducibility checklist',
  ];
  for (const row of r.repro?.rows || []) {
    lines.push('- **' + clean(row.label) + '** · ' + clean(row.status));
    for (const e of row.evidence) lines.push('  - ' + ref(e.path, e.link) + ' · ' + clean(e.text));
    if (row.missing.length) lines.push('  - Still needed · ' + clean(row.missing.join(', ')));
  }
  lines.push('', '## Sources');
  for (const c of r.checks)
    lines.push('- ' + ref(c.label, c.link) + ' · ' + clean(c.value) + ' · ' + clean(c.source));
  for (const f of r.forks)
    lines.push(
      '- ' +
        ref(f.name, f.comparison?.link || f.url) +
        ' · ' +
        (f.comparison && !f.comparison.incomplete
          ? f.comparison.files.length + ' changed files'
          : 'Incomplete comparison'),
    );
  lines.push('', '## Work plan');
  r.plan.forEach((m, i) =>
    lines.push('- [' + (r.completed?.[i] ? 'x' : ' ') + '] ' + clean(m.title || m)),
  );
  if (r.experiments?.length) {
    lines.push('', '## Reproduction log', 'User-entered scores. Commands and environment omitted.');
    for (const run of r.experiments)
      lines.push(
        '- ' +
          clean(run.date) +
          ' · ' +
          clean(run.metric) +
          ' · paper ' +
          run.reference +
          ' · observed ' +
          run.score +
          ' · ' +
          difference(run),
      );
  }
  lines.push('', 'A source match alone cannot verify a reproduction.');
  return lines.join('\n');
}
$('markdown').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob([markdownReport(current)], { type: 'text/markdown;charset=utf-8' }),
  );
  a.download = 'OpenEnds-' + current.repo.replace('/', '-') + '.md';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('pdf').onclick = () => {
  const copy = el('pre', document.body, markdownReport(current), 'printReport');
  window.addEventListener('afterprint', () => copy.remove(), { once: true });
  window.print();
};

fields.doi.addEventListener('input', () => {
  $('suggestions').replaceChildren();
  $('error').textContent = '';
});
async function findRepos(body) {
  const panel = $('suggestions');
  panel.textContent = 'Looking for repositories…';
  $('submit').disabled = true;
  $('error').textContent = '';
  try {
    const res = await fetch('/api/suggest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ doi: body.doi, fallback: body.fallback }),
    });
    if (!res.ok) throw Error(await res.text());
    const { source, repos } = await res.json();
    if (fields.doi.value !== body.doi) return;
    panel.textContent =
      source +
      (repos.length
        ? ' · Verify the connection before using the code.'
        : ' No candidate found. Enter a repository manually.');
    for (const repo of repos) {
      const b = el('button', panel, repo);
      b.type = 'button';
      b.onclick = () => {
        fields.repo.value = repo;
        panel.replaceChildren();
        settings();
        fields.repo.focus();
      };
    }
  } catch (e) {
    panel.textContent = e.message;
  } finally {
    settings();
  }
}

function difference(run) {
  const delta = Number((run.score - run.reference).toPrecision(12));
  return delta === 0
    ? 'Same score'
    : Math.abs(delta) + (delta > 0 ? ' above paper' : ' below paper');
}
function experimentLog(panel, r) {
  el(
    'p',
    panel,
    'Compare scores using the same metric, units and split. Commands are notes only. Keep secrets out. Save the report to keep entries on this device.',
  );
  const list = el('div', panel);
  const form = el('form', panel, null, 'experiment');
  const grid = el('div', form, null, 'grid');
  const names = [
    ['metric', 'Metric and split', 'SQuAD 1.1 · Test F1'],
    ['reference', 'Paper score', '93.2'],
    ['score', 'Your score', '92'],
    ['environment', 'Environment', 'Python, GPU, packages'],
    ['command', 'Command', 'python evaluate.py'],
  ];
  for (const [name, label, hint] of names) {
    const field = el('input', el('label', grid, label));
    field.name = name;
    field.placeholder = hint;
    field.maxLength = 500;
    field.required = true;
    if (['reference', 'score'].includes(name)) {
      field.type = 'number';
      field.step = 'any';
    } else
      field.oninput = () => field.setCustomValidity(field.value.trim() ? '' : 'Enter a value.');
  }
  const result = el('output', form, '', 'delta');
  function draw() {
    list.replaceChildren();
    for (const [i, x] of (r.experiments || []).entries()) {
      const item = el('div', list, null, 'runEntry');
      el('strong', item, x.metric + ' · ' + x.score + ' vs ' + x.reference + ' · ' + difference(x));
      el('small', item, date(x.date) + ' · ' + x.environment);
      el('code', item, x.command);
      const remove = el('button', item, 'Remove entry');
      remove.onclick = () => {
        if (confirm('Remove this log entry?')) {
          r.experiments.splice(i, 1);
          draw();
          $('save').textContent = 'Save changes';
        }
      };
    }
  }
  function scores() {
    return {
      reference: form.elements.reference.valueAsNumber,
      score: form.elements.score.valueAsNumber,
    };
  }
  form.oninput = () => {
    const x = scores();
    result.value = Number.isFinite(x.score - x.reference) ? difference(x) : '';
  };
  el('button', form, 'Add entry', 'primary');
  form.onsubmit = (e) => {
    e.preventDefault();
    const x = scores();
    if (!Number.isFinite(x.score - x.reference)) {
      result.value = 'Enter two finite scores.';
      return;
    }
    const entry = {
      ...Object.fromEntries(new FormData(form)),
      ...x,
      date: new Date().toISOString(),
    };
    (r.experiments ??= []).unshift(entry);
    draw();
    form.reset();
    result.value = 'Entry added. Save the report to keep it.';
    $('save').textContent = 'Save changes';
  };
  el(
    'small',
    panel,
    'JSON includes commands and environment. Markdown and PDF include scores only.',
  );
  draw();
  return panel;
}
