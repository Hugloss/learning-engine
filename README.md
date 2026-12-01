# Learning Engine

Public, subject-neutral learning runtime extracted from `Hugloss/ordjakten` at source commit `44130d4531521f3bcc794f37a45000a0bfbfbf86` (28 November 2026).

This package provides generic assessment, evidence, question projection, private-policy ports and server-only, paced question delivery. **It does not contain proprietary questions, answer keys, subject-specific grading, application games, or users' private data.**

## Test

```sh
npm test
```

The [December 1 protected-delivery and evidence hardening checkpoint](docs/LEARNING-ENGINE-SECURITY-CYCLES-137-146-2026-12-01.md) records ten merged engine PRs, exact merge SHAs, reproduced defects, focused test limitations and remaining native/release gates. This is **not** a production qualification or release approval.

The server-side delivery library and HTTP adapter require trusted production authentication, private bank and policy implementations, a durable cross-worker transactional store, and short-lived authorized media endpoints. The in-memory store is for tests only. A public repository does not itself imply an open-source license; package distribution remains `UNLICENSED` pending an explicit licensing choice.

The original Ordjakten is currently a legacy public source snapshot, not the source of truth for new engine changes. See [SECURITY.md](SECURITY.md).

## Bank-neutral registry and sessions

`QuestionPlatform.createRegistry()` and `QuestionSession.create()` are also owned by this package and migrated from the original Ordjakten browser runtime. They accept independently owned bank adapters and typed response/assessment definitions, preserving stable bank-scoped IDs and exam-feedback secrecy. For backward compatibility their browser UMD globals retain the old `OrdjaktenQuestionPlatform`/`OrdjaktenQuestionSession` names; new applications should depend on the module exports instead.

## Unordered multi-select assessment

The shared engine now supports `responseSpec.kind = "multi-select"`
with `selectionCount` and a private `assessmentSpec.correctOptionIds`
set. For example, an authored game can require two selections out of four
without regarding their order as meaningful.

- Selection count and option labels are public presentation attributes.
- Correct option IDs remain private assessment data. Input must select
  exactly `selectionCount` **distinct, admitted** option IDs.
- The protected-delivery adapter shuffles opaque one-session choice IDs,
  translates them on the server and rejects unknown, duplicate, short,
  oversized or malformed answer arrays.
- The protected question envelope now **requires opaque per-session
  option IDs** for all choice-based kinds, preventing accidental direct
  projection of canonical authoring IDs.
- Tests and grading cannot infer calibrated learning mastery or publish
  a private bank simply because a generic evaluator exists.

This is a reusable assessment capability, **not a migration of authored
Ordjakten magic-lab answers**. Those belong in the private
`learning-knowledge-bank` and require their own editorial,
server-integration and real-browser QA gates.

