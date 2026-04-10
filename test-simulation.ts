/**
 * Script para testar o fluxo de simulação de conversa.
 * Uso: npx ts-node test-simulation.ts
 */
import http from 'http';

const TENANT_ID = '1d447aae-68c7-47e6-863b-a0fc736ea29a';
const BASE = 'http://localhost:3333';
const SESSION_ID = `test_${Date.now()}`;

const CONVERSATION = [
  'Boa noite',
  'Gostaria de agendar uma consulta para minha esposa',
  'Rosana Alves',
  'Davi Alves',
  'Sim, primeira vez dela',
  'Não, ela nunca foi numa clínica de quiropraxia',
  'Ela tem dores nas costas',
  'Sim, pode agendar',
  'Quinta-feira pela manhã',
  'Pode ser às 09:00',
  'Sim, pode confirmar',
];

async function request(
  path: string,
  body: any,
): Promise<{ status: number; data: any }> {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const url = new URL(path, BASE);

    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-test-tenant-id': TENANT_ID,
          'x-test-role': 'OWNER',
          'Content-Length': Buffer.byteLength(data),
        },
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode!, data: JSON.parse(body) });
          } catch {
            resolve({ status: res.statusCode!, data: body });
          }
        });
      },
    );

    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

async function main() {
  console.log('=== RESET SESSION ===');
  const resetRes = await request('/api/ai-agent/config/simulate', {
    message: '',
    sessionId: SESSION_ID,
    reset: true,
  });
  console.log(`Reset: ${resetRes.status}\n`);

  for (let i = 0; i < CONVERSATION.length; i++) {
    const msg = CONVERSATION[i];
    console.log(`\n${'='.repeat(60)}`);
    console.log(`👤 USUÁRIO [${i + 1}]: ${msg}`);
    console.log('='.repeat(60));

    const res = await request('/api/ai-agent/config/simulate', {
      message: msg,
      sessionId: SESSION_ID,
    });

    if (res.status !== 200 && res.status !== 201) {
      console.log(
        `❌ Erro HTTP ${res.status}:`,
        JSON.stringify(res.data, null, 2),
      );
      break;
    }

    const { response, pipelineState, collectedData, debug } = res.data;
    console.log(`🤖 IA: ${response}`);
    console.log(`📊 Stage: ${pipelineState}`);
    if (debug?.toolCalls?.length) {
      console.log(`🔧 Tools: ${debug.toolCalls.join(', ')}`);
    }
    if (collectedData) {
      console.log(`📋 Data: ${JSON.stringify(collectedData)}`);
    }

    // Se o agendamento foi concluído, parar
    if (
      pipelineState === 'DONE' ||
      response.includes('confirmado com sucesso')
    ) {
      console.log('\n✅ Agendamento concluído com sucesso!');
      break;
    }
  }

  // Cleanup
  console.log('\n=== CLEANUP ===');
  await request('/api/ai-agent/config/simulate', {
    message: '',
    sessionId: SESSION_ID,
    reset: true,
  });
  console.log('Done.');
}

main().catch(console.error);
