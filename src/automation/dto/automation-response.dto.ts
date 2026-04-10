import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AppointmentResponseDto } from '../../appointment/dto/appointment-response.dto';
import { ClientResponseDto } from '../../client/dto/client-response.dto';
import { ServiceResponseDto } from '../../service/dto/service-response.dto';
import { PaginationMetaDto } from '../../common/dto/pagination.dto';

export class AutomationServicePivotDto {
  @ApiProperty()
  appointmentId: string;

  @ApiProperty()
  serviceId: string;

  @ApiProperty({ type: () => ServiceResponseDto })
  service: ServiceResponseDto;
}

export class AutomationAppointmentResponseDto extends AppointmentResponseDto {
  @ApiProperty({ type: () => ClientResponseDto })
  declare client: ClientResponseDto;

  @ApiProperty({ type: () => [AutomationServicePivotDto] })
  declare services: AutomationServicePivotDto[];
}

export class AutomationClientInfoDto {
  @ApiProperty()
  name!: string;

  @ApiProperty()
  phone!: string;
}

export class AutomationLogResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  tenantId: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  appointmentId: string | null;

  @ApiProperty()
  type: string;

  @ApiProperty({ description: 'Tipo traduzido para exibição' })
  typeLabel: string;

  @ApiProperty({ type: String, format: 'date-time' })
  sentAt: Date;

  @ApiProperty()
  status: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  response: string | null;

  @ApiPropertyOptional({ type: () => AutomationAppointmentResponseDto })
  appointment?: AutomationAppointmentResponseDto;

  @ApiPropertyOptional({ type: () => AutomationClientInfoDto })
  client?: AutomationClientInfoDto;
}

export class PaginatedAutomationResponseDto {
  @ApiProperty({ type: () => [AutomationLogResponseDto] })
  data: AutomationLogResponseDto[];

  @ApiProperty({ type: () => PaginationMetaDto })
  meta: PaginationMetaDto;
}

export class AutomationStatsResponseDto {
  @ApiProperty()
  totalSent: number;

  @ApiProperty()
  successRate: number;

  @ApiProperty({ type: 'object', additionalProperties: { type: 'number' } })
  byType: Record<string, number>;
}
