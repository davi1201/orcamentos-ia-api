const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const tz = require('dayjs/plugin/timezone');
dayjs.extend(utc);
dayjs.extend(tz);

const TZ = 'America/Sao_Paulo';

// Test 1: brDayjs double conversion
const input = '2026-03-25T14:00:00-03:00';
const m1 = dayjs.tz(input, TZ);
const m2 = dayjs(input).tz(TZ);
console.log('=== Test 1: ISO with offset ===');
console.log('brDayjs:', m1.format(), '→ UTC:', m1.toDate().toISOString());
console.log('parseIso:', m2.format(), '→ UTC:', m2.toDate().toISOString());

// Test 2: Slot generation morning
const targetDate = dayjs.tz('2026-03-25', TZ);
const slot8 = targetDate.hour(8).minute(0).second(0).millisecond(0);
console.log('\n=== Test 2: Slot generation ===');
console.log('Slot 08:00:', slot8.format(), '→ hour:', slot8.hour());
console.log('Slot 08:00 UTC:', slot8.toDate().toISOString());

// Test 3: nowWithLeadTime comparison (simulating test at 11:45 AM BRT)
const nowSim = dayjs.tz('2026-03-25T11:45:00', TZ);
const nowWithLead = nowSim.add(15, 'minute');
console.log('\n=== Test 3: Lead time filter ===');
console.log(
  'nowWithLead:',
  nowWithLead.format(),
  '→ hour:',
  nowWithLead.hour(),
);
console.log('08:00 before nowWithLead?', slot8.isBefore(nowWithLead));
const slot12 = targetDate.hour(12).minute(0).second(0);
console.log('12:00 before nowWithLead?', slot12.isBefore(nowWithLead));

// Test 4: ISO string without offset
const noOffset = '2026-03-25';
const m3 = dayjs.tz(noOffset, TZ);
const m4 = dayjs(noOffset).tz(TZ);
console.log('\n=== Test 4: Date-only string ===');
console.log('dayjs.tz:', m3.format(), '→ UTC:', m3.toDate().toISOString());
console.log('dayjs().tz:', m4.format(), '→ UTC:', m4.toDate().toISOString());

// Test 5: JS Date object
console.log('\n=== Test 5: JS Date object (from DB) ===');
const dbDate = new Date('2026-03-25T20:00:00.000Z'); // What was stored incorrectly
const m5 = dayjs.tz(dbDate, TZ);
const m6 = dayjs(dbDate).tz(TZ);
console.log('dayjs.tz(Date):', m5.format(), '→ hour:', m5.hour());
console.log('dayjs(Date).tz:', m6.format(), '→ hour:', m6.hour());
