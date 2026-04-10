import { Transform } from 'class-transformer';
import {
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

function trimString(value: unknown): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizePhone(value: unknown): string {
  return String(value ?? '').replace(/\D/g, '');
}

export class PublicBookingServiceItemDto {
  @ApiProperty({ example: '2a4c5d8e-8f4e-4af4-9f7f-6d9f97d3c120' })
  id: string;

  @ApiProperty({ example: 'Consulta de avaliação' })
  name: string;

  @ApiProperty({ example: 60 })
  durationMin: number;

  @ApiProperty({ example: 150 })
  price: number;

  @ApiPropertyOptional({ example: '#2563EB' })
  color?: string;
}

export class PublicBookingAvailableSlotsQueryDto {
  @ApiProperty({
    format: 'uuid',
    example: '2a4c5d8e-8f4e-4af4-9f7f-6d9f97d3c120',
  })
  @IsUUID('4', { message: 'serviceId deve ser um UUID válido.' })
  serviceId: string;

  @ApiProperty({ example: '2026-04-09' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'date deve estar no formato YYYY-MM-DD.',
  })
  date: string;
}

export class PublicBookingAvailableSlotDto {
  @ApiProperty({
    example: '2026-04-09T14:00:00-03:00',
    description: 'Data/hora do slot no fuso America/Sao_Paulo.',
  })
  datetime: string;

  @ApiProperty({ example: '14:00' })
  time: string;

  @ApiPropertyOptional({ example: 'Dra. Márcia Moss' })
  professionalName?: string;
}

export class CreatePublicBookingAppointmentDto {
  @ApiProperty({
    format: 'uuid',
    example: '2a4c5d8e-8f4e-4af4-9f7f-6d9f97d3c120',
  })
  @IsUUID('4', { message: 'serviceId deve ser um UUID válido.' })
  serviceId: string;

  @ApiProperty({
    example: '2026-04-09T14:00:00-03:00',
    description: 'Slot retornado pelo endpoint de horários disponíveis.',
  })
  @Transform(({ value }) => trimString(value))
  @IsISO8601(
    { strict: true, strictSeparator: true },
    { message: 'startAt deve ser uma data ISO 8601 válida.' },
  )
  startAt: string;

  @ApiProperty({ example: 'Davi Alves' })
  @Transform(({ value }) => trimString(value))
  @IsString({ message: 'attendeeName deve ser texto.' })
  @MinLength(2, { message: 'attendeeName deve ter pelo menos 2 caracteres.' })
  @MaxLength(120, {
    message: 'attendeeName deve ter no máximo 120 caracteres.',
  })
  attendeeName: string;

  @ApiProperty({
    example: '554499181756',
    description: 'Telefone do cliente, com DDD e opcionalmente código do país.',
  })
  @Transform(({ value }) => sanitizePhone(value))
  @Matches(/^\d{10,13}$/, {
    message: 'attendeePhone deve conter entre 10 e 13 dígitos.',
  })
  attendeePhone: string;

  @ApiPropertyOptional({
    example: 'Paciente prefere atendimento sem anestesia, se possível.',
  })
  @IsOptional()
  @Transform(({ value }) => {
    const sanitized = trimString(value);
    return sanitized || undefined;
  })
  @IsString({ message: 'notes deve ser texto.' })
  @MaxLength(1000, { message: 'notes deve ter no máximo 1000 caracteres.' })
  notes?: string;
}

export class PublicBookingAppointmentCreatedDto {
  @ApiProperty({ example: '6b9018df-8364-4ee6-b08a-ec78933bfa61' })
  appointmentId: string;

  @ApiProperty({ example: 'SCHEDULED' })
  status: string;

  @ApiProperty({ example: '2026-04-09T14:00:00-03:00' })
  startAt: string;

  @ApiProperty({ example: '2026-04-09T15:00:00-03:00' })
  endAt: string;

  @ApiProperty({ example: 'Dra. Márcia Moss' })
  professionalName: string;

  @ApiProperty({ example: 'Consulta de avaliação' })
  serviceName: string;
}
