import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { analyze } from '../src/analyze.ts';
import { conceptCentrality } from '../src/commands/centrality.ts';
import { graph } from '../src/commands/graph.ts';
import { LOAD_BEARING_GUIDANCE, renderNeighbourhood } from '../src/hook/neighbourhood.ts';

// primitive:db is used by four features; primitive:cache by two files of ONE feature and by
// primitive:db; features e–g use nothing (see the fixture's .atlas/concepts.ts).
const REPO = graph(await analyze(resolve(import.meta.dir, 'fixtures/centrality')));
const SMALL = graph(await analyze(resolve(import.meta.dir, 'fixtures/mini')));

const entry = (concept: string) => conceptCentrality(REPO).find((e) => e.concept === concept);

describe('conceptCentrality', () => {
  test('counts consuming concepts, not consumer files, and never the concept itself', () => {
    expect(entry('primitive:cache')).toMatchObject({
      consumerFiles: 3,
      consumingConcepts: ['feature:a', 'primitive:db'],
    });
    expect(entry('primitive:db')?.consumingConcepts).toEqual([
      'feature:a',
      'feature:b',
      'feature:c',
      'feature:d',
    ]);
  });

  test("lists what a concept's own files depend on, itself excluded", () => {
    expect(entry('primitive:db')?.dependsOn).toEqual(['primitive:cache']);
    expect(entry('feature:a')?.dependsOn).toEqual(['primitive:cache', 'primitive:db']);
  });

  test('ranks by consuming concepts; ties share a rank and the next rank skips past them', () => {
    const ranked = conceptCentrality(REPO);
    expect(ranked.map((e) => [e.concept, e.rank])).toEqual([
      ['primitive:db', 1],
      ['primitive:cache', 2],
      ['feature:a', 3],
      ['feature:b', 3],
      ['feature:c', 3],
      ['feature:d', 3],
      ['feature:e', 3],
      ['feature:f', 3],
      ['feature:g', 3],
    ]);
    expect(ranked.every((e) => e.conceptCount === 9)).toBe(true);
  });

  test('central is the top quarter by rank, with at least two consuming concepts', () => {
    // 9 concepts → the top 3 ranks; db (4 consumers) and cache (2) qualify, the rest have none.
    expect(
      conceptCentrality(REPO)
        .filter((e) => e.central)
        .map((e) => e.concept),
    ).toEqual(['primitive:db', 'primitive:cache']);
  });

  test("a small repo's most-used concept with one consuming concept is not central", () => {
    // mini: redis and authz each have one consuming concept (feature:billing), tied at rank 1.
    expect(
      conceptCentrality(SMALL).find((e) => e.concept === 'infrastructure:redis'),
    ).toMatchObject({ rank: 1, consumingConcepts: ['feature:billing'], central: false });
  });
});

describe('renderNeighbourhood with centrality', () => {
  test('a central concept states its reach and the load-bearing guidance under its line', () => {
    const text = renderNeighbourhood(REPO, 'src/db/client.ts') ?? '';
    expect(text).toContain(
      'primitive:db — 1 other file(s), 5 consumer(s) via @uses from 4 concept(s), rank 1 of 9;',
    );
    expect(text).toContain(`lists all\n  ${LOAD_BEARING_GUIDANCE}\n  src/db/self.ts`);
  });

  test('a concept outside the top quarter states its reach with no guidance', () => {
    const text = renderNeighbourhood(REPO, 'src/a/two.ts') ?? '';
    expect(text).toContain('feature:a — 1 other file(s); ');
    expect(text).not.toContain(LOAD_BEARING_GUIDANCE);
  });
});
