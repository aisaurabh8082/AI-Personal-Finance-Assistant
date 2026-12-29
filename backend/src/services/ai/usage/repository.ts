import { reserve, settle, type Plan } from '../controls/budget';
import type { AIErrorCode } from '../errors';
import { prisma } from '../../../config/prisma';
import type { Prisma } from '../../../generated/prisma/client';

export const usageRepository = {
  begin(data: Prisma.AIRequestRecordUncheckedCreateInput) {
    return prisma.aIRequestRecord.create({ data });
  },
  start(requestId: string, provider: string, number: number, plan: Plan) {
    return prisma.$transaction(async tx=>{
      await reserve(tx,requestId,plan);
      return tx.aIAttempt.create({ data: { requestId, provider, number } });
    });
  },
  startReserved(requestId: string, provider: string, number: number) {
    return prisma.aIAttempt.create({ data: { requestId, provider, number } });
  },
  finishAttempt(id: string, data: Prisma.AIAttemptUpdateInput) {
    return prisma.aIAttempt.update({ where: { id, status: 'pending' }, data });
  },
  async finishUnattempted(id: string, data: Prisma.AIRequestRecordUpdateInput) {
    await prisma.$transaction(async tx=>{
      const attempt=await tx.aIAttempt.findFirst({where:{requestId:id},select:{id:true}});
      if(attempt)throw new Error('Cannot release a reservation after an attempt was recorded.');
      await tx.aIReservation.deleteMany({where:{requestId:id}});
      await tx.aILease.deleteMany({where:{owner:id}});
      await tx.aICircuit.updateMany({where:{trial:id},data:{trial:null}});
      await tx.aIRequestRecord.update({where:{id,status:'pending'},data});
    });
  },
  async finish(id: string, data: Prisma.AIRequestRecordUpdateInput,
    attempt?: { id: string; data: Prisma.AIAttemptUpdateInput; retry: boolean; retryAfter: number|undefined }) {
    // Guard transitions and commit the terminal attempt and request together.
    const terminal = prisma.aIRequestRecord.update({ where: { id, status: 'pending' }, data });
    if (!attempt) {
      await terminal;
      return;
    }
    const record = prisma.aIAttempt.update({ where: { id: attempt.id, status: 'pending' }, data: attempt.data });
    if (attempt.retry) await record;
    else await prisma.$transaction(async tx=>{
      await tx.aIAttempt.update({where:{id:attempt.id,status:'pending'},data:attempt.data});
      await settle(tx,id,data.errorCode as AIErrorCode|undefined,attempt.retryAfter);
      await tx.aIRequestRecord.update({where:{id,status:'pending'},data});
    });
  },
};
