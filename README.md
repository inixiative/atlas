# @inixiative/atlas

> One of the [inixiative](https://www.inixiative.com) building blocks. Stop rediscovering what you need to build. See [all the projects](https://github.com/inixiative).

**A codebase map projected from top-of-file `@atlas` comment blocks, validated against a repo-owned concept registry.** Hand-written architecture docs drift out of date, folder trees force every file into a single hierarchy, and raw `grep` misses conceptual boundaries across languages. `@inixiative/atlas` makes structural facts checkable in CI across any language. MIT licensed.

[Full technical reference](./docs/REFERENCE.md) | [Example `.atlas/` config](./examples/atlas-config/) | [CI examples](./examples/ci/)

## Six questions from one annotated tree

Every command reads the repo's `.atlas/` config folder (created by `atlas init`; see [Configure `.atlas/`](#configure-atlas-for-one-repo)) and top-of-file `@atlas` blocks:

| Question | Command | Result |
| --- | --- | --- |
| Which files compose a feature or depend on Redis? | `atlas graph` / `atlas query` | Lists which files belong to each named feature or component, which files depend on it, and which ones each doc covers; filters files with `@inixiative/json-rules`. |
| Where is the high-altitude map of the repo? | `atlas generate` | Deterministic `MAP.md` grouping every named concept with its files, role counts, and dependents. |
| Which concepts does the rest of the repo depend on most? | `atlas centrality` | Ranks concepts by how many other concepts depend on them, marking concepts in the top quarter that at least 2 other concepts use as central. |
| Which files have no `@atlas` block, name unknown concepts, or link dead docs? | `atlas check` / `atlas coverage` | CI gate verifying block presence, valid names, live doc links, and coverage floors. |
| How do I backfill tags from folder rules without overwriting manual dependencies? | `atlas stamp` | Dry-run patcher that fills path-derived tags while leaving manually curated dependencies untouched. |
| How do coding agents see this map during `Read` and `Grep`? | `atlas setup` / `atlas hook` | Claude Code hooks showing sibling files, how many other concepts depend on this one, central-code warnings, and linked docs. |

## Install

```bash
bun add -d @inixiative/atlas      # JavaScript/TypeScript repo
bunx @inixiative/atlas init       # any repo: no package.json or node_modules needed
```

Requires **Bun `>=1.0.0`** (atlas imports the `.atlas/` TypeScript config files directly). `@inixiative/json-rules` (`^4.14.0`) installs automatically as the sole runtime dependency; there are zero peer dependencies. Imports of `@inixiative/atlas` and `@inixiative/atlas/config` inside `.atlas/**/*.ts` bind automatically to the running atlas binary, so Python, Go, or documentation repos need only Bun installed.

**Untrusted repositories:** running atlas executes `.atlas/**/*.ts`, and Bun applies any `bunfig.toml` `preload` in the working directory before atlas starts. Inspect `.atlas/` first, run from a neutral directory with `--root <repo>` (which targets another directory as the repo root), or use a sandbox.

## Annotate files in any language

Consider a multi-tenant SaaS app with billing, tenancy, authorization, test factories, and Redis. Each source file declares its role and concept edges in a top-of-file `@atlas` comment block written in that language's own comment syntax:

```ts
// apps/api/src/modules/billing/controllers/invoiceController.ts
/**
 * @atlas
 * @kind controller
 * @partOf feature:billing
 * @uses primitive:authz, infrastructure:redis
 */
```

```py
# workers/reconcile.py
# @atlas
# @kind service
# @partOf feature:billing
# @uses infrastructure:redis
```

Four multi-valued, comma-separated axes capture file-level structure:

- **`@kind`:** The file's role from the repo's closed role list (30 built-in defaults such as `controller`, `service`, `factory`, `constructor`, `route`). Never an architectural layer (`feature`/`primitive` belong in `@partOf`).
- **`@partOf`:** Concept(s) this file composes. Concepts are IDs of the form `class:name` (such as `feature:billing`; you choose the classes) or bare tags, registered in `.atlas/concepts.ts`. Multi-membership is normal (`@partOf feature:billing, feature:tenancy`).
- **`@uses`:** Concept(s) this file depends on outside itself, curated by humans or agents and **never auto-stamped**. Four distinct states: no `@uses` line (uncurated), `@uses none` (curated-empty), `@uses? concept` (proposed, awaiting acceptance), and `@uses concept` (curated).
- **`@constructs`:** Optional output category for `@kind constructor` factories (for example `@kind constructor` paired with `@constructs middleware` on a `make*()` file; see [Axes and curation states](./docs/REFERENCE.md#axes-and-curation-states)).

Adding `pin` to the opener (`@atlas pin`) keeps `atlas stamp --overwrite` (which replaces `@kind`/`@partOf`/`@constructs` with rule output) from rewriting that file.

Atlas maps 8 comment styles across one table shared by `check`, `stamp`, `graph`, and the hooks:

| Style | Block | Files |
| --- | --- | --- |
| `c` | `/* ... */` (JS/TS: `/** ... */`) | `.ts` `.tsx` `.mts` `.cts` `.js` `.jsx` `.mjs` `.cjs` `.go` `.java` `.kt` `.kts` `.rs` `.c` `.h` `.cc` `.cpp` `.hpp` `.cs` `.swift` `.scala` `.dart` `.groovy` `.proto` `.css` `.scss` `.less` `.php` |
| `html` | `<!-- ... -->` | `.md` `.markdown` `.html` `.htm` `.xml` `.vue` `.svelte` |
| `mdx` | `{/* ... */}` | `.mdx` |
| `hash` | `# ` lines | `.py` `.pyi` `.rb` `.sh` `.bash` `.zsh` `.fish` `.yaml` `.yml` `.toml` `.ex` `.exs` `.r` `.pl` `.pm` `.tf` `.nix` `.cmake` `.ps1` `.dockerfile` `Dockerfile` `Containerfile` `Makefile` `GNUmakefile` `Gemfile` `Rakefile` `Justfile` `Procfile` |
| `slash` | `// ` lines | `.zig` |
| `dash` | `-- ` lines | `.sql` `.lua` `.hs` `.elm` |
| `semicolon` | `;; ` lines | `.clj` `.cljs` `.cljc` `.edn` `.lisp` `.el` `.scm` `.rkt` |
| `dotdot` | `.. ` lines | `.rst` |

Fresh blocks insert below preambles (shebangs, YAML front matter, Go build constraints, `<?php`, XML prologs, CSS `@charset`). See [Languages, placement, and file walking](./docs/REFERENCE.md#languages-placement-and-file-walking) for files with no comment syntax (such as `.json`), tagged only by matching stamp rules, plus encoding preservation, `git ls-files` discovery, and string-literal limits.

## Configure `.atlas/` for one repo

`atlas init` detects the repo's languages and writes starter files under `.atlas/`: `config.ts`, `kinds.ts` (extending the 30 built-in `DEFAULT_KINDS`), and an empty `concepts.ts`. You can also add an optional `thesaurus.ts` for search phrases.

Declare the billing app's concept registry in `.atlas/concepts.ts`:

```ts
// .atlas/concepts.ts
import type { ConceptRegistry } from '@inixiative/atlas';

export const CONCEPTS: ConceptRegistry = {
  'feature:billing': { module: ['billing', 'invoicing'], docs: ['BILLING.md'] },
  'feature:tenancy': { module: ['organization', 'space'], docs: ['AUTH.md'] },
  'primitive:authz': { package: ['permissions'], docs: ['PERMISSIONS.md'] },
  'primitive:testFactories': { package: ['testing'], docs: ['TESTING.md'] },
  'infrastructure:redis': { package: ['redis'], docs: ['REDIS.md'] },
};
```

- **Keys (`class:name` or bare tag):** You choose the class prefixes (`feature`, `primitive`, `infrastructure`) or bare cross-cutting tags (`superadmin`). Atlas derives classes from the prefix before `:`; it hardcodes no layer list.
- **Constituent lists (`module`, `package`):** Consumer-defined categories that map folder names to concepts during stamping. One folder can appear under several concepts for multi-`@partOf` membership.
- **Reference lists (`docs`):** In-repo doc names checked for file existence by `atlas check` once `config.ts` (next) maps each value to a file path, and inverted by `atlas graph` into `docToConcepts`, an index from each doc name to the concepts that list it (`'BILLING.md' -> ['feature:billing']`).

Next, wire file scopes, stamp rules, and doc resolvers in `.atlas/config.ts`. `defineConfig` returns its argument unchanged; it exists so TypeScript checks the config's shape:

```ts
// .atlas/config.ts
import { defineConfig, partOfFor } from '@inixiative/atlas/config';

export default defineConfig({
  include: ['apps/**/*.ts', 'packages/**/*.ts', 'workers/**/*.py', 'apps/billing/package.json'],
  ignore: ['**/*.test.ts', '**/index.ts'],
  stamp: [
    { include: '**/controllers/**', kind: 'controller' },
    { include: '**/factories/**', kind: 'factory' },
    {
      include: 'apps/api/src/modules/$1/**',
      exclude: 'apps/api/src/modules/admin/**',
      partOf: partOfFor('module', '$1'),
    },
    { include: 'packages/$1/**', partOf: partOfFor('package', '$1') },
    { include: 'apps/billing/package.json', kind: 'config', partOf: 'feature:billing' },
  ],
  references: {
    docs: (value) => `docs/${value}`,
  },
});
```

- **`include` / `ignore`:** File globs atlas considers (`include` unset considers every file in a known comment style plus any non-comment file matched by a stamp rule). `ignore` exempts tests, barrels, and generated files. Extend the comment-style table with `comments: { hash: ['Tiltfile'] }`.
- **`stamp`:** Every matching rule contributes (composition, not first-match-wins). `$1` captures one path segment; `partOfFor('module', '$1')` lazily looks up that segment across every concept's `module` list in `CONCEPTS`. A `$1` segment that matches no concept is reported (never an error) as an unresolved capture by `stamp` and `coverage`. `exclude` skips a nested subtree (`apps/api/src/modules/admin/**`) for that rule.
- **Non-comment files:** `.json` files have no comment syntax, so matching stamp rules tag `apps/billing/package.json` by path; atlas never edits the file.
- **`references`:** Maps a registry field (`docs`) to a repo-relative path so `atlas check` verifies each referenced file exists on disk (here `'BILLING.md'` resolves to `docs/BILLING.md`, and the same for `AUTH.md`, `PERMISSIONS.md`, `TESTING.md`, and `REDIS.md`).

See [`.atlas/` configuration reference](./docs/REFERENCE.md#configuration-atlas) and [`examples/atlas-config/`](./examples/atlas-config/) for `kinds.ts`, custom `comments`, and full config examples.

## Stamp, query, and map

Run the CLI against the billing repo to backfill derivable tags, query across axes, and project `MAP.md`, `COVERAGE.md`, and `atlas.html`:

```bash
# Preview and apply @kind / @partOf from stamp rules (dry-run by default; never touches @uses)
bunx @inixiative/atlas stamp
bunx @inixiative/atlas stamp --write
# --overwrite: replace (not just add) @kind/@partOf/@constructs from rules; keeps @uses; skips @atlas pin files
bunx @inixiative/atlas stamp apps/api/src/modules/billing --overwrite --write

# Query files by axis flags (ANDed contains tests) and/or a @inixiative/json-rules predicate
bunx @inixiative/atlas query --partOf feature:billing --kind controller
bunx @inixiative/atlas query '{"field":"uses","operator":"contains","value":"infrastructure:redis"}' --json

# Project MAP.md, COVERAGE.md (Mermaid pie + concept graph), and atlas.html (Cytoscape.js)
bunx @inixiative/atlas generate
bunx @inixiative/atlas report --out docs/reports
```

In the JSON predicate, `field` is one of `path` (string) or `kind`, `partOf`, `uses` (string arrays); `operator: "contains"` tests array membership (or substring match on `path`), and `value` is the target string.

## Centrality and AI agent hooks

`atlas centrality` ranks concepts by how many **other concepts** `@uses` them (twenty files in one feature count as one consuming concept, not twenty; a concept's own files never count as consumers; ties share a rank). A concept is marked **central** when it sits in the top quarter by rank (`rank <= Math.ceil(total * 0.25)`, where `total` is the number of ranked concepts: 5 below, so ranks 1 and 2 qualify) and has at least 2 consuming concepts.

Alongside `invoiceController.ts` and `reconcile.py` above, add the four remaining annotated files in the billing app:

| File | `@kind` | `@partOf` | `@uses` |
| --- | --- | --- | --- |
| `apps/api/src/modules/organization/services/orgService.ts` | `service` | `feature:tenancy` | `primitive:authz, infrastructure:redis` |
| `packages/permissions/src/check.ts` | `service` | `primitive:authz` | `infrastructure:redis` |
| `packages/testing/src/factories/invoiceFactory.ts` | `factory` | `primitive:testFactories` | `feature:billing` |
| `packages/redis/src/client.ts` | `client` | `infrastructure:redis` | `none` |

Running `bunx @inixiative/atlas centrality` prints:

```text
rank  concepts  files  concept (consuming concepts / consumer files via @uses)
   1         3      4  infrastructure:redis  ← central
   2         2      2  primitive:authz  ← central
   3         1      1  feature:billing
   4         0      0  feature:tenancy
   4         0      0  primitive:testFactories
```

To put this graph in front of coding agents automatically on every `Read` and `Grep`, add an optional `.atlas/thesaurus.ts` mapping plain search phrases to concepts, then run `atlas setup --yes`:

```ts
// .atlas/thesaurus.ts
import type { Thesaurus } from '@inixiative/atlas';

export const THESAURUS: Thesaurus = {
  'feature:billing': { phrases: ['charge a customer', 'invoice'] }, // doc defaults to docs/BILLING.md (first docs entry, resolved via references.docs)
  'primitive:authz': { phrases: ['permission', 'authorize'] },
  'primitive:testFactories': { phrases: ['seed an invoice', 'factory'], doc: 'TESTING.md#factories' },
  'infrastructure:redis': { phrases: ['cache', 'lock'] },
};
```

`atlas setup --yes` merges two `PostToolUse` entries into `.claude/settings.json` without overwriting existing hooks. When a repo depends on `@inixiative/atlas`, it wires the local binary; otherwise it pins `bunx @inixiative/atlas@<version>`.

- **On `Read` (`atlas hook read`):** Prints, in order: a kind count line for `@kind factory` and `@kind constructor` files (`REACH_KINDS`, such as `factory, 1 of 1 factories in primitive:testFactories`); for each `@partOf` concept, how many sibling files it has (up to 12 listed), and, when files outside it `@uses` it, how many files and concepts those are and its centrality rank (such as `rank 3 of 5`); a note once per output when any shown concept is central (telling the agent to change that code through its existing entry point instead of patching around it or adding a special case for one caller, and to talk a change to what it means through before building it); and the file's own `@uses`.
- **On `Grep` (`atlas hook grep`):** Matches patterns case-insensitively against `.atlas/thesaurus.ts` phrases (splitting camelCase/`snake_case`, ignoring filler words, matching simple English conjugations, or evaluating anchored whole-phrase regexes) and shows up to 8 thesaurus concepts with resolved `read: <doc>` pointers, then also lists concepts whose name matches the pattern's longest identifier (exact, or a prefix either way at `>= 5` characters), skipping any concept the thesaurus pass matched (shown or counted).
- **Worktree-safe and cached:** Hooks walk up from the read file to find its owning `.atlas/`, cache the graph per root and atlas version for 10 minutes (`GRAPH_CACHE_TTL_MS`), and rebuild immediately when any file under `.atlas/` changes.

Drop this snippet into `AGENTS.md` or `CLAUDE.md` so agents query by concept directly:

> This repo is mapped by **atlas**. To find code by concept instead of by filename: read `MAP.md` for the concept overview; run `bunx @inixiative/atlas graph --json` for reverse indexes (`@partOf` members and `@uses` consumers); and read a file's top-of-file `@atlas` block (`@kind` / `@partOf` / `@uses`) before its body. Prefer these over `grep` for "what touches X" or "what is part of Y" questions.

See [Hooks, centrality, and thesaurus](./docs/REFERENCE.md#hooks-centrality-and-thesaurus) for conjugation rules, regex safety limits, and cache configuration.

## CI rollout and enforcement

`atlas check` verifies **existence and valid vocabulary**, not semantic correctness: every considered file carries an `@atlas` block (or a stamp rule tags its path; an empty block passes `check`, while `atlas report`'s `COVERAGE.md` lists files missing `@kind` or `@partOf`), every `@kind` is in `kinds.ts`, every `@partOf` and `@uses` names a registered concept, every doc reference resolves to a file on disk, and every thesaurus entry is valid. It does not parse language imports or judge whether a `@partOf` claim is true.

Roll out on an existing repo in three steps (copy-paste GitHub Actions workflows and pre-commit scripts live in [`examples/ci/`](./examples/ci/)):

```bash
# 1. Start warn-only (prints problems, exits 0)
bunx @inixiative/atlas check --warn-only

# 2. Enforce changed files on PRs (skips registry-wide doc reference checks)
bunx @inixiative/atlas check apps/api/src/modules/billing/controllers/invoiceController.ts

# 3. Enforce the whole repo, ratchet coverage, and verify MAP.md freshness
bunx @inixiative/atlas check
bunx @inixiative/atlas coverage --update-baseline   # commit .atlas/coverage-baseline.json (override path with --baseline <path>)
bunx @inixiative/atlas coverage --ratchet           # fail if unannotated count rises
bunx @inixiative/atlas coverage --min 80            # or require a percentage floor
bunx @inixiative/atlas generate && git diff --exit-code MAP.md
```

### CLI command summary

Every `atlas` subcommand and its key flags (global flags: `--root <dir>`, `--version`, `--help` or `help`; full details in [CLI reference](./docs/REFERENCE.md#cli-reference)):

| Command | Purpose | Key flags |
| --- | --- | --- |
| `init` | Detect languages and scaffold `.atlas/` | `--json` |
| `stamp [targets...]` | Fill or replace `@kind`/`@partOf`/`@constructs` | `--write`, `--overwrite`, `--json` |
| `check [targets...]` | Verify presence, vocab, doc refs, and thesaurus | `--warn-only`, `--json` |
| `coverage` | Report annotation coverage, `@uses` buckets, unresolved captures | `--min <pct>`, `--ratchet`, `--update-baseline`, `--baseline <path>`, `--json` |
| `graph` | Reverse indexes (`conceptToFiles`, `usesConsumers`, `fileToConcepts`, `docToConcepts`, `thesaurus`) | `--json` |
| `centrality` | Rank concepts by consuming concepts; mark central ones | `--json` |
| `query [predicate]` | Filter files by axis flags and/or JSON rule (`path`, `kind`, `partOf`, `uses`) | `--kind`, `--partOf`, `--uses`, `--path`, `--json` |
| `generate` | Write deterministic `MAP.md` | `--stdout` |
| `report` | Emit `COVERAGE.md` (Mermaid) and `atlas.html` (Cytoscape) | `--out <dir>`, `--md`, `--html`, `--stdout`, `--json` |
| `hook read\|grep` | Claude Code `PostToolUse` hook reading stdin JSON | (silent on failure; `ATLAS_HOOK_DEBUG=1` logs errors) |
| `setup` | Merge `Read` and `Grep` hooks into `.claude/settings.json` | `--yes`, `--json` |

## Programmatic API

`@inixiative/atlas` exports its parser, comment-style table, registry inverter, cached graph loader (`cachedGraph`), centrality ranker, hook renderers, and Claude Code setup helpers; `@inixiative/atlas/config` exports the configuration builders used by `.atlas/config.ts`.

```ts
import {
  cachedGraph, conceptCentrality, type Graph, invert, parseAtlasBlock,
  renderConceptMatches, renderNeighbourhood, styleFor,
} from '@inixiative/atlas';
import { CONCEPTS } from './.atlas/concepts.ts';

const controllerPath = 'apps/api/src/modules/billing/controllers/invoiceController.ts';
const controllerSource = `/**
 * @atlas
 * @kind controller
 * @partOf feature:billing
 * @uses primitive:authz, infrastructure:redis
 */
export const createInvoice = () => {};
`;

const parsed = parseAtlasBlock(controllerSource, styleFor(controllerPath)!);
// parsed?.kind -> ['controller'], parsed?.usesState -> 'values'
const docsIndex = invert(CONCEPTS, 'docs');
// docsIndex['BILLING.md'] -> ['feature:billing']

// Load the repo's cached graph (returns `Graph | undefined`; undefined when no `.atlas/` exists)
const atlasGraph: Graph | undefined = await cachedGraph(process.cwd());
if (atlasGraph) {
  const ranked = conceptCentrality(atlasGraph);
  // ranked[0] -> { concept: 'infrastructure:redis', rank: 1, central: true, consumingConcepts: ['feature:billing', 'feature:tenancy', 'primitive:authz'], ... }
  // ranked[1] -> { concept: 'primitive:authz', rank: 2, central: true, consumingConcepts: ['feature:billing', 'feature:tenancy'], ... }

  const neighbourhood = renderNeighbourhood(
    atlasGraph,
    'packages/testing/src/factories/invoiceFactory.ts',
  );
  // includes 'factory, 1 of 1 factories in primitive:testFactories'

  const grepHits = renderConceptMatches(atlasGraph, 'seeding.*invoices?');
  // matches both feature:billing ("invoice" -> read: docs/BILLING.md)
  // and primitive:testFactories ("seed an invoice" -> read: docs/TESTING.md#factories)
}
```

### Complete export summary

| Entry point / group | Exported values and types |
| --- | --- |
| `@inixiative/atlas/config` (also on `@inixiative/atlas`) | `defineConfig`, `partOfFor`, `isPartOfFor`; types `AtlasConfigInput`, `LoadedConfig`, `PartOfForDescriptor`, `ReferenceResolver`, `StampRule`, `TagValue` |
| Parser & vocabulary | `parseAtlasBlock`, `locateAtlasBlock`, `DEFAULT_KINDS`; types `AtlasAnnotation`, `LocatedBlock`, `UsesState`, `DefaultKind` |
| Registry & graph | `invert`, `conceptClass`, `conceptClasses`, `conceptCentrality`; types `ConceptEntry`, `ConceptRegistry`, `Thesaurus`, `ThesaurusEntry`, `Graph`, `ConceptCentrality` |
| Comment syntax | `COMMENT_STYLES`, `COMMENT_TABLE`, `mergeCommentTable`, `entryFor`, `styleNameFor`, `styleFor`, `preambleEnd`; types `CommentStyle`, `CommentStyleName`, `CommentTable` |
| Hooks & Claude setup | `findAtlasRoot`, `REACH_KINDS`, `renderNeighbourhood`, `renderConceptMatches`, `identifierToken`, `cachedGraph`, `GRAPH_CACHE_TTL_MS`, `HOOK_EVENTS`, `toAdditionalContext`, `runClaudeCodeHook`, `CLAUDE_SETTINGS`, `hookCommandFor`, `runnerFor`, `atlasHookEntry`, `mergeAtlasHooks`, `setupClaudeHooks`; types `AtlasLocation`, `CachedGraphOptions`, `HookEvent`, `HookRunner`, `SetupReport` |

See [Programmatic API](./docs/REFERENCE.md#programmatic-api) for every function signature, option shape, and return type.

## Footprint

In `v0.6.0`: 3,564 lines (147 KiB) of production TypeScript across `src/` and `bin/atlas.ts`; 3,567 lines (137 KiB) across 22 test files in `test/*.test.ts` (282 tests, 765 assertions; `bun test` also loads 1 fixture file that declares no tests).

## Contributing

Contributions are welcome. Read the [contributing guide](https://github.com/inixiative/.github/blob/main/CONTRIBUTING.md) before you open a pull request. Aron Greenspan and the inixiative project own inixiative. You keep ownership of what you contribute and give them full rights to use it under the contributor agreement.

## License

MIT
