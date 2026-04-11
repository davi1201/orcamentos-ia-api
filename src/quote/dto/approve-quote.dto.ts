import { QuoteApprovalChannel } from '@prisma/client';
import {
  IsArray,
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

class ScheduleFromQuoteDto {
  @IsUUID()
  professionalId!: string;

  @IsDateString()
  startAt!: string;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  serviceIds?: string[];

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  attendeeName?: string;

  @IsOptional()
  @IsString()
  attendeePhone?: string;
}

export class ApproveQuoteDto {
  @IsOptional()
  @IsEnum(QuoteApprovalChannel)
  channel?: QuoteApprovalChannel;

  @IsOptional()
  @IsString()
  approvedBy?: string;

  @IsOptional()
  @IsString()
  clientMessage?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => ScheduleFromQuoteDto)
  schedule?: ScheduleFromQuoteDto;
}
