# Learning Engine

Public, subject-neutral learning runtime extracted from `Hugloss/ordjakten` at source commit `44130d4531521f7d515022db54148c9eabecb3e47d` (28 November 2026).

This package provides generic assessment, evidence, question projection, private-policy ports and server-only, paced question delivery. **It does not contain proprietary questions, answer keys, subject-specific grading, application games, or users' private data.**

## Test

```sh
npm test
```

The server-side delivery library and HTTP adapter require trusted production authentication, private bank and policy implementations, a durable cross-worker transactional store, and short-lived authorized media endpoints. The in-memory store is for tests only. A public repository does not itself imply an open-source license; package distribution remains `UNLICENSED` pending an explicit licensing choice.

The original Ordjakten is currently a legacy public source snapshot, not the source of truth for new engine changes. See [SECURITY.md](SECURITY.md).
