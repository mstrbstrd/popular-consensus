# Inbox and private messages

Sign in and choose **Inbox**. On a phone, open the navigation menu first.
The [Inbox](http://127.0.0.1:3000/inbox) requires an active session, even in
the local demo. Selecting an actor in the testing hub does not grant access.

## Notifications

**Notifications** shows up to 30 recent, enabled updates. The count in the
navigation shows unread items in this list. Open an update to follow it or
select **Mark all read**. The header checks periodically while visible.
[Settings](http://127.0.0.1:3000/inbox?tab=settings) saves changes to your account.

| Setting | What it controls |
| --- | --- |
| Comments | New comments by other people on your questions. A blocked member’s comments are excluded. |
| Question review | Moderator decisions about your drafts and a link when you can [resubmit an expired question](question-review.md#resubmitting-an-expired-question). |
| Chat invitations | Whether incoming invitations appear as notifications. You can still answer them in Messages when this is off. |
| Allow private chats | Whether to accept invitations or start a chat. Turning it off closes active chats and invitations. |

These are in-app alerts. Turning a category back on can show earlier
activity. An alert for a pending invitation disappears when it expires or
closes. An eligibility alert disappears when a new submission exists.
Preferences, up to 256 recent read markers and blocked member IDs are
stored with the account. The API rebuilds the list using current access
rules. Private messages and chat requests do not appear in the public feed.

## Try a live chat

1. Use two separate browser profiles or devices. Sign into a different
   account in each. For the local demo, use two browser profiles on the
   same computer. Open [Messages](http://127.0.0.1:3000/inbox?tab=messages)
   and keep the page open.
2. Choose **Message** on another member’s profile or search by name or
   username. Check the handle. **Invite to chat** sends a connection request.
   The recipient can accept, decline or block. Unanswered requests expire
   after two minutes.
3. Wait for **Connected** before sending. Enter sends, Shift+Enter adds a
   line. A message may contain up to 2,000 characters. **Delivered** means
   the receiving browser acknowledged receipt. It says nothing about
   whether the person has read it.
4. **End chat** clears the conversation. **Block** prevents further
   invitations in both directions. Manage blocked members in Settings.
   Blocking does not remove someone’s existing community contributions.

## Privacy and limits

- Direct WebRTC data channels carry text and delivery acknowledgments.
  Browsers exchange connection details through an authenticated API.
  A direct connection may reveal network addresses to the other party.
  Only invite people you trust. The client never asks for microphone or
  camera access.
- The server sees account identifiers, connection details, timing and
  invitations. Signaling lives in one API process. It discards the offer
  on acceptance and keeps the answer for up to two more minutes.
  A server restart interrupts chat. The API authenticates accounts.
  There is no independent out-of-band check of the other device.
- Chats require a direct route between browsers. This version has no
  external discovery server, relay or offline delivery. Some networks
  will prevent a connection. Chats end on leaving the inbox, a lost
  connection, session expiry or after 30 minutes. The client keeps up
  to 200 messages in memory during a session. Either person can still
  copy messages or capture the screen.
- Use fictional accounts for testing. The local operator controls both
  the app and its authentication service. Verification covers two local
  browser contexts and does not establish production security.

## API and tests

All routes require a valid session. The API checks the session identity
against the actor on every write. The read routes are `GET /inbox`,
`GET /inbox/count` and `GET /inbox/people?q=…`. Under `/inbox`, POST
to `settings`, `read` and `block` to update preferences, read markers and
blocks. The `chats`, `chats/:id/answer` and `chats/:id/close` routes
manage temporary connection setup. The chat API has no message body field.

The database tests in `apps/api/src/inbox.integration.test.ts` exercise
permissions and cleanup. The two-account Chromium test in
`e2e/inbox.spec.ts` uses temporary sign-in sessions and a real peer
connection. Run these suites on isolated databases. Their fixtures reset
demo data.
