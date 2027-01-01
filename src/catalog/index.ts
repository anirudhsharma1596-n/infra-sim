import { agent, embeddingModel, tool, vectorDb } from './ai.ts'
import { aiModel } from './aiModel.ts'
import { apiGateway } from './apiGateway.ts'
import { appServer } from './appServer.ts'
import { cache } from './cache.ts'
import { cdn } from './cdn.ts'
import { database } from './database.ts'
import { cassandra, mongodb, postgres } from './databases.ts'
import { loadBalancer } from './loadBalancer.ts'
import { payment, queue } from './messaging.ts'
import { objectStorage } from './objectStorage.ts'
import type { ComponentDef, ComponentType } from './types.ts'
import { users } from './users.ts'
import { virtualNetwork } from './virtualNetwork.ts'

export const components: Record<ComponentType, ComponentDef> = {
  users,
  'api-gateway': apiGateway,
  cdn,
  'load-balancer': loadBalancer,
  'app-server': appServer,
  cache,
  database,
  postgres,
  mongodb,
  cassandra,
  'object-storage': objectStorage,
  'ai-model': aiModel,
  'embedding-model': embeddingModel,
  'vector-db': vectorDb,
  agent,
  tool,
  queue,
  payment,
  'virtual-network': virtualNetwork,
}
