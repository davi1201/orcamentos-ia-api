import { test, expect } from '@playwright/test';

test.describe('Regressão Visual de API - AgendaIA', () => {
  
  test('Deve carregar as categorias de negócio', async ({ request }) => {
    const response = await request.get('/api/business-info/categories');
    
    expect(response.ok()).toBeTruthy();
    const categories = await response.json();
    expect(Array.isArray(categories)).toBeTruthy();
  });

  test('Deve retornar erro 401 ao tentar listar clientes sem token', async ({ request }) => {
    // Aqui removemos os headers de bypass para forçar o erro original
    const response = await request.get('/api/clients', {
      headers: { 'x-test-tenant-id': '' } 
    });
    
    expect(response.status()).toBe(401);
  });

  test('Deve verificar se o servidor está saudável e com Swagger ativo', async ({ request }) => {
    const response = await request.get('/docs');
    expect(response.status()).toBe(200);
  });

});
