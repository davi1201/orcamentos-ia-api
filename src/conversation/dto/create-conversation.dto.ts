import { IsString, IsOptional, IsEnum } from 'class-validator';
import { PipelineState } from '@prisma/client';

export enum ConversationStatus {
  OPEN = 'OPEN',
  BOT = 'BOT',
  HUMAN = 'HUMAN',
  CLOSED = 'CLOSED',
  ABANDONED = 'ABANDONED',
  OPT_OUT = 'OPT_OUT',
}

export class CreateConversationDto {
  @IsString()
  clientPhone: string;

  @IsOptional()
  @IsString()
  clientName?: string;

  @IsOptional()
  @IsEnum(ConversationStatus)
  status?: ConversationStatus;

  @IsOptional()
  @IsEnum(PipelineState)
  pipelineState?: PipelineState;
}
