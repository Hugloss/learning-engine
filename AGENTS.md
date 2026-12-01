# AGENTS.md — Learning Engine

> Instructions for contributors and AI coding agents in this **public** repository. Read [README.md](README.md), [SECURITY.md](SECURITY.md), and affected tests before changing a public contract. This is a subject-neutral runtime, **not** a public question bank or deployed private teaching service.

## Purpose and authoritative boundaries

Own a small, versioned, reusable learning/assessment runtime with **no proprietary content**. Consumer applications and separately authorized servers provide question-bank adapters, gameplay presentation, authentication, private recommendation policies and actual data storage.

| Owner | Owns | Must not import into this package |
| --- | --- | --- |
| **Learning Engine (this repository)** | Generic registry, question/session contracts, evidence and grading, public-question projection, decision ports, paced protected-delivery protocols and HTTP adapter | School-specific facit, diagnosis/medical grading rules, proprietary mastery thresholds |
| [Ordjakten](https://github.com/Hugloss/ordjakten) | Public historical Swedish vocabulary game and GitHub Pages client, text UI and already published content | Another authoritative bank-neutral engine or private-account authentication |
| Separately permissioned learning-content bank | Real questions/answers, revisioned authored content, copyright provenance, subject expert review and private grade port | Public engine source, npm package, GitHub Pages static assets |
| Separately permissioned policy owner | Private recommendation thresholds and per-subject calibration | Public default policy, client-side JS, automatically inferred mastery |
| Product/backend integrator | Real user identity, authorization, durable transactional persistence, server clock, quotas, private media endpoints, deployment and operational logging | Assuming in-memory fixture mode is production safe |

**Never confuse a public Git repository with an approved open-source publication.** The current `package.json` is `private: true` and `license: UNLICENSED`. Changing license/publication or npm distribution is an explicit owner decision.

## Exact module ownership

| Path | Contract and safety |
| --- | --- |
| `index.js` | Explicit public module exports and package API; avoid new implicit globals |
| `src/question-platform.js` | Bank-neutral registration, stable bank-scoped IDs and typed response/assessment dispatch |
| `src/question-session.js` | Session state, question selection/attempt accounting and locked-test feedback |
| `src/assessment-v1.js` | Versioned assessment outcomes/evaluation levels, rubric compatibility, valid/invalid/incomplete evidence and assistance state |
| `src/decision-v1.js` | Versioned recommendation intent and verified bank scope/decision coordination, **not** the private ranking policy |
| `src/public-question-v1.js` | Explicit client-visible allowlist removing forbidden identifiers, labels and private answer/rubric information |
| `src/protected-delivery-v1.js` | Server-only, paced one-question release, opaque session/instance IDs, quotas and fail-closed adapter capabilities |
| `src/http-adapter-v1.js` | Thin HTTP contract; real auth/CSRF/CORS/TLS, authorized image tokens and durable storage belong to integrating server |
| `tests/*.test.js` | Synthetic deterministic behavior, forbidden leakage, stability and negative security cases |
| `.github/workflows/validate.yml` | Lightweight validation, **not** a deployment of the protected backend |

Keep `question-platform` and `question-session` APIs compatible with the legacy browser UMD global names for existing clients where explicitly promised; new projects should prefer module exports. If breaking a public contract, use a new version and explicit migration tests rather than mutating v1 silently.

## Assessment and evidence invariants

1. **Outcome is not grade.** `completed`, `invalid`, `incomplete`, `ungraded` and `needs-review` remain distinct. Incomplete/ungraded must not become grade zero or an incorrect independent attempt.
2. **Rubric authority.** A rubric is subject-authored and revisioned. A grader must be explicitly rubric-capable; no silent fallback invents a competence grade.
3. **Bounded evidence ledger.** A generic evidence ledger holds at most 20,000 attempts, matching the public decision-view population limit; an optional smaller local cap is allowed, but never a larger one. A rejected write must not mutate evidence or replay history.
4. **Independent attempts.** Preserve question instance ID, bank, question revision, assessment policy revision and evidence provenance. Duplicate attempt IDs and repeated independently qualified instance IDs fail at record time without modifying the ledger. Assistance, hints, retries, revealed answer and independent success must not be silently pooled.
5. **Unknown mastery.** A model/learner summary with insufficient evidence must remain unknown/insufficient. Do not calculate universal `novice` or `expert` thresholds without validated private subject-specific policy.
6. **Public projection only.** A public question object contains only explicitly allowed client-visible fields; no answer key, private recommendation policy, secret bank reference or internal correct-option IDs. Every public/protected prompt, stimulus, choice label and media alt text must reject invisible/bidirectional controls while preserving legitimate joined emoji and multiline learning text; add synthetic negative projection tests for any new display field. Option labels must also be distinct after Unicode NFC, Swedish case-folding and whitespace normalization, even when the choices have different opaque IDs. Enforce the same uniqueness during `QuestionPlatform` registration for single-choice, ordering and multi-select; do not defer ambiguous authored alternatives until browser projection. Also reject invisible or bidi-control text in prompts, optional situations and option labels at **registration**, including numeric questions: bank-neutral `present()` is consumed outside the public projection wrapper. Numeric authored interactions must not carry choice options or multi-select counts: the same rule already applies to public numeric responses, and invalid authoring should fail before presentation.
   **Display/wire integrity:** The public and protected envelope implementations
   must reject isolated UTF-16 surrogate code units in every child-facing text
   field, optional situation, choice label, media alt text, image URL and
   opaque envelope identifier, not silently convert them during JSON or
   URL transport. Continue to accept ordinary Swedish ÅÄÖ and legitimate
   astral/joined emoji. Check each bounded string's length **before** calling
   `.trim()` or other expensive Unicode processing. Add synthetic regressions
   for all public/protected entry points and verify ordinary valid text
   remains compatible. The generic engine still owns no private question
   bank, grading keys, or subject-specific editorial approval.

7. **Provider-neutral ports.** Consumer banks and policies supply their own implementations through injected typed ports. The engine must not import hidden server policies, external model providers, database clients, personal learner records or live bank data.
8. **Play versus test.** Exam-mode feedback, grading keys and review explanations remain withheld until the exact authorized completion condition; training-only hints cannot leak into sealed test response.

## Protected question delivery is not a deployed solution

The package has a **server-only protected-delivery contract**, but this repo is NOT the production authenticated service. A real integrator must provide an independently audited, trusted user identity and full transactional account store, with coordinated per-user quotas across workers and restarts.

- Session creation may request up to 100 questions but must not return a question list or answer inventory. The private plan must contain distinct bank-scoped question IDs; two revisions of the same ID are not independent questions in a single session. Only one opaque question instance may be released at a time under server-controlled cooldown/quotas.
- An early re-request cannot get a different question by refreshing. Invalid attempts must not advance the bank cursor or leak the correct answer. Opaque answer IDs issued earlier in an authenticated session must never be reused on another question, including after an answered step; a collision fails before persisting progress. The same rule applies to question instance IDs, including numeric questions with no choices. New session tokens must never collide with retained completed sessions for the same account. Persisted issued-choice and instance-ID histories must be bounded, well formed and duplicate-free; malformed account state fails closed rather than resetting replay protection. Persisted sessions must likewise have distinct nonempty IDs and valid nonnegative expiry timestamps, including older completed sessions; malformed or duplicated identifiers may not be silently pruned. The session phase must be explicitly `active` or `completed`; unknown phases cannot bypass the one-active-session gate. Historical sessions missing these newly added fields remain compatible. For stored sessions with private plans, validate bank-scoped unique question identities, mode, issued/answered bounds and exact outcome-count totals on every transaction; only metadata-only **completed** legacy sessions may lack a plan. The current issued question must correspond to the last planned reference and match `issued`/`answered` counters; an active session cannot silently lose an unanswered item or carry a contradictory `current.answered` marker. Invalid persisted plans must fail before content delivery or quota changes.
- One-at-a-time pacing limits **bulk automated harvesting**; it cannot guarantee that a legitimate user never records a revealed question, or stop distributed abuse across many accounts.
- Resuming a current protected question from transactional storage must **revalidate its allowlisted packet**, session/instance identity, original bank/question reference and opaque-to-canonical option mapping. The mapping must be a one-to-one set of own properties with distinct canonical options, and—where the stored history exists—every resumed opaque choice must have been issued by the current session. Never send raw stored packets directly to clients; reject corrupted packets without exposing private assessment data or advancing progress.
- Every HTTP endpoint must reauthenticate and authorize against the actual bank/account, not trust a client-supplied ID, timestamp, quota or snapshot claim.
- The backend must provide cross-worker transactional persistence, server-derived time, replay protection, secure cookie/session handling, no-cache responses and protected short-lived media URLs. Test-only in-memory storage is rejected in production unless explicitly authorized for fixtures.
- Static client JavaScript, service workers, source maps, Pages and public Git history are **not private**. Never copy proprietary bank contents or decision thresholds into this repository or generate client bundles containing them.

The public Ordjakten questions already present in public Git history **cannot be made secret retroactively** by moving them to a private project. A future genuinely protected bank must use independently authored, non-public content.

## Testing, dependencies and privacy

Node.js **20+**, no npm dependencies required for the core and no heavyweight Python/YOLO/LLM runtime. Keep the module small and import-safe; do not add auth provider, database, model runner or server hosting machinery to the public package just to satisfy a consumer's integration.

```sh
npm test
node --test tests/*.test.js
```

Test exact grading/feedback behavior, typed bank scope, duplicate attempt exclusion, invalid input, unknown/missing policy, auth capability refusal, quota/cooldown races, after-completion behavior and forbidden private key propagation. A model-free synthetic fixture proves contract behavior, not learning efficacy or medical accuracy.

**Public-repository confidentiality:** no student names, patient data, private school/class lists, secret questions, proprietary rubrics, real learner answers, credentials, private repo identifiers or production traces in code, tests, PRs, CI logs or generated artifacts. Use fictional cases without identifying details. See [SECURITY.md](SECURITY.md).

For documentation-only PRs, inspect links/contracts locally. `[skip ci]` may be used only when no code, tests, schemas, package/workflow behavior or sensitive assets changed; a skipped job is never a passing test.

## Agent PR acceptance

- Is the behavior genuinely bank-neutral and correctly owned by this repo?
- Has the v1 shape been preserved or intentionally versioned? Are all sensitive fields stripped from public projection?
- Does the protected path fail closed on missing independent auth, persistence and server clock capabilities?
- Are help versus independent answers, test versus training and insufficient evidence represented separately?
- Did actual Node tests pass locally? Record exact checks run and limits, not blanket claims.
- Are changes safe for a **public, unlicensed-yet** package with no private data, and do they avoid unnecessary hosted minutes?

## Additional response kind: unordered multi-select

- `multi-select` represents a **set**, not an ordered sequence. A
  question specifies `responseSpec.selectionCount`, while the private
  grader owns `assessmentSpec.correctOptionIds`.
- Keep question/bank authoring completely outside this public package.
  Never copy original Ordjakten lab choices, answers or proprietary
  selection policies into the generic engine.
- Update all three boundaries when adding a response kind:
  `QuestionPlatform` validate/grade/present, `PublicQuestion`
  projection/validation, and `ProtectedDelivery` opaque mapping.
- Protected packets of any choice-based kind must use per-session
  `choice-<32 lowercase hex>` IDs; raw canonical option IDs must
  fail closed. Do not weaken this validator to make a direct bank
  presentation pass.
- For `multi-select`, reject duplicates, wrong selection counts and
  unknown IDs before grading, and treat the set as unordered.
  Tests/exams must continue to hide feedback until authorized.



## Protected boundary lessons from Cycles 106–135

When extending the v1 protected-delivery or generic decision contracts,
preserve these tested, provider-neutral invariants:

- **Capture authorization before await.** Bank scopes, question plans,
  focus/skill identity, and private-policy method and revision are part
  of the original authorized request. Never call a replacement `recommend`
  method after a coordinator has pinned the policy identity.
- **Physical array entries are authoritative.** For untrusted bank plans,
  question options, submitted opaque answers, quota histories and issued
  identity lists, enforce a small length bound *before* walking, check
  every own numeric slot, and copy to a plain owned array. Do not rely on
  overridable `Array.map`, `every`, `filter`, `Symbol.iterator`,
  custom `constructor[Symbol.species]`, or storage-provided collections.
- **Validate what is later used.** Protected resume must compare the exact
  stored current question reference and opaque-to-canonical option map
  against its authorized plan/issued history, then grade with those
  captured primitives. Persisted plans, issued ID histories and outcome
  counters must be detached from getter-backed storage objects after
  complete validation so later question release or summary cannot retarget
  a valid decision.
- **Private adapters never author protocol errors.** Only errors created
  by this protected-delivery module may propagate their public `code`.
  Untrusted storage/bank exceptions, even those impersonating
  `unauthorized`, must be collapsed to safe error codes without
  copying source messages, secret values or stack traces to clients.
- **Stored histories remain constraints, not hints.** A malformed old
  session must not disappear through a custom iterator or filter. Enforce
  server time, valid state phase, unique session/question/opaque IDs,
  accountable starts/reveals and exact issued/answered/count totals.
  Preserve the documented legacy compact **completed** metadata case;
  do not infer that an active session lacking a plan is safe.
- **Write regression pairs.** Every new spoof/mutation guard needs an
  adversarial fixture showing the old failure and a valid authoring/session
  fixture showing compatible behavior. Favor native `npm test` in real
  authorized checkouts. Source-exact isolated JS or synthetic browser
  evidence must be labeled as limited, never a full native/browser pass.

These rules support the reusable public engine only. They are **not**
authorization to publish a private question bank, activate unreviewed content,
enable accounts, deploy protected storage, or declare Ordjakten replaced.
See the checkpoint in `Hugloss/learning-app/MIGRATION.md` for current
qualification and archival gates.


## HTTP adapter error and header integrity — 1 December 2026

A production integrator still owns authentication, TLS, durable storage and
the real deployment. Inside the generic server-only HTTP adapter, preserve
the following fail-closed protocol rules:

- **Safe rate metadata:** expose `Retry-After` and `retryAfterMs` only
  for canonical HTTP 429 responses, with a finite positive safe-integer
  retry delay no greater than 24 hours. Never copy a private adapter's
  arbitrary timing hint into 401, 404, 503 or other statuses.
- **Error handling must not throw another error.** Read the thrown
  exception's `code` and `retryAfterMs` from own data descriptors,
  once each, without invoking accessor-backed or inherited properties.
  Unknown/error-prone values become the generic service-unavailable
  response, without raw private messages or stack traces.
- **No implicit header coercion:** require canonical string Authorization,
  Content-Type and (when present) Content-Length values; reject arrays,
  objects, invalid lengths and body/declared-length mismatches before
  invoking any protected delivery port. Keep the existing streamed request
  byte limit; it is not replaced by a declared Content-Length alone.
- The accepted behavior is implemented in
  [engine PR #134](https://github.com/Hugloss/learning-engine/pull/134),
  [engine PR #135](https://github.com/Hugloss/learning-engine/pull/135)
  and [engine PR #136](https://github.com/Hugloss/learning-engine/pull/136),
  with native HTTP regressions in `tests/http-adapter-v1.test.js`.
  Focused source-exact isolated checks do **not** substitute for running
  the native Node HTTP suite or for live reverse-proxy/TLS qualification.


## Additional protected/evidence integrity lessons — December 1, 2026

See [the ten-PR engine hardening checkpoint](docs/LEARNING-ENGINE-SECURITY-CYCLES-137-146-2026-12-01.md) for merge commits, reproduced defects, focused test counts and caveats.

- A mere `Object.hasOwn(array,index)` check is insufficient: accessor-backed numeric slots are **not authoritative data**. Require own **value descriptors** for private plans, choice definitions, submitted ordering/multi-select answers, media inventories and external learning evidence arrays. Bound lengths first, avoid custom array methods and preserve only plain captured values.
- Treat a persisted session record as untrusted top-level data, never a live getter-backed authorization object. Capture its own fields before deciding session phase, quota and whether another account session may start. Retain the explicitly supported compact, completed historical metadata case.
- Pin private grading ports at authorization/registration and standalone session setup. A later `validate`, `grade`, `assessDetailed`, `assess` or `present` method replacement must not retarget assessment provenance, promote a wrong answer or erase detailed evidence. Preserve the original method receiver where legacy adapters rely on it.
- For authenticated tenant/subject IDs, reject malformed UTF-16 surrogates and enforce length before string trimming. Valid Swedish text and paired emoji must remain compatible where the corresponding contract permits them.
- Only the real native `npm test`, multi-repository integration and browser/editorial/HTTPS acceptance steps can qualify release readiness. Isolated source-exact JavaScript tests must always be reported as limited evidence.


## Canonical protected JSON admission — 1 December 2026

The server-only protected v1 HTTP adapter accepts at most one bounded
request body, not an ambiguous sequence of competing representations.

- Before interpreting any bank ID, answer or other authority-bearing
  JSON, reject duplicate object keys (including Unicode-escaped aliases)
  in the original UTF-8 input. A native `JSON.parse` silently uses the
  last duplicate key; that is not an authoritative request contract.
- Reject any parsed nonfinite JSON number. Although `1e999` is legal
  JSON syntax, JavaScript parses it as `Infinity` and it cannot be a
  safe count, ordering input or private learning datum. Maintain the
  existing byte cap and JSON Content-Type restrictions.
- Never substitute source-text scans for operation-specific schema
  validation or the authenticated bank's own permission and grading
  checks. Valid canonical session JSON must stay compatible.
- Keep the paired negative and positive native tests in
  `tests/http-adapter-v1.test.js`. The implementation is documented
  in [engine PR #142](https://github.com/Hugloss/learning-engine/pull/142).
  Isolated V8 checks are limited evidence, not proof of actual Node HTTP
  networking, real private bank integration or public HTTPS acceptance.


## Grading and evidence data-only admission — December 1, 2026

The public runtime's recorded mastery and submitted test evidence must never
come from a getter-backed assessment field or a changed JSON serialization.
The following invariants are implemented and regression-covered in merged
engine PRs [#159](https://github.com/Hugloss/learning-engine/pull/159),
[#160](https://github.com/Hugloss/learning-engine/pull/160),
[#161](https://github.com/Hugloss/learning-engine/pull/161),
[#162](https://github.com/Hugloss/learning-engine/pull/162),
[#163](https://github.com/Hugloss/learning-engine/pull/163),
[#164](https://github.com/Hugloss/learning-engine/pull/164) and
[#165](https://github.com/Hugloss/learning-engine/pull/165):

- **Record only physical graded evidence.** Validating a one-read getter does
  not prove an independently reviewed outcome. Require bounded own data
  descriptors for `evidence.reviewStatus`, assessment outcome/level, nested
  skill/criterion arrays, assessment summaries and fallback grade `status`
  *before* admitting a grade or counting an independent learning attempt.
  Preserve legitimate distinct `draft` versus `reviewed` behavior.
- **Preserve separate presentation compatibility deliberately.** The private
  policy decision and focus projection contracts may snapshot some display
  getters once where established compatibility tests require it, but recorded
  learning evidence, ledger records and assessed mastery must use data-only
  admission. Do not silently relax the latter to make a forged test pass.
- **Never copy trusted state using runtime serializers.** An inherited
  `Object.prototype.toJSON` or `Array.prototype.toJSON` may mutate a
  previously validated learner question or assessment. Standalone session
  display caches, result exports and evidence must use bounded own-data
  snapshotting rather than `JSON.parse(JSON.stringify(...))`.
- **No synthetic graduation.** Native Node suites and the actual four-repo
  private-bank, browser, editorial and HTTPS acceptance workflow remain
  mandatory. A passing focused isolated V8 test or merged PR does **not**
  certify child learning progress, subject mastery or release readiness.

The cross-repository PR/SHA receipts, source-exact isolated test counts and
unverified release gates are retained in the private application checkpoint
`Hugloss/learning-app/docs/LEARNING-INTEGRITY-CYCLES-167-180-2026-12-01.md`.
