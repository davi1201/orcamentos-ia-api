import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ServiceResponseDto } from '../../service/dto/service-response.dto';
import { PaginationMetaDto } from '../../common/dto/pagination.dto';

export class BusinessHourResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  dayOfWeek: number;

  @ApiProperty()
  openTime: string;

  @ApiProperty()
  closeTime: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  breakStartTime?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  breakEndTime?: string | null;

  @ApiProperty()
  isOpen: boolean;
}

export class ProfessionalServicePivotDto {
  @ApiProperty({ type: () => ServiceResponseDto })
  service: ServiceResponseDto;
}

export class ProfessionalCountDto {
  @ApiPropertyOptional()
  appointments?: number;
}

export class ProfessionalResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  name: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  phone: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  avatarUrl: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'M = masculino, F = feminino',
  })
  sex: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Breve descrição do profissional',
  })
  description: string | null;

  @ApiProperty()
  isActive: boolean;

  @ApiProperty()
  tenantId: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt: Date;

  // Relações incluídas via Prisma
  @ApiPropertyOptional({ type: () => [ProfessionalServicePivotDto] })
  services?: ProfessionalServicePivotDto[];

  @ApiPropertyOptional({ type: () => [BusinessHourResponseDto] })
  businessHours?: BusinessHourResponseDto[];

  @ApiPropertyOptional({ type: () => ProfessionalCountDto })
  _count?: ProfessionalCountDto;
}

export class PaginatedProfessionalResponseDto {
  @ApiProperty({ type: () => [ProfessionalResponseDto] })
  data: ProfessionalResponseDto[];

  @ApiProperty({ type: () => PaginationMetaDto })
  meta: PaginationMetaDto;
}
