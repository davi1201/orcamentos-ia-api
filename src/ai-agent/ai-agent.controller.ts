import {
  Controller,
  Get,
  Body,
  Patch,
  Post,
  UseGuards,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { UpdateAiConfigDto } from './dto/ai-config.dto';
import {
  SimulateMessageDto,
  SimulationResponseDto,
} from './dto/simulation.dto';
import { AiAgentService } from './ai-agent.service';
import { SalesStrategy, QuestionType, PipelineState } from '@prisma/client';
import { RedisService } from '../redis/redis.service';

@ApiTags('IA Configuração')
@ApiBearerAuth()
@Controller('ai-agent/config')
@UseGuards(ClerkAuthGuard)
export class AiAgentController {
  private readonly logger = new Logger(AiAgentController.name);

  constructor(
    private prisma: PrismaService,
    private aiAgentService: AiAgentService,
    private redis: RedisService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Obter configuração da IA do Tenant' })
  async getConfig(@CurrentTenant() tenantId: string) {
    let config = await this.prisma.aiConfig.findUnique({
      where: { tenantId },
      include: { questions: { orderBy: { order: 'asc' } } },
    });

    if (!config) {
      // Criar padrão se não existir
      config = await this.prisma.aiConfig.create({
        data: { tenantId },
        include: { questions: true },
      });
    }

    return config;
  }

  @Patch()
  @ApiOperation({ summary: 'Atualizar configuração da IA' })
  async updateConfig(
    @CurrentTenant() tenantId: string,
    @Body() dto: UpdateAiConfigDto,
  ) {
    const { questions, ...configData } = dto;

    const result = await this.prisma.$transaction(async (tx) => {
      // 1. Atualizar dados básicos
      const config = await tx.aiConfig.upsert({
        where: { tenantId },
        create: { ...configData, tenantId },
        update: configData,
      });

      // 2. Se enviou perguntas, atualizar a lista (Replace strategy para simplificar)
      if (questions) {
        await tx.aiQuestion.deleteMany({ where: { aiConfigId: config.id } });
        if (questions.length > 0) {
          await tx.aiQuestion.createMany({
            data: questions.map((q, index) => ({
              aiConfigId: config.id,
              text: q.text,
              type: q.type,
              options: q.options || undefined,
              stage: q.stage,
              order: index,
              isRequired: q.isRequired ?? true,
            })),
          });
        }
      }

      return tx.aiConfig.findUnique({
        where: { id: config.id },
        include: { questions: true },
      });
    });

    // ── LIMPANDO CACHE DO REDIS PARA REFLETIR NA IA IMEDIATAMENTE ──
    const cacheKey = `cache:tenant_full_config:${tenantId}`;
    await this.redis.del(cacheKey);
    this.logger.debug(
      `Cache cleared for tenant ${tenantId} due to config update.`,
    );

    return result;
  }

  @Get('options')
  @ApiOperation({ summary: 'Obter opções disponíveis para configuração da IA' })
  async getOptions() {
    return {
      tones: [
        {
          value: 'amigável e acolhedor',
          label: 'Amigável',
          description: 'Ideal para atendimento residencial e fidelizacao',
        },
        {
          value: 'profissional e formal',
          label: 'Formal',
          description: 'Ideal para contratos corporativos e B2B',
        },
        {
          value: 'descontraído e engraçado',
          label: 'Descontraído',
          description: 'Ideal para comunicacao leve sem perder objetividade',
        },
        {
          value: 'direto e focado em eficiência',
          label: 'Pragmático',
          description: 'Focado em resolver o problema rápido',
        },
        {
          value: 'educativo e empático',
          label: 'Educador',
          description: 'Explica o porquê de cada coisa',
        },
      ],
      systemFields: [
        {
          value: 'NAME',
          label: 'Nome Completo',
          description: 'Coleta o nome do cliente',
        },
        {
          value: 'CPF',
          label: 'CPF',
          description: 'Obrigatório para pagamentos gateway',
        },
        {
          value: 'EMAIL',
          label: 'E-mail',
          description: 'Para envio de comprovantes',
        },
        {
          value: 'BIRTH_DATE',
          label: 'Data de Nascimento',
          description: 'Para perfil do cliente',
        },
        {
          value: 'ADDRESS',
          label: 'Endereço',
          description: 'Para atendimentos domiciliares',
        },
      ],
      salesStrategies: [
        {
          value: SalesStrategy.CONSULTATIVE,
          label: 'Consultiva',
          description:
            'A IA tenta entender a dor do cliente antes de oferecer qualquer serviço.',
        },
        {
          value: SalesStrategy.DIRECT,
          label: 'Direta',
          description:
            'A IA foca em mostrar os serviços e a agenda o mais rápido possível.',
        },
        {
          value: SalesStrategy.ANCHORING,
          label: 'Ancoragem de Preço',
          description:
            'A IA sempre mostra o valor avulso primeiro e logo em seguida o valor do pacote com o desconto calculado, para parecer mais vantajoso.',
        },
        {
          value: SalesStrategy.UPSIDEDOWN,
          label: 'Pacote Primeiro',
          description:
            'A IA sempre tenta vender o pacote/assinatura antes mesmo de mencionar o serviço individual.',
        },
      ],
      questionTypes: [
        {
          value: QuestionType.OPEN,
          label: 'Aberta',
          description: 'Resposta livre em texto',
        },
        {
          value: QuestionType.CHOICE,
          label: 'Múltipla Escolha',
          description: 'Opções pré-definidas',
        },
      ],
      pipelineStages: [
        {
          value: PipelineState.QUALIFYING,
          label: 'Qualificação',
          description: 'Início da conversa',
        },
        {
          value: PipelineState.EDUCATING,
          label: 'Educação',
          description: 'Antes de mostrar preços',
        },
      ],
    };
  }

  @Post('simulate')
  @ApiOperation({ summary: 'Simular conversa com a IA (Sandbox)' })
  async simulate(
    @CurrentTenant() tenantId: string,
    @Body() dto: SimulateMessageDto,
  ): Promise<SimulationResponseDto> {
    return this.aiAgentService.processSimulation(tenantId, dto);
  }
}
