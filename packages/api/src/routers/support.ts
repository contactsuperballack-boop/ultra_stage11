import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { router, protectedProcedure, adminProcedure } from "../trpc";
import { rateLimit } from "../lib/rateLimit";
import { generateSupportAttachmentReadUrl, inspectSupportAttachment, UPLOAD_LIMITS } from "../lib/storage";

export const supportRouter = router({
  create: protectedProcedure.input(z.object({
    subject: z.string().trim().min(5).max(160),
    description: z.string().trim().min(10).max(5000),
    category: z.enum(["ACCOUNT", "LISTING", "PAYMENT", "INSPECTION", "HOME_SERVICES", "SAFETY_OR_FRAUD", "OTHER"]).default("OTHER"),
    attachmentKey: z.string().max(512).regex(/^support-attachment\//).optional(),
    attachmentName: z.string().trim().min(1).max(255).optional(),
    attachmentSize: z.number().int().positive().max(10 * 1024 * 1024).optional(),
  }).superRefine((value, ctx) => {
    const hasAny = Boolean(value.attachmentKey || value.attachmentName || value.attachmentSize);
    const hasAll = Boolean(value.attachmentKey && value.attachmentName && value.attachmentSize);
    if (hasAny && !hasAll) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Provide the PDF key, filename and size together." });
  })).mutation(async ({ ctx, input }) => {
    await rateLimit({ scope: "support-ticket-create", identifier: ctx.userId!, limit: 3, windowSeconds: 3600 });
    const { attachmentKey, attachmentName, attachmentSize: claimedSize, ...ticketInput } = input;
    let attachmentSize = claimedSize;
    if (attachmentKey) {
      if (ctx.userRole !== "BUYER" || !attachmentKey.startsWith(`support-attachment/${ctx.userId}/`) || !attachmentName?.toLowerCase().endsWith(".pdf")) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "The support attachment is invalid or does not belong to this buyer." });
      }
      // Never trust the client's claim: confirm the upload completed and is really a PDF within the limit.
      let stored;
      try {
        stored = await inspectSupportAttachment(attachmentKey);
      } catch {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "We couldn't verify the attachment just now. Please try again." });
      }
      if (!stored || !stored.isPdf || stored.contentType !== "application/pdf" || stored.size <= 0 || stored.size > UPLOAD_LIMITS.MAX_SUPPORT_PDF_BYTES) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "The PDF upload didn't complete or isn't a valid PDF. Please attach it again." });
      }
      attachmentSize = stored.size;
    }
    return ctx.db.supportTicket.create({
    data: { ...ticketInput, requesterId: ctx.userId!, ...(attachmentKey && { attachmentKey, attachmentName, attachmentSize }) },
    select: { id: true, subject: true, status: true, priority: true, category: true, createdAt: true, attachmentName: true },
    });
  }),

  mine: protectedProcedure.query(async ({ ctx }) => ctx.db.supportTicket.findMany({
    where: { requesterId: ctx.userId! }, orderBy: { updatedAt: "desc" }, take: 50,
    select: { id: true, subject: true, category: true, priority: true, status: true, createdAt: true, updatedAt: true,
      attachmentName: true, attachmentSize: true,
      messages: { where: { internal: false }, orderBy: { createdAt: "asc" }, select: { id: true, authorId: true, body: true, createdAt: true } } },
  })),

  adminAttachmentUrl: adminProcedure.input(z.object({ ticketId: z.string() })).mutation(async ({ ctx, input }) => {
    const ticket = await ctx.db.supportTicket.findUnique({ where: { id: input.ticketId }, select: { id: true, attachmentKey: true } });
    if (!ticket?.attachmentKey) throw new TRPCError({ code: "NOT_FOUND", message: "No attachment is available." });
    const url = await generateSupportAttachmentReadUrl(ticket.attachmentKey);
    // Buyer documents are sensitive: record who asked for access, and when.
    await ctx.db.adminAuditLog.create({ data: { actorUserId: ctx.userId!, action: "SUPPORT_ATTACHMENT_ACCESSED", targetType: "SupportTicket", targetId: ticket.id } });
    return { url, expiresInSeconds: 300 };
  }),

  reply: protectedProcedure.input(z.object({ ticketId: z.string(), body: z.string().trim().min(1).max(5000) })).mutation(async ({ ctx, input }) => {
    const ticket = await ctx.db.supportTicket.findFirst({ where: { id: input.ticketId, requesterId: ctx.userId! } });
    if (!ticket) throw new TRPCError({ code: "NOT_FOUND", message: "Support ticket not found." });
    if (["RESOLVED", "CLOSED"].includes(ticket.status)) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This ticket is closed. Open a new ticket if you still need help." });
    await rateLimit({ scope: "support-ticket-reply", identifier: ctx.userId!, limit: 15, windowSeconds: 600 });
    return ctx.db.$transaction(async (tx) => {
      const message = await tx.supportTicketMessage.create({ data: { ticketId: ticket.id, authorId: ctx.userId!, body: input.body } });
      await tx.supportTicket.update({ where: { id: ticket.id }, data: { status: "OPEN" } });
      return message;
    });
  }),
});
