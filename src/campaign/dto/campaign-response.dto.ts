import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CampaignResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  tenantId: string;

  @ApiProperty()
  name: string;

  @ApiProperty()
  segmentType: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  segmentTag: string | null;

  @ApiProperty()
  messageText: string;

  @ApiProperty({ enum: ['DRAFT', 'SCHEDULED', 'SENDING', 'DONE', 'CANCELLED'] })
  status: string;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  scheduledAt: Date | null;

  @ApiProperty()
  sentCount: number;

  @ApiProperty()
  errorCount: number;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt: Date;
}

export class CampaignTargetCountResponseDto {
  @ApiProperty()
  count: number;
}
