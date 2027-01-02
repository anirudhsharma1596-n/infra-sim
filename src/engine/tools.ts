// What a Tool box is called and what the model is told about it.
import type { ProjectNode } from './project.ts'

/** What an id may be, because code calls components by it. */
export const NODE_ID = /^[a-z][a-z0-9-]{0,39}$/i

export const MAX_NAME = 60
export const MAX_DESCRIPTION = 300
export const MAX_INPUTS = 10
export const INPUT_NAME = /^[a-z_][a-z0-9_]{0,39}$/i
export const inputTypes = ['string', 'number', 'boolean', 'object', 'array'] as const

export type ToolInput = { name: string; type: (typeof inputTypes)[number] }

/** "PDF generator" → "pdf-generator". Empty when the name has no letters a code id can use. */
export function idFrom(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+/, '')
    .slice(0, 40)
    .replace(/-+$/, '')
}

/** The definition a model is given, in the shape model APIs use: inputs as a JSON Schema. */
export function toolDefinition(node: Pick<ProjectNode, 'id' | 'description' | 'inputs'>) {
  const inputs = node.inputs ?? []
  return {
    name: node.id,
    description: node.description ?? '',
    parameters: {
      type: 'object',
      properties: Object.fromEntries(inputs.map(({ name, type }) => [name, { type }])),
      required: inputs.map(({ name }) => name),
    },
  }
}
