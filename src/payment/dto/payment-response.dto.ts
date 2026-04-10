import { PaymentStatus } from '@prisma/client';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationMetaDto } from '../../common/dto/pagination.dto';

export class PaymentResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty({ type: Number })
  amount: any;

  @ApiPropertyOptional({ type: Number, nullable: true })
  netAmount: any | null;

  @ApiProperty({ enum: PaymentStatus })
  status: PaymentStatus;

  @ApiPropertyOptional({ type: String, nullable: true })
  methodId: string | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  paidAt: Date | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  settlementAt: Date | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  appointmentId: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  clientPackageId: string | null;

  @ApiProperty()
  tenantId: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  gatewayId: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;
}

export class PaginatedPaymentResponseDto {
  @ApiProperty({ type: () => [PaymentResponseDto] })
  data: PaymentResponseDto[];

  @ApiProperty({ type: () => PaginationMetaDto })
  meta: PaginationMetaDto;
}

export class PaymentSummaryResponseDto {
  @ApiProperty()
  totalAmount: number;

  @ApiProperty()
  totalNetAmount: number;

  @ApiProperty()
  count: number;

  @ApiProperty()
  pendingCount: number;

  @ApiProperty()
  paidCount: number;
}

export class FinanceBalanceResponseDto {
  @ApiProperty()
  availableBalance: number;

  @ApiProperty()
  pendingBalance: number;

  @ApiProperty()
  totalBalance: number;
}
