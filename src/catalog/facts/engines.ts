// What the database and search projects say about their own behaviour.
import { near, official } from './types.ts'

const MONGODB = 'https://www.mongodb.com/docs/manual'

export const mongodb = {
  electionS: near(
    12,
    `${MONGODB}/replication/`,
    'MongoDB says the median should not typically exceed this',
  ),
  maxVotingMembers: official(7, `${MONGODB}/reference/limits/`),
}

/** How many of the copies must answer for a quorum. */
export const quorum = (copies: number) =>
  official(
    Math.floor(copies / 2) + 1,
    'https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html',
    'More than half of the copies',
  )

/** The memory a vector index needs: overhead × (4 × dimensions + 8 × links) for each vector. */
export const vectorIndex = {
  linksPerVector: official(16, 'https://github.com/pgvector/pgvector', 'pgvector’s default m'),
  overhead: near(
    1.1,
    'https://docs.opensearch.org/latest/mappings/supported-field-types/knn-methods-engines/',
    'OpenSearch’s estimate for the same kind of index, HNSW',
  ),
}
