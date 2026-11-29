import { randomUUID } from "crypto";
import type { Pool, PoolClient, QueryResultRow } from "pg";
import { AccountConflictError, type AccountConflictField } from "../errors";
import { applyAbusiveReporter, applyFiledReport, reverseFiledReport } from "../utils/misconductRules";
import type {
  AccountRecord,
  AccountRepository,
  AdminCertificateSubmission,
  CertificateSubmission,
  NewAccountInput,
  NewCertificateInput,
  ProfileInput,
  UserRecord,
  UserRole,
} from "../types";

interface UserRow extends QueryResultRow {
  id: string;
  email: string | null;
  username: string | null;
  password_hash: string | null;
  google_subject: string | null;
  display_name: string;
  role: string;
  created_at: Date | string;
}

interface ProfileRow extends QueryResultRow {
  native_language: string | null;
  introduction: string;
  weight: number;
  consecutive_misconduct_reports: number;
  warning_gate_open: boolean;
  banned_until: Date | string | null;
  guidelines_version_accepted: number | null;
  guidelines_accepted_at: Date | string | null;
}

interface ProficientRow extends QueryResultRow {
  id: string;
  language: string;
  claimed_cefr: string;
  verified: boolean;
  verified_cefr: string | null;
}

interface TargetRow extends QueryResultRow {
  language: string;
}

const USER_COLUMNS =
  "id, email, username, password_hash, google_subject, display_name, role, created_at";

export function createPostgresRepository(pool: Pool): AccountRepository {
  const repository: AccountRepository = {
    async findUserByEmail(email) {
      const result = await pool.query<UserRow>(
        `SELECT ${USER_COLUMNS} FROM users WHERE lower(email) = $1`,
        [email.trim().toLowerCase()],
      );
      return result.rows[0] ? mapUser(result.rows[0]) : null;
    },

    async findUserByUsername(username) {
      const result = await pool.query<UserRow>(
        `SELECT ${USER_COLUMNS} FROM users WHERE lower(username) = lower($1)`,
        [username.trim()],
      );
      return result.rows[0] ? mapUser(result.rows[0]) : null;
    },

    async findUserByGoogleSubject(subject) {
      const result = await pool.query<UserRow>(
        `SELECT ${USER_COLUMNS} FROM users WHERE google_subject = $1`,
        [subject],
      );
      return result.rows[0] ? mapUser(result.rows[0]) : null;
    },

    async createUserWithShell(input: NewAccountInput) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const userId = randomUUID();
        const createdAt = new Date().toISOString();
        await client.query(
          `INSERT INTO users (
             id, email, username, password_hash, google_subject, display_name, role, created_at
           ) VALUES ($1, $2, $3, $4, $5, $6, 'learner', $7)`,
          [
            userId,
            input.email.trim().toLowerCase(),
            input.username,
            input.passwordHash,
            input.googleSubject,
            input.displayName,
            createdAt,
          ],
        );
        await client.query(
          `INSERT INTO profiles (
             user_id, native_language, introduction, weight,
             consecutive_misconduct_reports, warning_gate_open,
             banned_until, guidelines_version_accepted
           ) VALUES ($1, NULL, '', 75, 0, FALSE, NULL, NULL)`,
          [userId],
        );
        await client.query("COMMIT");
        const created = await repository.getByUserId(userId);
        if (!created) {
          throw new Error("User was not stored.");
        }
        return created;
      } catch (error) {
        await client.query("ROLLBACK");
        const field = conflictField(error);
        if (field) {
          throw new AccountConflictError(field);
        }
        throw error;
      } finally {
        client.release();
      }
    },

    async attachGoogleSubject(userId, googleSubject) {
      try {
        await pool.query(
          `UPDATE users
           SET google_subject = $2
           WHERE id = $1 AND google_subject IS NULL`,
          [userId, googleSubject],
        );
      } catch (error) {
        if (!conflictField(error)) {
          throw error;
        }
      }
      return repository.getByUserId(userId);
    },

    async setUsername(userId, username) {
      try {
        const updated = await pool.query(
          `UPDATE users
           SET username = $2, display_name = $2
           WHERE id = $1 AND username IS NULL`,
          [userId, username],
        );
        if (updated.rowCount === 0) {
          const current = await repository.getByUserId(userId);
          if (!current) {
            return null;
          }
          throw new AccountConflictError("username", "already_set");
        }
      } catch (error) {
        if (error instanceof AccountConflictError) {
          throw error;
        }
        const field = conflictField(error);
        if (field) {
          throw new AccountConflictError(field);
        }
        throw error;
      }
      return repository.getByUserId(userId);
    },

    async acceptGuidelines(userId, version) {
      await pool.query(
        `UPDATE profiles
         SET guidelines_version_accepted = $2,
             guidelines_accepted_at = now(),
             warning_gate_open = FALSE
         WHERE user_id = $1`,
        [userId, version],
      );
      return repository.getByUserId(userId);
    },

    async applyWeightDelta(userId, delta) {
      if (!Number.isSafeInteger(delta)) {
        return null;
      }
      await pool.query(
        `UPDATE profiles
         SET weight = LEAST(100, GREATEST(0, weight + $2))
         WHERE user_id = $1`,
        [userId, Math.max(-100, Math.min(100, delta))],
      );
      return repository.getByUserId(userId);
    },

    async recordMisconductReport(userId, at, reverseGoodSession) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const locked = await client.query<{
          weight: number;
          consecutive_misconduct_reports: number;
          warning_gate_open: boolean;
          banned_until: Date | string | null;
          guidelines_version_accepted: number | null;
          guidelines_accepted_at: Date | string | null;
        }>(
          `SELECT weight, consecutive_misconduct_reports, warning_gate_open, banned_until,
                  guidelines_version_accepted, guidelines_accepted_at
           FROM profiles WHERE user_id = $1 FOR UPDATE`,
          [userId],
        );
        const row = locked.rows[0];
        if (!row) {
          await client.query("ROLLBACK");
          return null;
        }
        const next = applyFiledReport({
          weight: Number(row.weight),
          misconduct_count: Number(row.consecutive_misconduct_reports),
          warning_gate_open: row.warning_gate_open,
          banned_until: row.banned_until ? new Date(row.banned_until).toISOString() : null,
          guidelines_version_accepted: row.guidelines_version_accepted,
          guidelines_accepted_at: row.guidelines_accepted_at ? new Date(row.guidelines_accepted_at).toISOString() : null,
        }, at, reverseGoodSession);
        const updated = await client.query<{ warning_gate_open: boolean }>(
          `UPDATE profiles
           SET weight = $2,
               consecutive_misconduct_reports = $3,
               warning_gate_open = $4,
               banned_until = $5,
               guidelines_version_accepted = $6,
               guidelines_accepted_at = $7
           WHERE user_id = $1
           RETURNING warning_gate_open`,
          [
            userId,
            next.state.weight,
            next.state.misconduct_count,
            next.state.warning_gate_open,
            next.state.banned_until,
            next.state.guidelines_version_accepted,
            next.state.guidelines_accepted_at,
          ],
        );
        next.consequence.warning_gate_open = updated.rows[0].warning_gate_open;
        await client.query("COMMIT");
        return next.consequence;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

    async markAbusiveReporter(userId) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const locked = await client.query<{ weight: number; consecutive_misconduct_reports: number }>(
          `SELECT weight, consecutive_misconduct_reports
           FROM profiles WHERE user_id = $1 FOR UPDATE`,
          [userId],
        );
        const row = locked.rows[0];
        if (!row) {
          await client.query("ROLLBACK");
          return null;
        }
        const count = Number(row.consecutive_misconduct_reports);
        const currentWeight = Number(row.weight);
        const next = applyAbusiveReporter({
          weight: currentWeight,
          misconduct_count: count,
          warning_gate_open: true,
          banned_until: null,
          guidelines_version_accepted: null,
          guidelines_accepted_at: null,
        });
        if (next.weight > currentWeight || next.misconduct_count !== count) {
          throw new Error("An abusive-reporter action must not raise the weight or change the misconduct count.");
        }
        await client.query(
          `UPDATE profiles
           SET weight = $2,
               warning_gate_open = TRUE,
               guidelines_version_accepted = NULL,
               guidelines_accepted_at = NULL
           WHERE user_id = $1`,
          [userId, next.weight],
        );
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
      return repository.getByUserId(userId);
    },

    async reverseMisconductReport(userId, filed) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const locked = await client.query<{
          weight: number;
          consecutive_misconduct_reports: number;
          warning_gate_open: boolean;
          banned_until: Date | string | null;
          guidelines_version_accepted: number | null;
          guidelines_accepted_at: Date | string | null;
        }>(
          `SELECT weight, consecutive_misconduct_reports, warning_gate_open, banned_until,
                  guidelines_version_accepted, guidelines_accepted_at
           FROM profiles WHERE user_id = $1 FOR UPDATE`,
          [userId],
        );
        const row = locked.rows[0];
        if (!row) {
          await client.query("ROLLBACK");
          return null;
        }
        const next = reverseFiledReport({
          weight: Number(row.weight),
          misconduct_count: Number(row.consecutive_misconduct_reports),
          warning_gate_open: row.warning_gate_open,
          banned_until: row.banned_until ? new Date(row.banned_until).toISOString() : null,
          guidelines_version_accepted: row.guidelines_version_accepted,
          guidelines_accepted_at: row.guidelines_accepted_at ? new Date(row.guidelines_accepted_at).toISOString() : null,
        }, filed);
        await client.query(
          `UPDATE profiles
           SET weight = $2,
               consecutive_misconduct_reports = $3,
               warning_gate_open = $4,
               banned_until = $5,
               guidelines_version_accepted = $6,
               guidelines_accepted_at = $7
           WHERE user_id = $1`,
          [
            userId,
            next.weight,
            next.misconduct_count,
            next.warning_gate_open,
            next.banned_until,
            next.guidelines_version_accepted,
            next.guidelines_accepted_at,
          ],
        );
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
      return repository.getByUserId(userId);
    },

    async getQueueEligibility(userIds) {
      if (userIds.length === 0) return [];
      const result = await pool.query<{ user_id: string; weight: number; warning_gate_open: boolean; banned_until: Date | null }>(
        `SELECT user_id, weight, warning_gate_open, banned_until
         FROM profiles WHERE user_id = ANY($1::uuid[])`,
        [userIds],
      );
      return result.rows.map(row => ({ ...row, banned_until: row.banned_until ? new Date(row.banned_until).toISOString() : null }));
    },

    async getByUserId(userId) {
      const userResult = await pool.query<UserRow>(
        `SELECT ${USER_COLUMNS} FROM users WHERE id = $1`,
        [userId],
      );
      const userRow = userResult.rows[0];
      if (!userRow) {
        return null;
      }
      const profileResult = await pool.query<ProfileRow>(
        `SELECT native_language, introduction, weight, consecutive_misconduct_reports,
                warning_gate_open, banned_until, guidelines_version_accepted,
                guidelines_accepted_at
         FROM profiles WHERE user_id = $1`,
        [userId],
      );
      const profileRow = profileResult.rows[0];
      if (!profileRow) {
        return null;
      }
      const proficientResult = await pool.query<ProficientRow>(
        `SELECT id, language, claimed_cefr, verified, verified_cefr
         FROM proficient_languages WHERE user_id = $1 ORDER BY language`,
        [userId],
      );
      const targetResult = await pool.query<TargetRow>(
        "SELECT language FROM target_languages WHERE user_id = $1 ORDER BY language",
        [userId],
      );
      return {
        user: mapUser(userRow),
        profile: {
          native_language: profileRow.native_language,
          introduction: profileRow.introduction,
          weight: Number(profileRow.weight),
          consecutive_misconduct_reports: Number(profileRow.consecutive_misconduct_reports),
          warning_gate_open: profileRow.warning_gate_open,
          banned_until: profileRow.banned_until
            ? new Date(profileRow.banned_until).toISOString()
            : null,
          guidelines_version_accepted: profileRow.guidelines_version_accepted,
          guidelines_accepted_at: profileRow.guidelines_accepted_at
            ? new Date(profileRow.guidelines_accepted_at).toISOString()
            : null,
          proficient: proficientResult.rows.map((row) => ({
            id: row.id,
            language: row.language,
            claimed_cefr: row.claimed_cefr,
            verified: row.verified,
            verified_cefr: row.verified_cefr,
          })),
          targets: targetResult.rows.map((row) => row.language),
        },
      };
    },

    async findProficientLanguage(id) {
      const result = await pool.query<ProficientRow & { user_id: string }>(
        `SELECT id, user_id, language, claimed_cefr, verified, verified_cefr
         FROM proficient_languages WHERE id = $1`,
        [id],
      );
      const row = result.rows[0];
      if (!row) {
        return null;
      }
      return {
        id: row.id,
        user_id: row.user_id,
        language: row.language,
        claimed_cefr: row.claimed_cefr,
        verified: row.verified,
        verified_cefr: row.verified_cefr,
      };
    },

    async createCertificateSubmission(input: NewCertificateInput) {
      const id = randomUUID();
      const inserted = await pool.query(
        `INSERT INTO certificate_submissions (
           id, user_id, proficient_language_id, exam, scores,
           file_object_key, original_filename, media_type, size_bytes,
           module_result, status, admin_cefr, reviewed_by
         )
         SELECT $1, $2, $3, $4, $5::jsonb, '', $6, $7, $8, $9::jsonb, 'pending', NULL, NULL
         WHERE EXISTS (
           SELECT 1 FROM proficient_languages WHERE id = $3 AND user_id = $2
         )`,
        [
          id,
          input.userId,
          input.proficientLanguageId,
          input.exam,
          JSON.stringify(input.scores),
          input.originalFilename,
          input.mediaType,
          input.sizeBytes,
          JSON.stringify(input.moduleResult),
        ],
      );
      if (inserted.rowCount !== 1) {
        return null;
      }
      return {
        id,
        user_id: input.userId,
        proficient_language_id: input.proficientLanguageId,
        exam: input.exam,
        scores: input.scores,
        file_object_key: "",
        original_filename: input.originalFilename,
        media_type: input.mediaType,
        size_bytes: input.sizeBytes,
        module_result: input.moduleResult,
        status: "pending",
        admin_cefr: null,
        reviewed_by: null,
      };
    },

    async listCertificateSubmissions() {
      const result = await pool.query<AdminCertificateSubmission & QueryResultRow>(
        `SELECT
          cs.id,
          cs.user_id,
          u.username,
          u.display_name,
          u.email,
          cs.proficient_language_id,
          pl.language,
          cs.exam,
          cs.scores,
          cs.file_object_key,
          cs.original_filename,
          cs.media_type,
          cs.size_bytes,
          cs.module_result,
          cs.status,
          cs.admin_cefr,
          cs.reviewed_by
        FROM certificate_submissions AS cs
        JOIN users AS u
          ON u.id = cs.user_id
        JOIN proficient_languages AS pl
          ON pl.id = cs.proficient_language_id
        ORDER BY cs.id ASC;`
      );

      return result.rows;
    },

    async reviewCertificateSubmission(submissionId, adminId, decision, cefr, reason) {
      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        const result = await client.query<CertificateSubmission & QueryResultRow>(
          `UPDATE certificate_submissions
          SET status = $3,
              reviewed_by = $2,
              admin_cefr = CASE WHEN $3 = 'approved' THEN $4 ELSE NULL END,
              rejection_reason = CASE WHEN $3 = 'rejected' THEN $5 ELSE NULL END
          WHERE id = $1
            AND status = 'pending'
            AND EXISTS (
              SELECT 1 FROM users
              WHERE id = $2 AND role = 'admin'
            )
          RETURNING
            id, user_id, proficient_language_id, exam, scores,
            file_object_key, original_filename, media_type,
            size_bytes, module_result, status, admin_cefr,
            reviewed_by, rejection_reason`,
          [submissionId, adminId, decision, cefr, reason]
        );

        const updated = result.rows[0];

        if (!updated) {
          await client.query("ROLLBACK");
          return null;
        }

        if (decision === "approved") {
          if (!cefr) {
            await client.query("ROLLBACK");
            return null;
          }

          const verified = await client.query(
            `UPDATE proficient_languages
            SET verified = TRUE,
                verified_cefr = $3
            WHERE id = $1 AND user_id = $2`,
            [updated.proficient_language_id, updated.user_id, cefr]
          );

          if (verified.rowCount !== 1) {
            await client.query("ROLLBACK");
            return null;
          }
        }

        await client.query("COMMIT");
        return updated;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },


    async saveProfile(userId, value) {
      const client = await pool.connect();
      try {
        const saved = await saveProfileTransaction(client, userId, value);
        if (!saved) {
          return null;
        }
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
      return repository.getByUserId(userId);
    },

    async hasActiveMatch() {
      // No match table until the match story, so nobody is in an active match.
      return false;
    },
  };

  return repository;
}

async function saveProfileTransaction(
  client: PoolClient,
  userId: string,
  value: ProfileInput,
): Promise<boolean> {
  await client.query("BEGIN");
  const updated = await client.query(
    `UPDATE profiles
     SET native_language = $2, introduction = $3
     WHERE user_id = $1`,
    [userId, value.native_language, value.introduction],
  );
  if (updated.rowCount === 0) {
    await client.query("ROLLBACK");
    return false;
  }
  const languages = value.proficient.map((row) => row.language);
  await client.query(
    `DELETE FROM proficient_languages
     WHERE user_id = $1 AND NOT (language = ANY($2::text[]))`,
    [userId, languages],
  );
  for (const row of value.proficient) {
    const kept = await client.query(
      `UPDATE proficient_languages
       SET claimed_cefr = $3
       WHERE user_id = $1 AND language = $2`,
      [userId, row.language, row.claimed_cefr],
    );
    if (kept.rowCount === 0) {
      await client.query(
        `INSERT INTO proficient_languages
           (id, user_id, language, claimed_cefr, verified, verified_cefr)
         VALUES ($1, $2, $3, $4, FALSE, NULL)`,
        [randomUUID(), userId, row.language, row.claimed_cefr],
      );
    }
  }
  await client.query("DELETE FROM target_languages WHERE user_id = $1", [userId]);
  for (const language of value.targets) {
    await client.query(
      "INSERT INTO target_languages (user_id, language) VALUES ($1, $2)",
      [userId, language],
    );
  }
  await client.query("COMMIT");
  return true;
}

function mapUser(row: UserRow): UserRecord {
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    password_hash: row.password_hash,
    google_subject: row.google_subject,
    display_name: row.display_name,
    role: requireRole(row.role),
    created_at: new Date(row.created_at).toISOString(),
  };
}

function requireRole(value: string): UserRole {
  if (value === "learner" || value === "admin") {
    return value;
  }
  throw new Error("Unknown user role.");
}

function conflictField(error: unknown): AccountConflictField | null {
  if (!isUniqueViolation(error)) {
    return null;
  }
  const constraint = String((error as { constraint?: string }).constraint ?? "");
  const detail = String((error as { detail?: string }).detail ?? "");
  const haystack = `${constraint} ${detail}`.toLowerCase();
  if (haystack.includes("username")) {
    return "username";
  }
  if (haystack.includes("google")) {
    return "google_subject";
  }
  if (haystack.includes("email")) {
    return "email";
  }
  return "email";
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "23505"
  );
}
