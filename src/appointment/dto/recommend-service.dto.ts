import { IsString, IsOptional } from 'class-validator';

export class RecommendServiceDto {
  @IsString()
  serviceId: string;

  @IsOptional()
  @IsString()
  notes?: string;
}
