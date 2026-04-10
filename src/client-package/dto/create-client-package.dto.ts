import {
  IsString,
  IsOptional,
  IsNumber,
  IsDateString,
  Min,
} from 'class-validator';

export class CreateClientPackageDto {
  @IsString()
  clientId: string;

  @IsString()
  packageId: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  pricePaid?: number;

  @IsOptional()
  @IsDateString()
  expiresAt?: string;
}
