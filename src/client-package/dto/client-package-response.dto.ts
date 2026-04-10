import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ServiceResponseDto } from '../../service/dto/service-response.dto';

export class ClientPackageItemResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  clientPackageId: string;

  @ApiProperty()
  serviceId: string;

  @ApiProperty()
  totalSessions: number;

  @ApiProperty()
  remainingSessions: number;

  @ApiPropertyOptional({ type: () => ServiceResponseDto })
  service?: ServiceResponseDto;
}

export class ClientPackageResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  tenantId: string;

  @ApiProperty()
  clientId: string;

  @ApiProperty()
  packageId: string;

  @ApiProperty({ type: Number })
  pricePaid: any;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  expiresAt: Date | null;

  @ApiProperty()
  status: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  externalPaymentId: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  paymentLink: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiPropertyOptional({ type: () => [ClientPackageItemResponseDto] })
  items?: ClientPackageItemResponseDto[];
}
