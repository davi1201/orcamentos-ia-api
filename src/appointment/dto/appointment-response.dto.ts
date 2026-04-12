import { AppointmentStatus, PaymentStatus } from '@prisma/client';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ClientResponseDto } from '../../client/dto/client-response.dto';
import { ProfessionalResponseDto } from '../../professional/dto/professional-response.dto';
import { ServiceResponseDto } from '../../service/dto/service-response.dto';
import { PaginationMetaDto } from '../../common/dto/pagination.dto';

export class AppointmentServicePivotDto {
  @ApiProperty()
  appointmentId: string;

  @ApiProperty()
  serviceId: string;

  @ApiProperty({ type: () => ServiceResponseDto })
  service: ServiceResponseDto;
}

export class AppointmentResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  clientId: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  professionalId: string | null;

  @ApiProperty()
  tenantId: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  endAt: Date;

  @ApiProperty({ enum: AppointmentStatus })
  status: AppointmentStatus;

  @ApiProperty({ enum: PaymentStatus })
  paymentStatus: PaymentStatus;

  @ApiProperty()
  channel: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  notes: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  googleEventId: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt: Date;

  // Relações opcionais
  @ApiPropertyOptional({ type: () => ClientResponseDto })
  client?: ClientResponseDto;

  @ApiPropertyOptional({ type: () => ProfessionalResponseDto, nullable: true })
  professional?: ProfessionalResponseDto | null;

  @ApiPropertyOptional({ type: () => [AppointmentServicePivotDto] })
  services?: AppointmentServicePivotDto[];
}

export class PaginatedAppointmentResponseDto {
  @ApiProperty({ type: () => [AppointmentResponseDto] })
  data: AppointmentResponseDto[];

  @ApiProperty({ type: () => PaginationMetaDto })
  meta: PaginationMetaDto;
}
