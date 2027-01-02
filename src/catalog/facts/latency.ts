// Rough times, in milliseconds. Providers don't publish these, so every one is
// an estimate.
import type { ComponentType } from '../types.ts'
import { guess, type Fact } from './types.ts'

/** Time a component takes on one request, not counting the calls it makes. */
export const serviceMs: Record<ComponentType, Fact> = {
  users: guess(0),
  'api-gateway': guess(5),
  'load-balancer': guess(1),
  // Looking up one count and passing the request on.
  'rate-limiter': guess(1),
  // Your algorithm, inside the server that calls. It has no time of its own:
  // what it takes is counted by its steps, below.
  algorithm: guess(0),
  // A check in memory, inside the server that calls.
  'circuit-breaker': guess(0),
  'virtual-network': guess(0),
  cdn: guess(2),
  'app-server': guess(10),
  cache: guess(1),
  database: guess(8),
  // For the databases on servers, the time of a read.
  postgres: guess(5),
  mongodb: guess(5),
  cassandra: guess(6),
  // Kept below AWS's guidance so results match the earlier milestone.
  'object-storage': guess(30, 'AWS says small files typically take 100–200 ms'),
  'ai-model': guess(800),
  'embedding-model': guess(50),
  // A search of an index held in memory.
  'vector-db': guess(20),
  // Their own code, with one whole vCPU.
  agent: guess(10),
  'agent-loop': guess(10),
  tool: guess(20),
  // Putting one message on, or taking it off.
  queue: guess(10),
  // Taking one message to pass on.
  notifications: guess(15),
  // Adding one event, and waiting for its copies.
  stream: guess(5),
  // Taking a message in, or sending one down an open connection.
  websocket: guess(5),
  // A card payment at another company.
  payment: guess(1500),
  // An email or a text through another company.
  'email-sms': guess(500),
}

/** One step of a DSA component: a value moved, a look in a map, a turn of a loop. */
export const stepMs = guess(
  0.001,
  'A real one takes anything from a few nanoseconds to a few microseconds',
)
/** Network time for a message to cross one arrow, in either direction. */
export const hopMs = guess(1)
/** Added when a call goes to another zone. */
export const crossZoneMs = guess(1)
/** How long a user waits before giving up. */
export const timeoutMs = guess(10_000)
