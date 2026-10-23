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
  };
}
