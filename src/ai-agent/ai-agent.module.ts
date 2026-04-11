import { Module, forwardRef } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AiAgentService } from './ai-agent.service';
import { AiAgentController } from './ai-agent.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import { AppointmentModule } from '../appointment/appointment.module';
import { PaymentModule } from '../payment/payment.module';
import { ClientPackageModule } from '../client-package/client-package.module';
import { ClaudeProvider } from './llm';
import { MastraProvider, LlmGatewayService } from './llm';
import { AiPromptBuilderService } from './ai-prompt-builder.service';
import { ClaudePromptBuilderService } from './claude-prompt-builder.service';
import { AiToolExecutorService } from './ai-tool-executor.service';
import { PipelineManagerService } from './pipeline-manager.service';
import { IntentRouterService } from './router/intent-router.service';
import { SalesMachineService } from './machines/sales.machine';
import { FaqMachineService } from './machines/faq.machine';
import { ManagementMachineService } from './machines/management.machine';
import { AdminMachineService } from './machines/admin.machine';
import { RedisModule } from '../redis/redis.module';
import { ContentGuardService } from './guards/content-guard.service';
import { ResponseValidatorService } from './guards/response-validator.service';
import { BusinessProfileResolver } from './profiles/business-profile.resolver';
import { AiDebugService } from './utils/ai-debug.service';
import { AiUsageService } from './ai-usage.service';
import { AiUsageController } from './ai-usage.controller';
import { FuzzyMatcherService } from './extractors/fuzzy-matcher.service';
import { DateParserService } from './extractors/date-parser.service';
import { MessageIntentExtractorService } from './extractors/message-intent-extractor.service';
import { AiServiceClassifierService } from './extractors/ai-service-classifier.service';
import { AiRuntimeKeysService } from './ai-runtime-keys.service';
import { AiTurnReducerService } from './ai-turn-reducer.service';
import { AiObservabilityService } from './ai-observability.service';
import { MastraOrchestratorService } from '../mastra/mastra-orchestrator.service';
import { PrismaService } from '../prisma/prisma.service';

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    RedisModule,
    forwardRef(() => WhatsappModule),
    forwardRef(() => AppointmentModule),
    forwardRef(() => PaymentModule),
    ClientPackageModule,
  ],
  controllers: [AiAgentController, AiUsageController],
  providers: [
    AiAgentService,
    ClaudeProvider,
    MastraProvider,
    LlmGatewayService,
    ClaudePromptBuilderService,
    {
      provide: AiPromptBuilderService,
      useClass: ClaudePromptBuilderService,
    },
    AiToolExecutorService,
    PipelineManagerService,
    IntentRouterService,
    SalesMachineService,
    FaqMachineService,
    ManagementMachineService,
    AdminMachineService,
    ContentGuardService,
    ResponseValidatorService,
    BusinessProfileResolver,
    AiDebugService,
    AiUsageService,
    AiRuntimeKeysService,
    AiTurnReducerService,
    AiObservabilityService,
    FuzzyMatcherService,
    DateParserService,
    MessageIntentExtractorService,
    AiServiceClassifierService,
    {
      provide: 'MASTRA_ORCHESTRATOR',
      useFactory: (config: ConfigService, ...deps: any[]) => {
        if (config.get('AI_AGENT_MODE') !== 'mastra') return null;
        return new MastraOrchestratorService(
          deps[0], // config
          deps[1], // toolExecutor
          deps[2], // promptBuilder
          deps[3], // pipelineManager
          deps[4], // profileResolver
          deps[5], // prisma
        );
      },
      inject: [
        ConfigService,
        ConfigService,
        AiToolExecutorService,
        AiPromptBuilderService,
        PipelineManagerService,
        BusinessProfileResolver,
        PrismaService,
      ],
    },
  ],
  exports: [AiAgentService, AiPromptBuilderService, AiUsageService],
})
export class AiAgentModule {}
