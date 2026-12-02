import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { analyze } from '../src/analyze.ts';
import { conceptCentrality } from '../src/commands/centrality.ts';
import { graph } from '../src/commands/graph.ts';
import {
  CENTRAL_CONCEPT_GUIDANCE,
  renderConceptMatches,
  renderNeighbourhood,
} from '../src/hook/neighbourhood.ts';

// See the fixture's .atlas/concepts.ts for the shape of this repo.
const REPO = graph(await analyze(resolve(import.meta.dir, 'fixtures/centrality')));
const SMALL = graph(await analyze(resolve(import.meta.dir, 'fixtures/mini')));

const entry = (concept: string) => conceptCentrality(REPO).find((e) => e.concept === concept);

describe('conceptCentrality', () => {
  test("counts consuming concepts and outside consumer files; a concept's own files are neither", () => {
    expect(entry('primitive:db')).toMatchObject({
      consumerFiles: ['src/a/one.ts', 'src/b/one.ts', 'src/c/one.ts', 'src/d/one.ts'],
      consumingConcepts: ['feature:a', 'feature:b', 'feature:c', 'feature:d'],
    });
    expect(entry('feature:e')).toMatchObject({ consumerFiles: [], consumingConcepts: [] });
  });

  test('a consumer file with no @partOf counts as a file but adds no concept', () => {
    expect(entry('primitive:cache')).toMatchObject({
      consumerFiles: ['src/a/one.ts', 'src/a/two.ts', 'src/db/client.ts', 'src/lib/loose.ts'],
      consumingConcepts: ['feature:a', 'primitive:db'],
    });
  });

  test("lists what a concept's own files depend on, itself excluded", () => {
    expect(entry('primitive:db')?.dependsOn).toEqual(['primitive:cache']);
    expect(entry('feature:a')?.dependsOn).toEqual(['feature:c', 'primitive:cache', 'primitive:db']);
  });

  test('ranks by consuming concepts; ties share a rank and the next rank skips past them', () => {
    expect(conceptCentrality(REPO).map((e) => [e.concept, e.rank])).toEqual([
      ['primitive:db', 1],
      ['feature:b', 2],
      ['feature:c', 2],
      ['primitive:cache', 2],
      ['feature:d', 5],
      ['feature:a', 6],
      ['feature:e', 6],
      ['feature:f', 6],
      ['feature:g', 6],
    ]);
  });

  test('central is the top quarter by rank, not by position, with two or more consuming concepts', () => {
    // 9 concepts → ranks 1–3. cache is 4th in the list but shares rank 2, so it is central;
    // feature:d (rank 5, one consuming concept) is not.
    expect(
      conceptCentrality(REPO)
        .filter((e) => e.central)
        .map((e) => e.concept),
    ).toEqual(['primitive:db', 'feature:b', 'feature:c', 'primitive:cache']);
  });

  test("a small repo's most-used concept with one consuming concept is not central", () => {
    // mini: redis and authz each have one consuming concept (feature:billing), tied at rank 1.
    expect(
      conceptCentrality(SMALL).find((e) => e.concept === 'infrastructure:redis'),
    ).toMatchObject({ rank: 1, consumingConcepts: ['feature:billing'], central: false });
  });
});

describe('the hooks with centrality', () => {
  test('a central concept states its reach, and the guidance follows the concepts', () => {
    const text = renderNeighbourhood(REPO, 'src/db/client.ts') ?? '';
    expect(text).toContain(
      'primitive:db — 1 other file(s), 4 consumer(s) via @uses from 4 concept(s), rank 1 of 9;',
    );
    expect(text).toContain(
      `\n\ncentral (among the most-used concepts in this repo): primitive:db. ${CENTRAL_CONCEPT_GUIDANCE}`,
    );
  });

  test('a file in two central concepts gets the guidance once, naming both', () => {
    const text = renderNeighbourhood(REPO, 'src/b/shared.ts') ?? '';
    expect(text.split(CENTRAL_CONCEPT_GUIDANCE)).toHaveLength(2);
    expect(text).toContain(
      'central (among the most-used concepts in this repo): feature:b, feature:c.',
    );
  });

  test('a used concept outside the top quarter states its reach with no guidance', () => {
    const text = renderNeighbourhood(REPO, 'src/d/one.ts') ?? '';
    expect(text).toContain(
      'feature:d — 0 other file(s), 1 consumer(s) via @uses from 1 concept(s), rank 5 of 9;',
    );
    expect(text).not.toContain(CENTRAL_CONCEPT_GUIDANCE);
  });

  test('a concept used only by its own files states no reach', () => {
    expect(renderNeighbourhood(REPO, 'src/e/two.ts')).toContain('feature:e — 1 other file(s); ');
  });

  test('the grep hook gives the same reach and the guidance once', () => {
    const text = renderConceptMatches(REPO, 'cache') ?? '';
    expect(text).toContain(
      'primitive:cache — 1 file(s), 4 consumer(s) via @uses from 2 concept(s), rank 2 of 9;',
    );
    expect(text.split(CENTRAL_CONCEPT_GUIDANCE)).toHaveLength(2);
  });
});
