import { QuoteIntentType } from '@prisma/client';
import {
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';

export class AdvanceQuoteConversationDto {
  @IsUUID()
  clientId!: string;

  @IsUUID()
  conversationId!: string;

  @IsOptional()
  @IsUUID()
  templateId?: string;

  @IsOptional()
  @IsString()
  inboundMessage?: string;

  @IsOptional()
  @IsString()
  answerValue?: string;

  @IsOptional()
  @IsObject()
  fieldValues?: Record<string, unknown>;

  @IsOptional()
  @IsEnum(QuoteIntentType)
  intent?: QuoteIntentType;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}
