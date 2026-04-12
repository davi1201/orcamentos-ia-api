import { ApiProperty } from '@nestjs/swagger';

export class DashboardTodayAppointmentDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  time: string;

  @ApiProperty()
  client: string;

  @ApiProperty()
  professional: string;

  @ApiProperty()
  services: string;

  @ApiProperty()
  status: string;
}

export class DashboardTopServiceDto {
  @ApiProperty()
  name: string;

  @ApiProperty()
  count: number;
}

export class DashboardProfessionalPerformanceDto {
  @ApiProperty()
  name: string;

  @ApiProperty()
  count: number;
}

export class DashboardStatsResponseDto {
  @ApiProperty()
  period: string;

  @ApiProperty()
  totalAppointmentsDay: number;

  @ApiProperty()
  totalClients: number;

  @ApiProperty()
  revenue: number;

  @ApiProperty()
  totalQuotesPeriod: number;

  @ApiProperty()
  approvedQuotesPeriod: number;

  @ApiProperty()
  quoteAmountApproved: number;

  @ApiProperty()
  quoteConversionRate: number;

  @ApiProperty({ type: () => [DashboardTodayAppointmentDto] })
  todayAppointments: DashboardTodayAppointmentDto[];

  @ApiProperty({ type: () => [DashboardTopServiceDto] })
  topServices: DashboardTopServiceDto[];

  @ApiProperty({ type: () => [DashboardProfessionalPerformanceDto] })
  professionalsPerformance: DashboardProfessionalPerformanceDto[];
}
