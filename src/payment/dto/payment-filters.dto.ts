import { IsOptional, IsString, IsEnum } from 'class-validator';
import { PaginationParamsDto } from '../../common/dto/pagination.dto';

export enum PaymentFilterType {
  APPOINTMENT = 'APPOINTMENT',
  PACKAGE = 'PACKAGE',
  SUBSCRIPTION = 'SUBSCRIPTION',
  QUOTE = 'QUOTE',
}

export class GetPaymentsFilterDto extends PaginationParamsDto {
  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  startDate?: string;

  @IsOptional()
  @IsString()
  endDate?: string;

  @IsOptional()
  @IsString()
  methodId?: string;

  @IsOptional()
  @IsEnum(PaymentFilterType)
  type?: PaymentFilterType;
}

export class GetPaymentSummaryFilterDto {
  @IsString()
  startDate: string;

  @IsString()
  endDate: string;
}
