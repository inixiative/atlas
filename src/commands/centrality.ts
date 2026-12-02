import type { Graph } from './graph.ts';

// The share of a repo's concepts, by rank, that count as central. A rank within the repo, not a
// fixed count: template's most-used concept has 32 consuming concepts and Zealot's has 18, and the
// top quarter starts near 7 in both.
export const CENTRAL_SHARE = 0.25;

// And at least this many consuming concepts: one dependent makes a dependency, not a hub. Real
// repos never reach this floor (their top quarter starts near 7); it keeps a small repo's
// most-used concept from being called central on a single consumer.
export const MIN_CENTRAL_CONSUMING_CONCEPTS = 2;

// How much of the repo leans on a concept. Measured in consuming concepts, not files: twenty files
// of one feature using a primitive is one dependent, twenty features using it is twenty.
export type ConceptCentrality = {
  concept: string;
  members: number; // files that are @partOf it
  consumerFiles: number; // files that @uses it
  consumingConcepts: string[]; // the @partOf concepts of those files, itself excluded
  dependsOn: string[]; // the @uses of its own files, itself excluded
  rank: number; // 1 is the most consuming concepts; ties share a rank
  conceptCount: number; // concepts ranked
  central: boolean; // in the top CENTRAL_SHARE by rank, with MIN_CENTRAL_CONSUMING_CONCEPTS or more
};

const sortedUnique = (values: string[], without: string): string[] =>
  [...new Set(values)].filter((value) => value !== without).sort();

// Every concept that has a member or a consumer, most consuming concepts first.
export const conceptCentrality = (graph: Graph): ConceptCentrality[] => {
  const concepts = [
    ...new Set([...Object.keys(graph.conceptToFiles), ...Object.keys(graph.usesConsumers)]),
  ];
  const measured = concepts
    .map((concept) => {
      const members = graph.conceptToFiles[concept] ?? [];
      const consumers = graph.usesConsumers[concept] ?? [];
      return {
        concept,
        members: members.length,
        consumerFiles: consumers.length,
        consumingConcepts: sortedUnique(
          consumers.flatMap((file) => graph.fileToConcepts[file]?.partOf ?? []),
          concept,
        ),
        dependsOn: sortedUnique(
          members.flatMap((file) => graph.fileToConcepts[file]?.uses ?? []),
          concept,
        ),
      };
    })
    .sort(
      (a, b) =>
        b.consumingConcepts.length - a.consumingConcepts.length ||
        a.concept.localeCompare(b.concept),
    );

  const conceptCount = measured.length;
  const centralRank = Math.ceil(conceptCount * CENTRAL_SHARE);
  let rank = 0;
  return measured.map((entry, index) => {
    const previous = measured[index - 1];
    if (!previous || previous.consumingConcepts.length !== entry.consumingConcepts.length)
      rank = index + 1;
    return {
      ...entry,
      rank,
      conceptCount,
      central:
        rank <= centralRank && entry.consumingConcepts.length >= MIN_CENTRAL_CONSUMING_CONCEPTS,
    };
  });
};
