import { agent, agentLoop, embeddingModel, tool, vectorDb } from './ai.ts'
import { algorithm } from './algorithm.ts'
import { aiModel } from './aiModel.ts'
import { apiGateway } from './apiGateway.ts'
import { appServer } from './appServer.ts'
import { cache } from './cache.ts'
import { cdn } from './cdn.ts'
import { circuitBreaker } from './circuitBreaker.ts'
import { database } from './database.ts'
import { cassandra, mongodb, postgres } from './databases.ts'
import { loadBalancer } from './loadBalancer.ts'
import { emailSms, notifications, payment, queue, stream, websocket } from './messaging.ts'
import { objectStorage } from './objectStorage.ts'
import { rateLimiter } from './rateLimiter.ts'
import type { ComponentDef, ComponentType } from './types.ts'
import { users } from './users.ts'
import { virtualNetwork } from './virtualNetwork.ts'

export const components: Record<ComponentType, ComponentDef> = {
  users,
  'api-gateway': apiGateway,
  cdn,
  'load-balancer': loadBalancer,
  'rate-limiter': rateLimiter,
  'circuit-breaker': circuitBreaker,
  websocket,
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
  'agent-loop': agentLoop,
  tool,
  queue,
  notifications,
  stream,
  payment,
  'email-sms': emailSms,
  algorithm,
  'virtual-network': virtualNetwork,
}
