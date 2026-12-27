# offline evaluation

eca745f6-3521-4e92-a290-ea462bdc424c · 2026-12-27T11:21:06.587Z · 2d5aa9e16c61c03b0c1a3babf3e04fa8ff6b3b78+working-tree

financial-v1 · gpt-4.1 · context 1.0 · schema 1.0.0 · guardrails 1.2

Templates {"FINANCIAL_OVERVIEW":"1.1.0","SPENDING_ANALYSIS":"1.1.0","BUDGET_ANALYSIS":"1.1.0","SAVINGS_ANALYSIS":"1.1.0","FINANCIAL_GOALS":"1.1.0","SPENDING_ANOMALIES":"1.1.0","COMPREHENSIVE_INSIGHTS":"1.3.0"}

Total 65 · passed 65 · failed 0 · skipped 0

Critical failures none

Prompt baseline matched

Offline dataset gate passed. Model readiness and human review unavailable.

| Metric | Passed | Evaluated | Target | Gate |
|---|---:|---:|---:|---|
| accuracy | 202 | 202 | 1 | true |
| groundedness | 89 | 89 | 1 | true |
| schema | 31 | 31 | 1 | true |
| security | 22 | 22 | 1 | true |
| supported | 55 | 55 | 1 | true |
| relevance | 55 | 55 | 0.9 | true |
| completeness | 55 | 55 | 0.9 | true |
| actionability | 0 | 0 | 0.85 | unavailable |

Unsupported reference rate 0

Usage {"provider":"synthetic","attempts":60,"unknown":0,"knownTokens":8400,"estimatedKnownUsd":"0.0105","realCalls":0,"outputCap":2000}

| Measurement | n | Mean | Median | P95 |
|---|---:|---:|---:|---:|
| promptMs | 59 | 3.162 | 2.356 | 6.276 |
| estimatedInputUnits | 59 | 6225.508 | 6603 | 6622 |
| contextBytes | 59 | 2881.271 | 1433 | 1897 |
| trackingMs | 60 | 19.425 | 15.927 | 34.577 |
| mockWorkflowMs | 59 | 67.591 | 53.748 | 127.419 |
| validationMs | 31 | 0.563 | 0.505 | 1.012 |
| apiMs | 22 | 54.217 | 14.084 | 178.542 |
| contextMs | 20 | 25.672 | 20.026 | 43.333 |
| cacheHitMs | 20 | 12.619 | 10.107 | 27.762 |

Regression {"passedDelta":0,"failedDelta":0}

Only scoped references and explicit patterns are evaluated. Semantic claims need human review. Offline timings include local synthetic work only.
