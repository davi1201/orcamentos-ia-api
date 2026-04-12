import { ApiProperty } from '@nestjs/swagger';
import { Equals, IsString } from 'class-validator';

export class ResetTenantWorkspaceDto {
  @ApiProperty({
    description:
      'Confirmacao explicita para reset de workspace em ambiente de desenvolvimento.',
    example: 'RESET_WORKSPACE',
  })
  @IsString()
  @Equals('RESET_WORKSPACE')
  confirm!: string;
}
