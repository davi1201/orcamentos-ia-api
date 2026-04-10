import {
  IsString,
  IsOptional,
  IsBoolean,
  IsEmail,
  IsDateString,
  IsArray,
} from 'class-validator';

export class CreateClientDto {
  @IsString()
  name: string;

  @IsString()
  phone: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsDateString()
  birthDate?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @IsOptional()
  @IsBoolean()
  optOut?: boolean;

  @IsOptional()
  @IsString()
  source?: string;
}
