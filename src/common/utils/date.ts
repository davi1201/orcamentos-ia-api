import dayjs from 'dayjs';
import 'dayjs/locale/pt-br';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';

// Configurar plugins
dayjs.extend(utc);
dayjs.extend(timezone);

// Definir fuso horário e locale padrão para o Brasil
dayjs.locale('pt-br');
const BR_TIMEZONE = 'America/Sao_Paulo';
(dayjs as any).tz.setDefault(BR_TIMEZONE);

/**
 * Retorna um objeto dayjs no fuso horário do Brasil.
 *
 * ⚠️ dayjs.tz(string, tz) IGNORA offsets na string e re-interpreta o horário
 *    como local no fuso alvo, causando dupla conversão.
 *    Strings COM offset (ex: "…-03:00", "…Z") são parseadas via dayjs() primeiro
 *    para respeitar o instante real e apenas mudar a exibição para BRT.
 */
export const brDayjs = (date?: string | number | Date | dayjs.Dayjs) => {
  // Strings com offset já embutido: parse normal + converter display para BRT
  if (typeof date === 'string' && /[+-]\d{2}:\d{2}$|Z$/i.test(date)) {
    return dayjs(date).tz(BR_TIMEZONE);
  }
  // Sem offset (Date, number, string sem offset): tratar como hora local BRT
  return (dayjs as any).tz(date, BR_TIMEZONE);
};

/**
 * Força o parsing de uma string ISO garantindo que o offset seja respeitado.
 */
export const parseIso = (isoString: string) => {
  return (dayjs(isoString) as any).tz(BR_TIMEZONE);
};

export const toBrDate = (date: Date) => {
  return brDayjs(date).toDate();
};

export const parseBrDate = (dateString: string) => {
  return brDayjs(dateString).toDate();
};

export { dayjs };
