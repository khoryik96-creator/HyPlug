package emails

import (
	"context"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// settleOutlookSent records that Outlook confirmed a send, and touches the
// contacts it went to.
func (s *Service) settleOutlookSent(ctx context.Context, conn *pgx.Conn, p authz.Principal, row store.EmailOutlookSend, sent outlookRemoteMessage) error {
	return database.InTx(ctx, conn, p, func(tx pgx.Tx) error {
		if err := finishOutlookSend(ctx, tx, row, "sent", ""); err != nil {
			return err
		}
		return s.touchOutlookRecipients(ctx, tx, row.MailboxID, sent)
	})
}

// touchOutlookRecipients marks the contacts an email sent from Outlook Mail
// went to as touched, as an email from HyPlug's composer does (stale records,
// 00206): those its To and Cc addresses belong to, and the contact its
// conversation is linked to. Contacts the sender may not see are left alone.
func (s *Service) touchOutlookRecipients(ctx context.Context, tx pgx.Tx, mailboxID string, sent outlookRemoteMessage) error {
	if s.deps.Contacts == nil {
		return nil
	}
	addresses := slices.Concat(draftRecipientAddresses(sent.ToRecipients), draftRecipientAddresses(sent.CcRecipients))
	ids, err := s.deps.Contacts.IDsByEmails(ctx, tx, addresses)
	if err != nil {
		return err
	}
	if sent.ConversationID != "" {
		link, err := store.New(tx).OutlookLink(ctx, store.OutlookLinkParams{MailboxID: mailboxID, Conversation: sent.ConversationID})
		switch {
		case err == nil && link.ContactID != nil:
			ids = append(ids, *link.ContactID)
		case err != nil && !database.IsNoRows(err):
			return err
		}
	}
	return s.touchContacts(ctx, tx, ids...)
}
