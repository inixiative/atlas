# @inixiative/atlas technical reference

> Full reference manual for [`@inixiative/atlas`](../README.md) (`v0.6.0`). Start with the [README](../README.md) for the quickstart overview, [`examples/atlas-config/`](../examples/atlas-config/) for copy-paste configuration, and [`examples/ci/`](../examples/ci/) for CI workflows.

## Annotation grammar and parsing

Atlas maps files, not functions inside them, in every language. Each annotated file carries one top-of-file `@atlas` block in the file's own comment syntax. `locateAtlasBlock` finds the first comment opening with `@atlas` and `parseAtlasBlock` parses its axis lines.

### Axes and curation states

| Axis | Meaning | Notes |
| --- | --- | --- |
| `@kind` | Closed role enum from `.atlas/kinds.ts` | Multi-valued (`constructor, registry`). Never an architectural layer (`feature`/`primitive`/`infrastructure`). |
| `@partOf` | Registered concept(s) this file composes | Multi-valued (`feature:billing, feature:tenancy`). Removing the file breaks the concept. |
| `@uses` | Registered concept(s) this file depends on outside itself | Curated by humans or agents; never auto-stamped. Skip incidental touches that do not represent a real dependency. |
| `@constructs` | Output produced by a `@kind constructor` factory | Optional; multi-valued. |

Values on any axis are comma-separated, trimmed, and deduplicated across the block. Adding `pin` to the opener (`@atlas pin`) sets `pinned: true`, exempting the file's derivable axes (`@kind`, `@partOf`, `@constructs`) from `atlas stamp --overwrite`.

`@uses` has four distinct `UsesState` values resolved across the whole block (real values always win over a stray `none`):

- **`absent`** (no `@uses` line): uncurated; nobody has checked this file's dependencies yet.
- **`none`** (`@uses none` or a bare `@uses` line): curated-empty; a person or agent checked and found no cross-concept dependency.
- **`proposed`** (`@uses? infrastructure:redis`): tentative suggestion awaiting human acceptance.
- **`values`** (`@uses primitive:authz, infrastructure:redis`): curated dependency list.

### Block vs. line comment parsing

- **Block styles (`c`, `html`, `mdx`):** The parser scans for the first comment containing a line matching `@atlas`. One-line openers holding only `@atlas` or `@atlas pin` (`<!-- @atlas -->`, `/** @atlas pin */`) parse as an empty block so `atlas stamp` fills them in place. A block collapsed onto one line with axes inside (`/** * @atlas * @kind controller */`) is not parsed; the patcher detects the existing `@atlas` mention so `stamp` skips the file (`reason: 'unreadable'`) instead of inserting a duplicate block, and `check` flags it as missing.
- **Line styles (`hash`, `slash`, `dash`, `semicolon`, `dotdot`):** Repeated final prefix characters (`##`, `;;`, `---`, `///`) read as a single prefix. A block starts at the first `@atlas` line and continues only through `@kind`, `@partOf`, `@uses`, `@uses?`, and `@constructs` lines, bridging empty comment lines between them. Any other line ends the block immediately, so adjacent doc tags (`---@class` in LuaLS, `# @deprecated` in YARD, `-- @name` in SQL) and prose comments are never absorbed or rewritten.
- **String-literal limitation:** Atlas reads comments without parsing the host language's AST. An `@atlas` comment inside a string literal, Python triple-quoted string, shell heredoc, or JS template literal will be read as the file's block and rewritten by `atlas stamp`.

## Languages, placement, and file walking

### Comment styles and language overrides

Atlas defines 8 comment styles in `COMMENT_STYLES` and maps file extensions and exact filenames (case-insensitively) in `COMMENT_TABLE`. Exact filename matches win first, then the longest matching extension (so a custom `.blade.php` entry overrides `.php`). Listing an existing extension under a different style in `.atlas/config.ts` `comments` moves it to that style.

Per-language overrides layered on top of the comment style:

- **JS/TS vs. C family:** Plain `/* ... */` is written for non-JS C-family languages because `/**` is a doc comment in Rust (invalid before `#![...]` or `//!`), C#, Dart, Java, and Go. JS/TS files (`.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`) write `/** ... */`. An existing `/**` block in a non-JS C-family file rewrites to `/*` on its next stamp.
- **Blank line after block (`blankAfter`):** Go (`.go`) and reStructuredText (`.rst`) receive a blank line after a freshly inserted block. In Go, a comment touching `package` becomes the package doc; in reST, a comment terminates only at a blank line.
- **Placement gate (`placeAfter`):** PHP (`.php`) inserts a block only below an opening `<?php`. A PHP file that begins with HTML markup is skipped (`reason: 'no-place'`) so stamping never prints a comment to the rendered page.

### Preamble preservation (`preambleEnd`)

When inserting a fresh block, `preambleEnd(path, source)` skips lines that must remain at the top of the file, evaluated in order:

1. Unix shebang (`#!`, explicitly excluding Rust inner attributes `#![...]`).
2. Standalone Emacs file-variable line (`-*- ... -*-`, skipped if it opens a multi-line `/*` or `<!--` comment).
3. Python / Ruby encoding declaration (`# ... coding[:=] ...` on `.py`, `.pyi`, `.rb`).
4. Dockerfile / Containerfile parser directives (`# syntax=...`, `# escape=...`).
5. Go build constraints (`//go:build` and `// +build` blocks, including preceding comments/blank lines).
6. YAML front matter (`--- ... ---` on `.md`, `.mdx`, `.markdown`).
7. XML prolog (`<?xml ... ?>`).
8. PHP opening tag (`<?php` on `.php`).
9. CSS `@charset` directive (`.css`, `.scss`, `.less`).

Fresh blocks preserve the file's existing line endings (LF vs. CRLF).

### Path-tagged files (no comment syntax)

Files whose extension or name has no entry in the merged comment table (`.json`, `.txt`, `.csv`, images) are never edited (`tagging: 'path'`). Any stamp rules matching their path provide their `@kind`, `@partOf`, and `@constructs` tags directly during analysis. Because they have no comment block, they carry no `@uses` (`usesState: 'absent'`) and sit in `coverage.pathTagged` rather than the `@uses` curation buckets.

### File discovery and encodings

- **Scope (`include`):** When `include` is unset (`null`), atlas considers every file matching a known comment style plus every non-comment file that receives at least one tag from `stamp` rules. When `include` is set, only files matching `include` are considered.
- **Git-backed listing:** Inside a git work tree (unless the root directory itself is gitignored), atlas runs `git ls-files -z --cached --others --exclude-standard` so tracked files and non-ignored new files are included while `.gitignore` build output, nested worktrees, and git submodules stay out. Outside a git repository (or inside an ignored scratch folder), atlas scans the directory tree directly. Any other git error (such as `safe.directory` or a corrupt index) fails loudly.
- **Always ignored paths:** Regardless of config, atlas never considers `**/node_modules/**`, `**/.git/**`, `**/dist/**`, `**/.atlas/**`, root `MAP.md`, `**/COVERAGE.md`, `**/atlas.html`, `**/pnpm-lock.yaml`, symlinks, or deleted-but-indexed entries. Other dot-directories (`.github/`, `.claude/`) are walked normally.
- **Text encodings:** The file reader detects `utf-8`, `utf-8-bom`, `utf-16le` (with BOM), and `utf-16be` (with BOM). Binary files (NUL bytes in invalid UTF-8), UTF-32 files, and BOM-less UTF-16 files (over 10% NUL bytes) are skipped. Valid UTF-8 containing a stray NUL is read. Stamping writes each file back in its original encoding, keeping any BOM intact. Files with invalid byte sequences for their encoding (for example Windows-1252 `.ps1`) are read with replacement characters for `check` and `graph`, and skipped by `stamp` (`reason: 'encoding'`) so writing never corrupts bytes.

## Configuration (`.atlas/`)

Atlas loads up to four TypeScript files from `<root>/.atlas/` in parallel. Missing files fall back to defaults; present files that do not export an expected symbol throw an error rather than falling back to empty defaults.

| File | Accepted exports | Default when absent |
| --- | --- | --- |
| `.atlas/config.ts` | `default` or `config` | `{ include: null, comments: COMMENT_TABLE, stamp: [], ignore: [], references: {} }` |
| `.atlas/kinds.ts` | `KINDS` or `default` | `DEFAULT_KINDS` (30 roles) |
| `.atlas/concepts.ts` | `CONCEPTS` or `default` | `{}` |
| `.atlas/thesaurus.ts` | `THESAURUS` or `default` | `{}` |

### Self-import binding

Before importing `.atlas/` files, atlas registers a Bun `onLoad` plugin scoped to every `.ts`, `.mts`, and `.cts` file under `.atlas/` (subfolders included) that rewrites `@inixiative/atlas` and `@inixiative/atlas/config` specifiers to the running atlas installation's source paths. This lets `bunx @inixiative/atlas ...` load `.atlas/` configs in repositories without `package.json` or `node_modules`.

### Concept key validation and thesaurus shape validation

- **Concept keys:** Each key in `CONCEPTS` must be either `class:name` (non-empty class and name) or a bare tag without `:`. Empty keys, leading `:`, or trailing `:` throw on load.
- **Thesaurus entries:** Each value in `THESAURUS` must match `{ phrases: string[]; doc?: string }` with no extra keys (so a `docs:` typo fails immediately instead of falling back to the concept's default doc).
- **Custom `comments`:** Keys in `config.comments` must match one of the 8 `COMMENT_STYLES` names, and values must be arrays of non-empty strings.

### Glob and capture syntax

`include`, `ignore`, and stamp rule `include` / `exclude` patterns use atlas's glob matcher:

- `*`: matches zero or more characters within one path segment.
- `?`: matches one character within one path segment.
- `**`: matches across path segments; `**/` is optional so `**/controllers/**` matches at the repo root too.
- `{a,b}`: brace alternation (supports `*` and `?` inside options).
- `$1`, `$2`, ...: matches one non-empty path segment (`[^/]+`) and captures it by number for literal interpolation (`'feature:$1'`) or `partOfFor(category, '$1')`.

### Stamp rule composition and `partOfFor`

Every rule in `config.stamp` whose `include` matches (and whose `exclude`, if present, does not match) contributes to the file's resolved stamp. Results are deduplicated, and `partOf` is sorted alphabetically for diff stability.

`partOfFor(category, capture)` returns a lazy descriptor `{ __atlasPartOfFor: true, category, capture }` so `.atlas/config.ts` has no evaluation-order dependency on `.atlas/concepts.ts`. At stamp time, atlas interpolates the capture (for example `$1` -> `'billing'`), inverts `CONCEPTS` on `category` (`invert(concepts, 'module')`), and assigns every concept whose list contains `'billing'`. If a capture matches zero concepts, it is recorded in `unresolved` (reported by `stamp` and `coverage`, never an error).

### Default `@kind` vocabulary (`DEFAULT_KINDS`)

Atlas ships 30 role names; extend them in `.atlas/kinds.ts` (`export const KINDS = [...DEFAULT_KINDS, 'job', 'migration'] as const`):

- **Backend / shared (26):** `controller`, `route`, `middleware`, `handler`, `helper`, `service`, `query`, `schema`, `validator`, `transformer`, `bridge`, `client`, `adapter`, `integration`, `factory`, `constructor`, `entrypoint`, `config`, `constant`, `definition`, `registry`, `type`, `error`, `seed`, `generator`, `utils`.
- **Frontend (4):** `component`, `page`, `hook`, `store`.

### Untrusted repositories

Loading `.atlas/**/*.ts` executes repository code in Bun. Bun also runs any `preload` scripts configured in `bunfig.toml` in the current working directory before atlas executes. Audit `.atlas/` and `bunfig.toml` before running atlas on an untrusted repo, invoke from a clean directory using `--root <repo>`, or run inside a sandbox.

## CLI reference

All commands exit `0` on success and `1` on failure or invalid usage. Uncaught errors become a one-line `atlas: <message>` error on stderr with exit code `1`.

### Global flags

- `--root <dir>`: repository root to operate on (default: current working directory).
- `--json`: emit machine-readable JSON (`init`, `graph`, `centrality`, `check`, `coverage`, `stamp`, `query`, `report`, `setup`).
- `--version`: print installed version (`0.6.0`).
- `--help`: print CLI help.

### Commands

- **`atlas init [--json]`**
  Scans the repo for files in known comment styles, sorts detected extensions/filenames by count (preserving on-disk casing so `analysis.R` produces `**/*.R`), and writes `.atlas/config.ts`, `.atlas/kinds.ts`, and an empty `.atlas/concepts.ts`. Fails if `.atlas/` already exists or no known comment-style files are found.
- **`atlas stamp [targets...] [--write] [--overwrite] [--json]`**
  Dry-run by default; pass `--write` to modify files on disk. `targets` may be files or folders (`.` means the whole repo); nonexistent or out-of-root paths exit `1`.
  - Additive mode (default): adds missing `@kind`, `@partOf`, and `@constructs` values; never removes existing tags and never touches `@uses`.
  - Overwrite mode (`--overwrite`): replaces derivable `@kind`, `@partOf`, and `@constructs` with rule output when rules produce values, preserves curated `@uses`, and skips files marked `@atlas pin`.
  - Reports `unresolved` `partOfFor` captures and `skipped` files (`unreadable`, `no-place`, `encoding`).
- **`atlas check [targets...] [--warn-only] [--json]`**
  Verifies four classes of problems (`kind: 'presence' | 'vocab' | 'reference' | 'thesaurus'`):
  - `presence`: every considered file carries an `@atlas` block (or path-tag match).
  - `vocab`: every `@kind` is in `KINDS`; every `@partOf` and `@uses` exists in `CONCEPTS`.
  - `thesaurus`: every thesaurus key exists in `CONCEPTS`, has at least one phrase containing a letter or digit, and (on unscoped runs) its explicit `doc` file exists on disk (ignoring `#section`).
  - `reference`: every entry field with a resolver in `config.references` resolves to an existing file on disk (skipped on scoped `atlas check <targets...>` runs).
  - `--warn-only` prints problems and returns exit code `0`.
- **`atlas coverage [--min <pct>] [--ratchet] [--update-baseline] [--baseline <path>] [--json]`**
  Prints total annotated files, unannotated paths, path-tagged file count, the four `@uses` buckets (`curated`, `curatedEmpty`, `proposed`, `uncurated`), and unresolved `partOfFor` captures.
  - `--update-baseline`: writes `{ "unannotated": <n> }` to `.atlas/coverage-baseline.json` (or `--baseline <path>`).
  - `--ratchet`: fails if unannotated count exceeds the baseline file.
  - `--min <pct>`: fails if annotated percentage is below `<pct>`.
  - Misconfiguration guard: if `--min` or `--ratchet` is active and `0` files match, the gate fails rather than passing at 100%.
- **`atlas graph [--json]`**
  Builds bidirectional indexes: `conceptToFiles` (`@partOf`), `usesConsumers` (`@uses`), `fileToConcepts` (`{ kind, partOf, uses }`), `docToConcepts` (`invert(concepts, 'docs')`), and `thesaurus` (with `doc` resolved through `references.docs` or the concept's first `docs` entry).
- **`atlas centrality [--json]`**
  Ranks every concept that has a member or consumer by its number of consuming concepts. Prints rank, consuming concept count, outside consumer file count, concept id, and `← central` for central concepts.
- **`atlas query [predicate] [--kind <v>] [--partOf <v>] [--uses <v>] [--path <v>] [--json]`**
  Flattens every considered file to `{ path, kind, partOf, uses }` (unannotated files get empty arrays) and evaluates filters with `@inixiative/json-rules` `check`. Axis flags desugar to `contains` predicates ANDed together and ANDed with any positional JSON predicate. Requires at least one flag or predicate.
- **`atlas generate [--stdout]`**
  Writes deterministic, byte-stable `MAP.md` at the repo root (or prints to stdout with `--stdout`), grouping concepts by class with registry fields, kind breakdowns, member files, and `@uses` consumers.
- **`atlas report [--out <dir>] [--md] [--html] [--stdout] [--json]`**
  Writes `COVERAGE.md` and `atlas.html` to `--out <dir>` (default: repo root). Pass `--md` or `--html` to emit only one format, `--stdout` to print `COVERAGE.md` to stdout, or `--json` for `{ report, graph }`.
- **`atlas hook read | grep`**
  Claude Code `PostToolUse` adapter: reads hook JSON from stdin, writes `{ suppressOutput: true, hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext } }` to stdout when context applies, and stays silent with exit `0` on any missing config, unannotated file, or error. Set `ATLAS_HOOK_DEBUG=1` to print errors to stderr.
- **`atlas setup [--yes] [--json]`**
  Merges `Read` and `Grep` `PostToolUse` entries into `.claude/settings.json`. Interactive TTY runs prompt before writing; non-interactive runs dry-run unless `--yes` is passed. Refreshes stale hooks written earlier by `atlas setup` (for example after upgrading versions or installing `@inixiative/atlas` into `package.json`), preserves existing file indentation (tabs or spaces), refuses malformed JSON or unexpected `hooks.PostToolUse` shapes without modifying the file, and notes missing `.atlas/` or legacy `glossAtlasOnRead`/`glossAtlasOnGrep` hooks.

## Hooks, centrality, and thesaurus

### Centrality calculation

Internally, atlas derives directed concept edges `{ source, target }` whenever an annotated file has `@partOf source` and `@uses target` (`source !== target`), deduplicated and sorted.

`conceptCentrality(graph)` computes per concept:

- `consumerFiles`: files in `usesConsumers[concept]` that are not members of `conceptToFiles[concept]`.
- `consumingConcepts`: sorted list of concepts with an edge into this concept.
- `dependsOn`: sorted list of concepts this concept has an edge into.
- `rank`: `1`-based rank ordered by `consumingConcepts.length` descending, then concept id alphabetically; ties share a rank and the next distinct count skips past the tie.
- `central`: `true` when `rank <= Math.ceil(total * 0.25)` (top 25% by rank, where `total` is the number of ranked concepts) AND `consumingConcepts.length >= 2`.

### Read hook output (`renderNeighbourhood`)

For an annotated file, `renderNeighbourhood(graph, relPath, options?)` renders:

1. For any file whose `@kind` matches `options.kinds ?? REACH_KINDS` (`['factory', 'constructor']`): `<kind>, 1 of <count> <plural kind> in <concept>` (for example `factory, 1 of 1 factories in primitive:testFactories`).
2. For each `@partOf` concept: sibling file count, up to 12 sibling paths (with a `... N more` line if truncated), and if outside files `@uses` the concept: consumer file count, consuming concept count, and `rank r of n`.
3. Once per output, if any shown concept has `central: true`: names the central concepts and appends guidance to change central code through its existing entry point ("seam") rather than patching around it or adding a special case for one caller, and to talk a change to what it means through before building it.
4. The file's own `@uses` list (if non-empty).

`toAdditionalContext` truncates output at 8,000 characters with a hint to run `bunx @inixiative/atlas query --partOf <concept>`.

### Grep hook and thesaurus matching (`renderConceptMatches`)

`renderConceptMatches(graph, pattern)` runs two passes:

1. **Thesaurus pass (first, up to 8 concepts shown, remainder counted):** Matches `pattern` case-insensitively against every phrase in `graph.thesaurus` using two rules:
   - **Whole words in order:** Splits `pattern` into alternatives on unescaped `|`, `(`, `)`. Splits camelCase, `snake_case`, and regex escapes (`\b`, `\w`) into lowercase words, dropping filler words (`a`, `an`, `the`, `to`, `of`, `for`). A consecutive run of words on word boundaries matches the phrase's joined words (so `seedInvoice` and `seed_invoice` match `"seed an invoice"`, while `deadlock` and `lockfile` never match `"lock"`, and `seed|invoice` splits into two alternatives). Each phrase word of 3+ letters also matches simple English suffix conjugations: `-s`, `-es`, `-ing`, `-ed`, `-er`; final `e` dropped before `-ing`/`-ed`/`-er` (3-letter words keep `e` before `-er`, so `"use"` matches `using`/`used` but not `user`); final single-vowel consonant doubling (`log` -> `logging`, `logger`; `stop` -> `stopped`); consonant + `y` -> `-ies`/`-ied` (`factory` -> `factories`). Write thesaurus phrases in base form.
   - **Whole-phrase regex fallback:** Evaluates `^(?:<pattern>)$` case-insensitively against the trimmed phrase when the pattern is at most 200 characters, has no nested group quantifiers (`)[+*{]`), has at most 4 unbounded quantifiers (`*`, `+`, `{n,}`), compiles as valid JS regex, and contains at least one 3+ letter literal token that prefixes a word in the phrase (so `.*` matches nothing, and `lock|.*` matches `"lock the queue"` but not `"deadlock the queue"`).
   - Each matching concept displays the matched phrase(s), a `read: <resolved-doc>` line when a doc exists, up to 20 member file paths, and centrality reach.
2. **Concept-name pass (always runs after the thesaurus pass):** Extracts the longest identifier token of at least 4 characters (`identifierToken(pattern)`) and lists concepts that have member files, were not matched by the thesaurus pass, and whose name after `:` equals the token, or where either starts with the other when at least 5 characters long.

### Graph cache and worktree discovery

- `findAtlasRoot(absolutePath)` walks upward from the file's directory to find the nearest ancestor containing `.atlas/`, returning `{ root, relPath }`. Reading a file inside a git worktree uses that worktree's `.atlas/` even when the agent session started in the main checkout.
- `cachedGraph(root, options?)` caches the computed `Graph` as JSON in `options.cacheDir ?? (process.env.ATLAS_HOOK_CACHE_DIR || path.join(os.tmpdir(), 'atlas-hooks'))`, keyed by the first 16 hex characters of the SHA-1 of `<version>\0<root>`.
- Cache entries expire after `GRAPH_CACHE_TTL_MS` (10 minutes) or immediately if any file recursively under `<root>/.atlas/` has a newer `mtimeMs`. Writes use temp-file plus atomic rename so parallel `Read` and `Grep` hooks never read torn JSON.

## Visualization (`MAP.md`, `COVERAGE.md`, `atlas.html`)

- **`MAP.md` (`atlas generate`):** Grouped by sorted concept class (`## <class>`), then sorted concept (`### <concept>`), listing sorted registry metadata fields, member count with sorted kind breakdown (`controller(2), service(3)`), member files with kinds, and `@uses` consumers. Deterministic for `git diff --exit-code MAP.md`.
- **`COVERAGE.md` (`atlas report`):** Totals table separating required gaps (`missingBlock`, `missingKind`, `missingPartOf`) from `@uses` curation buckets, a Mermaid `pie` chart, a per-category gap table grouped by effective concept (declared `@partOf`, else predicted stamp `@partOf`, else `(unmapped)`), a multi-concept note when files belong to multiple concepts, and a Mermaid `graph LR` subgraph diagram using injective node-ID encoding and escaped labels.
- **`atlas.html` (`atlas report`):** Self-contained HTML page loading Cytoscape.js (`3.30.2`) from CDN with `{ report, graph }` embedded with `<` escaped as `\u003c`. Concepts group into compound class nodes colored red-to-green via comma-form `hsl()` by annotation coverage; clicking a concept opens its file list and highlights incoming/outgoing dependencies.

## Programmatic API

### Entry point `@inixiative/atlas/config`

All exports below are also re-exported from `@inixiative/atlas`.

- `defineConfig(config: AtlasConfigInput): AtlasConfigInput`: Identity helper providing full type checking for `.atlas/config.ts`.
- `partOfFor(category: string, capture: string): PartOfForDescriptor`: Builds a lazy descriptor resolving a captured glob segment through `invert(concepts, category)`.
- `isPartOfFor(v: unknown): v is PartOfForDescriptor`: Type guard for `PartOfForDescriptor`.
- Types:
  - `AtlasConfigInput`: `{ include?: string[]; comments?: CommentTable; stamp?: StampRule[]; ignore?: string[]; references?: Record<string, ReferenceResolver> }`
  - `LoadedConfig`: `{ include: string[] | null; comments: Required<CommentTable>; kinds: readonly string[]; concepts: ConceptRegistry; thesaurus: Thesaurus; stamp: StampRule[]; ignore: string[]; references: Record<string, ReferenceResolver> }`
  - `PartOfForDescriptor`: `{ __atlasPartOfFor: true; category: string; capture: string }`
  - `ReferenceResolver`: `(value: string) => string`
  - `StampRule`: `{ include: string | string[]; exclude?: string | string[]; kind?: TagValue; partOf?: TagValue; constructs?: TagValue }`
  - `TagValue`: `string | string[] | PartOfForDescriptor`

### Entry point `@inixiative/atlas`

#### Parser and vocabulary

- `locateAtlasBlock(source: string, style: CommentStyle): LocatedBlock | null`: Finds the first `@atlas` block and returns `{ start, end, text }`.
- `parseAtlasBlock(source: string, style: CommentStyle): AtlasAnnotation | null`: Parses `@kind`, `@partOf`, `@uses`, `usesState`, `@constructs`, `pinned`, and raw `axes`.
- `DEFAULT_KINDS`: Readonly tuple of 30 built-in file roles (`DefaultKind` union type).
- Types:
  - `AtlasAnnotation`: `{ kind: string[]; partOf: string[]; uses: string[]; usesState: UsesState; constructs: string[]; pinned: boolean; axes: Record<string, string[]> }`
  - `LocatedBlock`: `{ start: number; end: number; text: string }`
  - `UsesState`: `'absent' | 'none' | 'values' | 'proposed'`
  - `DefaultKind`: `(typeof DEFAULT_KINDS)[number]`

#### Registry, graph, and centrality

- `invert(registry: ConceptRegistry, field: string): Record<string, string[]>`: Inverts `concept -> entry[field]` into sorted `value -> concept[]`.
- `conceptClass(key: string): string | null`: Extracts the prefix before `:` (or `null` for bare/malformed keys).
- `conceptClasses(registry: ConceptRegistry): string[]`: Returns sorted unique concept classes present in `registry`.
- `conceptCentrality(graph: Graph): ConceptCentrality[]`: Ranks all concepts by consuming concepts and marks central concepts.
- Types:
  - `ConceptEntry`: `Record<string, string[]>`
  - `ConceptRegistry`: `Record<string, ConceptEntry>`
  - `ThesaurusEntry`: `{ phrases: string[]; doc?: string }`
  - `Thesaurus`: `Record<string, ThesaurusEntry>`
  - `Graph`: `{ conceptToFiles: Record<string, string[]>; usesConsumers: Record<string, string[]>; fileToConcepts: Record<string, { kind: string[]; partOf: string[]; uses: string[] }>; docToConcepts: Record<string, string[]>; thesaurus: Record<string, { phrases: string[]; doc?: string }> }`
  - `ConceptCentrality`: `{ concept: string; consumerFiles: string[]; consumingConcepts: string[]; dependsOn: string[]; rank: number; central: boolean }`

#### Comment syntax

- `COMMENT_STYLES`: Map of the 8 `CommentStyleName` keys (`c`, `html`, `mdx`, `hash`, `slash`, `dash`, `semicolon`, `dotdot`) to `CommentStyle` definitions.
- `COMMENT_TABLE`: Default `Required<CommentTable>` mapping each style name to its extensions and exact filenames.
- `mergeCommentTable(extra?: CommentTable): Required<CommentTable>`: Merges custom config extensions/filenames into `COMMENT_TABLE`, moving re-assigned entries case-insensitively.
- `entryFor(path: string, table?: Required<CommentTable>): { style: CommentStyleName; entry: string } | null`: Finds the matching table entry (exact filename first, then longest extension).
- `styleNameFor(path: string, table?: Required<CommentTable>): CommentStyleName | null`: Returns only the matched style name.
- `styleFor(path: string, table?: Required<CommentTable>): CommentStyle | null`: Returns the resolved `CommentStyle` with language overrides (`writeOpen`, `blankAfter`, `placeAfter`) applied.
- `preambleEnd(path: string, source: string): number`: Returns the character offset immediately after any file preamble.
- Types:
  - `CommentStyleName`: `keyof typeof COMMENT_STYLES`
  - `CommentStyle`: `{ blankAfter?: boolean; placeAfter?: RegExp } & ({ shape: 'block'; open: string; close: string; writeOpen: string; writeClose: string; line: string } | { shape: 'line'; prefix: string; writePrefix?: string })`
  - `CommentTable`: `Partial<Record<CommentStyleName, string[]>>`

#### Hooks and Claude Code setup

- `findAtlasRoot(absolutePath: string): AtlasLocation | undefined`: Finds the owning repo root and repo-relative path above `absolutePath`.
- `REACH_KINDS`: `readonly string[]` (`['factory', 'constructor']`).
- `renderNeighbourhood(graph: Graph, relPath: string, options?: { kinds?: readonly string[] }): string | undefined`: Renders plain-text neighbourhood context for a file.
- `renderConceptMatches(graph: Graph, pattern: string): string | undefined`: Renders plain-text thesaurus and concept-name matches for a grep pattern.
- `identifierToken(pattern: string): string | undefined`: Extracts the longest identifier-like token of length `>= 4` from a regex pattern.
- `GRAPH_CACHE_TTL_MS`: `600000` (10 minutes).
- `cachedGraph(root: string, options?: CachedGraphOptions): Promise<Graph | undefined>`: Loads or rebuilds the per-root cached `Graph`.
- `HOOK_EVENTS`: `readonly HookEvent[]` (`['read', 'grep']`).
- `toAdditionalContext(text: string): string`: Wraps plain text in Claude Code `PostToolUse` JSON (truncating at 8,000 chars; empty input returns `''`).
- `runClaudeCodeHook(event: HookEvent, stdin: string, cache?: CachedGraphOptions): Promise<string>`: End-to-end Claude Code hook adapter (never throws).
- `CLAUDE_SETTINGS`: `'.claude/settings.json'`.
- `runnerFor(root: string, version?: string): HookRunner`: Detects whether `package.json` depends on `@inixiative/atlas`.
- `hookCommandFor(event: HookEvent, runner?: HookRunner): string`: Builds the shell command string for a `Read` or `Grep` hook.
- `atlasHookEntry(event: HookEvent, runner?: HookRunner): { matcher?: string; hooks?: Array<{ type: string; command?: string; [key: string]: unknown }>; [key: string]: unknown }`: Builds one `PostToolUse` matcher group (`{ matcher, hooks: [{ type: 'command', command, timeout: 20, statusMessage }] }`).
- `mergeAtlasHooks(settings: { hooks?: Record<string, Array<{ matcher?: string; hooks?: Array<{ type: string; command?: string; [key: string]: unknown }>; [key: string]: unknown }>>; [key: string]: unknown }, runner?: HookRunner): { added: HookEvent[]; refreshed: HookEvent[] }`: Idempotently adds or refreshes atlas hook entries in a parsed settings object, returning `{ added, refreshed }`.
- `setupClaudeHooks(root: string, options: { write: boolean; version?: string }): SetupReport`: Validates `.claude/settings.json`, merges hooks, and optionally writes with preserved indentation.
- Types:
  - `AtlasLocation`: `{ root: string; relPath: string }`
  - `CachedGraphOptions`: `{ ttlMs?: number; cacheDir?: string; version?: string }`
  - `HookEvent`: `'read' | 'grep'`
  - `HookRunner`: `{ installed: true } | { installed: false; version?: string }`
  - `SetupReport`: `{ settings: string; status: 'created' | 'updated' | 'unchanged' | 'dry-run'; added: HookEvent[]; refreshed: HookEvent[]; notes: string[] }`

## License

MIT
