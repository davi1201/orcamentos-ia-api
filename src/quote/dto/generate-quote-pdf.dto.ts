import { IsBoolean, IsOptional } from 'class-validator';

export class GenerateQuotePdfDto {
  @IsOptional()
  @IsBoolean()
  notifyClient?: boolean;
}
