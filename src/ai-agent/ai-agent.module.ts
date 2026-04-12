import { Module, forwardRef } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AiAgentService } from './ai-agent.service';
import { AiAgentController } from './ai-agent.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import { AppointmentModule } from '../appointment/appointment.module';
import { PaymentModule } from '../payment/payment.module';
import { MastraProvider, LlmGatewayService } from './llm';
import { AiPromptBuilderService } from './ai-prompt-builder.service';
import { XmlPromptBuilderService } from './xml-prompt-builder.service';
import { AiToolExecutorService } from './ai-tool-executor.service';
import { PipelineManagerService } from './pipeline-manager.service';
import { IntentRouterService } from './router/intent-router.service';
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
import { MastraWorkflowCompilerService } from '../mastra/mastra-workflow-compiler.service';
import { MastraMemoryService } from '../mastra/mastra-memory.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  ToolRegistryService,
  WorkflowNavigatorService,
  WorkflowPromptComposerService,
  WorkflowResolverService,
} from '../workflow-engine';

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    RedisModule,
    forwardRef(() => WhatsappModule),
    forwardRef(() => AppointmentModule),
    forwardRef(() => PaymentModule),
  ],
  controllers: [AiAgentController, AiUsageController],
  providers: [
    AiAgentService,
    MastraProvider,
    LlmGatewayService,
    XmlPromptBuilderService,
    {
      provide: AiPromptBuilderService,
      useClass: XmlPromptBuilderService,
    },
    AiToolExecutorService,
    PipelineManagerService,
    IntentRouterService,
    ContentGuardService,
    ResponseValidatorService,
    BusinessProfileResolver,
    AiDebugService,
    AiUsageService,
    AiRuntimeKeysService,
    AiTurnReducerService,
    AiObservabilityService,
    MastraWorkflowCompilerService,
    MastraMemoryService,
    ToolRegistryService,
    WorkflowResolverService,
    WorkflowNavigatorService,
    WorkflowPromptComposerService,
    FuzzyMatcherService,
    DateParserService,
    MessageIntentExtractorService,
    AiServiceClassifierService,
    {
      provide: 'MASTRA_ORCHESTRATOR',
      useFactory: (...deps: any[]) =>
        new MastraOrchestratorService(
          deps[0], // config
          deps[1], // toolExecutor
          deps[2], // promptBuilder
          deps[3], // pipelineManager
          deps[4], // profileResolver
          deps[5], // prisma
          deps[6], // workflowCompiler
          deps[7], // mastraMemory
          deps[8], // toolRegistry
          deps[9], // workflowResolver
          deps[10], // workflowNavigator
          deps[11], // workflowPromptComposer
        ),
      inject: [
        ConfigService,
        AiToolExecutorService,
        AiPromptBuilderService,
        PipelineManagerService,
        BusinessProfileResolver,
        PrismaService,
        MastraWorkflowCompilerService,
        MastraMemoryService,
        ToolRegistryService,
        WorkflowResolverService,
        WorkflowNavigatorService,
        WorkflowPromptComposerService,
      ],
    },
  ],
  exports: [
    AiAgentService,
    AiPromptBuilderService,
    AiUsageService,
    'MASTRA_ORCHESTRATOR',
  ],
})
export class AiAgentModule {}
