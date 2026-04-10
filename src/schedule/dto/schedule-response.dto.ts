import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ScheduleBlockResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  tenantId: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  professionalId: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  startAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  endAt: Date;

  @ApiPropertyOptional({ type: String, nullable: true })
  reason: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;
}

export class AvailableSlotResponseDto {
  @ApiProperty()
  time: string;

  @ApiProperty()
  professionalId: string;
}
