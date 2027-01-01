import { describe, expect, it } from 'vitest'
import { pythonMessage, pythonName } from '../../src/ui/codeNames.ts'

describe('how the app’s text is written for Python', () => {
  it('names functions the Python way', () => {
    expect(pythonName('createTopK(k)')).toBe('create_top_k(k)')
    expect(pythonName('createLimiter(limit, windowMs)')).toBe('create_limiter(limit, window_ms)')
    expect(pythonName('pick(servers, req)')).toBe('pick(servers, req)')
  })

  it('writes messages as dicts', () => {
    expect(pythonMessage("{ op: 'get', key }")).toBe("{'op': 'get', 'key': key}")
    expect(pythonMessage("{ op: 'set', key, value, ttlSeconds }")).toBe(
      "{'op': 'set', 'key': key, 'value': value, 'ttlSeconds': ttlSeconds}",
    )
    expect(pythonMessage('{ …your message }')).toBe('{…your message}')
  })
})
