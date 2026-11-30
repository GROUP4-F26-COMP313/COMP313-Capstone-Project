import type {
  NextFunction,
  Request,
  Response,
} from "express";

import type { ChatService } from "../services/chat.service";
import type { AccountRecord } from "../types";

export function createChatController(
  chats: ChatService,
) {
  return {
    // Retrieve authorized conversations.
    async listConversations(
      _req: Request,
      res: Response,
      next: NextFunction,
    ) {
      try {
        const account =
          res.locals.account as AccountRecord;

        const conversations =
          await chats.listConversations(
            account.user.id,
          );

        res.status(200).json({
          conversations,
          current_user_id: account.user.id,
        });
      } catch (error) {
        next(error);
      }
    },

        // Retrieve conversation details and members.
    async getConversationDetails(
      req: Request,
      res: Response,
      next: NextFunction,
    ) {
      try {
        const account =
          res.locals.account as AccountRecord;

        const details =
          await chats.getConversationDetails(
            account.user.id,
            req.params.conversationId,
          );

        res.status(200).json(details);
      } catch (error) {
        next(error);
      }
    },

    // Retrieve authorized message history.
    async listMessages(
      req: Request,
      res: Response,
      next: NextFunction,
    ) {
      try {
        const account =
          res.locals.account as AccountRecord;

        const messages = await chats.listMessages(
          account.user.id,
          req.params.conversationId,
        );

        res.status(200).json({
          messages,
        });
      } catch (error) {
        next(error);
      }
    },

    // Send a new message.
    async sendMessage(
      req: Request,
      res: Response,
      next: NextFunction,
    ) {
      try {
        const account =
          res.locals.account as AccountRecord;

        const message = await chats.sendMessage(
          account.user.id,
          req.params.conversationId,
          req.body?.content,
        );

        res.status(201).json(message);
      } catch (error) {
        next(error);
      }
    },

        // ========================================
    // Group Administration
    // ========================================

    // Add an accepted friend to a group.
    async addGroupMember(
      req: Request,
      res: Response,
      next: NextFunction,
    ) {
      try {
        const account =
          res.locals.account as AccountRecord;

        const added = await chats.addGroupMember(
          account.user.id,
          req.params.conversationId,
          req.body?.friend_id,
        );

        res.status(201).json({
          success: added,
        });
      } catch (error) {
        next(error);
      }
    },

    // Remove a member from a group.
    async removeGroupMember(
      req: Request,
      res: Response,
      next: NextFunction,
    ) {
      try {
        const account =
          res.locals.account as AccountRecord;

        const removed = await chats.removeGroupMember(
          account.user.id,
          req.params.conversationId,
          req.params.memberId,
        );

        res.status(200).json({
          success: removed,
        });
      } catch (error) {
        next(error);
      }
    },

    // Leave a group (22.9).
    async leaveGroup(
      req: Request,
      res: Response,
      next: NextFunction,
    ) {
      try {
        const account =
          res.locals.account as AccountRecord;

        const left = await chats.leaveGroup(
          account.user.id,
          req.params.conversationId,
        );

        res.status(200).json({
          success: left,
        });
      } catch (error) {
        next(error);
      }
    },

    // Promote a group member to administrator.
    async promoteGroupMember(
      req: Request,
      res: Response,
      next: NextFunction,
    ) {
      try {
        const account =
          res.locals.account as AccountRecord;

        const promoted = await chats.promoteGroupMember(
          account.user.id,
          req.params.conversationId,
          req.params.memberId,
        );

        res.status(200).json({
          success: promoted,
        });
      } catch (error) {
        next(error);
      }
    },

        // ========================================
    // Group Customization
    // ========================================

    // Rename a group conversation.
    async updateGroupName(
      req: Request,
      res: Response,
      next: NextFunction,
    ) {
      try {
        const account =
          res.locals.account as AccountRecord;

        const updated = await chats.updateGroupName(
          account.user.id,
          req.params.conversationId,
          req.body?.name,
        );

        res.status(200).json({
          success: updated,
        });
      } catch (error) {
        next(error);
      }
    },

    // Update a group's profile picture.
    async updateGroupPicture(
      req: Request,
      res: Response,
      next: NextFunction,
    ) {
      try {
        const account =
          res.locals.account as AccountRecord;

        const updated = await chats.updateGroupPicture(
          account.user.id,
          req.params.conversationId,
          req.body?.avatar_url,
        );

        res.status(200).json({
          success: updated,
        });
      } catch (error) {
        next(error);
      }
    },

    // ========================================
    // Ephemeral Messaging
    // ========================================

    // Update message retention preferences.
    async updateRetention(
      req: Request,
      res: Response,
      next: NextFunction,
    ) {
      try {
        const account =
          res.locals.account as AccountRecord;

        const updated = await chats.updateRetention(
          account.user.id,
          req.params.conversationId,
          req.body?.retention_seconds,
        );

        res.status(200).json({
          success: updated,
        });
      } catch (error) {
        next(error);
      }
    },

    // Open or retrieve a direct conversation.
    async openDirectConversation(
      req: Request,
      res: Response,
      next: NextFunction,
    ) {
      try {
        const account =
          res.locals.account as AccountRecord;

        const conversation =
          await chats.openDirectConversation(
            account.user.id,
            req.body?.friend_id,
          );

        res.status(200).json(conversation);
      } catch (error) {
        next(error);
      }
    },

    // Create a group conversation.
    async createGroupConversation(
      req: Request,
      res: Response,
      next: NextFunction,
    ) {
      try {
        const account =
          res.locals.account as AccountRecord;

        const conversation =
          await chats.createGroupConversation(
            account.user.id,
            req.body?.name,
            req.body?.friend_ids,
          );

        res.status(201).json(conversation);
      } catch (error) {
        next(error);
      }
    },
  };
}