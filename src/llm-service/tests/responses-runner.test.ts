import assert from 'node:assert/strict';

process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'test-key';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { ResponsesRunner } = require('../services/responses-runner');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { sceneMirrorService } = require('../services/scene-mirror.service');

type Event = any; // Simplified for test scaffolding

async function* toAsyncIterable(events: Event[]) {
  for (const event of events) {
    yield event;
  }
}

async function testTokenStreaming() {
  const events: Event[] = [
    { type: 'response.created', response: { id: 'resp_1' } },
    {
      type: 'response.output_text.delta',
      delta: 'Hello',
      output_index: 0,
      content_index: 0,
      sequence_number: 1,
    },
    { type: 'response.completed', response: { id: 'resp_1' } },
  ];

  const tokens: string[] = [];
  let doneCalled = false;
  let errorCalled = false;

  const runner = new ResponsesRunner({
    streamFactory: async () => toAsyncIterable(events),
  });

  await runner.stream({
    model: 'gpt-test',
    instructions: 'test',
    input: [{ role: 'user', content: 'hi' }],
    onToken: (chunk: string) => tokens.push(chunk),
    onDone: () => {
      doneCalled = true;
    },
    onError: () => {
      errorCalled = true;
    },
  });

  assert.deepEqual(tokens, ['Hello'], 'should forward streamed tokens');
  assert.equal(doneCalled, true, 'onDone should be called');
  assert.equal(errorCalled, false, 'onError should not fire');
}

async function testFunctionCallHandling() {
  const streams: Event[][] = [
    [
      { type: 'response.created', response: { id: 'resp_initial' } },
      {
        type: 'response.output_item.added',
        item: { type: 'function_call', id: 'tool_1', call_id: 'call_1', name: 'list_elements' },
        output_index: 0,
      },
      {
        type: 'response.function_call_arguments.delta',
        item_id: 'tool_1',
        call_id: 'call_1',
        delta: '{}',
      },
      {
        type: 'response.function_call_arguments.done',
        item_id: 'tool_1',
        call_id: 'call_1',
        arguments: '{}',
      },
      {
        type: 'response.output_item.done',
        item: { type: 'function_call', id: 'tool_1', call_id: 'call_1' },
      },
      { type: 'response.completed', response: { id: 'resp_initial' } },
    ],
    [
      { type: 'response.created', response: { id: 'resp_after_tool' } },
      { type: 'response.output_text.delta', delta: 'Done' },
      { type: 'response.completed', response: { id: 'resp_after_tool' } },
    ],
  ];

  const bodies: Array<Record<string, unknown>> = [];
  const toolStarts: Array<{ toolName: string; args: unknown }> = [];
  const toolResults: Array<{ toolName: string; result: unknown }> = [];

  const runner = new ResponsesRunner({
    streamFactory: async (body: any) => {
      bodies.push(body);
      const next = streams.shift();
      if (!next) throw new Error('Unexpected stream invocation');
      return toAsyncIterable(next);
    },
  });

  // list_elements reads from the scene mirror; mark the room ready so the
  // tool returns an empty result instead of ROOM_NOT_READY.
  sceneMirrorService.initializeRoom('room-1');

  const tokens: string[] = [];
  let doneCalled = false;

  await runner.stream({
    model: 'gpt-test',
    instructions: 'test',
    roomId: 'room-1',
    input: [{ role: 'user', content: 'hi' }],
    onToken: (chunk: string) => tokens.push(chunk),
    onDone: () => {
      doneCalled = true;
    },
    onError: (err: Error) => {
      throw err;
    },
    onToolCallStart: (payload: { toolName: string; args: unknown }) => {
      toolStarts.push(payload);
    },
    onToolCallResult: (payload: { toolName: string; result: unknown }) => {
      toolResults.push(payload);
    },
  });

  assert.equal(bodies.length, 2, 'should issue continuation request after function call');
  assert.deepEqual(toolStarts[0]?.args, {}, 'should parse function call arguments');
  assert.deepEqual(
    toolResults[0]?.result,
    { elements: [], count: 0, usedViewport: undefined },
    'should forward function result',
  );
  assert.equal(
    (bodies[1] as any).previous_response_id,
    'resp_initial',
    'continuation should use previous_response_id',
  );
  const continuationItem = (bodies[1].input as any[])[0];
  assert.ok(
    continuationItem && continuationItem.type === 'function_call_output',
    'continuation should be a function_call_output item',
  );
  assert.equal(continuationItem.call_id, 'call_1', 'continuation should preserve call_id');
  assert.ok(Array.isArray(continuationItem.output), 'tool output should be a content list');
  assert.equal(tokens.join(''), 'Done');
  assert.equal(doneCalled, true, 'onDone fires after second stream completes');
}

async function testToolRegistration() {
  const events: Event[] = [
    { type: 'response.created', response: { id: 'resp_3' } },
    { type: 'response.completed', response: { id: 'resp_3' } },
  ];

  let requestBody: any;
  const runner = new ResponsesRunner({
    streamFactory: async (body: any) => {
      requestBody = body;
      return toAsyncIterable(events);
    },
  });

  const mcpTool = {
    type: 'function',
    name: 'list_elements',
    description: 'list elements',
    parameters: {
      type: 'object',
    },
    strict: true,
  };

  await runner.stream({
    model: 'gpt-test',
    tools: [mcpTool],
    input: [{ role: 'user', content: 'hi' }],
    reasoningMode: 'medium',
    onToken: () => {},
    onDone: () => {},
    onError: (err: Error) => {
      throw err;
    },
  });

  assert.ok(requestBody.tools, 'tools should be forwarded to OpenAI request');
  assert.equal(requestBody.tools.length, 1, 'tool count should match');
  assert.equal(requestBody.tools[0]?.type, 'function');
  assert.equal(requestBody.tools[0]?.name, mcpTool.name);
  assert.equal(requestBody.reasoning?.effort, 'medium', 'explicit reasoning mode should be forwarded');
}

async function testDefaultReasoningMode() {
  const events: Event[] = [
    { type: 'response.created', response: { id: 'resp_default_reasoning' } },
    { type: 'response.completed', response: { id: 'resp_default_reasoning' } },
  ];

  let requestBody: any;
  const runner = new ResponsesRunner({
    streamFactory: async (body: any) => {
      requestBody = body;
      return toAsyncIterable(events);
    },
  });

  await runner.stream({
    model: 'gpt-test',
    input: [{ role: 'user', content: 'hi' }],
    onToken: () => {},
    onDone: () => {},
    onError: (err: Error) => {
      throw err;
    },
  });

  // The runner intentionally omits the `reasoning` field when the effort is
  // `none`, since non-reasoning models (gpt-4o et al.) reject it.
  assert.equal(
    requestBody.reasoning,
    undefined,
    'runner should omit reasoning field when defaulting to none',
  );
}

async function main() {
  await testTokenStreaming();
  await testFunctionCallHandling();
  await testToolRegistration();
  await testDefaultReasoningMode();
  console.log('✅ responses-runner tests passed');
}

main().catch((error) => {
  console.error('❌ responses-runner tests failed', error);
  process.exit(1);
});
