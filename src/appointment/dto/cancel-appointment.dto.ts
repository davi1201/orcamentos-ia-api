import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

export class CancelAppointmentDto {
  @ApiPropertyOptional({
    description: 'Motivo do cancelamento',
    example: 'Problema de saúde do profissional',
  })
  @IsOptional()
  @IsString()
  reason?: string;

  @ApiPropertyOptional({
    description:
      'Se true, envia notificação ao cliente via WhatsApp informando o cancelamento e o motivo',
    example: true,
    default: false,
  })
  @IsOptional()
  notifyClient?: boolean;
}
