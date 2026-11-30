import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { router, protectedProcedure, verifiedRealtorProcedure } from "../trpc";
import { createPresignedUpload, UPLOAD_LIMITS } from "../lib/storage";
import { rateLimit } from "../lib/rateLimit";

export const uploadsRouter = router({
  presignListingMedia: verifiedRealtorProcedure
    .input(
      z.object({
        purpose: z.enum(["listing-photo", "listing-video", "listing-model"]),
        contentType: z.string(),
        contentLength: z.number().positive(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      try {
        return await createPresignedUpload({ ...input, realtorProfileId: (ctx as any).realtorProfileId });
      } catch (err) {
        throw new TRPCError({ code: "BAD_REQUEST", message: (err as Error).message });
      }
    }),

  presignVerificationDoc: protectedProcedure
    .input(z.object({ contentType: z.string(), contentLength: z.number().positive() }))
    .mutation(async ({ ctx, input }) => {
      try {
        return await createPresignedUpload({
          purpose: "verification-doc",
          contentType: input.contentType,
          contentLength: input.contentLength,
          realtorProfileId: ctx.userId!, // no realtorProfile exists yet at application time — key by userId instead
        });
      } catch (err) {
        throw new TRPCError({ code: "BAD_REQUEST", message: (err as Error).message });
      }
    }),

  presignSupportAttachment: protectedProcedure
    .input(z.object({ contentType: z.literal("application/pdf"), contentLength: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      if (ctx.userRole !== "BUYER") throw new TRPCError({ code: "FORBIDDEN", message: "Only buyer accounts can attach a PDF to a support request." });
      await rateLimit({ scope: "support-pdf-presign", identifier: ctx.userId!, limit: 5, windowSeconds: 3600 });
      try {
        return await createPresignedUpload({
          purpose: "support-attachment",
          contentType: input.contentType,
          contentLength: input.contentLength,
          realtorProfileId: ctx.userId!,
        });
      } catch (err) {
        throw new TRPCError({ code: "BAD_REQUEST", message: (err as Error).message });
      }
    }),

  limits: protectedProcedure.query(() => UPLOAD_LIMITS),
});
