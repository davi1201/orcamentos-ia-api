import {
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CalculateQuoteItemDto {
  @IsOptional()
  @IsString()
  description?: string;

  @IsInt()
  @Min(1)
  quantity!: number;

  @IsOptional()
  @IsNumber()
  unitPrice?: number;

  @IsOptional()
  @IsUUID()
  serviceId?: string;

  @IsOptional()
  @IsUUID()
  priceRuleId?: string;

  @IsOptional()
  @IsArray()
  @IsUUID(undefined, { each: true })
  selectedVariantIds?: string[];
}

export class CalculateQuoteDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CalculateQuoteItemDto)
  items!: CalculateQuoteItemDto[];

  @IsOptional()
  @IsNumber()
  displacementFee?: number;

  @IsOptional()
  @IsNumber()
  discountTotal?: number;
}
