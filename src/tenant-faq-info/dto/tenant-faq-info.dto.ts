import {
  IsString,
  IsOptional,
  IsBoolean,
  IsInt,
  Min,
  IsIn,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export const FAQ_CATEGORIES = [
  'PAYMENT_METHODS',
  'WORK_METHOD',
  'DISCOUNTS',
  'INSURANCE',
  'GENERAL',
] as const;

export type FaqCategory = (typeof FAQ_CATEGORIES)[number];

export class CreateTenantFaqInfoDto {
  @ApiProperty({
    enum: FAQ_CATEGORIES,
    description:
      'Categoria da informação: PAYMENT_METHODS, WORK_METHOD, DISCOUNTS, INSURANCE, GENERAL',
  })
  @IsString()
  @IsIn(FAQ_CATEGORIES)
  category!: FaqCategory;

  @ApiProperty({ description: 'Título resumido da informação' })
  @IsString()
  title!: string;

  @ApiProperty({
    description: 'Conteúdo detalhado que a IA usará para responder clientes',
  })
  @IsString()
  content!: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  order?: number;
}

export class UpdateTenantFaqInfoDto {
  @ApiPropertyOptional({ enum: FAQ_CATEGORIES })
  @IsOptional()
  @IsString()
  @IsIn(FAQ_CATEGORIES)
  category?: FaqCategory;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  content?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  order?: number;
}

export class TenantFaqInfoResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  tenantId!: string;

  @ApiProperty()
  category!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  content!: string;

  @ApiProperty()
  isActive!: boolean;

  @ApiProperty()
  order!: number;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}

export class FaqQuestionSuggestionResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  businessTypeId!: string;

  @ApiProperty({ enum: FAQ_CATEGORIES })
  category!: string;

  @ApiProperty({
    description: 'Pergunta sugerida para criação de FAQ no admin',
  })
  question!: string;

  @ApiProperty()
  isActive!: boolean;

  @ApiProperty()
  order!: number;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}
