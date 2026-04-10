import { NewClientPolicy } from '@prisma/client';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BusinessTypeResponseDto } from '../../business-info/dto/business-type-response.dto';
import { PaginationMetaDto } from '../../common/dto/pagination.dto';

export class TenantResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  name: string;

  @ApiProperty()
  slug: string;

  @ApiPropertyOptional()
  aiName?: string;

  @ApiProperty()
  onboardingCompleted: boolean;

  @ApiPropertyOptional()
  address?: string;

  @ApiPropertyOptional()
  addressNumber?: string;

  @ApiPropertyOptional()
  neighborhood?: string;

  @ApiPropertyOptional()
  city?: string;

  @ApiProperty({ enum: NewClientPolicy })
  newClientPolicy: NewClientPolicy;

  @ApiPropertyOptional({ type: String, nullable: true })
  aiTone: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  aiWelcomeMessage: string | null;

  @ApiProperty()
  aiAskIfFirstTime: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  aiExplainFirst: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  businessTypeId: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  evolutionInstanceName?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  evolutionInstanceStatus?: string | null;

  @ApiPropertyOptional({ type: () => BusinessTypeResponseDto })
  businessType?: BusinessTypeResponseDto;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt: Date;
}

export class PaginatedTenantResponseDto {
  @ApiProperty({ type: () => [TenantResponseDto] })
  data: TenantResponseDto[];

  @ApiProperty({ type: () => PaginationMetaDto })
  meta: PaginationMetaDto;
}
