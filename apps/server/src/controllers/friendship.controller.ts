import type {
  NextFunction,
  Request,
  Response,
} from "express";

import type { FriendshipService } from "../services/friendship.service";
import type { AccountRecord, AccountRepository } from "../types";

export function createFriendshipController(
  friendships: FriendshipService,
  accounts: AccountRepository,
) {
  async function presentPartner(userId: string) {
    const account = await accounts.getByUserId(userId);

    return {
      id: userId,
      display_name:
        account?.user.display_name?.trim() ||
        account?.user.username ||
        "Language partner",
      username: account?.user.username ?? null,
    };
  }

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

        const rows = await friendships.listIncoming(
          account.user.id,
        );

        const requests = await Promise.all(
          rows.map(async row => ({
            ...row,
            partner: await presentPartner(row.requester_id),
          })),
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
        const userId = account.user.id;

        const rows = await friendships.listFriends(userId);

        const friends = await Promise.all(
          rows.map(async row => {
            const partnerId =
              row.requester_id === userId
                ? row.addressee_id
                : row.requester_id;

            return {
              ...row,
              partner: await presentPartner(partnerId),
            };
          }),
        );

        res.status(200).json({
          friends,
          current_user_id: userId,
        });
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
