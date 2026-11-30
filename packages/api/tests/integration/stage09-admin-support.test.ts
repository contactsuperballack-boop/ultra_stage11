import { describe, test, expect, beforeEach, vi } from "vitest";
import { db } from "@ultra/db";
import { resetDatabase } from "./setup";
import { createAuthedCaller } from "./testHelpers";

// Object storage is not available in the test database environment. The stand-in mirrors what the real
// inspection returns: a missing object, an object that is not really a PDF, or a good 2 KB PDF.
vi.mock("../../src/lib/storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/storage")>();
  return {
    ...actual,
    inspectSupportAttachment: vi.fn(async (key: string) => {
      if (key.endsWith("missing.pdf")) return null;
      if (key.endsWith("notpdf.pdf")) return { size: 1024, contentType: "application/pdf", isPdf: false };
      return { size: 2048, contentType: "application/pdf", isPdf: true };
    }),
  };
});

describe("Stage 09 admin operations and support (integration — requires real DATABASE_URL)", () => {
  beforeEach(async () => { await resetDatabase(); });

  test("customers can create and view only their own support tickets", async () => {
    const { caller: customer } = await createAuthedCaller({ role: "BUYER", phone: "+2348067090001" });
    const { caller: other } = await createAuthedCaller({ role: "BUYER", phone: "+2348067090002" });
    const ticket = await customer.support.create({ subject: "Payment confirmation missing", description: "I completed a payment but the transaction is still pending in my account.", category: "PAYMENT" });
    expect(ticket.status).toBe("OPEN");
    expect((await customer.support.mine()).map((t) => t.id)).toContain(ticket.id);
    expect(await other.support.mine()).toHaveLength(0);
    await expect(other.support.reply({ ticketId: ticket.id, body: "Please help me." })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  test("admins can triage, reply and audit a support ticket", async () => {
    const { caller: customer } = await createAuthedCaller({ role: "BUYER", phone: "+2348067090011" });
    const { caller: admin, user: adminUser } = await createAuthedCaller({ role: "ADMIN", phone: "+2348067090012" });
    const ticket = await customer.support.create({ subject: "Unable to book inspection", description: "The inspection request form fails after I choose a date.", category: "INSPECTION" });
    const updated = await admin.admin.updateSupportTicket({ ticketId: ticket.id, status: "IN_PROGRESS", priority: "HIGH", assignedAdminId: adminUser.id, reply: "We are reviewing the booking issue.", internalNote: "Reproduced in Chrome; route to web team." });
    expect(updated.status).toBe("IN_PROGRESS");
    const queue = await admin.admin.supportQueue({ status: "IN_PROGRESS" });
    expect(queue.items[0]?.id).toBe(ticket.id);
    expect(queue.items[0]?.messages.some((m) => m.body.includes("reviewing"))).toBe(true);
    expect(queue.items[0]?.messages.some((m) => m.internal && m.body.includes("Reproduced"))).toBe(true);
    expect((await customer.support.mine())[0]?.messages.some((m) => m.body.includes("Reproduced"))).toBe(false);
    expect(await db.adminAuditLog.count({ where: { targetType: "SupportTicket", targetId: ticket.id, action: "SUPPORT_TICKET_UPDATED" } })).toBe(1);
    expect((await customer.support.mine())[0]?.messages.some((m) => m.body.includes("reviewing"))).toBe(true);
  });


  test("buyer support tickets can include an owner-scoped private PDF key", async () => {
    const { caller: buyer, user } = await createAuthedCaller({ role: "BUYER", phone: "+2348067090041" });
    const ticket = await buyer.support.create({
      subject: "Please review this document",
      description: "I am attaching a supporting document for the support team to review.",
      category: "OTHER",
      attachmentKey: `support-attachment/${user.id}/sample.pdf`,
      attachmentName: "supporting-document.pdf",
      attachmentSize: 1024,
    });
    expect(ticket.attachmentName).toBe("supporting-document.pdf");
    expect((await buyer.support.mine())[0]?.attachmentName).toBe("supporting-document.pdf");
    // The stored size is authoritative; the client's claim of 1024 is ignored.
    expect((await db.supportTicket.findUniqueOrThrow({ where: { id: ticket.id } })).attachmentSize).toBe(2048);
  });

  test("a support attachment whose upload never completed, or that is not really a PDF, is rejected", async () => {
    const { caller: buyer, user } = await createAuthedCaller({ role: "BUYER", phone: "+2348067090043" });
    const base = { subject: "Please review this document", description: "I am attaching a supporting document for the support team to review.", attachmentName: "doc.pdf", attachmentSize: 1024 };
    await expect(buyer.support.create({ ...base, attachmentKey: `support-attachment/${user.id}/missing.pdf` })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(buyer.support.create({ ...base, attachmentKey: `support-attachment/${user.id}/notpdf.pdf` })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(await db.supportTicket.count({ where: { requesterId: user.id } })).toBe(0);
  });

  test("admin attachment access is logged and only admins can request it", async () => {
    const { caller: buyer, user } = await createAuthedCaller({ role: "BUYER", phone: "+2348067090044" });
    const ticket = await buyer.support.create({ subject: "Please review this document", description: "I am attaching a supporting document for the support team to review.", attachmentKey: `support-attachment/${user.id}/ok.pdf`, attachmentName: "ok.pdf", attachmentSize: 2048 });
    await expect(buyer.support.adminAttachmentUrl({ ticketId: ticket.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const { caller: admin, user: adminUser } = await createAuthedCaller({ role: "ADMIN", phone: "+2348067090045" });
    const result = await admin.support.adminAttachmentUrl({ ticketId: ticket.id });
    expect(result.url).toContain("support-attachment");
    expect(await db.adminAuditLog.count({ where: { action: "SUPPORT_ATTACHMENT_ACCESSED", actorUserId: adminUser.id, targetId: ticket.id } })).toBe(1);
  });

  test("buyers cannot attach another user's support PDF key", async () => {
    const { caller: buyer } = await createAuthedCaller({ role: "BUYER", phone: "+2348067090042" });
    await expect(buyer.support.create({
      subject: "Foreign document",
      description: "This request attempts to attach another user's document.",
      attachmentKey: "support-attachment/another-user/sample.pdf",
      attachmentName: "foreign.pdf",
      attachmentSize: 1024,
    })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  test("buyers cannot access admin analytics or support queue", async () => {
    const { caller } = await createAuthedCaller({ role: "BUYER", phone: "+2348067090021" });
    await expect(caller.admin.operationsOverview()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.admin.supportQueue()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
