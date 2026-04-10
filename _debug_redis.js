const Redis = require('ioredis');
const r = new Redis();
(async () => {
  const phone = '554499181756';
  const tenant = '2d259f05-8587-41e1-b07b-977e2baeeb02';
  const keys = await r.keys('*' + phone + '*');
  console.log('=== KEYS ===');
  for (const k of keys.sort()) {
    const t = await r.type(k);
    if (t === 'string') {
      const v = await r.get(k);
      console.log(k + ' =', v);
    } else if (t === 'list') {
      const len = await r.llen(k);
      console.log(k + ' (list, len=' + len + ')');
    } else if (t === 'hash') {
      const v = await r.hgetall(k);
      console.log(k + ' =', JSON.stringify(v));
    }
  }
  const summary = await r.get('debug:ai:' + tenant + ':' + phone + ':summary');
  if (summary) console.log('\n=== DEBUG SUMMARY ===\n', summary);
  const latest = await r.get('debug:ai:' + tenant + ':' + phone + ':latest');
  if (latest) console.log('\n=== DEBUG LATEST ===\n', latest);
  const rounds = await r.lrange(
    'debug:ai:' + tenant + ':' + phone + ':rounds',
    0,
    -1,
  );
  if (rounds.length) {
    console.log('\n=== DEBUG ROUNDS (' + rounds.length + ') ===');
    rounds.forEach((rd, i) => {
      const p = JSON.parse(rd);
      console.log('--- Round ' + (i + 1) + ' ---');
      console.log(
        'Stage:',
        p.pipelineState,
        '| Tools:',
        (p.toolCalls || []).map((t) => t.name).join(', ') || 'none',
      );
      const resp =
        typeof p.response === 'string'
          ? p.response
          : p.response?.contentPreview || JSON.stringify(p.response) || '';
      console.log('Response:', resp.substring(0, 200));
    });
  }
  await r.quit();
})();
