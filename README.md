# OpenEnds

*Every End comes with a Beginning*

Investigate a paper and a public GitHub repository together. OpenEnds follows citations, checks for implementation options and turns gaps in the evidence into a short work plan.

![OpenEnds BERT report with the original repository recommendation](docs/bert-report.png)

**Example finding.** The [BERT README](https://github.com/google-research/bert/blob/master/README.md#L1098) contains the exact paper title. Across three shortlisted forks we found only documentation, agent instructions or no changed files. The plan starts from the original. [Inspect the recorded sources](submission/evidence.json).

[Watch the 16-second tour](docs/tour.gif) · [Mobile map](docs/mobile.png) · [Evidence drawer](docs/drawer.png)

## Start locally

Use Node 24 and PowerShell in this directory. No npm dependencies are required for the app.

```powershell
.\Start.ps1 -Port 4318 -Dev
```

Enter the Produck key in the hidden prompt or press Enter for public APIs only. Open [the workspace](http://127.0.0.1:4318/). The development switch restarts Node when imported server files change. A normal launch without arguments uses port 4317. Close the window to end the session.

The app binds to IPv4 loopback. Use public identifiers and public search terms only. Produck receives those requests when configured. Direct API access is off by default. Enabling it allows OpenAlex, Crossref and GitHub to receive individual lookups when routing fails or there is no key. Produck credentials stay on the server. Saved snapshots use browser local storage, scoped to the address and port. Target text goes to the local server only. Research notes stay in your browser. JSON exports include the target, notes, search terms and activity. Review them before sharing.

On macOS or Linux, run `PORT=4318 node server.mts`. Supply `PRODUCK_API_KEY` through your local secret manager or select direct access in the form. Never paste keys into source files.

## Loose Threads

Each report opens as a map from paper to repository to forks or contributions, with the reproducibility checks branching from it. A solid thread means a clue was found, a dashed thread is an open end and a dotted thread could not be checked. Select any node to see the matching line, its source and date. A list view shows the same information as a table.

You can add your own evidence to a checklist item. It is labelled **Added by you**, stays in your browser and is included in JSON exports. It never replaces the automated result. During a live run, threads appear as each result arrives.

## Explore without an API key

Open **Library → Recorded examples** to inspect BERT, Transformers or a deliberately missing DOI. Each example uses a recorded response. Its date and source log refer to the original investigation. Saved progress stays in your browser. Deleting that copy restores the bundled example.

## Try the two paths

1. Select **BERT**. Set six hours and choose hardware. Leave the optional topic blank to reserve the full comparison budget. For fork results, enable direct lookups if permitted. Enter a target such as **Table 2 · BERT Large ensemble + TriviaQA · SQuAD 1.1 Test F1 93.2** from the [BERT paper](https://aclanthology.org/N19-1423.pdf) before investigating to enable the file review. Expand clues in the checklist to see the source lines.
2. Choose **Edit inputs**, then **Transformers**. Inspect the sampled issues and pull requests. OpenEnds requests up to 100 records per issue, PR and fork list, subject to the route schema. GitHub’s issue feed can contain pull requests. The report separates feed size from open issues, and returned forks from shortlisted forks. OpenEnds first screens the original issue descriptions for existing work, PR references and holds. Empty or unavailable descriptions cannot qualify. It compares eligible candidates with sampled open PRs and checks up to three timelines. A contribution focus favors matching titles and labels, and sessions of two hours or less favor smaller tasks. Neither preference overrides a veto or estimates completion time. It withholds recommendations for missing or incomplete discussions, linked PRs and possible claims or holds. These English text heuristics can miss competing work or over-filter issues. Recheck the discussion on GitHub.
3. Open **Research** and expand **Compare papers**. Add method, dataset and metric notes after reading each linked source. Mark later citations as extending, testing or only citing the work, or leave the role unresolved. These are your assessments. Tick a milestone and save. Reopen the snapshot in Library. Export JSON to preserve the evidence and event log independently of browser storage.
4. Try a malformed DOI to see local validation. A well-formed missing DOI such as `10.18653/v1/openends-missing-0000` should leave paper identity unresolved while retaining any valid repository evidence.

## How it works

- `server.mts` accepts one investigation at a time. It streams newline-delimited JSON and cancels work on disconnect or after 100 seconds.
- `lib/router.mts` discovers Produck routes at runtime, verifies the GET template and parameters, and validates returned records. Runs allow 12 provider attempts and 40 HTTP requests, or 22 attempts and 55 requests with a target, including discovery, inspection and retries. If GitHub returns a rate limit, subsequent direct GitHub lookups stop for that run. These counts do not measure credits.
- `lib/investigate.mts` matches identifiers, uses the OpenAlex work ID for citing works, and chooses forks or contribution checks according to repository status. Search results use one returned sample, with up to six papers displayed per list. The planner allocates time by rule.
- `lib/repro.mts` looks for evidence in the README and asset names from up to five releases. Entering a target adds a tree lookup and up to six selected text files of at most 250 KB each. No repository code is executed. The checks cover the user-supplied target, dataset and split, dependencies, weights, run command, settings, metric and hardware. Missing items turn into time-boxed plan steps.
- `public/` contains the responsive interface, snapshot library and export. No third-party scripts, analytics, model execution or outbound posting.

**Reading the checklist.** Found means a clue matched in the inspected material. A single pin cannot establish a complete environment. A checkpoint link may be inaccessible. A supplied target is recorded as your input. OpenEnds does not read the paper to validate that score. It uses the first recognized benchmark in the target. Examples include SQuAD, MNLI (MultiNLI), SuperGLUE, MNIST, Fashion-MNIST, CIFAR, COCO, WMT, WikiText, AG News and LibriSpeech. Include the dataset version and specify test or validation. Matching uses headings and nearby text. Mixed benchmarks, unfamiliar names and implicit version labels can still lead to missing or misleading clues. Inspect the source to confirm the clue applies to your exact result.

**Not found in inspected files** means the relevant sample lacked at least one required clue. **Couldn't check** means there was no suitable source to inspect or the target was blank. Expand the source list for unreadable files. Neither outcome establishes absence across a repository.

This is an evidence review. A matching DOI and repository do not prove author endorsement. Citations do not establish agreement. A fork's activity does not establish fidelity. The tool neither certifies novelty nor executes experiments.

## Verification

```powershell
node --test tests/*.test.mts
```

Optional live tests need Chrome, Python with Playwright installed and the configured server at port 4318. These tests make real provider calls and opt into public fallback in isolated browser contexts.

```powershell
python tests/browser.py bert
python tests/browser.py hf
```

Live data and permissions can change. Check the activity log before diagnosing missing results. During development Produck returned HTTP 401 for GitHub releases, forks, comparisons, repository files and issue timelines. The direct GitHub fallback was tested separately. The REST integration is independent of MCP plugin pairing or judging checks.

## Install and work offline

Open the workspace once while connected. Use Install when offered or the browser’s app installation menu. Return to the same address and port. The service worker caches the seven static shell files and three public examples in one JSON file. Saved reports and milestones stay in local storage. New investigations require the local server and network access. Offline reports can be opened and exported. Clearing site data removes local reports. A phone cannot reach a PC using its own loopback address.

Run `python tests/pwa.py` with Chrome and Playwright to test a temporary profile, offline reload and reconnection. This test uses a synthetic snapshot and no provider calls.

## Data flow

```mermaid
flowchart LR
  UI[Browser] -->|DOI and repository| S[Local Node server]
  S --> R[Produck search and inspection]
  R --> A[OpenAlex]
  R --> G[GitHub]
  S -. optional direct reads .-> D[OpenAlex, Crossref or GitHub]
  A --> E[Source validation]
  G --> E
  D --> E
  E -->|Streamed report| UI
  UI -->|Save| L[Local library]
```

Use the activity log to inspect individual requests, source labels and failures.

### README evidence

The server checks complete text READMEs for a DOI, an arXiv ID derived from an arXiv DOI, or the resolved title on a single line. Matching ignores case and repeated spaces. A match includes its line number and text (only the matched fragment on long lines). Mentions can be citations to other projects. Author endorsement remains unverified. Missing or incomplete content leaves the association unverified.

### Branch comparisons

For archived or disabled repositories, the three most recently pushed eligible forks in the returned sample are candidates. GitHub compares the upstream and fork default branches. Commit distances describe divergence. The file list describes changes on the fork side from the merge base and may stop at 300 files. Evaluation and data path matches are review hints. A fork is suggested only when all comparisons are complete and a recognized code, configuration or data path changed. Markdown, documentation and agent instructions do not qualify. Filename rules may miss unfamiliar file types. Any missing comparison, missing list or possible truncation makes the result incomplete. The plan follows the same decision. Use the per-file links to review actual diffs on GitHub. Some comparisons may be skipped when fallback consumes the request budget.

See the [write-up](submission/WRITEUP.md) and [three recorded investigations](submission/evidence.json) for examples with and without direct fallback.

## From a paper to an experiment

1. Paste a DOI or arXiv link. Leave the repository blank to find candidates. Catalog matches work locally. Optional direct search sends the identifier to GitHub. Check the association before selecting a repository.
2. Describe a benchmark and target. Open a thread with Enter to inspect the line, source and date when available. Escape returns to the map. The list view uses a table with row and column headers.
3. Record personal evidence separately and save the report. In the reproduction log, record the command, environment, metric, reference and observed score. OpenEnds never executes commands. Compare only like-for-like metrics and splits.
4. Markdown and Print / PDF summarize the findings and scores. Personal evidence, command and environment stay out of those exports. Full JSON includes private notes. Review it before sharing.

## Development and deployment

Node 24 runs the app without installed packages. For development use npm ci --ignore-scripts, npm run typecheck, npm run lint and npm test. The workflow also uses the Chrome preinstalled on the Ubuntu runner and Python Playwright for tests/pwa.py. Set TEST_URL to use a different local port.

In local mode, set OPENENDS_GITHUB_TOKEN through a server-side secret manager if needed. Use a read-only token with public data access only. Eligible direct GitHub reads are cached in memory for two minutes. The server accepts up to six investigation attempts and twenty suggestion attempts per rolling minute per process. Investigations run one at a time.

### Recorded demo container

Build with `docker build -t openends-demo .` and run with `docker run --rm -p 127.0.0.1:8080:8080 openends-demo`. Visit http://localhost:8080. For a host behind a TLS proxy, set OPENENDS_DEMO_HOST to the exact external hostname including any nonstandard port and preserve the Host header. This mode serves recorded examples and rejects live operations. It refuses to start with provider credentials. Live investigations remain loopback-only. A public live service would need individual authentication, shared quotas and abuse controls.

## Limitations

- A source match is a clue. It does not establish repository ownership, novelty, reproducibility or issue availability. Examples are dated snapshots. Rate limits, route permissions and truncated evidence can leave gaps.
- File inspection is bounded. Common requirements, Conda, TOML and Docker declarations are recognized. Complex YAML, TOML, nested includes, lockfile resolution and arbitrary build scripts are outside the parser's scope. Dataset names and aliases are limited.
- [The review worksheet](docs/review.csv) records an identifier-only README check on January 1, 2027. Eight of eleven HEAD READMEs contained the expected arXiv identifier. Three did not match. This measures identifier coverage only. For each pair, independently inspect the publication and repository, mark correct, wrong, missed or uncertain, and cite the line supporting the verdict. Human review is pending.
- For a usability study, ask five volunteers to find the BERT split gap, inspect a citation, save a note, reopen offline and export a report. Record task completion and points of confusion without collecting private notes. No participant results are claimed.

## License

[MIT](LICENSE) covers the project code. Linked research papers and external repository content retain their own licenses.
