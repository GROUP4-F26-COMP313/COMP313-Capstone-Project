import type {
  NextFunction,
  Request,
  Response,
} from "express";

import type { FriendshipService } from "../services/friendship.service";
import type { AccountRecord } from "../types";

export function createFriendshipController(
  friendships: FriendshipService,
) {
  return {
    async sendRequest(
      req: Request,
      res: Response,
      next: NextFunction,
    ) {
      try {
        const account = res.locals.account as AccountRecord;

        const request = await friendships.sendRequest(
          account.user.id,
          req.body,
        );

        res.status(201).json(request);
      } catch (error) {
        next(error);
      }
    },

    async listIncoming(
      _req: Request,
      res: Response,
      next: NextFunction,
    ) {
      try {
        const account = res.locals.account as AccountRecord;

        const requests = await friendships.listIncoming(
          account.user.id,
        );

        res.status(200).json({ requests });
      } catch (error) {
        next(error);
      }
    },

    async acceptRequest(
      req: Request,
      res: Response,
      next: NextFunction,
    ) {
      try {
        const account = res.locals.account as AccountRecord;

        const friendship = await friendships.acceptRequest(
          account.user.id,
          req.params.id,
        );

        res.status(200).json(friendship);
      } catch (error) {
        next(error);
      }
    },

    async declineRequest(
      req: Request,
      res: Response,
      next: NextFunction,
    ) {
      try {
        const account = res.locals.account as AccountRecord;

        await friendships.declineRequest(
          account.user.id,
          req.params.id,
        );

        res.status(204).end();
      } catch (error) {
        next(error);
      }
    },

    async listFriends(
      _req: Request,
      res: Response,
      next: NextFunction,
    ) {
      try {
        const account = res.locals.account as AccountRecord;

        const friends = await friendships.listFriends(
          account.user.id,
        );

        res.status(200).json({ friends });
      } catch (error) {
        next(error);
      }
    },

    async unfriend(
      req: Request,
      res: Response,
      next: NextFunction,
    ) {
      try {
        const account = res.locals.account as AccountRecord;

        await friendships.unfriend(
          account.user.id,
          req.params.userId,
        );

        res.status(204).end();
      } catch (error) {
        next(error);
      }
    },
  };
}
