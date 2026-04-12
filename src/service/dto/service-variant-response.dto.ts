import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ServiceVariantResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  tenantId: string;

  @ApiProperty()
  serviceId: string;

  @ApiProperty()
  name: string;

  @ApiProperty()
  code: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description?: string | null;

  @ApiProperty({ type: Number })
  priceDelta: any;

  @ApiProperty({ type: Number })
  order: number;

  @ApiProperty()
  isActive: boolean;

  @ApiPropertyOptional({ type: Object, nullable: true })
  metadata?: any | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt: Date;
}
