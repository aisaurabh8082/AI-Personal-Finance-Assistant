import type { Request, Response } from 'express';
import { z } from 'zod';
import { createHttpError } from '../middleware/error-handler';
import * as schema from '../validations/category.validation';
import * as service from '../services/category.service';

function parse<T>(schema: z.ZodType<T>, input: unknown) {
  const result = schema.safeParse(input);
  if (!result.success) throw createHttpError('Invalid category request', 400, z.flattenError(result.error).fieldErrors);
  return result.data;
}

export async function list(req: Request, res: Response) {
  const categories = await service.listCategories(req.userId!, parse(schema.query, req.query));
  res.json({ status: 'success', data: { categories } });
}

export async function create(req: Request, res: Response) {
  const category = await service.createCategory(req.userId!, parse(schema.create, req.body));
  res.status(201).json({ status: 'success', data: { category } });
}

export async function update(req: Request, res: Response) {
  const category = await service.updateCategory(req.userId!, parse(z.uuid(), req.params.id), parse(schema.update, req.body));
  res.json({ status: 'success', data: { category } });
}

export function archive(isArchived: boolean) {
  return async (req: Request, res: Response) => {
    parse(z.strictObject({}), req.body);
    const category = await service.archiveCategory(req.userId!, parse(z.uuid(), req.params.id), isArchived);
    res.json({ status: 'success', data: { category } });
  };
}
