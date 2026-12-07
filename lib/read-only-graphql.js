import { Kind, parse } from 'graphql';

/**
 * Throws unless the document only reads: queries and fragments. The connections service makes
 * the same check on the server; this one keeps `norvello` read-only on every machine.
 */
export function assertReadOnly(document) {
  let parsed;
  try {
    parsed = parse(document);
  } catch (error) {
    throw new Error(`The query isn't valid GraphQL: ${error.message}`);
  }
  for (const definition of parsed.definitions) {
    if (definition.kind === Kind.FRAGMENT_DEFINITION) continue;
    if (definition.kind === Kind.OPERATION_DEFINITION && definition.operation === 'query') continue;
    throw new Error('Only queries are allowed here. Changes to a store need an approved proposal.');
  }
}
