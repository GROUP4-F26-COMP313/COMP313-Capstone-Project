import type { NextFunction, Request, Response } from "express";
import { ApplicationError } from "../errors";
import type { CertificateService } from "../services/certificate.service";
import type { AccountRecord } from "../types";
import { MultipartError, readMultipart } from "../utils/multipart";

export function createCertificateController(certificateService: CertificateService) {
  return {
    async submit(req: Request, res: Response, next: NextFunction) {
      try {
        const record = res.locals.account as AccountRecord;
        const form = await readMultipart(req);
        const id = Array.isArray(req.params.id) ? req.params.id[0] ?? "" : req.params.id;
        const saved = await certificateService.submit(record.user.id, id, form);
        res.status(201).json(saved);
      } catch (error) {
        next(error instanceof MultipartError
          ? new ApplicationError("VALIDATION_ERROR", error.message)
          : error);
      }
    },

    async review(req: Request, res: Response, next: NextFunction) {
    try {
          const account = res.locals.account as AccountRecord;

          const id = Array.isArray(req.params.id)
            ? req.params.id[0] ?? ""
            : req.params.id;

          const body = req.body as {
            decision?: unknown;
            cefr?: unknown;
            reason?: unknown;
          } | undefined;

          if (body?.decision !== "approved" && body?.decision !== "rejected") {
            throw new ApplicationError(
              "VALIDATION_ERROR",
              "Decision must be approved or rejected."
            );
          }

          const validLevels = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;

          const cefr =
            body.decision === "approved" &&
            typeof body.cefr === "string" &&
            validLevels.some((level) => level === body.cefr)
              ? (body.cefr as (typeof validLevels)[number])
              : null;

          if (body.decision === "approved" && !cefr) {
            throw new ApplicationError(
              "VALIDATION_ERROR",
              "Choose a CEFR level."
            );
          }

          if (body.reason !== undefined && typeof body.reason !== "string") {
            throw new ApplicationError(
              "VALIDATION_ERROR",
              "Rejection reason must be text."
            );
          }

          const reason =
            body.decision === "rejected"
              ? (body.reason as string | undefined)?.trim() || null
              : null;

          if (reason && reason.length > 500) {
            throw new ApplicationError(
              "VALIDATION_ERROR",
              "Rejection reason must be 500 characters or fewer."
            );
          }

        const saved = await certificateService.reviewSubmission(
          id,
          account.user.id,
          body.decision,
          cefr,
          reason
        );

        res.status(200).json(saved);
      } catch (error) {
        next(error);
      }
    },

    exams(req: Request, res: Response, next: NextFunction) {
      try {
        res.status(200).json({ exams: certificateService.listExams(req.query.language) });
      } catch (error) {
        next(error);
      }
    },

    async list(_req: Request, res: Response, next: NextFunction) {
      try {
        const submissions = await certificateService.listSubmissions();
        res.status(200).json(submissions);
      } catch (error) {
        next(error);
      }
    },
  };
}
