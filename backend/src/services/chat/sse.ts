import type { Response } from 'express';
import { z } from 'zod';

export const chatSseEventSchema = z.object({
  type: z.enum(['started','context_ready','tool_started','tool_completed','tool_failed','validating','message_delta','usage','completed','cancelled','error','heartbeat']),
  requestId: z.uuid(), sequence: z.number().int().positive(), data: z.record(z.string(), z.unknown()),
});
export type ChatSseEvent = z.infer<typeof chatSseEventSchema>;

export class ChatSseWriter {
  private sequence = 0;
  private terminal = false;
  constructor(private readonly res: Response, readonly requestId: string) {
    res.status(200).set({ 'Content-Type':'text/event-stream', 'Cache-Control':'no-cache, no-transform', 'X-Accel-Buffering':'no' });
    res.flushHeaders?.();
  }
  write(type: ChatSseEvent['type'], data: Record<string, unknown> = {}) {
    if (this.terminal && type !== 'heartbeat') return;
    if (['completed','cancelled','error'].includes(type)) this.terminal = true;
    const event = chatSseEventSchema.parse({ type, requestId:this.requestId, sequence:++this.sequence, data });
    this.res.write(`event: ${type}\ndata: ${JSON.stringify(event)}\n\n`);
  }
  heartbeat() { if (!this.terminal && !this.res.writableEnded) this.res.write(': heartbeat\n\n'); }
  get ended() { return this.terminal || this.res.writableEnded || this.res.destroyed; }
}
