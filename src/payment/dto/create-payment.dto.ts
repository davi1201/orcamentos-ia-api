import {
  IsString,
  IsOptional,
  IsEnum,
  IsNumber,
  Min,
  IsDateString,
} from 'class-validator';
import { Type } from 'class-transformer';

export enum PaymentStatus {
  PENDING = 'PENDING',
  PAID = 'PAID',
  REFUNDED = 'REFUNDED',
  FAILED = 'FAILED',
}

export enum PaymentType {
  APPOINTMENT = 'APPOINTMENT',
  PACKAGE = 'PACKAGE',
  SUBSCRIPTION = 'SUBSCRIPTION',
  QUOTE = 'QUOTE',
}

export class CreatePaymentDto {
  @IsOptional()
  @IsString()
  appointmentId?: string;

  @IsOptional()
  @IsString()
  clientPackageId?: string;

  @IsOptional()
  @IsString()
  clientSubscriptionId?: string;

  @IsOptional()
  @IsString()
  quoteDraftId?: string;

  @IsNumber()
  @Min(0)
  @Type(() => Number)
  amount: number;

  @IsOptional()
  @IsString()
  methodId?: string;

  @IsOptional()
  @IsEnum(PaymentStatus)
  status?: PaymentStatus;

  @IsOptional()
  @IsEnum(PaymentType)
  paymentType?: PaymentType;

  @IsOptional()
  @IsString()
  gatewayId?: string;

  @IsOptional()
  @IsDateString()
  paidAt?: string;
}
