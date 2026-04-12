import {
  IsString,
  IsOptional,
  IsEnum,
  IsDateString,
  IsArray,
} from 'class-validator';
import { AppointmentStatus, PaymentStatus } from '@prisma/client';

export { AppointmentStatus, PaymentStatus };

export class CreateAppointmentDto {
  @IsString()
  clientId: string;

  @IsOptional()
  @IsString()
  professionalId?: string;

  @IsArray()
  @IsString({ each: true })
  serviceIds: string[];

  @IsDateString()
  startAt: string;

  @IsOptional()
  @IsDateString()
  endAt?: string;

  @IsOptional()
  @IsEnum(AppointmentStatus)
  status?: AppointmentStatus;

  @IsOptional()
  @IsEnum(PaymentStatus)
  paymentStatus?: PaymentStatus;

  @IsOptional()
  @IsString()
  channel?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  attendeeName?: string;

  @IsOptional()
  @IsString()
  attendeePhone?: string;
}
