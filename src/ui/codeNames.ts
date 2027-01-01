// How the names in the app's text are written in Python.

/** createTopK(k) is create_top_k(k), and user IDs likewise: nowMs is now_ms. */
export const pythonName = (signature: string) =>
  signature.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)

const entry = (part: string) => {
  const found = /^(\w+)(?:: (.*))?$/.exec(part)
  return found ? `'${found[1]}': ${found[2] ?? found[1]}` : part
}

/** A message to a component: { op: 'get', key } is {'op': 'get', 'key': key}. */
export const pythonMessage = (message: string) =>
  message.replace(/^\{ (.*) \}$/, (_, inside: string) => `{${inside.split(', ').map(entry).join(', ')}}`)
