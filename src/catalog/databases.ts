// The databases that run on servers. They share DynamoDB's messages and id
// prefix, so one can be swapped for another without touching code.
import { database } from './database.ts'
import type { ComponentDef } from './types.ts'

const common = {
  idPrefix: database.idPrefix,
  runtime: 'built-in',
  calls: [],
  messages: database.messages,
} satisfies Partial<ComponentDef>

export const postgres: ComponentDef = {
  ...common,
  type: 'postgres',
  label: 'PostgreSQL',
  name: { aws: 'RDS', azure: 'Azure Database for PostgreSQL' },
  help: 'A relational database. One primary server takes every write, and read replicas share the reads.',
}

export const mongodb: ComponentDef = {
  ...common,
  type: 'mongodb',
  label: 'MongoDB',
  name: { aws: 'On EC2', azure: 'On Virtual Machines' },
  help: 'A document database. Shards split the data, and each shard keeps copies on several servers.',
}

export const cassandra: ComponentDef = {
  ...common,
  type: 'cassandra',
  label: 'Cassandra',
  name: { aws: 'On EC2', azure: 'On Virtual Machines' },
  help: 'A database of equal servers. Each key is kept on several, and you choose how many must answer.',
}
