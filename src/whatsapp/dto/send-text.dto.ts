import { IsString, IsNotEmpty, IsOptional } from 'class-validator';

export class SendTextDto {
  @IsString()
  @IsNotEmpty()
  to: string;

  @IsString()
  @IsNotEmpty()
  message: string;

  @IsString()
  @IsOptional()
  conversationId?: string;
}
