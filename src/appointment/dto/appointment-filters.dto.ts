import { IsOptional, IsString, IsEnum } from 'class-validator';
import { PaginationParamsDto } from '../../common/dto/pagination.dto';

export class GetAppointmentsFilterDto extends PaginationParamsDto {
  @IsOptional()
  @IsString()
  startDate?: string;

  @IsOptional()
  @IsString()
  endDate?: string;

  @IsOptional()
  @IsString()
  professionalId?: string;

  @IsOptional()
  @IsString()
  status?: string;
}

export class GetAvailableSlotsFilterDto {
  @IsString()
  serviceIds: string;

  @IsOptional()
  @IsString()
  professionalId?: string;

  @IsOptional()
  @IsString()
  date?: string;

  @IsOptional()
  @IsEnum(['morning', 'afternoon', 'evening'])
  period?: string;
}
