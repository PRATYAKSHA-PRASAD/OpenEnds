# OpenEnds
*Every End comes with a Beginning*

A fork can be several commits ahead without changing the implementation. OpenEnds helps researchers decide where to start by checking what actually changed.

Given a DOI and a public GitHub repository, OpenEnds uses Produck REST to discover read routes, inspect their parameters and fetch OpenAlex and GitHub records. It checks the README for a reference to the paper and builds a time-boxed plan that can be saved offline.

The GitHub README returned through Produck contained the exact BERT paper title on [line 1098](https://github.com/google-research/bert/blob/master/README.md#L1098). That mention alone cannot establish author endorsement. In the BERT investigation, OpenEnds sampled 100 forks and compared three. One had no changed files. The others changed only Markdown and `llms.txt`. OpenEnds recommended the original repository and used that same decision in the plan. A failed comparison or potentially truncated file list would have left the result incomplete.

For [BERT Table 2](https://aclanthology.org/N19-1423.pdf), I entered the SQuAD 1.1 test F1 target of 93.2. The README and four sampled files gave clues about a command and hardware. A fresh Produck-assisted run on January 1 also located TensorFlow in requirements.txt via direct GitHub access. The test split, exact dependency pins, ensemble checkpoint, seed and scoring implementation remained unresolved. The plan turns those gaps into tasks. No experiment was run.

For Transformers, 100 feed records included 16 open issues. OpenEnds also screened 100 open pull requests. The author of [#52527](https://github.com/huggingface/transformers/issues/52527) described a local implementation in the original post. That was enough to skip it before checking timelines. The sampled discussions showed a hold on #52490 and linked work on #52406 and #52405. OpenEnds suggested auditing the setup instructions. Availability can change and the sample is limited.

Produck denied some managed GitHub reads. The first two investigations used opt-in direct GitHub access for those gaps. In the third, direct access was off. A deliberately missing DOI returned 404, and an inaccessible fork list left the comparison incomplete. The [activity records](evidence.json) preserve these outcomes and their sources.

The Produck Codex plugin was linked after initial implementation. The plugin reported that Codex was skipping its untrusted hooks. Running `produck check` without a workflow variant and phase returned usage instructions. These application records establish neither a verified development trace nor measured replay gains.

The report is shown as a map of evidence threads, where each open end links to its source clues and a place to start. The Loose Threads handoff credits Claude for the interface. Codex integrated it with repository suggestions, report exports and a local experiment log. The walkthrough uses recorded examples and an illustrative score of 92. No model was trained or evaluated.
