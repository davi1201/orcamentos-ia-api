import { IsOptional, IsUUID } from 'class-validator';

export class ListServiceVariantsQueryDto {
  @IsOptional()
  @IsUUID()
  serviceId?: string;
}
