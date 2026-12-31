import type { ComponentDef } from './types.ts'

export const cdn: ComponentDef = {
  type: 'cdn',
  idPrefix: 'cdn',
  label: 'CDN',
  name: { aws: 'CloudFront', azure: 'Azure Front Door' },
  help: 'Keeps copies of files close to users, so fewer requests reach the place they came from.',
  runtime: 'user-code',
  calls: 'any',
}
