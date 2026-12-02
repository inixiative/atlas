import type { ConceptRegistry } from '@inixiative/atlas';

// db: used by features a–d (and by one of its own files). cache, feature:b and feature:c: two
// consuming concepts each, tied at rank 2 (cache is also used by a file with no @partOf).
// feature:d: one (feature:e). feature:e: used only by its own file. a, f, g: unused.
// b/shared.ts is part of both feature:b and feature:c.
export const CONCEPTS: ConceptRegistry = {
  'primitive:db': {},
  'primitive:cache': {},
  'feature:a': {},
  'feature:b': {},
  'feature:c': {},
  'feature:d': {},
  'feature:e': {},
  'feature:f': {},
  'feature:g': {},
};
