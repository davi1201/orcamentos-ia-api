// src/mastra/mastra.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MastraOrchestratorService } from './mastra-orchestrator.service';
import { AiAgentModule } from '../ai-agent/ai-agent.module';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [ConfigModule, AiAgentModule, PrismaModule],
  providers: [MastraOrchestratorService],
  exports: [MastraOrchestratorService],
})
export class MastraModule {}
