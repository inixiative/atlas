import type { Graph } from './graph.ts';

export type ConceptEdge = { source: string; target: string };

const SEP = '\0'; // can't appear in a concept key, and sorts below every printable character

// The one definition of "concept A depends on concept B": an annotated file part-of A that uses B.
// Aggregated across files, self-edges dropped, deduped and sorted. The report draws these edges;
// centrality reads them in both directions.
export const conceptEdges = (graph: Graph): ConceptEdge[] => {
  const edgeSet = new Set<string>();
  for (const { partOf, uses } of Object.values(graph.fileToConcepts))
    for (const from of partOf)
      for (const to of uses) if (from !== to) edgeSet.add(`${from}${SEP}${to}`);
  return [...edgeSet].sort().map((edge) => {
    const at = edge.indexOf(SEP);
    return { source: edge.slice(0, at), target: edge.slice(at + 1) };
  });
};
