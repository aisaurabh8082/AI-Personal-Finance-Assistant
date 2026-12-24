import bcrypt from 'bcrypt';
import { prisma } from '../config/prisma';
import { Prisma } from '../generated/prisma/client';
import { createHttpError } from '../middleware/error-handler';
import type { LoginInput, RegistrationInput } from '../validations/auth.validation';
import { signAccessToken } from './access-token';
import { randomBytes } from 'node:crypto';

const BCRYPT_SALT_ROUNDS = 12;
// Pay the same comparison cost for missing accounts. Generate once at startup.
const dummyHash = bcrypt.hashSync(randomBytes(32), BCRYPT_SALT_ROUNDS);

export async function loginUser({ email, password }: LoginInput) {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, fullName: true, passwordHash: true },
  });
  const matches = await bcrypt.compare(password, user?.passwordHash ?? dummyHash);
  if (!user || !matches) throw createHttpError('Invalid email or password', 401);

  const accessToken = signAccessToken(user.id);
  return { accessToken, user: { id: user.id, email: user.email, fullName: user.fullName } };
}

export async function getCurrentUser(id: string) {
  const user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, fullName: true, email: true },
  });
  if (!user) throw createHttpError('Authentication required', 401);
  return user;
}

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
