import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import * as express from 'express';
import * as path from 'path';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const storageBaseDir =
    process.env.QUOTE_PDF_STORAGE_DIR || path.resolve(process.cwd(), 'storage');
  app.use('/storage', express.static(storageBaseDir));

  const configuredOrigins = [
    process.env.FRONTEND_URL,
    ...(process.env.CORS_ORIGINS || '')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
  ].filter(Boolean) as string[];

  const allowedOrigins = new Set(configuredOrigins);
  const localNetworkOriginRegex =
    /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})(:\d+)?$/i;

  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin) return callback(null, true);

      if (allowedOrigins.has(origin)) {
        return callback(null, true);
      }

      if (localNetworkOriginRegex.test(origin)) {
        return callback(null, true);
      }

      return callback(new Error('Origin não permitido por CORS'), false);
    },
    credentials: true,
  });

  app.setGlobalPrefix('api');

  const config = new DocumentBuilder()
    .setTitle('AgendaIA API')
    .setDescription('Documentação da API de agendamentos com IA')
    .setVersion('1.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config, {
    operationIdFactory: (controllerKey: string, methodKey: string) => methodKey,
  });

  const cleanedDocument = cleanupOpenApiDoc(document);
  SwaggerModule.setup('docs', app, cleanedDocument);

  const port = process.env.PORT ?? 3333;
  await app.listen(port, '0.0.0.0');

  // Mostrar URLs de acesso na rede local
  const { networkInterfaces } = await import('os');
  const nets = networkInterfaces();
  const localIps: string[] = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        localIps.push(net.address);
      }
    }
  }

  console.log(`🚀 AgendaIA API rodando na porta ${port}`);
  console.log(`   Local:   http://localhost:${port}/docs`);
  for (const ip of localIps) {
    console.log(`   Rede:    http://${ip}:${port}/api`);
  }
}
bootstrap();
