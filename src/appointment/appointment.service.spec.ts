import { AppointmentService } from './appointment.service';
import { brDayjs } from '../common/utils/date';

describe('AppointmentService', () => {
  let service: AppointmentService;
  let prisma: any;

  beforeEach(() => {
    prisma = {
      service: { findMany: jest.fn() },
      businessHour: { findMany: jest.fn() },
      professional: { findMany: jest.fn() },
      appointment: { findMany: jest.fn() },
      scheduleBlock: { findMany: jest.fn() },
    };

    service = new AppointmentService(
      prisma,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('não deve sugerir horário que ultrapassa o fechamento do profissional', async () => {
    const targetDate = brDayjs().add(3, 'day');
    const dateStr = targetDate.format('YYYY-MM-DD');
    const dayOfWeek = targetDate.day();

    prisma.service.findMany.mockResolvedValue([
      { id: 'svc-1', durationMin: 60, price: 100 },
    ]);
    prisma.businessHour.findMany.mockResolvedValue([
      {
        dayOfWeek,
        isOpen: true,
        professionalId: null,
        openTime: '09:00',
        closeTime: '18:00',
        breakStartTime: null,
        breakEndTime: null,
      },
    ]);
    prisma.professional.findMany.mockResolvedValue([
      { id: 'prof-1', name: 'Ana', businessHours: [] },
    ]);
    prisma.appointment.findMany.mockResolvedValue([]);
    prisma.scheduleBlock.findMany.mockResolvedValue([]);

    const slots = (await service.calculateAvailableSlots(
      'tenant-1',
      ['svc-1'],
      'prof-1',
      dateStr,
      undefined,
      { allowDateFallback: false, allowPeriodFallback: false },
    )) as any[];

    expect(Array.isArray(slots)).toBe(true);
    expect(slots.some((s) => s.time === '17:30')).toBe(false);
    expect(slots.some((s) => s.time === '17:00')).toBe(true);
  });

  it('deve excluir slots que sobrepõem pausa configurada no business hour', async () => {
    const targetDate = brDayjs().add(4, 'day');
    const dateStr = targetDate.format('YYYY-MM-DD');
    const dayOfWeek = targetDate.day();

    prisma.service.findMany.mockResolvedValue([
      { id: 'svc-1', durationMin: 60, price: 100 },
    ]);
    prisma.businessHour.findMany.mockResolvedValue([
      {
        dayOfWeek,
        isOpen: true,
        professionalId: null,
        openTime: '09:00',
        closeTime: '18:00',
        breakStartTime: '12:00',
        breakEndTime: '13:00',
      },
    ]);
    prisma.professional.findMany.mockResolvedValue([
      { id: 'prof-1', name: 'Ana', businessHours: [] },
    ]);
    prisma.appointment.findMany.mockResolvedValue([]);
    prisma.scheduleBlock.findMany.mockResolvedValue([]);

    const slots = (await service.calculateAvailableSlots(
      'tenant-1',
      ['svc-1'],
      'prof-1',
      dateStr,
      undefined,
      { allowDateFallback: false, allowPeriodFallback: false },
    )) as any[];

    expect(Array.isArray(slots)).toBe(true);
    expect(slots.some((s) => s.time === '11:30')).toBe(false);
    expect(slots.some((s) => s.time === '12:00')).toBe(false);
    expect(slots.some((s) => s.time === '13:00')).toBe(true);
  });

  it('deve respeitar horário específico fechado do profissional mesmo com global aberto', async () => {
    const targetDate = brDayjs().add(5, 'day');
    const dateStr = targetDate.format('YYYY-MM-DD');
    const dayOfWeek = targetDate.day();

    prisma.service.findMany.mockResolvedValue([
      { id: 'svc-1', durationMin: 60, price: 100 },
    ]);
    prisma.businessHour.findMany.mockResolvedValue([
      {
        dayOfWeek,
        isOpen: true,
        professionalId: null,
        openTime: '09:00',
        closeTime: '18:00',
        breakStartTime: null,
        breakEndTime: null,
      },
    ]);
    prisma.professional.findMany.mockResolvedValue([
      {
        id: 'prof-1',
        name: 'Ana',
        businessHours: [
          {
            dayOfWeek,
            isOpen: false,
            openTime: '09:00',
            closeTime: '18:00',
          },
        ],
      },
    ]);
    prisma.appointment.findMany.mockResolvedValue([]);
    prisma.scheduleBlock.findMany.mockResolvedValue([]);

    const slots = await service.calculateAvailableSlots(
      'tenant-1',
      ['svc-1'],
      'prof-1',
      dateStr,
      undefined,
      { allowDateFallback: false, allowPeriodFallback: false },
    );

    expect(Array.isArray(slots)).toBe(true);
    expect((slots as any[]).length).toBe(0);
  });
});
