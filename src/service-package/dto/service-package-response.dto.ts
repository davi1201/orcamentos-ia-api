import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ServiceResponseDto } from '../../service/dto/service-response.dto';

export class ServicePackageItemResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  packageId: string;

  @ApiProperty()
  serviceId: string;

  @ApiProperty()
  quantity: number;

  @ApiPropertyOptional({ type: () => ServiceResponseDto })
  service?: ServiceResponseDto;
}

export class ServicePackageResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  tenantId: string;

  @ApiProperty()
  name: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description: string | null;

  @ApiProperty({ type: Number })
  price: any;

  @ApiProperty()
  isActive: boolean;

  @ApiProperty()
  allowAiSales: boolean;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt: Date;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  deletedAt: Date | null;

  @ApiPropertyOptional({ type: () => [ServicePackageItemResponseDto] })
  services?: ServicePackageItemResponseDto[];
}
