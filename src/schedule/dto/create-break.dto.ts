import {
  IsArray,
  IsOptional,
  IsString,
  ArrayMinSize,
  Matches,
} from 'class-validator';

export class CreateBreakDto {
  @IsOptional()
  @IsString()
  professionalId?: string;

  @IsArray()
  @ArrayMinSize(1)
  daysOfWeek: number[];

  @IsString()
  @Matches(/^\d{2}:\d{2}$/, {
    message: 'startTime deve estar no formato HH:mm',
  })
  startTime: string;

  @IsString()
  @Matches(/^\d{2}:\d{2}$/, { message: 'endTime deve estar no formato HH:mm' })
  endTime: string;

  @IsOptional()
  @IsString()
  reason?: string;
}
