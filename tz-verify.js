const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const tz = require('dayjs/plugin/timezone');
dayjs.extend(utc);
dayjs.extend(tz);

const TZ = 'America/Sao_Paulo';

// Reproduce the fixed brDayjs
function brDayjs(date) {
  if (typeof date === 'string' && /[+-]\d{2}:\d{2}$|Z$/i.test(date)) {
    return dayjs(date).tz(TZ);
  }
  return dayjs.tz(date, TZ);
}

// Test 1: ISO with offset (THE BUG)
const input = '2026-03-25T14:00:00-03:00';
const result = brDayjs(input);
console.log('=== Test 1: ISO with offset ===');
console.log('Input:', input);
console.log(
  'Result:',
  result.format(),
  '→ UTC:',
  result.toDate().toISOString(),
);
console.log('Expected UTC: 2026-03-25T17:00:00.000Z');
console.log(
  'PASS:',
  result.toDate().toISOString() === '2026-03-25T17:00:00.000Z',
);

// Test 2: Date-only string (should still work)
const dateOnly = '2026-03-25';
const r2 = brDayjs(dateOnly);
console.log('\n=== Test 2: Date-only string ===');
console.log('Result:', r2.format(), '→ UTC:', r2.toDate().toISOString());
console.log('Expected UTC: 2026-03-25T03:00:00.000Z (midnight BRT)');
console.log('PASS:', r2.toDate().toISOString() === '2026-03-25T03:00:00.000Z');

// Test 3: No arg (current time)
const r3 = brDayjs();
console.log('\n=== Test 3: No arg ===');
console.log('Result:', r3.format());

// Test 4: JS Date from DB
const dbDate = new Date('2026-03-25T17:00:00.000Z');
const r4 = brDayjs(dbDate);
console.log('\n=== Test 4: JS Date ===');
console.log('Result:', r4.format(), '→ hour:', r4.hour());
console.log('Expected hour: 14 (14:00 BRT)');
console.log('PASS:', r4.hour() === 14);

// Test 5: ISO without offset (datetime string)
const noOffset = '2026-03-25T14:00:00';
const r5 = brDayjs(noOffset);
console.log('\n=== Test 5: DateTime without offset ===');
console.log('Result:', r5.format(), '→ UTC:', r5.toDate().toISOString());
console.log('Expected: treats 14:00 as BRT → UTC 17:00');
console.log('PASS:', r5.toDate().toISOString() === '2026-03-25T17:00:00.000Z');

// Test 6: ISO with Z suffix
const withZ = '2026-03-25T17:00:00.000Z';
const r6 = brDayjs(withZ);
console.log('\n=== Test 6: ISO with Z ===');
console.log('Result:', r6.format(), '→ hour:', r6.hour());
console.log('Expected hour: 14 (14:00 BRT)');
console.log('PASS:', r6.hour() === 14);
