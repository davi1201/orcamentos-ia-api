import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsOptional,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ServiceCategoryLinkItemDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  serviceId: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  categoryId: string;
}

export class LinkServicesCategoriesDto {
  @ApiProperty({
    type: () => [ServiceCategoryLinkItemDto],
    description: 'Lista de vínculos serviço-categoria para criar',
  })
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => ServiceCategoryLinkItemDto)
  links: ServiceCategoryLinkItemDto[];

  @ApiPropertyOptional({
    description:
      'Quando true, remove vínculos atuais das categorias dos serviços informados antes de inserir os novos.',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  replaceExisting?: boolean;
}

export class LinkServicesCategoriesResponseDto {
  @ApiProperty({
    description: 'Quantidade recebida no payload original',
  })
  requestedCount: number;

  @ApiProperty({
    description: 'Quantidade de pares únicos processados após deduplicação',
  })
  processedCount: number;

  @ApiProperty({
    description: 'Quantidade de vínculos inseridos',
  })
  insertedCount: number;

  @ApiProperty({
    description:
      'Quantidade de vínculos ignorados por já existirem ou duplicidade',
  })
  skippedCount: number;

  @ApiProperty({
    description: 'Quantidade de vínculos removidos quando replaceExisting=true',
  })
  deletedCount: number;
}
