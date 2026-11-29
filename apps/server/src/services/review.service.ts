import { ApplicationError } from "../errors";
import type { CallSessionRecord } from "../repositories/callSession.repository";
import type { ReportRepository } from "../repositories/report.repository";
import type { ReviewRecord, ReviewRepository } from "../repositories/review.repository";
import type { CallSessionService } from "./callSession.service";

const RATING_DELTA: Record<string, number> = {
  "0": -10,
  "0.5": -8,
  "1": -6,
  "1.5": -4,
  "2": -2,
  "2.5": 0,
  "3": 2,
  "3.5": 4,
  "4": 6,
  "4.5": 8,
  "5": 10,
};

const TAG_DELTA: Record<string, number> = {
  "good-partner": 5,
  mvp: 5,
  "conversation-starter": 5,
  "no-show": -10,
  "inappropriate-behavior": -10,
};

export function tagDelta(tag: string): number | null {
  return Object.prototype.hasOwnProperty.call(TAG_DELTA, tag) ? TAG_DELTA[tag] : null;
}

const NEGATIVE_TAGS = new Set(["no-show", "inappropriate-behavior"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface StoredReview {
  id: string;
  session_id: string;
  reviewer_id: string;
  subject_id: string;
  rating: number;
  tags: string[];
  reason: string | null;
}

export function createReviewService(calls: CallSessionService, reviews: ReviewRepository, reports?: ReportRepository) {
  return {
    async submit(reviewerId: string, sessionId: string, body: unknown): Promise<StoredReview> {
      const input = parseReview(body);
      const session = await calls.find(sessionId);
      if (!session) {
        throw new ApplicationError("NOT_FOUND", "Call session not found.");
      }
      if (!session.ended_at) {
        throw new ApplicationError("VALIDATION_ERROR", "That call has not ended.");
      }
      const people = new Set(session.participants.map((row) => row.user_id));
      if (!people.has(reviewerId) || input.subjectId === reviewerId || !people.has(input.subjectId)) {
        throw new ApplicationError("NOT_A_MATCH", "That person was not in this call.");
      }
      const reported = (await reports?.hasSubjectReport(sessionId, input.subjectId)) ?? false;
      const tags = tagsWithReason(input.rating, input.tags, input.reason);
      const change = weightChange(session, input.rating, tags, reported);
      const saved = await reviews.save({
        sessionId,
        reviewerId,
        subjectId: input.subjectId,
        rating: input.rating,
        tags,
        reason: input.reason,
        delta: change.delta,
        goodSessionBonus: change.goodSessionBonus,
      });
      return publicReview(saved);
    },
  };
}

export function weightChange(session: CallSessionRecord, rating: number, tags: string[], reported = false) {
  const ratingDelta = RATING_DELTA[String(rating)];
  const tagDelta = tags.reduce((sum, tag) => sum + (TAG_DELTA[tag] ?? 0), 0);
  const duration = Date.parse(session.ended_at ?? session.started_at) - Date.parse(session.started_at);
  const goodSessionBonus = !reported && duration > 5_000 && tags.every((tag) => !NEGATIVE_TAGS.has(tag));
  return { delta: ratingDelta + tagDelta + (goodSessionBonus ? 4 : 0), goodSessionBonus };
}

function publicReview(review: ReviewRecord): StoredReview {
  return {
    id: review.id,
    session_id: review.session_id,
    reviewer_id: review.reviewer_id,
    subject_id: review.subject_id,
    rating: review.rating,
    tags: [...review.tags],
    reason: review.reason,
  };
}

function tagsWithReason(rating: number, tags: string[], reason: string | null) {
  const mapped = rating < 3 ? reasonTag(reason) : null;
  if (!mapped || tags.includes(mapped)) return tags;
  return [...tags, mapped];
}

function reasonTag(reason: string | null) {
  const text = reason?.trim().toLowerCase() ?? "";
  if (text === "no-show") return "no-show";
  if (text === "inappropriate behavior") return "inappropriate-behavior";
  return null;
}

function parseReview(body: unknown) {
  if (!body || typeof body !== "object") {
    throw new ApplicationError("VALIDATION_ERROR", "Review body must be an object.");
  }
  const record = body as Record<string, unknown>;
  if ("note" in record) {
    throw new ApplicationError("VALIDATION_ERROR", "A review has no note.");
  }
  if (typeof record.subject_id !== "string" || !UUID.test(record.subject_id)) {
    throw new ApplicationError("VALIDATION_ERROR", "A subject is required.");
  }
  if (typeof record.rating !== "number" || !Number.isFinite(record.rating) || RATING_DELTA[String(record.rating)] === undefined) {
    throw new ApplicationError("VALIDATION_ERROR", "Rating must be from 0 to 5 in steps of 0.5.");
  }
  const tags = record.tags === undefined ? [] : record.tags;
  if (!Array.isArray(tags)) {
    throw new ApplicationError("VALIDATION_ERROR", "Tags must be a list.");
  }
  const seen = new Set<string>();
  for (const tag of tags) {
    if (typeof tag !== "string" || TAG_DELTA[tag] === undefined) {
      throw new ApplicationError("VALIDATION_ERROR", "Unknown tag.");
    }
    if (seen.has(tag)) {
      throw new ApplicationError("VALIDATION_ERROR", "Repeated tag.");
    }
    seen.add(tag);
  }
  return { subjectId: record.subject_id, rating: record.rating, tags: [...tags] as string[], reason: parseReason(record.rating, record.reason) };
}

function parseReason(rating: number, value: unknown) {
  if (rating >= 3) {
    if (typeof value === "string" && value.trim().length > 0) {
      throw new ApplicationError("VALIDATION_ERROR", "A reason is only for a rating under 3.");
    }
    if (value != null && typeof value !== "string") {
      throw new ApplicationError("VALIDATION_ERROR", "A reason is only for a rating under 3.");
    }
    return null;
  }
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ApplicationError("VALIDATION_ERROR", "A reason is required for a rating under 3.");
  }
  return value.trim();
}
