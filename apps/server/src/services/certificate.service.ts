import { ApplicationError } from "../errors";
import type { AccountRepository } from "../types";
import { MAX_CERTIFICATE_BYTES, storedFilename, type ParsedMultipart } from "../utils/multipart";
import { validateCertificate } from "../utils/validateCertificate";

export function createCertificateService(repository: AccountRepository) {
  return {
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
  };
}

export type CertificateService = ReturnType<typeof createCertificateService>;
