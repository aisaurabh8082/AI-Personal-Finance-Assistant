import bcrypt from 'bcrypt';
import { prisma } from '../config/prisma';
import { Prisma } from '../generated/prisma/client';
import { createHttpError } from '../middleware/error-handler';
import type { RegistrationInput } from '../validations/auth.validation';

const BCRYPT_SALT_ROUNDS = 12;

function duplicateEmail() {
  return createHttpError('Email is already registered', 409);
}

export async function registerUser({ fullName, email, mobile, password }: RegistrationInput) {
  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) throw duplicateEmail();

  const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
  try {
    return await prisma.user.create({
      data: { fullName, email, mobile, passwordHash, termsAcceptedAt: new Date() },
      select: { id: true, fullName: true, email: true, mobile: true, createdAt: true },
    });
  } catch (error) {
    // A concurrent registration can claim this email after the initial lookup.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
        throw duplicateEmail();
      }
    }
    throw error;
  }
}
