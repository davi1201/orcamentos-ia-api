import {
  IsString,
  IsEnum,
  IsOptional,
  IsNumber,
  Min,
  Max,
} from 'class-validator';

export enum CommissionModelEnum {
  FIXED_PERCENT = 'FIXED_PERCENT',
  PER_SERVICE = 'PER_SERVICE',
  HYBRID = 'HYBRID',
}

export class CreateCommissionConfigDto {
  @IsString()
  professionalId: string;

  @IsEnum(CommissionModelEnum)
  model: CommissionModelEnum;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  defaultPercent?: number;
}

export class UpdateCommissionConfigDto {
  @IsOptional()
  @IsEnum(CommissionModelEnum)
  model?: CommissionModelEnum;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  defaultPercent?: number;
}

export class CreateServiceOverrideDto {
  @IsString()
  serviceId: string;

  @IsNumber()
  @Min(0)
  @Max(100)
  percent: number;
}

export class BatchPayDto {
  @IsString({ each: true })
  recordIds: string[];
}
