# OpenEnds
*Every end comes with a Beginning*

A fork can be several commits ahead without changing the implementation. OpenEnds helps researchers decide where to start by checking what actually changed.

Given a DOI and a public GitHub repository, OpenEnds uses Produck REST to discover read routes, inspect their parameters and fetch OpenAlex and GitHub records. It checks the README for a reference to the paper and builds a time-boxed plan that can be saved offline.

The GitHub README returned through Produck contained the exact BERT paper title on [line 1098](https://github.com/google-research/bert/blob/master/README.md#L1098). That mention alone cannot establish author endorsement. In the BERT investigation, OpenEnds sampled 100 forks and compared three. One had no changed files. The others changed only Markdown and `llms.txt`. OpenEnds recommended the original repository and used that same decision in the plan. A failed comparison or potentially truncated file list would have left the result incomplete.

For Transformers, the app screened 100 pull requests and checked the discussion on issue #52527. It found no obvious overlap in the sample. Availability still needs a fresh check before starting.

Produck denied some managed GitHub reads. The first two investigations used opt-in direct GitHub access for those gaps. In the third, direct access was off. A deliberately missing DOI returned 404, and an inaccessible fork list left the comparison incomplete. The [activity records](evidence.json) preserve these outcomes and their sources.

The Produck Codex plugin was linked after initial implementation. These records describe application requests and do not establish a verified development trace or measured replay gains.
