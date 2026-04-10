import { test, expect } from '@playwright/test';

const TEST_TENANT_ID = '1d447aae-68c7-47e6-863b-a0fc736ea29a'; 

test.describe('Fluxo Completo de Agendamento', () => {
  
  test.use({
    extraHTTPHeaders: {
      'x-test-tenant-id': TEST_TENANT_ID,
      'x-test-role': 'OWNER',
    }
  });

  let clientId: string;
  let serviceId: string;
  let professionalId: string;
  let appointmentId: string;

  test('Deve executar o fluxo completo e limpar os dados ao final', async ({ request }) => {
    
    await test.step('Passo 1: Criar ou localizar um cliente', async () => {
      const response = await request.post('/api/clients', {
        data: {
          name: 'TESTE REGRESSÃO - REMOVER',
          phone: '5544999999999',
          email: 'playwright-cleanup@test.com'
        }
      });

      if (response.status() === 409 || response.status() === 400 || !response.ok()) {
        const searchRes = await request.get(`/api/clients`, { params: { search: '5544999999999' } });
        const searchData = await searchRes.json();
        clientId = searchData.data[0]?.id;
      } else {
        const client = await response.json();
        clientId = client.id;
      }
      expect(clientId).toBeDefined();
    });

    await test.step('Passo 2: Buscar serviços e profissionais', async () => {
      const servicesRes = await request.get('/api/services');
      const services = await servicesRes.json();
      serviceId = services.data[0].id;

      const profsRes = await request.get('/api/professionals');
      const profs = await profsRes.json();
      professionalId = profs.data[0].id;
    });

    await test.step('Passo 3: Criar um agendamento', async () => {
      const startAt = new Date();
      startAt.setDate(startAt.getDate() + 10); // Longe no futuro
      startAt.setHours(10, 0, 0, 0);

      const response = await request.post('/api/appointments', {
        data: {
          clientId,
          professionalId,
          serviceIds: [serviceId],
          startAt: startAt.toISOString(),
          status: 'SCHEDULED'
        }
      });

      expect(response.ok()).toBeTruthy();
      const appointment = await response.json();
      appointmentId = appointment.id;
    });

    await test.step('Passo 4: Validar Dashboard', async () => {
      const response = await request.get('/api/dashboard/stats');
      expect(response.ok()).toBeTruthy();
    });

    // ── CLEANUP ──────────────────────────────────────────────────
    await test.step('Passo 5: Limpeza (Remover dados criados)', async () => {
      if (appointmentId) {
        await request.delete(`/api/appointments/${appointmentId}`);
        console.log(`🗑️ Agendamento ${appointmentId} removido.`);
      }
      if (clientId) {
        await request.delete(`/api/clients/${clientId}`);
        console.log(`🗑️ Cliente ${clientId} removido.`);
      }
    });
  });

});
