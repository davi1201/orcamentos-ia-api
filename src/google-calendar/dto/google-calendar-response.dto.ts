import { ApiProperty } from '@nestjs/swagger';

export class GoogleCalendarAuthUrlResponseDto {
  @ApiProperty()
  url: string;
}

export class GoogleCalendarToggleResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  googleCalendarEnabled: boolean;
}
