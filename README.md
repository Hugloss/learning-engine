# Learning Engine

Public, subject-neutral learning runtime extracted from `Hugloss/ordjakten` at source commit `44130d4531521f3bcc794f37a45000a0bfbfbf86` (28 November 2026).

This package provides generic assessment, evidence, question projection, private-policy ports and server-only, paced question delivery. **It does not contain proprietary questions, answer keys, subject-specific grading, application games, or users' private data.**

## Test

```sh
npm test
```

The server-side delivery library and HTTP adapter require trusted production authentication, private bank and policy implementations, a durable cross-worker transactional store, and short-lived authorized media endpoints. The in-memory store is for tests only. A public repository does not itself imply an open-source license; package distribution remains `UNLICENSED` pending an explicit licensing choice.

The original Ordjakten is currently a legacy public source snapshot, not the source of truth for new engine changes. See [SECURITY.md](SECURITY.md).

## Bank-neutral registry and sessions

`QuestionPlatform.createRegistry()` and `QuestionSession.create()` are also owned by this package and migrated from the original Ordjakten browser runtime. They accept independently owned bank adapters and typed response/assessment definitions, preserving stable bank-scoped IDs and exam-feedback secrecy. For backward compatibility their browser UMD globals retain the old `OrdjaktenQuestionPlatform`/`OrdjaktenQuestionSession` names; new applications should depend on the module exports instead.
