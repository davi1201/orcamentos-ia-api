import { IsString, IsOptional, IsDateString } from 'class-validator';

export class CreateClientSubscriptionDto {
  @IsString()
  clientId: string;

  @IsString()
  planId: string;

  @IsOptional()
  @IsDateString()
  startDate?: string;
}
