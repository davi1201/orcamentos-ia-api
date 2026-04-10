import { IsString, IsNotEmpty, IsArray, IsOptional } from 'class-validator';

export class SendButtonsDto {
  @IsString()
  @IsNotEmpty()
  to: string;

  @IsString()
  @IsNotEmpty()
  message: string;

  @IsArray()
  @IsString({ each: true })
  options: string[];

  @IsString()
  @IsOptional()
  conversationId?: string;
}
