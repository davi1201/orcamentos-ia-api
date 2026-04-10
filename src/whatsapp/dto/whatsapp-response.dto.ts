import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class WhatsappQrCodeResponseDto {
  @ApiProperty()
  qrcode: string;
}

export class WhatsappStatusResponseDto {
  @ApiProperty()
  status: string;

  @ApiProperty()
  instanceName: string;

  @ApiProperty()
  isConnected: boolean;

  @ApiPropertyOptional()
  reason?: string;
}

export class WhatsappCreateInstanceResponseDto extends WhatsappStatusResponseDto {
  @ApiPropertyOptional({
    description: 'QR Code base64 para pareamento quando aplicável.',
  })
  qrcode?: string | null;
}
