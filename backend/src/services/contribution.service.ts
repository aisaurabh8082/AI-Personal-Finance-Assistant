import { recordMilestones } from './goal-milestones';
import { createHash } from 'node:crypto';
import { prisma } from '../config/prisma';
import type { GoalContributionType, Prisma } from '../generated/prisma/client';
import { createHttpError } from '../middleware/error-handler';
import { Decimal } from '../utils/financial-summary';
import { goalView } from '../utils/goal';
import { currentDate } from '../utils/month';
import type { HistoryQuery } from '../validations/goal.validation';
import { withFinancialLock } from './financial-lock';
import { availableSavings, load } from './goal.service';
import { appendEntry, entryView } from './ledger-entry';

function conflict(code: string, message: string): never {
  throw createHttpError(message, 409, { code: [code] });
}

export function postEntry(userId: string, goalId: string, type: GoalContributionType,
  input: { amount: string, date: string | undefined, notes: string | undefined }, key?: string) {
  return withFinancialLock(userId, async tx => {
    const amount = new Decimal(input.amount);
    const notes = input.notes ?? null;
    // An omitted date stays omitted in the fingerprint, including across midnight retries.
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([goalId, type, amount.toFixed(2), input.date ?? null, notes])).digest('hex');
    if (key) {
      const receipt = await tx.goalReceipt.findUnique({ where: { userId_key: { userId, key } } });
      if (receipt) {
        if (receipt.fingerprint !== fingerprint) conflict('IDEMPOTENCY_CONFLICT', 'Key already used for another request.');
        return receipt.response;
      }
    }
    const { row, allocated } = await load(tx, userId, goalId);
    const today = currentDate();
    const day = input.date ?? today;
    if (day > today || day < currentDate(row.createdAt)) {
      throw createHttpError('Date must be between goal creation and today.', 400);
    }
    const view = goalView(row, allocated, today);
    if (view.effectiveStatus === 'ARCHIVED') conflict('GOAL_ARCHIVED', 'Archived goals cannot be changed.');
    if (type === 'CONTRIBUTION') {
      if (view.effectiveStatus === 'PAUSED') conflict('GOAL_PAUSED', 'Resume the goal before contributing.');
      if (view.effectiveStatus === 'COMPLETED') conflict('GOAL_COMPLETED', 'Goal already completed.');
      if (amount.gt(view.remainingAmount)) conflict('CONTRIBUTION_EXCEEDS_TARGET', 'Contribution exceeds remaining target.');
      const available = await availableSavings(userId, tx, today);
      if (amount.gt(available.unallocatedSavings)) conflict('INSUFFICIENT_AVAILABLE_SAVINGS', 'Insufficient unallocated savings.');
    } else if (amount.gt(allocated)) {
      conflict('INSUFFICIENT_ALLOCATED_SAVINGS', 'Withdrawal exceeds allocated savings.');
    }

    const entry = await appendEntry(tx, userId, goalId, type, amount, day, notes);
    const net = type === 'CONTRIBUTION' ? allocated.plus(amount) : allocated.minus(amount);
    if (type === 'CONTRIBUTION') await recordMilestones(tx, row, net, row.targetAmount, allocated);
    const result = {
      [type === 'CONTRIBUTION' ? 'contribution' : 'withdrawal']: entry,
      goal: goalView(row, net, today), availableSavings: await availableSavings(userId, tx, today),
    };
    if (key) {
      const response: Prisma.InputJsonObject = JSON.parse(JSON.stringify(result));
      await tx.goalReceipt.create({ data: { userId, key, fingerprint, entryId: entry.id, response } });
    }
    return result;
  });
}

export function history(userId: string, goalId: string, q: HistoryQuery) {
  return prisma.$transaction(async tx => {
    const goal = await tx.financialGoal.findFirst({ where: { userId, id: goalId }, select: { id: true } });
    if (!goal) throw createHttpError('Goal not found', 404);
    const { page, limit, sortOrder } = q;
    const where = { userId, goalId, ...(q.type && { type: q.type }), contributionDate: {
      ...(q.startDate && { gte: new Date(q.startDate) }), ...(q.endDate && { lte: new Date(q.endDate) }),
    } };
    const totalRecords = await tx.goalContribution.count({ where });
    const rows = await tx.goalContribution.findMany({ where, take: limit, skip: (page - 1) * limit,
      orderBy: [{ contributionDate: sortOrder }, { createdAt: sortOrder }, { id: sortOrder }] });
    const totalPages = Math.ceil(totalRecords / limit);
    return { contributions: rows.map(entryView), pagination: { currentPage: page, pageSize: limit,
      totalRecords, totalPages, hasNextPage: page < totalPages, hasPreviousPage: page > 1 && totalRecords > 0 } };
  }, { isolationLevel: 'RepeatableRead' });
}
