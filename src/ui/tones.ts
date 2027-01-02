// How an icon wears its menu's colour.
import type { Group } from './nav/sections.ts'

export const tones: Record<Group, string> = {
  users: 'border-group-users bg-group-users/10 text-group-users',
  cloud: 'border-group-cloud bg-group-cloud/10 text-group-cloud',
  databases: 'border-group-databases bg-group-databases/10 text-group-databases',
  ai: 'border-group-ai bg-group-ai/10 text-group-ai',
}
