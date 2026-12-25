import type { RequestHandler } from 'express';
import { z } from 'zod';
import { createHttpError } from '../middleware/error-handler';
import * as schema from '../validations/budget.validation';
import * as service from '../services/budget.service';

function parse<T>(validator: z.ZodType<T>, input: unknown) {
  const result = validator.safeParse(input);
  if (!result.success) {
    const { formErrors, fieldErrors } = z.flattenError(result.error);
    throw createHttpError('Invalid budget request', 400, {
      ...fieldErrors, ...(formErrors.length && { request: formErrors }),
    });
  }
  return result.data;
}

export const overview: RequestHandler = async (req, res) => {
  const { month } = parse(schema.overview(), req.query);
  res.json({ status: 'success', data: await service.overview(req.userId!, month) });
};

export const create = (kind: schema.BudgetKind): RequestHandler => async (req, res) => {
  parse(schema.empty, req.query);
  const input = kind === 'monthly' ? parse(schema.monthly(), req.body) : parse(schema.category(), req.body);
  const budget = await service.create(req.userId!, input);
  res.status(201).json({ status: 'success', data: { budget } });
};

export const update = (kind: schema.BudgetKind): RequestHandler => async (req, res) => {
  parse(schema.empty, req.query);
  const id = parse(schema.id, req.params.id);
  const { amount } = parse(schema.update, req.body);
  const budget = await service.update(req.userId!, kind, id, amount);
  res.json({ status: 'success', data: { budget } });
};

export const remove = (kind: schema.BudgetKind): RequestHandler => async (req, res) => {
  parse(schema.empty, req.query);
  const id = parse(schema.id, req.params.id);
  parse(schema.empty, req.body);
  await service.remove(req.userId!, kind, id);
  res.json({ status: 'success', data: { id } });
};
