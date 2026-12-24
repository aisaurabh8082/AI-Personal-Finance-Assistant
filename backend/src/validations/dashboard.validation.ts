import { z } from 'zod';
import { currentMonth } from '../utils/month';

export function dashboardQuerySchema(current = currentMonth()) {
  return z.strictObject({
    month: z.string().regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/, 'Expected YYYY-MM')
      .refine(value => value <= current, 'Future months are unavailable')
      .default(current),
  });
}
