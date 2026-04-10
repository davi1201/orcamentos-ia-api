import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class MessageResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  conversationId: string;

  @ApiProperty({ enum: ['INBOUND', 'OUTBOUND'] })
  direction: string;

  @ApiProperty()
  content: string;

  @ApiProperty()
  type: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  waMessageId: string | null;

  @ApiProperty()
  status: string;

  @ApiProperty()
  isFromBot: boolean;

  @ApiProperty({ type: String, format: 'date-time' })
  sentAt: Date;

  @ApiProperty()
  isTranscribed: boolean;
}

export class ConversationResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  tenantId: string;

  @ApiProperty()
  clientPhone: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  clientName: string | null;

  @ApiProperty({
    enum: ['OPEN', 'BOT', 'HUMAN', 'CLOSED', 'ABANDONED', 'OPT_OUT'],
  })
  status: string;

  @ApiProperty({
    enum: ['GATHERING', 'QUALIFYING', 'EDUCATING', 'PRESENTING', 'BOOKING'],
  })
  pipelineState: string;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  lastMessageAt: Date | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  closedAt: Date | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  closedReason: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt: Date;

  @ApiPropertyOptional({ type: () => [MessageResponseDto] })
  messages?: MessageResponseDto[];
}
