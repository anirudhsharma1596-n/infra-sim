// The worked streaming answer runs four app servers, so that it can lose a zone.
// Tests about load, cost and databases want the smaller design with two: one
// busy enough that more traffic overloads it.
import { readFileSync } from 'node:fs'

export function twoServerProject() {
  const project = JSON.parse(readFileSync('examples/streaming-solution.json', 'utf8'))
  const app = project.nodes.find((node: { id: string }) => node.id === 'app')
  app.params.aws.instances = 2
  return project
}

export const asFile = (project: unknown) => ({
  name: 'design.json',
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(project)),
})
