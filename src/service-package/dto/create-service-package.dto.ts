import {
  IsString,
  IsOptional,
  IsNumber,
  IsArray,
  ValidateNested,
  IsBoolean,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

class ServicePackageItemDto {
  @IsString()
  serviceId: string;

  @IsNumber()
  @Min(1)
  quantity: number;
}

export class CreateServicePackageDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsNumber()
  @Min(0)
  price: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  allowAiSales?: boolean;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ServicePackageItemDto)
  services: ServicePackageItemDto[];
}
