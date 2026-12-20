# Retrieval eval

Embedding model: `text-embedding-3-small` · top 6 chunks (what the agent sees) · 47 scored questions

| Metric | Value |
| --- | --- |
| hit@1 | 93.6% |
| hit@3 | 100.0% |
| hit@5 | 100.0% |
| MRR | 0.965 |
| recall@5 | 98.4% |

| Kind | Questions | hit@5 | MRR |
| --- | --- | --- | --- |
| single | 41 | 100.0% | 0.959 |
| multi | 3 | 100.0% | 1.000 |
| cross-lingual | 3 | 100.0% | 1.000 |

Top similarity: in-scope min 0.395, median 0.675; out-of-scope max 0.460

## Not ranked first

| id | rank | question | expected | got first |
| --- | --- | --- | --- | --- |
| q04 | 2 | How do I upgrade my Nx monorepo to a newer Angular version and fix what breaks afterwards? | migrating-an-angular-nx-workspace-to-v17 | starting-angular-projects-with-nx |
| q27 | 3 | How can each lazy loaded feature module register its own part of the NgRx state? | separating-state-into-angular-modules-with-ngrx | angular-state-management-comparison |
| q39 | 2 | How do I build my first store with withState, withComputed and withMethods? | ngrx-signal-store-getting-started, extending-the-ngrx-signal-store-with-a-custom-feature | angular-state-management-comparison |
