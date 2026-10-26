import { ApplicationError } from "../errors";
import type { AccountRepository } from "../types";
import { examsFor } from "../utils/cefrModule";
import { isLanguageTag } from "../utils/languages";
import { MAX_CERTIFICATE_BYTES, storedFilename, type ParsedMultipart } from "../utils/multipart";
import { validateCertificate } from "../utils/validateCertificate";

export function createCertificateService(repository: AccountRepository) {
  return {
    // The exams a learner can upload for a language, built from the test templates.
    listExams(language: unknown) {
      if (language === undefined) {
        return examsFor();
      }
      if (typeof language !== "string" || !isLanguageTag(language)) {
        throw new ApplicationError("VALIDATION_ERROR", "Unknown language.");
      }
      return examsFor(language);
    },

    async submit(userId: string, proficientLanguageId: string, form: ParsedMultipart) {
      const language = await repository.findProficientLanguage(proficientLanguageId);
      if (!language || language.user_id !== userId) {
        throw new ApplicationError("NOT_FOUND", "Proficient language not found.");
      }
      const parsed = validateCertificate(form.fields.get("exam"), form.fields.get("scores"));
      if (!parsed.ok) {
        throw new ApplicationError("VALIDATION_ERROR", parsed.message);
      }
      const filename = form.file ? storedFilename(form.file.filename) : "";
      if (!form.file || !filename) {
        throw new ApplicationError("VALIDATION_ERROR", "A certificate file is required.");
      }
      if (form.file.data.length > MAX_CERTIFICATE_BYTES) {
        throw new ApplicationError("VALIDATION_ERROR", "Certificate file must be at most 2 MB.");
      }
      // Preserve the existing metadata-only submission; no blob store is configured.
      const saved = await repository.createCertificateSubmission({
        userId,
        proficientLanguageId: language.id,
        exam: parsed.exam,
        scores: parsed.scores,
        originalFilename: filename,
        mediaType: form.file.mediaType,
        sizeBytes: form.file.data.length,
        moduleResult: parsed.moduleResult,
      });
      if (!saved) {
        throw new ApplicationError("NOT_FOUND", "Proficient language not found.");
      }
      return saved;
    },

    async listSubmissions() {
      return repository.listCertificateSubmissions();
    },

    async reviewSubmission(
      submissionId: string,
      adminId: string,
      decision: "approved" | "rejected",
      cefr: import("../utils/languages").CefrLevel | null,
      reason: string | null
    ) {
      const updated = await repository.reviewCertificateSubmission(
        submissionId,
        adminId,
        decision,
        cefr,
        reason
      );

      if (!updated) {
        throw new ApplicationError(
          "CONFLICT",
          "Submission is not pending or cannot be reviewed."
        );
      }

      return updated;
    },
  };
}

export type CertificateService = ReturnType<typeof createCertificateService>;
