# Learning Engine hardening checkpoint — Cycles 137–146

**Recorded:** December 1, 2026  
**Repository:** `Hugloss/learning-engine` (public, subject-neutral runtime; `private: true`, `UNLICENSED`)  
**Scope:** Ten confirmed, independently merged fixes, with exact GitHub merge commits. No release, publication, grading-policy qualification, login, account persistence or production deployment.

This checkpoint is independent of concurrent HTTP-adapter work and of the separately maintained learning-app migration/release checkpoints. Cycle numbering is a reporting convenience; **PR numbers and merge commits are the authoritative audit identities**.

## Verified GitHub merge receipts

| Cycle | PR | GitHub merge commit | Concrete correction | Source-exact isolated JS test bodies |
| --- | --- | --- | --- | ---: |
| 137 | [#138](https://github.com/Hugloss/learning-engine/pull/138) | `35560b5ea681b140912f0e69f485747f6979b89f` | Reject malformed UTF-16 authenticated tenant/learner IDs and overlong principals before account transactions | 3/3 |
| 138 | [#139](https://github.com/Hugloss/learning-engine/pull/139) | `5faa61826f33637f3ce782b8b15a2dcfb7eb34ee` | Pin persisted session fields before one-active-session validation/admission | 4/4 |
| 139 | [#140](https://github.com/Hugloss/learning-engine/pull/140) | `b327f6f745578e50fcbb7979ef2a535aea38c3d9` | Require physical ordering/multi-select answer array data slots | 3/3 |
| 140 | [#141](https://github.com/Hugloss/learning-engine/pull/141) | `c39083de52f512574b4d29283a0d5483e10674d3` | Require physical own private-plan question-reference array slots | 2/2 |
| 141 | [#143](https://github.com/Hugloss/learning-engine/pull/143) | `e658e314f632b7913d291cdecadd92e59aa50b1b` | Reject getter-backed private option entries before protected learner release | 2/2 |
| 142 | [#144](https://github.com/Hugloss/learning-engine/pull/144) | `e211df8ee43a388cb29b74212ed9ad1ae3c0ec4a` | Reject getter-backed private media entries before protected learner release | 2/2 |
| 143 | [#146](https://github.com/Hugloss/learning-engine/pull/146) | `cd1b53f60914fafde10a771cf0d2db98b708036b` | Pin custom evaluator methods and grading provenance when registered | 9/9 |
| 144 | [#147](https://github.com/Hugloss/learning-engine/pull/147) | `dee07ec7ecfc5e4623f9c92ba5a469e4d7557c84` | Pin standalone session presenter and assessor methods throughout a round | 11/11 |
| 145 | [#148](https://github.com/Hugloss/learning-engine/pull/148) | `8a83d5e5ea1cb0befd267547c2015a6e942c8625` | Require physical own array entries for public/protected question and media snapshots | 4/4 |
| 146 | [#149](https://github.com/Hugloss/learning-engine/pull/149) | `e613891ac9d0e107661d336dcb6e9afb4574d705` | Reject getter-backed learning evidence arrays that could promote draft attempts | 39/39 |

**Verification accounting: 79/79 focused source-exact JavaScript test body executions passed across ten implementations.** These contain overlapping existing regressions and are **not 79 unique tests**. Each test body was evaluated against fetched source modules in an isolated JavaScript harness with constrained Node built-in simulations. This was **not a native Node.js test runner**, complete `npm test`, actual bank integration or a real browser acceptance run. New native-style regression files are committed in the corresponding PRs and should be executed on real checkouts.

## Reproduced defects

- **Active session bypass:** A persisted getter returned `active` during validation, then `completed` at the one-active-session gate. The original implementation created a second protected session. Capturing top-level stored records as owned data removes that switching authority; compact completed history still qualifies.
- **False qualified learning evidence:** A getter-backed decision evidence array returned a synthetic reviewed attempt instead of its draft observation. The original evidence summary reported a qualified independent attempt; the corrected snapshot rejects the getter without invoking it.
- **Grader provenance substitution:** A registered custom evaluator could replace `grade()` and its identity/revision, converting an incorrect assessment into a correct one with altered provenance. Registration now pins the authorized methods and identity, retaining method receiver compatibility.
- **Standalone assessment downgrade:** Removing `assessDetailed` and changing the fallback `assess` after session creation changed a valid detailed incorrect outcome into a correct result without detailed evidence. The session now pins the original ports.
- **Unowned choices, plans and media:** Array-index getters were accepted as question plans, learner choices, private media or submitted answer selections. The corresponding protected/public paths now require bounded own data descriptors and preserve normal dense arrays.
- **Malformed authenticated keys:** Unpaired UTF-16 principal IDs were allowed into account/session transactions. They now fail closed before storage operations and before oversized ID trimming.

## Boundaries preserved

- `learning-engine` contains no original Ordjakten answer bank, proprietary thresholds, private learner data, publishing approvals, authentication implementation or deployed server.
- Choice-based protected delivery still uses opaque per-session IDs, pacing and quota enforcement. Tests retain test/exam feedback secrecy.
- Correct and incorrect learning evidence must be based on validated, stable canonical identities and grading ports, not mutable adapter hooks.
- Ordinary Swedish Unicode and paired emoji remain valid where the relevant opaque key or text contract permits them.
- No GitHub Actions workflow, auto-publishing path, external dependency or license change was introduced.

## Still-unverified release qualification

1. **Native Node:** In a real authorized `learning-engine` checkout, run `npm test` (or `node --test tests/*.test.js`). Capture the exact `HEAD` SHA, counts, failures and environment. These commands were **not** executed for this checkpoint.
2. **Four repositories:** From the actual `learning-app` checkout with distinct sibling `learning-engine`, `learning-policies` and private `learning-knowledge-bank`, run `npm run verify:learning:local`, optionally with the documented strict clean-checkout mode. Save the pinned commit IDs and outputs.
3. **Real authored content/gameplay:** Run `npm run verify:content`, `npm run smoke:all` and private bank/animal integration checks against the real permissioned content, checking scoring, story/mystery progression, 12 world maps, privacy of answers, mini-games and original gameplay parity.
4. **Browser/accessibility/editorial:** Run the opt-in Chromium smoke and independently validate mobile, read-first, keyboard, screen reader and reduced motion. Animal/emotional-literacy review requires genuine editorial evidence and must not be bypassed.
5. **Production HTTPS:** On an approved real domain, separately verify secure reverse proxy, authentication, durable cross-worker storage, media authorization, account quotas, TLS and `PUBLIC_ORIGIN=https://<approved-domain> npm run smoke:public`. No live service was deployed.
6. **Legacy continuity:** Keep `Hugloss/ordjakten` available until gameplay parity and all security, browser, editorial and HTTPS gates pass. Previous public content cannot become private retroactively.

**Release decision:** Blocked pending real native multi-repository, browser, editorial and HTTPS acceptance evidence. Passing isolated regressions or merging these PRs is not production approval.
