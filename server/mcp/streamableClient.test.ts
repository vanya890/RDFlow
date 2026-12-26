import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSsePayloads } from './streamableClient.ts';

test('parseSsePayloads extracts JSON-RPC messages from Streamable HTTP SSE stream', () => {
  const sseBody = [
    ': keepalive',
    '',
    'event: message',
    'data: {"jsonrpc":"2.0","id":"req_1","result":{"tools":[{"name":"list_devices"}]}}',
    '',
    'data: [DONE]',
    '',
  ].join('\n');

  const parsed = parseSsePayloads(sseBody);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0]?.id, 'req_1');
  assert.deepEqual(parsed[0]?.result, { tools: [{ name: 'list_devices' }] });
});
