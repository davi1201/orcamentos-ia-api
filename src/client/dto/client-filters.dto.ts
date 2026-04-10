import { IsOptional, IsString } from 'class-validator';
import { PaginationParamsDto } from '../../common/dto/pagination.dto';

export class GetClientsFilterDto extends PaginationParamsDto {
  @IsOptional()
  @IsString()
  search?: string;
}
