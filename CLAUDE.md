# CLAUDE.md

Guidance for AI-assisted sessions working on this repository. `AGENTS.md` is a
link to this file.

## What this is

`@rig-c/parts` (this repository, `rig-c/parts`; the command is `rig-parts`)
takes one anime character painting and its
[See-through](https://github.com/shitagaki-lab/see-through) layer decomposition
and produces Spine-ready parts — `parts/*.png`, `parts.json` (per-part
provenance and measurements), and `rig.json` / `motion.json` in
[rig-c](https://github.com/rig-c/core)'s spec — then calls rig-c to
compile, gate, render and check. It is a port of a working reference
implementation that lives in a private repository (see *Where the private
oracle lives*). Every command the CLI registers is implemented — layers,
sheet, propose, compare, assemble, rig, check, loop, inputs, comfy (the optional
ComfyUI adapter), compose, and `build`, which runs assemble, rig and check in
one process (`src/build.ts`); the list of commands not yet implemented (`LATER`
in `cli.ts`) is empty. From 1.0.0 the package follows semantic versioning:
what it holds stable, and what it does not, is `docs/STABILITY.md` (held to `cli.ts` and the
config loader by `TY13`/`TY14`), and what changed for an author coming from
0.16.0 is `docs/MIGRATION.md`.

## The doctrine: a tool for AI, not for people

An agent building a character rig from a painting cannot see the painting, the
layers or the result. A pipeline that only reports "done" lets it report
success on a broken rig and be sincere about it. rig-parts exists, like
rig-c under it, to convert that silence into named failures.

- **The messages are the UI.** A refusal names the rule, the object, the value
  found and the value required: `LAYERS_PNG_MATCHES_BBOX: layer "face" —
  parts/face.png is 25x12; the manifest box is 26x12`. "invalid layer" is not a
  message this repository writes. Readers collect every problem and throw once,
  so one run names everything that is wrong.
- **Everything resolves by name, and a miss is refused by name.** A bone's
  parent, a mesh's segment bones, a region's bone, a plan part's tag, an
  `extend_below_crop` part, a track's bone or chain. Parents come before
  children, as Spine requires.
- **Never invent a value.** No defaults guessed from the art, no "reasonable"
  fallbacks for a missing field, no silent mapping of an unknown tag to a
  nearby one. A missing number is a refusal naming the field. Where the
  reference implementation silently truncated or guessed (amplitudes zipped
  against chain links, a sine period that does not divide the idle, a
  non-square head box scaled by its width), the loader refuses.
- **Emit only after green.** A stage writes its outputs only when every check
  it owns has passed, and the rig stages write only after rig-c's round
  trip has passed. A wrong file on disk outlives the console that warned about
  it.
- 🔒 **rig-c's gate is not optional here either.** rig-parts does not
  emit Spine data itself; it hands a rig spec to rig-c, whose `build`
  validates before it writes. Which validator runs is rigc's launcher's
  choice, by whether `@esotericsoftware/spine-core` resolves beside it: the
  spine-core round trip where it does, rigc's own validator over the compiled
  model document where it does not, and the report's last lines say which
  ran. In this repository and its CI the runtime is a development
  dependency, so the round trip runs here; an install of `@rig-c/parts` carries
  no Spine runtime and runs rigc's own gate, and `check.json` records which
  gated the build. `build`'s gate is the one gate: rigc runs it once over the
  compile and once over the packed pages on disk, under `rig-play` (rig-c's renderer
  profile, named `spine-html` before rig-c 2.50.0; `CK20` holds every call this package
  makes to the name rigc keeps), which holds every rule `spine` measures (selftest `CH09`), so no stage runs a
  second `rigc validate`. There must never be a path in this package that
  produces skeleton data without that gate, nor a flag or environment escape
  that skips it, and nothing here re-implements what rigc validates.
- **Determinism is a contract.** The same inputs write the same bytes: fixed
  key order in every JSON written, stable sorts, no clock, no randomness, no
  locale-sensitive formatting. `src/` is pure except `src/comfy/` (below).
- **A gate nobody has seen fail is not a gate.** Every selftest check has a
  planted input that must make it fire next to its positive control. A suite
  with nothing to read reports **SKIP** and a HOLE line, never a pass.
- **No `any`, no `as any`, in `src/` or `cli.ts`.** `bun run lint` enforces it,
  and `TY01` checks that every exemption in `selftest.ts` or `selftest/` sits
  between an `eslint-disable`/`eslint-enable` pair in the same file.
- **Numbers carry their source.** A figure in a comment or a document is
  measured (and says against what — "bit-exact against cv2 4.13 over N
  samples") or it is not written. An unmeasured doubt is not written either.
- **The scene belongs to the consumer.** What the rig can do — its sway, its
  breath, its blink — is ours; when it does it, and with what else on screen,
  is not.

### The same lens governs how the repository is worked

Questions that look like preferences — which reading, which name, which
threshold — are settled by what is derivable and measurable, not by asking a
person. What survives that lens is short: direction, licence posture, what the
spend is worth, and text that speaks as the owner. "I cannot tell" is not a
reason to escalate; it means an instrument is missing, and the answer is a
check or a card. A task brief is checked against the tree before it is trusted,
and a report says what in the brief was contradicted.

The reader to write for is an agent with no memory of the conversation that
produced the work: a decision not written into the tree did not happen. Commit
messages and pull requests carry the argument — the claim, its measurement, and
the alternative rejected with the reason.

## Where the private oracle lives and what may not cross

The port is verified against the reference implementation and its corpus — real
paintings, their See-through runs, the parts and configs the reference produced
— which live in a **private** repository and **never enter this tree**.

- ⛔ No painting, layer PNG, part PNG, `layers.json`, `parts.json`, `config.json`
  or rig from that corpus is copied here, in whole or in part, including as a
  fixture or a test expectation.
- ⛔ No character name from that corpus appears in any file. The one place the
  names are written is the marked block in `selftest.ts`, which exists so `TY04`
  can refuse them everywhere else.
- ⛔ No LAN address (`TY03`), no Korean text (`TY02`): the repository is English
  only, and a host is the user's, supplied at run time.
- ✅ The corpus is **read** with `bun run selftest -- --corpus <dir>` (or
  `RIG_PARTS_CORPUS=<dir>`; the former `SPINE_PARTS_CORPUS` is read when it is
  not set), which reads every `layers.json` and `parts.json` under it and writes
  nothing. A named corpus that does not exist exits 2; no
  corpus is a SKIP and a HOLE, never a pass.
- ✅ Measurements taken against it may be quoted as figures ("18 of 18 layer
  sets read green"), never as content.
- The fixtures that DO live here (`fixtures/synthetic.ts`) are flat colour
  blocks with hand-computable counts, and no claim about appearance is made
  from them.
- ✅ **The public examples are not that corpus.** `examples/<key>/` holds
  characters generated to be published — a public checkpoint, no identity
  LoRA, no private character text; the generation record and the licence are
  in the [rig-c/examples](https://github.com/rig-c/examples)
  repository. Their config, proposal, contact sheets and expected outputs
  (`expected/`) are tracked here. The examples' expected files are this
  package's own snapshots, regenerated on Linux and held to a build by CI;
  reference parity is measured against the private corpus only. The painting and the See-through
  layers are fetched by `bun run fetch-examples`, at the commit that script
  pins, into the gitignored `examples/*/inputs`. The rules above are about
  where a file came from, not what it is called: a `config.json` or
  `parts.json` belongs here exactly when its character was made public on
  purpose, and the forbidden-name scan (`TY04`) covers `examples/` like every
  other tracked file.

## Conventions

- Bun + TypeScript, ESM, `.ts` extensions in relative imports, `strict: true`.
- `src/` is pure: no clock, no randomness, no network, no child processes.
  **One** directory is the exception, `src/comfy/`, reserved for the optional
  ComfyUI adapter; `TY06` scans every other file under `src/`.
- **The y flip has one door.** Parts and configs are in crop pixels, y down,
  origin top-left; Spine's world is y up. The conversion is rig-c's
  (`@rig-c/core/transform`), re-exported by `src/coords.ts`, and `TY07`
  refuses any other importer. Do not open-code `height - y` anywhere.
- **rig-c's named exports are the only interface.** From `@rig-c/core` 3.0.0,
  `./*.ts` was removed from its `exports` map (`TY39` refuses any deep
  `@rig-c/core/…` file path in the tree), so every import goes through a named
  entry: `@rig-c/core/plate` (PNG codec), `@rig-c/core/png`,
  `@rig-c/core/font5x7`, `@rig-c/core/transform`, `@rig-c/core/rig`,
  `@rig-c/core/errors`, `@rig-c/core/stop`, `@rig-c/core/environment`,
  `@rig-c/core/deformgen`, `@rig-c/core/passthrough`, `@rig-c/core/core`,
  `@rig-c/core/render` and `@rig-c/core/render-shared`. The mesh functions come
  through the named entry `@rig-c/core/mesh` (from 2.16.0): the outline
  functions `src/contour.ts` reuses, every one on the entry's promised list,
  and `reduceMesh` with its `mesh-quality-report/1` types (2.19.0), which
  `src/automesh.ts` calls, and `skinningEnvelopeBone` (2.30.0), which
  `src/autoenvelope.ts` calls. `f32` comes through the named entry
  `@rig-c/core/compile` (2.40.0): the float32 rigc stores a bone's numbers as,
  which `src/rig.ts` poses the face bones through to measure the
  `invariants.axes` tolerance. `reduceMeshWith` and `@rig-c/core/meshrasters`
  are rig-c internals; only `tools/veto_tally.ts` reads them, to count the
  residual's vetoes, and it checks its run against `reduceMesh`'s bytes
  before it counts. A rig-c release that moves them, or narrows
  the map, breaks this package by name, and `bun run smoke` is where that
  shows first.
- **Raster ops state which call they stand in for.** Each function in
  `src/raster/` names the OpenCV / SciPy / PIL call whose semantics it
  reproduces and what was measured against it; a known deviation is written in
  the doc comment, not hidden.
- **Do not name a function `declare`.** Bun strips a statement `declare(...)`
  as a TypeScript ambient declaration while tsc accepts it as a call; `TY08`
  holds the tree to it.
- A new runtime import that crosses a directory must be inside `files` in
  `package.json`. `npm pack --dry-run` lists what ships; no document keeps that
  list by hand.
- Conventional Commits, English subject and body. Pushing, tagging and cutting
  a release are the sub-commander's call, delegated by the owner; the
  publishing credentials and npm trusted publishing stay the owner's.

### README scope

The README is for deciding whether to use the package and getting a first result:
what it is, installation, one first run with its output shown, one line per
command with a reference link, and links. It holds no flag lists, refusal
catalogues, dated or machine-specific figures, version history, or licence text
beyond a pointer. A feature PR adds at most one line to it. Put reference detail
in AUTHORING or STABILITY; move existing content mechanically and preserve every
inbound heading as a one-sentence link stub. Repoint content-reading tests in the
same change. In README.md, links and images to files of this repository are
relative paths, whether or not the file ships: the package page renders them
against the `repository` field (owner's ruling 2026-11-24, measured that day on
published pages).

`bun run check:readme` enforces the word cap, second-level heading allowlist and
dated-measurement rules, with automated planted failures. The cap is the post-cut
whitespace-delimited word count plus 10%, rounded up to 50; an earlier lower cap
wins. Do not raise it in a feature PR to fit new reference prose.

## Working with the command post

This repository is commanded by one session at a time, and a command post (HQ)
issues its work. The protocol between them lived in chat and eroded every time
a session rotated — the reader rule above, measured on ourselves. So it is here.

- **One issue = one PR.** The issue is the order: decision, bars, what is out of
  scope. A message that changes an order is copied to the issue.
- **The tower approves and merges its runners' PRs itself** (owner direction,
  2026-11-07). It reads the PR's one AI review, runs its own independent
  review, signs the exact head on the PR ("LGTM #NNN at <SHA>"), merges with
  `--match-head-commit`, confirms main is green, and sends HQ a landing report.
  HQ's sign is still required for dependency work (an issue that blocks or is
  blocked by another repo's work, or a change to a public contract, API or
  export another repo consumes) and for releases. A manual release PR
  (`chore: release X.Y.Z` bumping `package.json` and `CHANGELOG.md`;
  release-please was retired in #1263) merges and cuts only after HQ's explicit
  "LGTM #NNN" naming the PR and its current head, quoted in the cut report;
  the sub-commander approves the release PR's awaiting CI run on that exact
  head only. A release PR is never armed: merge it manually with
  `--match-head-commit` naming the head signed by HQ. AI review runs at most
  once per PR.
- **Never push to an armed PR** — one with auto-merge armed. Disable auto-merge
  first, push, and report the new head. The tower re-arms a **FEATURE PR** only;
  a release PR is never armed. A merge of main into the branch counts as a push.
- **The report**, sent when an issue lands or stops: ① the PR and its merge SHA
  ② a verification table — command, exit code, figures ③ every claim in the
  issue that was contradicted, with the measurement ④ what was rejected, with
  the reason ⑤ `STOP` and what blocks, when blocked.
- 🚨 **Figures and names in a report or a document come from
  `git diff origin/main...HEAD` and the run's own output, read in the same turn
  as the report** — never from the session's memory of the work. Compaction
  keeps an early scratch figure at the same weight as the final code, and that
  is the measured way a report comes to describe a branch that does not exist.
- **Artefacts for HQ go to the absolute path the card names, in the private
  workspace — never under a public tree.** `git status -s` runs before every
  report, and any tracked file touched is named in it.
- **No private names on a public surface** — issues, PRs, commits, code and
  docs carry no private corpus, character, game or consumer-project name and no
  local path. A card handed down for this repository is written to that line
  too.
- **A prose cap in a card applies to prose, not to tables.** A table is the
  measurement; cutting rows to meet a word count deletes evidence.

## Verification — run these before you call a unit finished

| Command | Checks |
| --- | --- |
| `bun run typecheck` | `tsc --noEmit` over the paths `tsconfig.json`'s `include` names, on TypeScript 7 (`typescript`). Code that reads the compiler API imports `typescript-api`, TypeScript 5.9.3: version 7 does not export it |
| `bun run lint` | `bun lint` with three rules from `bunfig.toml` (no recommended preset): `@typescript-eslint/no-explicit-any`, `@typescript-eslint/no-unused-vars` (`no-unused-vars` in JavaScript files), and `no-duplicate-imports` as errors. It needs Bun 1.5 or later, which `scripts/bun.sh` finds on `PATH` or in `~/.bun-versions/<version>/bin`. `.bun-version` and `packageManager` name the same Bun, and CI runs every step on it except the `latest` jobs; move both together |
| `bun run selftest` | every suite's positive and negative controls on generated fixtures, and the tree rules; `-- --corpus <dir>`, or fetched `examples/*/inputs` (`bun run fetch-examples`), adds the read-only corpus suite |
| `bun run selftest -- --only <suite>[,<suite>…]` | one squad's own suite while iterating — a partial run exits 2 when green (1 when red), prints `SKIP` for every suite it did not run and never the summary; the full run is the only verdict on the tree. A refused invocation exits 64 (EX_USAGE), distinct from a green partial (2) and a red partial (1), before a suite starts. Which of these a lane runs, where, and how often: [Verification tiers](#verification-tiers) |
| `bun run smoke` | the **package** rather than the tree: pack, install into an empty directory, run `--version`, the installed `rigc --version` (the core entry), `layers` (wrapper and PSD), `sheet` and `check` on a generated rig from the install, with four planted broken packages that must go red. Needs a network |

### Verification tiers

What a lane runs before it reports, where, and how often. CI is split into a light PR tier (`scripts/ci_tier.ts`) and a full release tier (#1505), and a lane does not run a tier twice.

| tier | what runs | where | cap | when |
| --- | --- | --- | --- | --- |
| V0 pre-flight | `typecheck`, `lint`, `git diff --check`; grep `selftest.ts` and `selftest/` for every rule code and message the diff touches and list the exact-message controls that will move; check every `--only` suite name exists (an unknown name exits 64 (usage), #1006); check message length against the line ceiling | the lane's machine, no selftest | 2 min | every commit |
| V1 quick | `bun run verify:nova -- --only <suites>` (`--label`, `--owner`, `--session`; sets `RIG_PARTS_VALIDATION_HEAD` from `HEAD` and `RIG_PARTS_SELFTEST_JOBS=1`, and reports exit 2 as `green-partial`) | the remote pool | 10 min per job | each iteration, and before every handover |
| V2 PR CI | **Light tier** on ordinary feature PRs and `main` pushes (`typecheck`, `lint`, `check:readme`, `tree-verdict`, the five selftest shards filtered to the suites selected by `scripts/ci_tier.ts` — always including `tree` and `run-tally` — plus `selftest merge`, `packed install ubuntu-latest Bun latest`, and conditional `expected-files`, `painting-public`, and standalone checks when their inputs are touched); **Full release tier** (all 75 selftest suites across five shards, `expected-files`, `build-platforms` on Ubuntu/macOS/Windows, `install-platforms` on Ubuntu/macOS/Windows and npm release, and `tree-verdict-receipt`) on release PRs (`chore: release X.Y.Z` / `package.json`), PRs touching full-tier paths (`.github/workflows/**`, `scripts/ci_tier.ts`, `scripts/*smoke*.ts`, `bin/**`, `package.json`, `bun.lock`, `tsconfig.json`, `bunfig.toml`, shared validation builders), the daily non-blocking scheduled full run on `main` at `03:17 UTC`, and `workflow_dispatch` (`tier=full`) | PR CI and `main` (`.github/workflows/ci.yml`) | ~5–9 min (light), CI's own (full) | once when V1 is green; again only after a fix |
| V3 measurement | only what the issue's bar names: public-example output hashes, a stage timer, a pixel comparison, a reproduction | the remote pool, narrowest sample | named in the issue, ≤ 15 min | only when the issue names it |

- A lane does not run the full serial selftest on the remote pool. The exceptions are named in the issue: the issue is about the full run's own time or memory (#1018), or CI is down.
- **Consequence of the two-tier split (#1505):** V2 on an ordinary feature PR is the light PR tier, not the full cross-suite and cross-OS verdict. The full-tree verdict runs in the full release tier (on release PRs, full-tier path PRs, the daily scheduled full run on `main` at `03:17 UTC`, and `workflow_dispatch` with `tier=full`), and only the full tier stamps a `tree-verdict-receipt`. A lane whose change adds a new path or cross-stage dependency updates `PATH_TO_SUITE_MAP` in `scripts/ci_tier.ts` in the same PR (which itself triggers the full tier).
- **A runner verifies before it hands over.** Before every handover it runs V1 over the suites its diff touches, however many there are. It picks them by searching `selftest.ts`, `selftest/` and `tools/` for the paths, modules and rule codes it changed. A handover with only V0 is an unverified handover, and it is sent back. If that V1 sample would take more than 15 min for one run, the worker raises it under the cost check below; it does not skip to V2.
- V1 is a sample. It is reported as `green-partial`, never as a pass. V2 gates the PR merge, and the full release tier gates the release cut.
- After a red V2, the worker reruns the failed suites with `--only` before the next push.
- `--exclusive` is only for whole-run timing comparisons. A stage timer against a millisecond bar runs on the ordinary pool, median of 3.
- Limits:
  - A re-run on the same head with the same command needs a named change: code, input, or a flake with its evidence.
  - The same failure twice is a STOP.
  - The third red V2 cycle on one issue from the same cause is a STOP.
  - More than 40 min of remote-pool time (V1 + V3) on one issue is a STOP. The report says what consumed it.
- **Cost check before an expensive run.** Before a run estimated over 15 min, or one that would take the issue's total past 40 min, the worker sends the tower four things and waits:
  - the order it was given;
  - the estimate, with the receipt it comes from;
  - what the run decides;
  - a cheaper equivalent.

  The tower answers run, cheaper, or drop, with a reason. "Just run it" is not an answer.

  Where the cost check meets the other rules:

  | case | rule |
  | --- | --- |
  | C1 the brief already answers it | a brief that names the run, its estimate and its decision needs no question, unless the measured estimate is more than 2× the brief's |
  | C2 PR CI | exempt: V2 is the tower's run, not the worker's |
  | C3 the answer | an answer cannot extend the tiers: "run" never lifts a cap or a STOP above |
  | C4 no receipt | with no receipt for this run shape, the worker first runs one sample capped at 10 min, and estimates from that |
  | C5 no answer | re-send at 30 min; the tower reports to HQ at 60 min. Silence is not approval |
  | C6 below the threshold | every run ≤ 15 min and the issue ≤ 40 min: run without asking, and say so in the report |
  | C7 while waiting | do the cheap work that does not depend on the answer |
- **A brief may tighten a tier, never extend it.** When a brief orders something this section forbids, or a bar cannot be resolved by the instrument it names, the worker STOPs before running and reports the conflict and the method it proposes. That is normal operation.
- **The worker may change this section.** When it finds a cheaper or sounder method, or shows that a rule here is wrong, it commits the change to this section in its own PR and names it in the report. The rule changes when that PR merges.

## The selftest and its fixtures

`selftest.ts` is the entry point and holds the suite registry and shard
schedule. Its typed `MOVED_SUITE_FILES` registry lists suite bodies that live
in `selftest/suites/<key>.ts`.
TypeScript, `bun lint` and the staged-file hook cover
the selftest modules. CI selects suites from root-file hunks and exact path
rules for the moved suite files. Shared and unclassified paths under
`selftest/` select the full tier.

`bun run selftest` is self-contained: no arguments, no art, no network, no
private repository. The rules that hold it together:

- **The run counts itself off the lines it prints.** Every suite is wrapped by
  `RunTally.of`; its figure is the number of `PASS`/`FAIL` case lines it
  printed, its own positive control included. Nothing is typed into the summary
  — `TY09` refuses a digit in the summary's text and a constant only the summary
  reads.
- **The floor is per suite.** A suite that ran and printed no case, a suite
  opening more or fewer than one section, a case line outside every suite, an
  unknown gutter word, a returned failure count that disagrees with the printed
  FAIL lines — each is a fault, and a run with a fault exits **2**. `RT01`–`RT05`
  plant each one.
- **Suites run in workers, and are printed and counted in order.** Each suite
  runs in a process of its own (`selftest.ts --suite-worker <key>`), several at
  once; the parent replays each one's lines through the same tally, in the
  `SUITES` order, so the case lines are a sequential run's. A suite therefore
  shares nothing with another at run time — no module state, no file outside
  its own temp directory. A worker that cannot account for its suite is that
  suite's `SUITE_CRASHED` FAIL (`RT06`); the suites tallied are held to
  `SUITES`, every one once and in order (`RT08`). Only `run-tally` runs in the
  parent, last, because it reads the live tally.
- **CI runs the suites in shards and merges them.** A suite that builds every
  public example (`SPLIT_SUITES`) splits into one unit per example and a
  closing unit; whole, it prints those blocks in the same order. CI's three
  shard jobs run the units `SHARDS` assigns (`--shard`), and the `test` job
  replays their records (`--merge`) through the same tally, so the merged
  stdout is a whole run's. Every unit is in exactly one shard (`RT09`), every
  unit is recorded exactly once (`RT10`), and a split suite's units replay end
  to end in order (`RT11`). A unit shares nothing with another unit either:
  one that needs another example's build builds it.
- **An absent input is a HOLE.** The corpus suite with neither a named corpus
  nor any fetched `examples/*/inputs` opens its section, prints `SKIP` and a HOLE line, counts as not run, and the summary
  names it.
- **No expectation is a number measured off private data.** Every expected
  value in a control is computed by hand from the fixture or from a definition
  (the Lanczos control evaluates the filter in float64); figures measured
  against the private corpus or against cv2/PIL appear only in `origin:` prose.
- **The tree population is read off the disk**, not off git: every file outside
  `.git` and `.gitignore`, so the rules hold before the first commit as well as
  after. `TY00` holds that walk to the tree, and refuses `.gitignore` syntax its
  small matcher does not implement.
