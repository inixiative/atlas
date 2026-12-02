import { resolve } from 'node:path';
import { analyze } from './analyze.ts';
import { conceptCentrality } from './commands/centrality.ts';
import { runCheck } from './commands/check.ts';
import { coverage, evaluateCoverageGate, readBaseline } from './commands/coverage.ts';
import { generate } from './commands/generate.ts';
import { graph } from './commands/graph.ts';
import { init } from './commands/init.ts';
import { flagsToRule, type QueryRule, queryFiles, toQueryRecords } from './commands/query.ts';
import { buildConceptGraph, buildCoverageReport } from './commands/report.ts';
import { CLAUDE_SETTINGS, type SetupReport, setupClaudeHooks } from './commands/setup.ts';
import { inScope, resolveTargets, runStamp } from './commands/stamp.ts';
import { HOOK_EVENTS, type HookEvent, runClaudeCodeHook } from './hook/claudeCode.ts';
import { renderCoverageHtml } from './render/html.ts';
import { renderCoverageMarkdown } from './render/markdown.ts';
import type { StampSkip } from './stamp/patcher.ts';

const HELP = `atlas — the map of the codebase

Usage: atlas <command> [targets…] [flags]

Commands:
  init                  start a .atlas/ here: config.ts with an include list for the languages
                        found, kinds.ts, and an empty concepts.ts
  graph                 reverse indexes: concept → files, file → concepts, doc → concepts
  centrality            concepts by how many other concepts @uses them, with rank; the top
                        quarter (two or more consuming concepts) is marked central
  check [targets…]      presence + vocab + reference + thesaurus existence (the CI command);
                        targets (files or folders; . is all) scope it and skip the
                        registry-wide reference checks
  coverage              unannotated files; @uses curation buckets; unresolved memberships
                        gate with --min <pct> and/or --ratchet (vs a committed baseline)
  generate              write MAP.md from the annotated tree
  report                coverage gaps + concept graph → COVERAGE.md (Mermaid) and atlas.html (Cytoscape)
  query [predicate]     find files by axis — flags (--kind/--partOf/--uses/--path) and/or a
                        json-rules predicate (the same AST used for authz/filtering)
  stamp [targets…]      write/refresh @atlas blocks from the config rules (the patcher)
  hook read|grep        Claude Code PostToolUse hook: reads the hook JSON on stdin and prints
                        the concept neighbourhood (read) or matching concepts (grep) as
                        additionalContext; silent on any failure
  setup                 offer to add the read/grep hooks to .claude/settings.json (merges,
                        never duplicates); --yes adds them without asking

Flags:
  --root <dir>          repo root to operate on (default: cwd)
  --json                machine-readable output (init/graph/centrality/check/coverage/stamp/query/report/setup)
  --stdout              print to stdout instead of writing a file (generate, report)
  --out <dir>           output directory for report files (report; default: root)
  --md / --html         emit only one report format (report; default: both)
  --warn-only           print problems but always exit 0 (check; warn-only rollout)
  --min <pct>           fail if annotated coverage is below this percentage (coverage)
  --ratchet             fail if unannotated count exceeds the baseline (coverage)
  --update-baseline     write the current unannotated count as the baseline (coverage)
  --baseline <path>     baseline file (default: .atlas/coverage-baseline.json)
  --write               persist changes (stamp; default is a dry-run)
  --overwrite           resync derivable @kind/@partOf, preserving curated @uses (stamp)
  --kind/--partOf/--uses/--path <v>   axis filters (query; AND together, combine with a predicate)
  --yes                 accept setup's offer without prompting (non-interactive)
  --version             print version
  --help                this help`;

type Flags = Record<string, string | boolean>;

const SKIP_REASONS: Record<StampSkip, string> = {
  unreadable:
    'has a comment naming @atlas that is not a readable block (collapsed onto one line, or an example in a comment)',
  'no-place': 'no place for a block (a PHP file must open with <?php)',
  encoding:
    'not valid in its encoding (e.g. Windows-1252); stamping would corrupt it — convert it to UTF-8 first',
};

// Flags that consume the next token as a value; everything else is boolean.
const VALUE_FLAGS = new Set(['root', 'min', 'baseline', 'out', 'kind', 'partOf', 'uses', 'path']);

const parseArgs = (args: string[]): { flags: Flags; positionals: string[] } => {
  const flags: Flags = {};
  const positionals: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a.startsWith('--')) {
      const key = a.slice(2);
      if (VALUE_FLAGS.has(key)) {
        // Don't swallow the next flag as a value: `--min --json` leaves min empty
        // (caught downstream) rather than silently capturing '--json'.
        const next = args[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          flags[key] = next;
          i++;
        } else flags[key] = '';
      } else flags[key] = true;
    } else positionals.push(a);
  }
  return { flags, positionals };
};

const version = async (): Promise<string> => {
  const pkg = (await import('../package.json')) as {
    version?: string;
    default?: { version?: string };
  };
  return pkg.version ?? pkg.default?.version ?? '0.0.0';
};

export type CliEnv = {
  cwd: string;
  // the hook's input; read lazily so no other command blocks on stdin
  stdin?: () => Promise<string>;
  // setup's offer; absent = non-interactive (only --yes writes)
  confirm?: (question: string) => Promise<boolean>;
};

export const runCli = async (
  argv: string[],
  env: CliEnv,
): Promise<{ code: number; out: string }> => {
  const out: string[] = [];
  const log = (s = ''): void => void out.push(s);
  const done = (code: number) => ({ code, out: out.join('\n') });

  const { flags, positionals } = parseArgs(argv);
  const command = positionals[0];
  const root = (flags.root as string) || env.cwd;
  const json = flags.json === true;

  if (flags.version === true) return { code: 0, out: await version() };
  if (flags.help === true || command === undefined || command === 'help')
    return { code: 0, out: HELP };

  // Error boundary: any thrown error (bad config, IO, corrupt baseline) becomes a
  // clean one-line message + exit 1, never an unhandled rejection / stack trace.
  try {
    return await dispatch(command, positionals, flags, { root, json, log, done, env });
  } catch (err) {
    return { code: 1, out: `atlas: ${err instanceof Error ? err.message : String(err)}` };
  }
};

type Ctx = {
  root: string;
  json: boolean;
  log: (s?: string) => void;
  done: (code: number) => { code: number; out: string };
  env: CliEnv;
};

// "add atlas hook read, grep; refresh atlas hook grep", in the tense of the outcome
const setupChanges = (r: SetupReport, done: boolean): string =>
  [
    ...(r.added.length ? [`${done ? 'added' : 'add'} atlas hook ${r.added.join(', ')}`] : []),
    ...(r.refreshed.length
      ? [`${done ? 'refreshed' : 'refresh'} atlas hook ${r.refreshed.join(', ')}`]
      : []),
  ].join('; ');

const logSetup = (log: (s?: string) => void, r: SetupReport, offered: boolean): void => {
  if (r.status === 'unchanged') log(`✓ ${r.settings} already has the atlas hooks`);
  else if (r.status === 'dry-run')
    log(
      offered
        ? `skipped: ${r.settings} unchanged`
        : `would ${setupChanges(r, false)} in ${r.settings} — re-run with --yes to write`,
    );
  else log(`✓ ${r.status} ${r.settings}: ${setupChanges(r, true)}`);
  for (const n of r.notes) log(`  note: ${n}`);
};

const dispatch = async (
  command: string,
  positionals: string[],
  flags: Flags,
  { root, json, log, done, env }: Ctx,
): Promise<{ code: number; out: string }> => {
  switch (command) {
    case 'hook': {
      const event = positionals[1] as HookEvent | undefined;
      if (!event || !HOOK_EVENTS.includes(event)) {
        log(`hook needs an event: ${HOOK_EVENTS.join(' | ')}`);
        return done(1);
      }
      let stdin = '';
      try {
        stdin = (await env.stdin?.()) ?? '';
      } catch {}
      const output = await runClaudeCodeHook(event, stdin, { version: await version() });
      if (output) log(output);
      return done(0);
    }

    case 'init': {
      const report = await init(root);
      if (json) log(JSON.stringify(report, null, 2));
      else {
        log(`✓ wrote ${report.written.join(', ')}`);
        log('  languages found:');
        for (const l of report.languages)
          log(`    ${l.entry} — ${l.files} file(s), ${l.style} comments`);
        log('next:');
        log('  1. add concepts to .atlas/concepts.ts and stamp rules to .atlas/config.ts');
        log('  2. bunx @inixiative/atlas stamp --write   (writes @atlas blocks from the rules)');
        log('  3. bunx @inixiative/atlas check           (every file tagged, vocab valid)');
        log('  4. bunx @inixiative/atlas setup --yes     (Claude Code read/grep hooks)');
      }
      return done(0);
    }

    case 'setup': {
      const plan = setupClaudeHooks(root, { write: false, version: await version() });
      let report = plan;
      let offered = false;
      if (plan.status === 'dry-run') {
        const question = `Add or refresh atlas's PostToolUse hooks (${[...plan.added, ...plan.refreshed].join(', ')}) in ${CLAUDE_SETTINGS}?`;
        const confirm = flags.yes === true ? undefined : env.confirm;
        offered = confirm !== undefined;
        const accepted = flags.yes === true || (confirm !== undefined && (await confirm(question)));
        if (accepted) report = setupClaudeHooks(root, { write: true, version: await version() });
      }
      if (json) log(JSON.stringify(report, null, 2));
      else logSetup(log, report, offered);
      return done(0);
    }

    case 'check': {
      const targets = resolveTargets(root, positionals.slice(1));
      const warnOnly = flags['warn-only'] === true;
      const full = await analyze(root);
      const scoped = targets.length
        ? { ...full, files: full.files.filter((f) => inScope(f.path, targets)) }
        : full;
      const result = await runCheck(scoped, { references: targets.length === 0 });

      if (json) log(JSON.stringify({ ...result, warnOnly }, null, 2));
      else if (result.ok) log('✓ atlas check passed');
      else {
        log(
          `${warnOnly ? '⚠' : '✗'} atlas check: ${result.problems.length} problem(s)${warnOnly ? ' — warn-only' : ''}`,
        );
        for (const p of result.problems)
          log(`  [${p.kind}] ${p.file ?? p.concept ?? ''} — ${p.message}`);
      }
      return done(result.ok || warnOnly ? 0 : 1);
    }

    case 'coverage': {
      const c = coverage(await analyze(root));
      const baselinePath = resolve(
        root,
        (flags.baseline as string) || '.atlas/coverage-baseline.json',
      );

      if (flags['update-baseline'] === true) {
        await Bun.write(
          baselinePath,
          `${JSON.stringify({ unannotated: c.unannotated.length }, null, 2)}\n`,
        );
        log(`✓ wrote coverage baseline: ${c.unannotated.length} unannotated`);
        return done(0);
      }

      let ratchet: number | undefined;
      if (flags.ratchet === true) {
        const baseline = await readBaseline(baselinePath);
        if (baseline === null) {
          log(`no baseline at ${baselinePath} — run: atlas coverage --update-baseline`);
          return done(1);
        }
        ratchet = baseline;
      }
      let min: number | undefined;
      if (flags.min !== undefined) {
        min = Number(flags.min);
        if (flags.min === '' || !Number.isFinite(min)) {
          log(`✗ --min expects a number, got '${flags.min}'`);
          return done(1);
        }
      }
      const gate = evaluateCoverageGate(c, { min, ratchet });
      const gating = min !== undefined || ratchet !== undefined;

      if (json) {
        log(JSON.stringify({ ...c, percent: gate.percent, gate }, null, 2));
      } else {
        log(`Coverage: ${c.annotated}/${c.total} files annotated (${gate.percent.toFixed(1)}%)`);
        if (c.unannotated.length)
          log(
            `  unannotated (${c.unannotated.length}):\n${c.unannotated.map((f) => `    ${f}`).join('\n')}`,
          );
        if (c.pathTagged.length) log(`  tagged by path (no comment style): ${c.pathTagged.length}`);
        log(
          `  @uses — curated ${c.uses.curated.length}, curated-empty ${c.uses.curatedEmpty.length}, proposed ${c.uses.proposed.length}, uncurated ${c.uses.uncurated.length}`,
        );
        if (c.unresolved.length)
          log(
            `  unresolved memberships (${c.unresolved.length}):\n${c.unresolved.map((u) => `    ${u.file}: ${u.category}:${u.value}`).join('\n')}`,
          );
        if (!gate.ok) for (const r of gate.reasons) log(`✗ ${r}`);
        else if (gating) log('✓ coverage gate passed');
      }
      return done(gate.ok ? 0 : 1);
    }

    case 'graph': {
      const g = graph(await analyze(root));
      if (json) log(JSON.stringify(g, null, 2));
      else {
        log('concept → files (@partOf):');
        for (const concept of Object.keys(g.conceptToFiles).sort())
          log(`  ${concept} (${g.conceptToFiles[concept]!.length})`);
        log('concept → consumers (@uses):');
        for (const concept of Object.keys(g.usesConsumers).sort())
          log(`  ${concept} (${g.usesConsumers[concept]!.length})`);
      }
      return done(0);
    }

    case 'centrality': {
      const ranked = conceptCentrality(graph(await analyze(root)));
      if (json) log(JSON.stringify(ranked, null, 2));
      else {
        log('rank  concepts  files  concept (consuming concepts / consumer files via @uses)');
        for (const e of ranked)
          log(
            `${String(e.rank).padStart(4)}  ${String(e.consumingConcepts.length).padStart(8)}  ${String(e.consumerFiles).padStart(5)}  ${e.concept}${e.central ? '  ← central' : ''}`,
          );
      }
      return done(0);
    }

    case 'report': {
      const a = await analyze(root);
      const report = buildCoverageReport(a);
      const conceptGraph = buildConceptGraph(a);

      if (json) {
        log(JSON.stringify({ report, graph: conceptGraph }, null, 2));
        return done(0);
      }
      if (flags.stdout === true) {
        log(renderCoverageMarkdown(report, conceptGraph));
        return done(0);
      }

      const outDir = (flags.out as string) || root;
      const wantMd = flags.html !== true || flags.md === true;
      const wantHtml = flags.md !== true || flags.html === true;
      const written: string[] = [];
      if (wantMd) {
        await Bun.write(
          resolve(outDir, 'COVERAGE.md'),
          renderCoverageMarkdown(report, conceptGraph),
        );
        written.push('COVERAGE.md');
      }
      if (wantHtml) {
        await Bun.write(resolve(outDir, 'atlas.html'), renderCoverageHtml(report, conceptGraph));
        written.push('atlas.html');
      }
      log(
        `✓ wrote ${written.join(', ')} (${report.total.files - report.total.missingBlock}/${report.total.files} annotated)`,
      );
      return done(0);
    }

    case 'generate': {
      const map = generate(await analyze(root));
      if (flags.stdout === true) log(map);
      else {
        await Bun.write(resolve(root, 'MAP.md'), map);
        log(`✓ wrote MAP.md (${map.split('\n').length} lines)`);
      }
      return done(0);
    }

    case 'query': {
      const records = toQueryRecords(await analyze(root));
      const flagRule = flagsToRule({
        kind: flags.kind as string | undefined,
        partOf: flags.partOf as string | undefined,
        uses: flags.uses as string | undefined,
        path: flags.path as string | undefined,
      });
      let jsonRule: QueryRule | null = null;
      const raw = positionals[1];
      if (raw) {
        try {
          jsonRule = JSON.parse(raw) as QueryRule;
        } catch {
          log(`✗ query: invalid json-rules predicate (not valid JSON): ${raw}`);
          return done(1);
        }
      }
      const rule: QueryRule | null =
        flagRule && jsonRule
          ? ({ all: [flagRule, jsonRule] } as QueryRule)
          : (jsonRule ?? flagRule);
      if (!rule) {
        log(
          'query needs a json-rules predicate and/or at least one of --kind/--partOf/--uses/--path',
        );
        return done(1);
      }
      const hits = queryFiles(records, rule);
      if (json) log(JSON.stringify(hits, null, 2));
      else {
        log(`${hits.length} file(s):`);
        for (const h of hits) log(`  ${h.path}`);
      }
      return done(0);
    }

    case 'stamp': {
      const mode = flags.overwrite === true ? 'overwrite' : 'additive';
      const write = flags.write === true;
      const { changes, unresolved, skipped } = await runStamp(root, {
        mode,
        targets: resolveTargets(root, positionals.slice(1)),
        write,
      });
      if (json) {
        log(
          JSON.stringify(
            { changes: changes.map((c) => ({ path: c.path })), unresolved, skipped },
            null,
            2,
          ),
        );
      } else {
        if (!changes.length) log('✓ nothing to stamp — already up to date');
        else {
          log(
            `${write ? 'Wrote' : 'Would change'} ${changes.length} file(s)${write ? '' : ' (dry-run — pass --write to apply)'}:`,
          );
          for (const c of changes) log(`  ${c.path}`);
        }
        // A capture that resolves to no concept leaves the file without @partOf —
        // surface it here so the registry gap isn't invisible at write time.
        if (unresolved.length) {
          log(
            `⚠ ${unresolved.length} unresolved membership(s) — left unstamped (add the concept to .atlas/concepts.ts):`,
          );
          for (const u of unresolved) log(`  ${u.file}: ${u.category}:${u.value}`);
        }
        if (skipped.length) {
          log(`⚠ ${skipped.length} file(s) not stamped:`);
          for (const s of skipped) log(`  ${s.file}: ${SKIP_REASONS[s.reason]}`);
        }
      }
      return done(0);
    }

    default:
      log(`unknown command: ${command}\n`);
      log(HELP);
      return done(1);
  }
};

// `bun src/cli.ts …` runs the CLI as well; the package's bin is bin/atlas.ts.
if (import.meta.main) await import('../bin/atlas.ts');
