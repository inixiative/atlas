import { conceptEdges } from './conceptEdges.ts';
import type { Graph } from './graph.ts';

// Central: the top quarter of a repo's concepts by rank, with at least two consuming concepts. A
// rank, not a fixed count, because repos differ in size (template's most-used concept has 32
// consuming concepts, another repo's has 18). Ties share a rank, so the quarter can hold more than a quarter
// of the concepts, and in a repo where many concepts have no consumers they all tie at one rank
// that may fall inside it: the floor keeps those out. One consuming concept makes a dependency,
// not a hub.
export const CENTRAL_SHARE = 0.25;
export const MIN_CENTRAL_CONSUMING_CONCEPTS = 2;

// How much of the repo leans on a concept, counted in concepts, not files: twenty files of one
// feature using a primitive is one consuming concept, twenty features using it is twenty.
export type ConceptCentrality = {
  concept: string;
  consumerFiles: string[]; // files outside it that @uses it (its own files are not its consumers)
  consumingConcepts: string[]; // concepts with an edge into it (conceptEdges)
  dependsOn: string[]; // concepts it has an edge into
  rank: number; // 1 is the most consuming concepts; ties share a rank
  central: boolean;
};

// Every concept that has a member or a consumer, most consuming concepts first.
export const conceptCentrality = (graph: Graph): ConceptCentrality[] => {
  const consuming: Record<string, string[]> = {};
  const depending: Record<string, string[]> = {};
  for (const { source, target } of conceptEdges(graph)) {
    consuming[target] = [...(consuming[target] ?? []), source];
    depending[source] = [...(depending[source] ?? []), target];
  }
  const measured = [
    ...new Set([...Object.keys(graph.conceptToFiles), ...Object.keys(graph.usesConsumers)]),
  ]
    .map((concept) => {
      const members = new Set(graph.conceptToFiles[concept] ?? []);
      return {
        concept,
        consumerFiles: (graph.usesConsumers[concept] ?? []).filter((file) => !members.has(file)),
        consumingConcepts: [...(consuming[concept] ?? [])].sort(),
        dependsOn: depending[concept] ?? [],
      };
    })
    .sort(
      (a, b) =>
        b.consumingConcepts.length - a.consumingConcepts.length ||
        a.concept.localeCompare(b.concept),
    );

  const centralRank = Math.ceil(measured.length * CENTRAL_SHARE);
  let rank = 0;
  return measured.map((entry, index) => {
    if (measured[index - 1]?.consumingConcepts.length !== entry.consumingConcepts.length)
      rank = index + 1;
    return {
      ...entry,
      rank,
      central:
        rank <= centralRank && entry.consumingConcepts.length >= MIN_CENTRAL_CONSUMING_CONCEPTS,
    };
  });
};
