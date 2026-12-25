import { z } from 'zod';
import { prisma } from '../config/prisma';

export const preferences = z.strictObject({
  goalMilestoneNotificationsEnabled: z.boolean(),
  goalMilestoneSoundEnabled: z.boolean(),
  goalDeadlineNotificationsEnabled: z.boolean(),
  goalDeadlineSoundEnabled: z.boolean(),
  goalShortfallNotificationsEnabled: z.boolean(),
  soundEnabled: z.boolean(), warningSoundEnabled: z.boolean(), criticalSoundEnabled: z.boolean(),
  toastEnabled: z.boolean(), volume: z.int().min(0).max(100),
});
type Preferences = z.infer<typeof preferences>;
const defaults: Preferences = {
  goalMilestoneNotificationsEnabled: true,
  goalMilestoneSoundEnabled: true,
  goalDeadlineNotificationsEnabled: true,
  goalDeadlineSoundEnabled: false,
  goalShortfallNotificationsEnabled: true,
  soundEnabled: false, warningSoundEnabled: true, criticalSoundEnabled: true, toastEnabled: true, volume: 60,
};
const select = {
  goalMilestoneNotificationsEnabled: true,
  goalMilestoneSoundEnabled: true,
  goalDeadlineNotificationsEnabled: true,
  goalDeadlineSoundEnabled: true,
  goalShortfallNotificationsEnabled: true,
  soundEnabled: true, warningSoundEnabled: true, criticalSoundEnabled: true, toastEnabled: true, volume: true,
} as const;

export async function read(userId: string) {
  return await prisma.notificationPreference.findUnique({ where: { userId }, select }) ?? defaults;
}

export const patch = preferences.partial().refine(body => Object.keys(body).length > 0, 'Choose at least one preference');

export function save(userId: string, input: z.infer<typeof patch>) {
  const changes = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)) as Partial<Preferences>;
  return prisma.notificationPreference.upsert({
    where: { userId }, create: { ...changes, userId }, update: changes, select,
  });
}
