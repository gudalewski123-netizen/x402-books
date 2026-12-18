import test from 'node:test';
import assert from 'node:assert/strict';
import { cadRates, eurRates } from '../src/rates.js';

const reply = (observations, ok = true) => async () => ({ ok, status: ok ? 200 : 500, json: async () => ({ observations }) });
test('the Bank of Canada\'s rates are the saved ones topped up from its feed, and only sensible values are taken', async () => {
  const at = Date.parse('2030-01-01T00:00:00Z'), days = await cadRates(reply([{ d: '2030-01-02', FXUSDCAD: { v: '1.3001' } }, { d: '2030-01-03', FXUSDCAD: { v: '' } }, { d: 'x', FXUSDCAD: { v: '1.3' } }, { d: '2030-01-04', FXUSDCAD: { v: '130' } }]), at);
  assert.equal(days['2017-01-03'], 1.3435); assert.equal(days['2030-01-02'], 1.3001); assert.equal(days['2030-01-03'], undefined); assert.equal(days['2030-01-04'], undefined);
  const keys = Object.keys(days); assert.deepEqual(keys, [...keys].sort()); assert.equal(keys.at(-1), '2030-01-02');
});
test('when the feed is down, the days already known are used', async () => {
  const days = await cadRates(reply([], false), Date.parse('2031-01-01T00:00:00Z')); assert.equal(days['2030-01-02'], 1.3001); assert.equal(days['2017-01-03'], 1.3435);
});

const csv = (rows) => async () => ({ ok: true, status: 200, text: async () => `KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE\n${rows.map(([d, v]) => `EXR.D.USD.EUR.SP00.A,D,USD,EUR,SP00,A,${d},${v}`).join('\n')}` });
test('the ECB\'s euro rates are the saved ones topped up from its feed, as published: US dollars for one euro', async () => {
  const days = await eurRates(csv([['2030-01-02', '1.1012'], ['2030-01-03', ''], ['2030-01-04', '110']]), Date.parse('2030-01-05T00:00:00Z'));
  assert.equal(days['2017-01-02'], 1.0465); assert.equal(days['2030-01-02'], 1.1012); assert.equal(days['2030-01-03'], undefined); assert.equal(days['2030-01-04'], undefined);
  const keys = Object.keys(days); assert.deepEqual(keys, [...keys].sort());
  assert.equal((await eurRates(async () => ({ ok: false, status: 503 }), Date.parse('2031-01-01T00:00:00Z')))['2030-01-02'], 1.1012);
});
