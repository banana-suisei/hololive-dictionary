// Tool-free Pi worker. One fresh transcript per batch, one request over stdio.
// Only the controller can perform HTTP requests or access credentials.
import { createReadStream, writeSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Agent } from '@earendil-works/pi-agent-core';
import { createAssistantMessageEventStream, type AssistantMessage } from '@earendil-works/pi-ai';

if (
  !process.permission ||
  process.permission.has('net') ||
  process.permission.has('child') ||
  process.permission.has('fs.write') ||
  process.permission.has('worker') ||
  Object.keys(process.env).length
)
  throw Error('Unsafe worker');

const lines = createInterface({ input: createReadStream('', { fd: 0 }) })[Symbol.asyncIterator]();
const receive = async () => JSON.parse((await lines.next()).value!);
const send = (value: unknown) => writeSync(1, JSON.stringify(value) + '\n');
const { model, system, user } = await receive();
const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const agent = new Agent({
  initialState: {
    model: {
      id: model,
      name: model,
      api: 'openai-completions',
      provider: 'deepseek',
      baseUrl: '',
      input: ['text'],
      reasoning: false,
      contextWindow: 1000000,
      maxTokens: 4096,
      cost,
    },
    systemPrompt: system,
    tools: [],
  },
  streamFn: async (m, ctx) => {
    send(
      ctx.messages.map(({ role, content }) => ({
        role,
        content:
          typeof content === 'string'
            ? content
            : content.map((c) => (c.type === 'text' ? c.text : '')).join(''),
      })),
    );
    const { text, input, output } = await receive();
    const message: AssistantMessage = {
      role: 'assistant',
      content: [{ type: 'text', text }],
      api: m.api,
      model: m.id,
      provider: m.provider,
      timestamp: Date.now(),
      stopReason: 'stop',
      usage: { ...cost, input, output, totalTokens: input + output, cost: { ...cost, total: 0 } },
    };
    const stream = createAssistantMessageEventStream();
    stream.push({ type: 'done', reason: 'stop', message });
    stream.end();
    return stream;
  },
});
await agent.prompt(user);
const answer = agent.state.messages.at(-1);
if (answer?.role !== 'assistant' || answer.content[0]?.type !== 'text')
  throw Error('Missing response');
send(answer.content[0].text);
