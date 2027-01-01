/* exported renderThreads, startHere */
// "Loose Threads": the report as a map. Uses el, link, date and current from app.js.
const STATES = {
  found: { mark: '●', label: 'Clue found' },
  partial: { mark: '◐', label: 'Partly found' },
  missing: { mark: '○', label: 'Open end' },
  unchecked: { mark: '?', label: "Couldn't check" },
  input: { mark: '●', label: 'You entered' },
  info: { mark: '●', label: 'Recorded' },
  yours: { mark: '◉', label: 'Added by you' },
};
let threadView = 'map';

function rowState(row) {
  if (row.label === 'Target result') return row.missing.length ? 'unchecked' : 'input';
  if (!row.missing.length) return 'found';
  if (row.evidence.length) return 'partial';
  return row.status === "Couldn't check" ? 'unchecked' : 'missing';
}

// One node per checklist row. Older saved reports without a checklist use their evidence rows.
function branchNodes(r) {
  const rows =
    r.repro?.rows ??
    (r.checks ?? []).map((c) => ({
      label: c.label,
      missing: c.value === 'Unresolved' ? [c.label.toLowerCase()] : [],
      status: "Couldn't check",
      evidence:
        c.value === 'Unresolved'
          ? []
          : [
              {
                name: c.value,
                path: c.label,
                via: c.source,
                link: c.link,
                text: c.excerpt ?? c.value,
              },
            ],
      step: 'Check the linked source.',
    }));
  return rows.map((row) => {
    const base = rowState(row),
      added = r.userEvidence?.[row.label]?.length;
    const state = added ? 'yours' : base;
    let detail = STATES[base].label;
    if (base === 'partial' || base === 'missing')
      detail += ' · ' + row.missing.join(', ') + ' missing';
    if (added) detail = 'Added by you · automated result: ' + detail;
    return { key: row.label, label: row.label, state, detail, row };
  });
}

// Paper, repository and the path taken next. A node exists only once its result has arrived.
function spineNodes(r) {
  const nodes = [];
  if (r.paper !== undefined)
    nodes.push({
      key: 'paper',
      label: 'Paper',
      state: r.paper ? 'info' : 'unchecked',
      detail: r.paper ? 'DOI matched' : 'DOI unresolved',
      facts: [r.paper?.title ?? r.doi, r.paper?.year],
      link: 'https://doi.org/' + r.doi,
      via: r.paper?.via,
    });
  if (r.project !== undefined) {
    const mention = r.checks?.find((c) => c.label === 'Paper and code link');
    const linked = mention?.value === 'README mentions this paper';
    nodes.push({
      key: 'repo',
      label: 'Repository',
      state: r.project ? 'info' : 'unchecked',
      detail: !r.project
        ? 'Unavailable'
        : r.project.archived
          ? 'Archived'
          : r.project.disabled
            ? 'Disabled'
            : 'Not archived',
      thread: linked ? 'found' : !mention || !r.project || !r.paper ? 'unchecked' : 'missing',
      threadLabel: linked
        ? 'README mentions the paper'
        : !mention || !r.project || !r.paper
          ? '? Link not checked'
          : 'Paper link unresolved',
      facts: [r.repo, r.project?.license],
      link: 'https://github.com/' + r.repo,
      via: r.project?.via,
      quoteVia: mention?.source,
      quote: linked ? mention.excerpt : null,
      quoteLink: linked ? mention.link : null,
    });
  }
  const closed = r.project?.archived || r.project?.disabled;
  if (closed && r.forks?.length) {
    const files = r.forks.flatMap((f) => f.comparison?.files ?? []);
    const unsure = r.forks.some((f) => !f.comparison || f.comparison.incomplete);
    const changed = files.some((f) => f.kind);
    nodes.push({
      key: 'forks',
      label: 'Forks',
      state: unsure ? 'unchecked' : 'info',
      detail: unsure
        ? 'Comparison incomplete'
        : changed
          ? 'Changes to review'
          : 'No code changes found',
      thread: unsure ? 'unchecked' : 'found',
      facts: [r.forks.length + ' compared', ...r.forks.map((f) => f.name)],
      link: 'https://github.com/' + r.repo + '/forks',
      via: r.forks[0].comparison?.via,
    });
  } else if (r.task && r.project) {
    nodes.push({
      key: 'next',
      label: closed ? 'Forks' : 'Contribution',
      state: closed ? 'unchecked' : 'info',
      detail: r.task.title,
      thread: closed ? 'unchecked' : 'found',
      facts: [r.task.detail],
      link: r.task.link,
    });
  }
  return nodes;
}

function node(parent, n, open) {
  const button = el(open ? 'button' : 'div', parent, null, 'node state-' + n.state);
  if (open) {
    button.type = 'button';
    button.setAttribute('aria-haspopup', 'dialog');
    button.dataset.key = n.key;
    button.onclick = () => open(n);
  }
  el('span', button, STATES[n.state].mark, 'mark').setAttribute('aria-hidden', 'true');
  const text = el('span', button, null, 'node-text');
  el('strong', text, n.label);
  el('span', text, n.detail, 'node-detail');
  return button;
}

function drawMap(parent, r, open) {
  const spine = el('ol', parent, null, 'spine');
  for (const n of spineNodes(r)) {
    const item = el('li', spine, null, n.thread ? 'thread-' + n.thread : '');
    node(item, n, open);
    if (n.threadLabel) el('small', item, n.threadLabel, 'thread-label');
  }
  if (!r.repro && !r.checks?.length) return;
  const branches = el('ul', parent, null, 'branches');
  for (const n of branchNodes(r)) node(el('li', branches, null, 'thread-' + n.state), n, open);
}

function drawList(parent, r, open) {
  const table = el('table', parent, null, 'thread-list');
  const head = el('tr', el('thead', table));
  for (const title of ['Item', 'State']) el('th', head, title).scope = 'col';
  const body = el('tbody', table);
  for (const n of [...spineNodes(r), ...branchNodes(r)]) {
    const row = el('tr', body),
      first = el('th', row);
    first.scope = 'row';
    const button = el('button', first, n.label, 'plain');
    button.type = 'button';
    button.dataset.key = n.key;
    button.onclick = () => open(n);
    button.setAttribute('aria-haspopup', 'dialog');
    el('td', row, [n.detail, n.threadLabel].filter(Boolean).join(' · '));
  }
}

function renderThreads(parent, r) {
  const section = el('article', parent, null, 'threads');
  section.id = 'threads';
  const top = el('div', section, null, 'row');
  el('h2', top, 'Loose Threads');
  const toggle = el('div', top, null, 'toggle-view');
  const body = el('div', section);
  const open = (n) => openDrawer(r, n, draw);
  function draw() {
    body.replaceChildren();
    (threadView === 'map' ? drawMap : drawList)(body, r, open);
    for (const b of toggle.children)
      b.setAttribute('aria-pressed', String(b.dataset.view === threadView));
  }
  for (const [view, title] of [
    ['map', 'Map'],
    ['list', 'List'],
  ]) {
    const button = el('button', toggle, title);
    button.type = 'button';
    button.dataset.view = view;
    button.onclick = () => {
      threadView = view;
      draw();
    };
  }
  el(
    'p',
    section,
    'Solid thread: clue found. Dashed: open end. Dotted: could not check. A clue is not proof that a result reproduces.',
    'legend',
  );
  draw();
  return {
    open: (key) => {
      const n = [...spineNodes(r), ...branchNodes(r)].find((x) => x.key === key);
      if (n) open(n);
    },
  };
}

// The first step of the work plan, so this card can never disagree with it.
function startHere(parent, r, threads) {
  const step = r.plan?.[0];
  if (!step) return;
  const card = el('article', parent, null, 'start');
  el('div', card, 'Start here', 'kicker');
  el('h2', card, typeof step === 'string' ? step : step.title);
  if (step.done) el('p', card, step.done);
  const row = r.repro?.rows?.find((x) => x.step === step.title);
  if (row) {
    const button = el('button', card, 'Explore this open end', 'primary');
    button.type = 'button';
    button.onclick = () => threads().open(row.label);
  }
}

function openDrawer(r, n, redraw) {
  const drawer = $('drawer'),
    body = $('drawerBody');
  body.replaceChildren();
  el('div', body, STATES[n.state].mark + ' ' + STATES[n.state].label, 'kicker');
  const heading = el('h2', body, n.label);
  heading.id = 'drawerTitle';
  heading.tabIndex = -1;
  el('p', body, n.detail);
  const row = n.row;
  if (!row) {
    for (const fact of n.facts ?? []) if (fact) el('p', body, String(fact));
    if (n.quote) {
      el('blockquote', body, n.quote);
      link(body, 'View the matching line', n.quoteLink);
      if (n.quoteVia)
        el('small', body, 'README · ' + n.quoteVia + ' · ' + date(r.date) + ' UTC', 'provenance');
    }
    if (n.via) el('small', body, n.via + ' · ' + date(r.date) + ' UTC', 'provenance');
    link(el('p', body), 'View original source', n.link);
  } else {
    if (row.evidence.length) el('h3', body, 'What was found');
    for (const ev of row.evidence) {
      const item = el('div', body, null, 'clue');
      if (ev.name) el('strong', item, ev.name);
      el('blockquote', item, ev.text ?? '');
      const line = ev.link?.match(/#L(\d+)$/)?.[1];
      el(
        'small',
        item,
        [ev.path + (line ? ' · line ' + line : ''), ev.via, date(r.date) + ' UTC']
          .filter(Boolean)
          .join(' · '),
        'provenance',
      );
      if (ev.via !== 'User supplied') link(el('div', item), 'View original source', ev.link);
    }
    if (row.missing.length) {
      el('h3', body, 'Still missing');
      el('p', body, row.missing.join(', '));
      el('h3', body, 'Where to begin');
      el('p', body, row.step);
      if (!row.evidence.length && r.repro) {
        const inspected = (r.repro.inspected ?? []).map((f) => f.path).join(', ');
        el(
          'p',
          body,
          inspected
            ? 'Sources inspected in this run: ' +
                inspected +
                '. Absence here does not mean absence from the repository.'
            : 'No source could be inspected.',
        );
      }
    }
    ownEvidence(body, r, n, redraw);
  }
  if (!drawer.open) {
    drawer.onclose = () =>
      document
        .querySelector('#threads [data-key="' + CSS.escape(drawer.dataset.key) + '"]')
        ?.focus();
    drawer.showModal();
  }
  drawer.dataset.key = n.key;
  heading.focus();
}

// Personal notes sit beside the automated result and never replace it.
function ownEvidence(body, r, n, redraw) {
  const section = el('section', body, null, 'yours');
  el('h3', section, 'Your evidence');
  const list = r.userEvidence?.[n.key] ?? [];
  const changed = () => {
    $('save').textContent = 'Save changes';
    redraw();
    const row = r.repro?.rows?.find((x) => x.label === n.key) ?? n.row;
    openDrawer(r, { ...branchNodes(r).find((x) => x.key === n.key), row }, redraw);
  };
  list.forEach((item, i) => {
    const entry = el('div', section, null, 'clue');
    el('blockquote', entry, item.note);
    if (item.url) link(el('div', entry), item.url, item.url);
    el('small', entry, 'Added by you · ' + date(item.date), 'provenance');
    const remove = el('button', entry, 'Remove', 'plain');
    remove.type = 'button';
    remove.onclick = () => {
      list.splice(i, 1);
      if (!list.length) delete r.userEvidence[n.key];
      changed();
    };
  });
  const form = el('form', section, null, 'add');
  const url = el('input', el('label', form, 'Source link (optional)'));
  url.type = 'url';
  url.maxLength = 300;
  url.pattern = 'https://.*';
  url.placeholder = 'https://';
  const note = el('textarea', el('label', form, 'What did you find?'));
  note.required = true;
  note.maxLength = 500;
  note.rows = 3;
  el('button', form, 'Add evidence').type = 'submit';
  el(
    'small',
    form,
    'Stays in this browser. Press Save in the report to keep it. JSON exports include it.',
    'provenance',
  );
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!note.value.trim()) return;
    r.userEvidence ??= {};
    r.userEvidence[n.key] ??= [];
    r.userEvidence[n.key].push({
      url: url.value.trim(),
      note: note.value.trim(),
      date: new Date().toISOString(),
    });
    changed();
  };
}
