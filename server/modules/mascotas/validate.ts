import { badRequest } from '../../lib/http.ts';
import { hasLineBreak } from '../../lib/text.ts';
import { validDay } from '../../lib/restore.ts';

export function objectValue(value: unknown, message = 'se esperaba un objeto JSON'): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest(message);
  return value as Record<string, unknown>;
}

export const has = (body: Record<string, unknown>, key: string) => Object.hasOwn(body, key);

type TextOpts = { max?: number; required?: boolean; multiline?: boolean };

/** Trimmed text. Absent or null reads as ''; `required` refuses an empty one. */
export function textValue(value: unknown, label: string, { max = 80, required = false, multiline = false }: TextOpts = {}): string {
  if (value === undefined || value === null) {
    if (required) throw badRequest(`${label} es obligatorio`);
    return '';
  }
  if (typeof value !== 'string') throw badRequest(`${label} debe ser texto`);
  const text = value.trim();
  if (required && !text) throw badRequest(`${label} es obligatorio`);
  if (!multiline && hasLineBreak(text)) throw badRequest(`${label} debe ir en una sola línea`);
  if (text.length > max) throw badRequest(`${label} admite hasta ${max} caracteres`);
  return text;
}

export function enumValue<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw badRequest(`${label} debe ser uno de: ${allowed.join(', ')}`);
  }
  return value as T;
}

export function dayValue(value: unknown, label: string): string {
  if (!validDay(value)) throw badRequest(`${label} debe ser una fecha AAAA-MM-DD`);
  return value;
}

export function dayOrNull(value: unknown, label: string): string | null {
  return value === undefined || value === null || value === '' ? null : dayValue(value, label);
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isClock = (value: unknown): value is string => typeof value === 'string' && CLOCK.test(value);

export function clockValue(value: unknown, label: string): string {
  if (!isClock(value)) throw badRequest(`${label} debe ser una hora HH:MM`);
  return value;
}

/** '' (no time) or HH:MM. */
export function clockOrEmpty(value: unknown, label: string): string {
  if (value === undefined || value === null || value === '') return '';
  return clockValue(value, label);
}

/** 'YYYY', 'YYYY-MM' or 'YYYY-MM-DD'; the approximate forms are allowed. */
export function isBirthday(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (/^\d{4}$/.test(value)) return true;
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return true;
  return validDay(value);
}
