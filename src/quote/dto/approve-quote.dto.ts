import { QuoteApprovalChannel } from '@prisma/client';
import { IsEnum, IsOptional, IsString } from 'class-validator';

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
}
