import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { ApplicationError } from "../errors";
import type { AccountRepository } from "../types";

export interface ReviewRecord {
  id: string;
  session_id: string;
  reviewer_id: string;
  subject_id: string;
  rating: number;
  tags: string[];
  reason: string | null;
  good_session_bonus: boolean;
}

export interface NewReview {
  sessionId: string;
  reviewerId: string;
  subjectId: string;
  rating: number;
  tags: string[];
  reason?: string | null;
  delta: number;
  goodSessionBonus: boolean;
}

export interface ReviewRepository {
  save(input: NewReview): Promise<ReviewRecord>;
  find(sessionId: string, reviewerId: string, subjectId: string): Promise<ReviewRecord | null>;
  listBySubjectSession(sessionId: string, subjectId: string): Promise<ReviewRecord[]>;
  removeTag(reviewId: string, tag: string): Promise<ReviewRecord | null>;
  countTagsForSubject(subjectId: string): Promise<Array<{ tag: string; count: number }>>;
}

export function createMemoryReviewRepository(accounts: AccountRepository): ReviewRepository {
  const reviews = new Map<string, ReviewRecord>();

  function key(sessionId: string, reviewerId: string, subjectId: string) {
    return `${sessionId}\0${reviewerId}\0${subjectId}`;
  }

  return {
    async countTagsForSubject(subjectId) {
      const counts = new Map<string, number>();
      for (const review of reviews.values()) {
        if (review.subject_id !== subjectId) continue;
        for (const tag of new Set(review.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
      return [...counts].map(([tag, count]) => ({ tag, count }));
    },
    async save(input) {
      const id = key(input.sessionId, input.reviewerId, input.subjectId);
      if (reviews.has(id)) {
        throw new ApplicationError("CONFLICT", "A review for this person on this call already exists.");
      }
      const review: ReviewRecord = {
        id: randomUUID(),
        session_id: input.sessionId,
        reviewer_id: input.reviewerId,
        subject_id: input.subjectId,
        rating: input.rating,
        tags: [...input.tags],
        reason: input.reason ?? null,
        good_session_bonus: input.goodSessionBonus,
      };
      reviews.set(id, review);
      const saved = await accounts.applyWeightDelta(input.subjectId, input.delta);
      if (!saved) {
        reviews.delete(id);
        throw new ApplicationError("USER_NOT_FOUND", "That person does not exist.");
      }
      return { ...review, tags: [...review.tags], reason: review.reason };
    },
    async find(sessionId, reviewerId, subjectId) {
      const review = reviews.get(key(sessionId, reviewerId, subjectId));
      return review ? { ...review, tags: [...review.tags], reason: review.reason } : null;
    },
    async listBySubjectSession(sessionId, subjectId) {
      return [...reviews.values()]
        .filter((row) => row.session_id === sessionId && row.subject_id === subjectId)
        .map((row) => ({ ...row, tags: [...row.tags], reason: row.reason }));
    },
    async removeTag(reviewId, tag) {
      const review = [...reviews.values()].find((row) => row.id === reviewId);
      if (!review || !review.tags.includes(tag)) return null;
      review.tags = review.tags.filter((item) => item !== tag);
      return { ...review, tags: [...review.tags], reason: review.reason };
    },
  };
}

export function createPostgresReviewRepository(pool: Pool): ReviewRepository {
  return {
    async countTagsForSubject(subjectId) {
      const result = await pool.query<{ tag: string; count: number }>(
        `SELECT tag, COUNT(DISTINCT r.id)::integer AS count
         FROM reviews r CROSS JOIN LATERAL unnest(r.tags) AS tag
         WHERE r.subject_id = $1 GROUP BY tag ORDER BY tag`,
        [subjectId],
      );
      return result.rows;
    },
    async save(input) {
      const id = randomUUID();
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const locked = await client.query<{ consecutive_misconduct_reports: number }>(
          `SELECT consecutive_misconduct_reports
           FROM profiles WHERE user_id = $1 FOR UPDATE`,
          [input.subjectId],
        );
        if (!locked.rows[0]) {
          throw new ApplicationError("USER_NOT_FOUND", "That person does not exist.");
        }
        const misconduct = Number(locked.rows[0].consecutive_misconduct_reports);
        await client.query(
          `INSERT INTO reviews (
             id, session_id, reviewer_id, subject_id, rating, tags, reason, good_session_bonus
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [id, input.sessionId, input.reviewerId, input.subjectId, input.rating, input.tags, input.reason ?? null, input.goodSessionBonus],
        );
        const updated = await client.query<{ weight: number; consecutive_misconduct_reports: number }>(
          `UPDATE profiles
           SET weight = LEAST(100, GREATEST(0, weight + $2))
           WHERE user_id = $1
           RETURNING weight, consecutive_misconduct_reports`,
          [input.subjectId, input.delta],
        );
        if (Number(updated.rows[0]?.consecutive_misconduct_reports) !== misconduct) {
          throw new Error("A review must not change the misconduct count.");
        }
        await client.query("COMMIT");
        return {
          id,
          session_id: input.sessionId,
          reviewer_id: input.reviewerId,
          subject_id: input.subjectId,
          rating: input.rating,
          tags: [...input.tags],
          reason: input.reason ?? null,
          good_session_bonus: input.goodSessionBonus,
        };
      } catch (error) {
        await client.query("ROLLBACK");
        if (isUniqueViolation(error)) {
          throw new ApplicationError("CONFLICT", "A review for this person on this call already exists.");
        }
        throw error;
      } finally {
        client.release();
      }
    },
    async find(sessionId, reviewerId, subjectId) {
      const result = await pool.query<{
        id: string;
        session_id: string;
        reviewer_id: string;
        subject_id: string;
        rating: string;
        tags: string[];
        reason: string | null;
        good_session_bonus: boolean;
      }>(
        `SELECT id, session_id, reviewer_id, subject_id, rating, tags, reason, good_session_bonus
         FROM reviews
         WHERE session_id = $1 AND reviewer_id = $2 AND subject_id = $3`,
        [sessionId, reviewerId, subjectId],
      );
      const row = result.rows[0];
      if (!row) return null;
      return {
        id: row.id,
        session_id: row.session_id,
        reviewer_id: row.reviewer_id,
        subject_id: row.subject_id,
        rating: Number(row.rating),
        tags: row.tags,
        reason: row.reason,
        good_session_bonus: row.good_session_bonus,
      };
    },
    async listBySubjectSession(sessionId, subjectId) {
      const result = await pool.query<{
        id: string;
        session_id: string;
        reviewer_id: string;
        subject_id: string;
        rating: string;
        tags: string[];
        reason: string | null;
        good_session_bonus: boolean;
      }>(
        `SELECT id, session_id, reviewer_id, subject_id, rating, tags, reason, good_session_bonus
         FROM reviews
         WHERE session_id = $1 AND subject_id = $2`,
        [sessionId, subjectId],
      );
      return result.rows.map((row) => ({
        id: row.id,
        session_id: row.session_id,
        reviewer_id: row.reviewer_id,
        subject_id: row.subject_id,
        rating: Number(row.rating),
        tags: row.tags,
        reason: row.reason,
        good_session_bonus: row.good_session_bonus,
      }));
    },
    async removeTag(reviewId, tag) {
      const result = await pool.query<{
        id: string;
        session_id: string;
        reviewer_id: string;
        subject_id: string;
        rating: string;
        tags: string[];
        reason: string | null;
        good_session_bonus: boolean;
      }>(
        `UPDATE reviews
         SET tags = array_remove(tags, $2)
         WHERE id = $1 AND $2 = ANY(tags)
         RETURNING id, session_id, reviewer_id, subject_id, rating, tags, reason, good_session_bonus`,
        [reviewId, tag],
      );
      const row = result.rows[0];
      if (!row) return null;
      return {
        id: row.id,
        session_id: row.session_id,
        reviewer_id: row.reviewer_id,
        subject_id: row.subject_id,
        rating: Number(row.rating),
        tags: row.tags,
        reason: row.reason,
        good_session_bonus: row.good_session_bonus,
      };
    },
  };
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "23505";
}
