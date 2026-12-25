# ThinkerSocial privacy and support

The public [privacy policy](https://thinkersocial.com/assets/privacyPolicy.html) identifies Thinkers Corporation Private Limited as the operator. Use that HTTPS address for the Android listing. This file records mobile implementation details for review and does not replace the public policy.

## Account requests

In the app, open Menu → Settings → Account and security → Request account deletion. The draft asks for deletion of the account and associated personal data. The member chooses when to send it. If no email app opens, the address can be selected and copied. The draft includes no session token, username or user ID.

Outside the app, write to [privacy@thinkersocial.com](mailto:privacy@thinkersocial.com) from the address associated with the account. Never send passwords or verification codes. The policy also lists [dpo@thinkersocial.com](mailto:dpo@thinkersocial.com). The service operator must verify ownership and handle the request. Opening a draft or signing out does not erase server records.

## Android data handling to reconcile with Play declarations

- The production service receives account and profile details, posts, selected attachments, chat content, interactions and feedback as applicable. Visibility depends on the selected audience, recipient and privacy settings.
- Android uses protected storage for session credentials. Drafts are saved locally by account. Treat cached files, drafts, credentials and server data separately when testing deletion.
- Background inbox checks are optional. They check for unread activity and can post notifications when allowed. Review the system notification permission and lock screen behavior.
- The local diagnostics panel shows app health and timing summaries and supports clearing them. Verify the deployed service’s own logging, retention and subprocessors independently.
- The privacy email opens in an external client. The member controls the sending account and content.

## Before release

Confirm that the privacy mailbox accepts requests, that the operator can complete deletion and that retention exceptions and processing times are documented accurately. Approve and host [the proposed public instructions](account-deletion.html), test them without signing in, and supply the public URL to Play Console. Confirm Data safety answers with the operator, including any server-side processing and third-party services.

Use the [user guide](https://thinkersocial.com/assets/userGuide.html) for support. Related public documents include the [terms](https://thinkersocial.com/assets/termsAndConditions.html), [platform rules](https://thinkersocial.com/assets/platformRules.html), [cookie policy](https://thinkersocial.com/assets/cookiePolicy.html) and [company information](https://thinkersocial.com/assets/aboutUs.html).
