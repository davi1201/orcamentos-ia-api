import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationMetaDto } from '../../common/dto/pagination.dto';

export class ServiceResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  name: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description: string | null;

  @ApiProperty({ type: Number })
  price: any;

  @ApiProperty()
  durationMin: number;

  @ApiProperty()
  tenantId: string;

  @ApiProperty()
  isActive: boolean;

  @ApiProperty()
  isEntryLevel: boolean;

  @ApiProperty()
  color: string;

  @ApiProperty()
  requiresDeposit: boolean;

  @ApiPropertyOptional({ type: Number, nullable: true })
  depositAmount: any | null;

  @ApiPropertyOptional({
    type: [Object],
    description: 'Categorias vinculadas ao serviço',
    example: [{ id: 'uuid', name: 'Coluna' }],
  })
  categories?: Array<{ id: string; name: string }>;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt: Date;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  deletedAt: Date | null;
}

export class PaginatedServiceResponseDto {
  @ApiProperty({ type: () => [ServiceResponseDto] })
  data: ServiceResponseDto[];

  @ApiProperty({ type: () => PaginationMetaDto })
  meta: PaginationMetaDto;
}
