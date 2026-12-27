import { Router } from 'express';
import { prisma } from '../config/prisma';
import { PublicApiError } from '../middleware/error-handler';
import { report } from '../services/ai/usage/analytics';

const router = Router();
for (const kind of ['summary','trends','features','models','history'] as const) {
  router.get('/' + kind, async (req,res) => {
    res.json({ status: 'success', data: await report(req.userId!, req.query, kind) });
  });
}
router.get('/pricing', async (req,res) => {
  if (Object.keys(req.query).length) throw new PublicApiError(400,'INVALID_USAGE_FILTER','No parameters expected.');
  const now = new Date();
  const data = await prisma.aIPrice.findMany({ where: { starts: { lte: now }, OR: [{ ends: null }, { ends: { gt: now } }] },
    select: { provider:true, model:true, version:true, currency:true, dimension:true, starts:true, ends:true,
      input:true, cached:true, output:true, fx:true, fxDate:true }, orderBy: [{provider:'asc'},{model:'asc'}] });
  res.json({ status: 'success', data });
});
export default router;
