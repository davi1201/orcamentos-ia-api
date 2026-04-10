import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AppointmentStatus,
  PaymentStatus,
  ComplaintStatus,
} from '@prisma/client';

export class RecordServiceDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  name: string;

  @ApiProperty({ type: Number })
  price: any;

  @ApiProperty()
  durationMin: number;
}

export class RecordProfessionalDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  name: string;
}

export class RecordAppointmentServiceDto {
  @ApiProperty({ type: () => RecordServiceDto })
  service: RecordServiceDto;
}

export class RecordAppointmentDto {
  @ApiProperty()
  id: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  endAt: Date;

  @ApiProperty({ enum: AppointmentStatus })
  status: AppointmentStatus;

  @ApiProperty({ enum: PaymentStatus })
  paymentStatus: PaymentStatus;

  @ApiPropertyOptional({ type: String, nullable: true })
  notes: string | null;

  @ApiProperty()
  channel: string;

  @ApiProperty({ type: () => RecordProfessionalDto })
  professional: RecordProfessionalDto;

  @ApiProperty({ type: () => [RecordAppointmentServiceDto] })
  services: RecordAppointmentServiceDto[];

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;
}

export class RecordQuestionDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  text: string;

  @ApiProperty()
  type: string;

  @ApiPropertyOptional()
  stage: string;
}

export class RecordAnswerDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  answer: string;

  @ApiProperty({ type: () => RecordQuestionDto })
  question: RecordQuestionDto;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;
}

export class RecordComplaintDto {
  @ApiProperty()
  id: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  category: string | null;

  @ApiProperty()
  description: string;

  @ApiProperty({ enum: ComplaintStatus })
  status: ComplaintStatus;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;
}

export class ClientRecordResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  name: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  email: string | null;

  @ApiProperty()
  phone: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  cpfCnpj: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  birthDate: Date | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  notes: string | null;

  @ApiProperty({ type: [String] })
  tags: string[];

  @ApiProperty()
  totalVisits: number;

  @ApiProperty({ type: Number })
  totalSpent: any;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  lastVisitAt: Date | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiProperty({ type: () => [RecordAppointmentDto] })
  appointments: RecordAppointmentDto[];

  @ApiProperty({ type: () => [RecordAnswerDto] })
  answers: RecordAnswerDto[];

  @ApiProperty({ type: () => [RecordComplaintDto] })
  complaints: RecordComplaintDto[];
}
