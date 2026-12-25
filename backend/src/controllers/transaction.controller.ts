import type { Request, Response } from 'express';
import { z } from 'zod';
import { createHttpError } from '../middleware/error-handler';
import * as schema from '../validations/transaction.validation';
import * as service from '../services/transaction.service';

function parse<T>(validator: z.ZodType<T>, input: unknown) {
  const result = validator.safeParse(input);
  if (!result.success) {
    const { formErrors, fieldErrors } = z.flattenError(result.error);
    throw createHttpError('Invalid transaction request', 400, {
      ...fieldErrors, ...(formErrors.length && { request: formErrors }),
    });
  }
  return result.data;
}

export async function create(req: Request, res: Response) {
  const transaction = await service.create(req.userId!, parse(schema.create, req.body));
  res.status(201).json({ status: 'success', data: { transaction } });
}

export async function list(req: Request, res: Response) {
  const query = parse(schema.listQuery, req.query);
  res.json({ status: 'success', data: await service.list(req.userId!, query) });
}

export async function summary(req: Request, res: Response) {
  const scope = parse(schema.summaryQuery, req.query);
  res.json({ status: 'success', data: await service.summary(req.userId!, scope) });
}

export async function details(req: Request, res: Response) {
  const transaction = await service.details(req.userId!, parse(schema.id, req.params.id));
  res.json({ status: 'success', data: { transaction } });
}

export async function update(req: Request, res: Response) {
  const transaction = await service.update(req.userId!, parse(schema.id, req.params.id), parse(schema.update, req.body));
  res.json({ status: 'success', data: { transaction } });
}

export async function remove(req: Request, res: Response) {
  const id = parse(schema.id, req.params.id);
  parse(z.strictObject({}), req.body);
  await service.remove(req.userId!, id);
  res.json({ status: 'success', data: { id } });
}
