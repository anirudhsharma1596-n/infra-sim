// What OpenAI's Agents SDK lets you set on a tool, and which of it this app acts
// on. Shown so that nothing looks like it works when it doesn't.

export const toolOptionsSource = {
  name: 'OpenAI Agents SDK: tools',
  url: 'https://openai.github.io/openai-agents-js/guides/tools/',
  checkedOn: '2027-01-02',
}

export type Support = 'works' | 'partly' | 'not yet'

interface Option {
  name: string
  what: string
  support: Support
}

export const toolOptions: { title: string; options: Option[] }[] = [
  {
    title: 'What the model reads',
    options: [
      { name: 'name', what: 'What the model calls it. Here: the id.', support: 'works' },
      {
        name: 'description',
        what: 'What it does. The scripted model picks tools by its words.',
        support: 'works',
      },
      {
        name: 'parameters',
        what: 'The inputs it takes. Shown to you, but the scripted model doesn’t fill them in.',
        support: 'partly',
      },
      { name: 'strict', what: 'The model must keep to the inputs exactly.', support: 'not yet' },
    ],
  },
  {
    title: 'When it runs',
    options: [
      { name: 'execute', what: 'The code that does the work: this box’s code.', support: 'works' },
      {
        name: 'timeoutMs, timeoutBehavior, timeoutErrorFunction',
        what: 'A time limit for one call, and what happens then. Here: the Time limit, and what the loop does if it still fails.',
        support: 'works',
      },
      {
        name: 'errorFunction',
        what: 'What the model is told when your code fails. Here: “Tell the model”, in a loop.',
        support: 'works',
      },
      {
        name: 'needsApproval',
        what: 'A person says yes before it runs. Here: in a loop, with the answer set by you.',
        support: 'works',
      },
      { name: 'isEnabled', what: 'Turns the tool off for a run.', support: 'not yet' },
    ],
  },
  {
    title: 'Safety checks',
    options: [
      {
        name: 'inputGuardrails, outputGuardrails',
        what: 'Checks on what goes in and what comes out.',
        support: 'not yet',
      },
    ],
  },
  {
    title: 'Rarely used',
    options: [
      { name: 'outputSchema', what: 'The shape of what it returns.', support: 'not yet' },
      {
        name: 'allowedCallers',
        what: 'Whether the model calls it itself or from code it writes.',
        support: 'not yet',
      },
      {
        name: 'customDataExtractor',
        what: 'Extra data for your app, never sent to the model.',
        support: 'not yet',
      },
    ],
  },
  {
    title: 'Kinds of tool',
    options: [
      { name: 'Function', what: 'Your own code.', support: 'works' },
      {
        name: 'MCP server, agent as a tool',
        what: 'Chosen under Kind below. Here they run as this box’s code.',
        support: 'partly',
      },
      {
        name: 'Hosted: web search, file search, code interpreter, image generation, tool search, programmatic tool calling',
        what: 'Run by the model’s provider, so they need no box.',
        support: 'not yet',
      },
      {
        name: 'Computer use, shell, apply patch',
        what: 'The model works a computer.',
        support: 'not yet',
      },
    ],
  },
]
