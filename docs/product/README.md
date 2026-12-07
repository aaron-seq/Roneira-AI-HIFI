# Product plan

Decision record dated **2026-10-20**. These documents define the product and its acceptance gates; proposed work is not a claim that it is already available.

Roneira helps a person understand a stock portfolio and helps an analyst inspect a forecast's evidence. The first experience should answer: what is my portfolio worth, which positions are gaining or losing, and how has its recorded value changed? The analyst experience should explain what a model used, what horizon it estimates, and how often its forecasts were available or useful against a baseline.

The initial software is free and open source under [MIT](../../LICENSE). There is no payment or license-fee flow. Private accounts and portfolios do not become public data. Provider quotes, news and derived artifacts have rights independent of the code license.

## Documents

| Document | Decision it supports |
|---|---|
| [Portfolio PRD](portfolio-prd.md) | Current valuation, recorded history, and the later ledger required for realized P&L and investment returns |
| [Analyst research PRD](analyst-research-prd.md) | Honest model methods, reproducible training, evaluation and prospective outcomes |
| [Market-data PRD](market-data-prd.md) | A governed data project covering rights, provenance, quality and reproducibility |
| [Open-source and hosting PRD](open-source-hosting-prd.md) | Contribution, free initial access and evidence required before considering paid hosting |
| [Project status](PROJECT-STATUS.md) | Where to resume: open pull requests, merge order, current decisions, risks and owner actions |
| [Threat model](../security/THREAT-MODEL.md) | Assets, trust boundaries, controls and known security gaps |
| [Delivery plan](delivery-plan.md) | Priorities, dependencies, metrics and risks (historical record) |
| [Decision records](../adr/README.md) | Implemented versus proposed contracts and choices requiring explicit human review |
| [Complete delivery audit](delivery-audit-2026-10-21.md) | Historical dispositions of closed issues and unresolved review threads |

The repository [README](../../README.md) is the setup and capability entry point. [Model behavior](../../ml/MODELS.md), [real-market research](../../ml/research/README.md), [architecture](../../ARCHITECTURE.md) and [data-story calculations](../data-stories-2026-10-13.md) carry technical detail.

## Current position

Implemented capabilities and limits are listed in the [README](../../README.md#what-you-can-do). The [2026-10-19 research report](../../ml/research/results-2026-10-19.md) records the model evidence: no research candidate was promoted.

## Product principles

- Explain value and limitations in the main workflow, using currency, source session and coverage beside the figure.
- Preserve unknowns. Missing quotes are not zero value; an unavailable model is not a successful no-change forecast.
- Separate portfolio value changes, investment returns, forecast error, directional hit rate and strategy profit.
- Keep a measurable decision trail: requirements, issue, implementation, review, validation and release evidence.
- Publish reproducible code and permitted aggregate research; keep private data and restricted downloads out of contributions.
- Let evidence decide model promotion. A training run, green test suite or attractive score alone does not establish forecasting quality.

There are no delivery-date promises in this plan. Work advances through the gates in the delivery plan, and issue status remains the execution source of truth.

## Pick up work

Start with the [project status](PROJECT-STATUS.md). Current work is tracked in [Milestone M5](https://github.com/aaron-seq/Roneira-AI-HIFI/milestone/5) and [Project #16](https://github.com/users/aaron-seq/projects/16). The earlier backlog, including #189 and decision review #198, was archived as **not planned** on 2026-10-27; closure does not implement requirements or accept Proposed ADRs. These PRDs are dated 2026-10-20, and their backlog issue numbers are historical. Confirm a focused scope before resuming an archived task. The [data project](../../data/README.md) supplies validation commands and synthetic fixtures.
