const Redis = require('ioredis');
const r = new Redis();
(async () => {
  const phone = '554499181756';
  const tenant = '2d259f05-8587-41e1-b07b-977e2baeeb02';

  // Debug rounds
  const debugKeys = await r.keys('debug:ai:' + tenant + ':' + phone + ':*');
  console.log('=== DEBUG ROUND KEYS ===');
  for (const k of debugKeys.sort().slice(-4)) {
    if (k.endsWith(':tools') || k.endsWith(':summary') || k.endsWith(':latest'))
      continue;
    const val = await r.get(k);
    if (!val) continue;
    const parsed = JSON.parse(val);
    console.log(k);
    console.log(
      '  Round:',
      parsed.round,
      '| Tools:',
      JSON.stringify(parsed.tools),
    );
    for (const m of parsed.messages || []) {
      if (m.toolCalls)
        console.log('  TOOL_CALLS:', JSON.stringify(m.toolCalls));
      if (m.role === 'tool')
        console.log(
          '  TOOL_RESULT preview:',
          (m.contentPreview || '').substring(0, 300),
        );
    }
    if (parsed.response) {
      console.log('  RESP finishReason:', parsed.response.finishReason);
      console.log(
        '  RESP content:',
        (parsed.response.content || '').substring(0, 300),
      );
      if (parsed.response.toolCalls)
        console.log(
          '  RESP toolCalls:',
          JSON.stringify(parsed.response.toolCalls),
        );
    }
    console.log('---');
  }

  // Latest debug summary
  const summary = await r.get('debug:ai:' + tenant + ':' + phone + ':summary');
  if (summary) {
    const s = JSON.parse(summary);
    console.log('=== DEBUG SUMMARY ===');
    console.log('Machine:', s.machine, '| Rounds:', s.totalRounds);
    console.log('Tools called:', JSON.stringify(s.toolsCalled));
    console.log('Final response:', (s.finalResponse || '').substring(0, 400));
  }

  // Global state
  const gs = await r.get('globalState:' + tenant + ':' + phone);
  if (gs) {
    console.log('\n=== GLOBAL STATE ===');
    console.log(gs);
  }

  r.disconnect();
})();
