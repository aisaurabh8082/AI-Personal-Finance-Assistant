import * as ledger from '../services/contribution.service';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import { createHttpError } from '../middleware/error-handler';
import * as service from '../services/goal.service';
import * as schema from '../validations/goal.validation';

function parse<T>(validator: z.ZodType<T>, input: unknown) {
  const result = validator.safeParse(input);
  if (!result.success) {
    const { formErrors, fieldErrors } = z.flattenError(result.error);
    throw createHttpError('Invalid goal request', 400, {
      ...fieldErrors, ...(formErrors.length && { request: formErrors }),
    });
  }
  return result.data;
}

export const available: RequestHandler = async (req, res) => {
  parse(schema.empty, req.query);
  res.json({ status: 'success', data: await service.availableSavings(req.userId!) });
};

export const history: RequestHandler = async (req, res) => {
  const data = await ledger.history(req.userId!, parse(schema.id, req.params.id), parse(schema.history, req.query));
  res.json({ status: 'success', data });
};

export const postEntry = (type: 'CONTRIBUTION' | 'WITHDRAWAL'): RequestHandler => async (req, res) => {
  parse(schema.empty, req.query);
  const id = parse(schema.id, req.params.id);
  const key = parse(schema.key, req.get('Idempotency-Key'));
  const input = type === 'CONTRIBUTION' ? parse(schema.contribution, req.body) : parse(schema.withdrawal, req.body);
  const date = 'contributionDate' in input ? input.contributionDate
    : 'withdrawalDate' in input ? input.withdrawalDate : undefined;
  const data = await ledger.postEntry(req.userId!, id, type, { amount: input.amount, date, notes: input.notes }, key);
  res.status(201).json({ status: 'success', data });
};

export const list: RequestHandler = async (req, res) => {
  const data = await service.list(req.userId!, parse(schema.list, req.query));
  res.json({ status: 'success', data });
};

export const summary: RequestHandler = async (req, res) => {
  parse(schema.empty, req.query);
  res.json({ status: 'success', data: await service.summary(req.userId!) });
};

export const details: RequestHandler = async (req, res) => {
  parse(schema.empty, req.query);
  const goal = await service.details(req.userId!, parse(schema.id, req.params.id));
  res.json({ status: 'success', data: { goal } });
};

export const create: RequestHandler = async (req, res) => {
  parse(schema.empty, req.query);
  const goal = await service.create(req.userId!, parse(schema.create, req.body));
  res.status(201).json({ status: 'success', data: { goal } });
};

export const change = (action: 'update' | 'pause' | 'resume' | 'archive'): RequestHandler => async (req, res) => {
  parse(schema.empty, req.query);
  const id = parse(schema.id, req.params.id);
  if (action !== 'update') parse(schema.empty, req.body);
  const goal = await service.change(req.userId!, id, action === 'update' ? parse(schema.update, req.body) : action);
  res.json({ status: 'success', data: { goal } });
};
