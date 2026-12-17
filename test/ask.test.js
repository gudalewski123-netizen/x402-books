import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { makeAsk } from '../src/ask.js';

// A stand-in terminal that records what would appear on screen and whether typing is being echoed.
function terminal() {
  const input = new PassThrough(), output = new PassThrough(); let shown = ''; const raw = [];
  output.on('data', (c) => { shown += c; }); input.setRawMode = (on) => { raw.push(on); return input; };
  return { ask: makeAsk(input, output), type: (t) => input.write(t), shown: () => shown, raw };
}
const hidden = async (...chunks) => { const t = terminal(), p = t.ask('Secret: ', { hidden: true }); for (const c of chunks) { t.type(c); await new Promise(setImmediate); } return { answer: await p, ...t }; };

test('a hidden answer never appears on screen', async () => {
  const { answer, shown, raw } = await hidden('sEd', 'abc', '\r'); assert.equal(answer, 'sEdabc'); assert.match(shown(), /Secret: /); assert.doesNotMatch(shown(), /sEd|abc/); assert.deepEqual(raw, [true, false]);
});
test('backspace and arrow keys work while hidden', async () => assert.equal((await hidden('abx\x7fc', '\x1b[D', '\r')).answer, 'abc'));
test('a secret pasted over several lines is read whole, so none of it reaches the shell', async () => {
  const { answer } = await hidden('\x1b[200~111111 222222\n3333', '33 444444\n\x1b[20', '1~', '\r'); assert.equal(answer.trim(), '111111 222222 333333 444444');
});
test('whatever is typed after Enter is thrown away, so a paste cannot answer the next question', async () => {
  const t = terminal(); const first = t.ask('Secret: ', { hidden: true }); t.type('abc\rPAY\r'); assert.equal(await first, 'abc');
  const second = t.ask('Type PAY: '); setImmediate(() => t.type('no\n')); assert.equal(await second, 'no');
});
test('Ctrl-C stops and puts the terminal back', async () => {
  const t = terminal(), p = t.ask('Secret: ', { hidden: true }); t.type('abc\x03'); await assert.rejects(p, /Ctrl-C/); assert.deepEqual(t.raw, [true, false]);
});
test('typing is already hidden by the time the question appears', async () => {
  const order = [], input = new PassThrough(), output = { write: (t) => { if (String(t).includes('Secret')) order.push('question'); } };
  input.setRawMode = (on) => { order.push(on ? 'hidden' : 'visible'); };
  const p = makeAsk(input, output)('Secret: ', { hidden: true }); input.write('a\r'); await p; assert.deepEqual(order, ['hidden', 'question', 'visible']);
});
