import {
  IsString,
  IsOptional,
  IsBoolean,
  IsEnum,
  IsUUID,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PipelineState } from '@prisma/client';
import { IntentType } from '../types/orchestrator.types';

export class SimulateMessageDto {
  @IsString()
  message: string;

  @IsOptional()
  @IsString()
  sessionId?: string;

  @IsOptional()
  @IsBoolean()
  reset?: boolean;

  @IsOptional()
  @IsUUID()
  quoteTemplateId?: string;

  @IsOptional()
  @IsEnum(IntentType)
  intent?: IntentType;
}

export class SimulationCollectedDataDto {
  @ApiPropertyOptional({ type: String, nullable: true })
  name?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  cpfCnpj?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  email?: string | null;

  @ApiPropertyOptional({ type: [Object] })
  answers?: any[];
}

export class SimulationDebugDto {
  @ApiPropertyOptional({ type: [String] })
  toolCalls?: string[];

  @ApiPropertyOptional({ type: String })
  intent?: string;

  @ApiPropertyOptional({
    type: Object,
    example: {
      quoteTemplateId: 'uuid',
      quoteStepKey: 'step_key',
    },
  })
  workflow?: Record<string, unknown>;
}

export class SimulationResponseDto {
  @ApiProperty()
  response: string;

  @ApiProperty({ enum: PipelineState })
  pipelineState: PipelineState;

  @ApiProperty()
  sessionId: string;

  @ApiProperty({ type: () => SimulationCollectedDataDto })
  collectedData: SimulationCollectedDataDto;

  @ApiPropertyOptional({ type: () => SimulationDebugDto })
  debug?: SimulationDebugDto;
}
