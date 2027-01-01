// The one file that knows which model answers. Ollama takes the same requests
// as OpenAI's /chat/completions, so changing to another service that does is a
// matter of another entry here.

export interface ModelProvider {
  /** Shown on screen. */
  name: string
  /** Where it runs, so the learner knows where their design goes. */
  where: string
  /** The API's base address. */
  url: string
  model: string
  /** Sent with every request: settings that only this service takes. */
  extra: Record<string, unknown>
  /** For a service that needs one. It must never be saved with a project. */
  apiKey?: () => string
  /** What to do when it can't be reached, or hasn't got the model. */
  unreachable: string
  missing: string
}

export const gemma: ModelProvider = {
  name: 'Gemma',
  where: 'on your computer',
  url: 'http://localhost:11434/v1',
  model: 'gemma4:12b',
  // Thinking first took four times as long in a trial, and was no better.
  extra: { temperature: 0, reasoning_effort: 'none' },
  unreachable: 'Couldn’t reach Ollama. Start it (ollama serve), then try again.',
  missing: 'Ollama doesn’t have gemma4:12b. Get it with: ollama pull gemma4:12b',
}

/** The model the app asks. */
export const provider: ModelProvider = gemma

/** Something to tell the learner, in words they can act on. */
export class ModelError extends Error {}

export interface Question {
  system: string
  user: string
  /** The shape the answer must have. */
  schema: Record<string, unknown>
}

/** Asks for an answer of the given shape, and returns it unchecked. */
export async function askModel(
  to: ModelProvider,
  { system, user, schema }: Question,
  signal: AbortSignal,
  send: typeof fetch = (input, init) => fetch(input, init),
): Promise<unknown> {
  let response: Response
  try {
    response = await send(`${to.url}/chat/completions`, {
      method: 'POST',
      signal,
      headers: {
        'content-type': 'application/json',
        ...(to.apiKey && { authorization: `Bearer ${to.apiKey()}` }),
      },
      body: JSON.stringify({
        model: to.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: { name: 'answer', strict: true, schema },
        },
        ...to.extra,
      }),
    })
  } catch (error) {
    if (signal.aborted) throw error
    throw new ModelError(to.unreachable)
  }

  if (response.status === 404) throw new ModelError(to.missing)
  if (!response.ok) {
    throw new ModelError(`${to.name} couldn’t answer (error ${response.status}). Try again.`)
  }
  try {
    const body = (await response.json()) as { choices: { message: { content: string } }[] }
    return JSON.parse(body.choices[0]!.message.content)
  } catch (error) {
    if (signal.aborted) throw error
    throw new ModelError(`${to.name}’s answer couldn’t be read. Try again.`)
  }
}
