import type { ConceptRegistry } from '@inixiative/atlas';

// primitive:db is used by four features; primitive:cache by two files of ONE feature and by
// primitive:db; features e–g use nothing and nothing uses them.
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
