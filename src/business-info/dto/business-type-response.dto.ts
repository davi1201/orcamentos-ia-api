import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class BusinessTypeResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  name: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description: string | null;

  @ApiProperty()
  isActive: boolean;

  @ApiProperty()
  categoryId: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  slug: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  establishmentLabel: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  article: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  professionalLabel: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  serviceLabel: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  appointmentLabel: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  defaultTone: string | null;

  @ApiPropertyOptional({ type: [String] })
  activePipelineStages: string[];

  @ApiPropertyOptional({ type: String, nullable: true })
  contextInstructions: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;
}
