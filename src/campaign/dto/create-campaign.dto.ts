import {
  IsString,
  IsOptional,
  IsEnum,
  IsDateString,
  IsInt,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export enum CampaignStatus {
  DRAFT = 'DRAFT',
  SCHEDULED = 'SCHEDULED',
  SENDING = 'SENDING',
  DONE = 'DONE',
  CANCELLED = 'CANCELLED',
}

export class CreateCampaignDto {
  @IsString()
  name: string;

  @IsString()
  segmentType: string;

  @IsOptional()
  @IsString()
  segmentTag?: string;

  @IsString()
  messageText: string;

  @IsOptional()
  @IsEnum(CampaignStatus)
  status?: CampaignStatus;

  @IsOptional()
  @IsDateString()
  scheduledAt?: string;
}
