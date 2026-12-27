# 4. Exposed Google keys: what the owner must do (MR38)

**Status: not resolved.** Two GitHub alerts for Google API keys were open on 2026-12-23. The current files contain no key: `npm run security:secrets` found nothing. The keys remain in the public Git history, so deleting files does not help. This page names no key and no location; the alerts, visible to repository administrators, do.

| Step | Action | Evidence to keep |
| --- | --- | --- |
| 1. Identify | Open both alerts on GitHub under Security. Find the same keys in Google Cloud under APIs and Services, Credentials | Project and key name, never the value |
| 2. Check limits | Look at the key's API and application restrictions | Screenshot without the value |
| 3. Replace | If anything still uses the key, create a new one limited to one API and to the server's address | Name of the new key |
| 4. Update | Put the new value in the hosting provider's secret settings only | Date and setting name |
| 5. Test | Confirm that the feature works with the new key | Result |
| 6. Revoke | Delete the old key. If nothing uses it, do this first | Date |
| 7. Review | Check usage and billing since the key was published | Summary, and a report to Google if something is unknown |
| 8. Close | Close both alerts as "revoked" | Closed alerts |
| 9. Monitor | Set a budget alert, and turn on push protection in the repository | Settings |

Google settings that this application can read: `GEMINI_API_KEY`, `GOOGLE_CLOUD_VISION_KEY`, `GOOGLE_CLOUD_ACCESS_TOKEN`, `GOOGLE_DRIVE_API_KEY` and `GOOGLE_DRIVE_ACCESS_TOKEN`. The provider features that use them are off.

Engineering has not revoked or changed any key and has not rewritten the Git history. The incident closes when the owner supplies the evidence for steps 6 to 8.
