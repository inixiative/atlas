import type { Graph } from './graph.ts';

export type ConceptEdge = { source: string; target: string };

// The one definition of "concept A depends on concept B": an annotated file part-of A that uses B.
// Aggregated across files, self-edges dropped, deduped and sorted. The report draws these edges;
// centrality reads them in both directions.
export const conceptEdges = (graph: Graph): ConceptEdge[] => {
  const targetsBySource = new Map<string, Set<string>>();
  for (const { partOf, uses } of Object.values(graph.fileToConcepts)) {
    for (const from of partOf) {
      let targets = targetsBySource.get(from);
      for (const to of uses) {
        if (from === to) continue;
        if (!targets) {
          targets = new Set();
          targetsBySource.set(from, targets);
        }
        targets.add(to);
      }
    }
  }
  const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const edges: ConceptEdge[] = [];
  for (const source of [...targetsBySource.keys()].sort(byCodeUnit)) {
    for (const target of [...(targetsBySource.get(source) ?? [])].sort(byCodeUnit)) {
      edges.push({ source, target });
    }
  }
  return edges;
};
