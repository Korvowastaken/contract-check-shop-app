import test from 'node:test';
import assert from 'node:assert';
import { handle } from '../app/logic.mjs';

test('unknown kind is rejected', async () => {
  const r = await handle({ kind: 'foo.bar', payload: {} }, {});
  assert.equal(r.status, 'rejected');
});
test('refund.settled is acknowledged', async () => {
  const r = await handle({ kind: 'refund.settled', payload: {} }, {});
  assert.equal(r.status, 'handled');
});
