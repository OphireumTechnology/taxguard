# Destria staff email

The communications routes send a generic portal notice after a new staff message or reply is committed. They never forward the portal subject, attachments or body. Replies in an email client go to the monitored sender mailbox. They do not become portal posts. No incoming mail processing or email threading is enabled.

## Deployment

1. Verify that the durable communications routes and proposal 039 are active in the target environment. Keep existing cutover gates in place.
2. Confirm the Destria Client correspondence and Client reply templates are published in the same Resend account as the sending key. Verify the domain and test the sender mailbox for inbound replies.
3. Configure server secrets RESEND_API_KEY and DESTRIA_MAIL_FROM (bare monitored address at destriataxservices.com). Set DESTRIA_VERIFIED_CONTACTS in the secret manager to a JSON object mapping tenant IDs to client IDs to verified addresses, e.g. `{"test-tenant":{"test-client":"fixture@example.org"}}`. Use synthetic test contacts first. Maintain this allowlist when addresses change or consent is withdrawn. Never commit real contacts.
4. Set DESTRIA_STAFF_MAIL=enabled only for approved environments. Check new messages and replies with a test recipient, then verify internal notes and repeats produce no notice. Remove the flag to disable. Changes require restarting the service.
5. Monitor DESTRIA_STAFF_NOTICE_FAILED. Delivery is best effort with a five-second timeout and no automatic retry. Check Resend before manual follow-up. A successful portal post does not confirm email delivery.

Run `node --experimental-strip-types --test scripts/mail/branding.test.mjs` with Node 22.23 or later. No live delivery is needed.

## Mailbox signatures

Open destria-signature.html in a browser and copy the rendered signature. In Gmail use Settings → See all settings → General → Signature. In new Outlook use Settings → Accounts → Signatures. Select the correct business address and set the signature for new messages and replies/forwards. Save, then inspect both draft types. Keep signatures off automated Resend notices to avoid duplicate footers.
