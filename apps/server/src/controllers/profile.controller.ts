import type { NextFunction, Request, Response } from "express";
import type { ProfileService } from "../services/profile.service";
import type { AccountRecord } from "../types";
import { editableProfile, partnerCard } from "../utils/accountResponse";

export function createProfileController(profileService: ProfileService) {
  return {
    async getPartnerProfile(req: Request, res: Response, next: NextFunction) {
      try {
        const record = res.locals.account as AccountRecord;
        const username = Array.isArray(req.params.username) ? req.params.username[0] ?? "" : req.params.username;
        const partner = await profileService.getPartnerProfile(record.user.id, username);
        res.set("Cache-Control", "no-store").status(200).json(partnerCard(partner, partner.feedback_tags));
      } catch (error) {
        next(error);
      }
    },
    async getProfile(_req: Request, res: Response, next: NextFunction) {
      try {
        const record = res.locals.account as AccountRecord;
        res.status(200).json(editableProfile(record));
      } catch (error) {
        next(error);
      }
    },
    async saveProfile(req: Request, res: Response, next: NextFunction) {
      try {
        const record = res.locals.account as AccountRecord;
        const saved = await profileService.saveProfile(record.user.id, req.body);
        res.status(200).json(editableProfile(saved));
      } catch (error) {
        next(error);
      }
    },
  };
}
