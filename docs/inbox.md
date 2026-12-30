# Inbox and private messages

Sign in and choose **Inbox**. On a phone, open the navigation menu first.
The [Inbox](http://127.0.0.1:3000/inbox) requires an active session, even in
the local demo. Selecting an actor in the testing hub does not grant access.

**Live P2P** is the default. It needs two connected browsers. The optional
**Offline messages** mode can reach someone who has closed the app. You must
be connected to send. A failed live chat never falls back to stored mail.

## Notifications

**Notifications** shows up to 30 recent, enabled updates. The count in the
navigation shows unread items in this list. Open an update to follow it or
select **Mark all read**. The header checks periodically while visible.
[Settings](http://127.0.0.1:3000/inbox?tab=settings) saves changes to your account.

| Setting | What it controls |
| --- | --- |
| Comments | New comments by other people on your questions. A blocked member’s comments are excluded. |
| Question review | Moderator decisions about your drafts and a link when you can [resubmit an expired question](question-review.md#resubmitting-an-expired-question). |
| Chat invitations | Show invitations and generic offline message alerts. Muting alerts leaves both modes available. |
| Allow private chats | Turning this off closes chats and invitations, removes offline enrollment and deletes all shared offline history. |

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

## Try offline messages

1. Sign in to different accounts in two separate browser profiles. Each
   person opens [Offline messages](http://127.0.0.1:3000/inbox?tab=messages&mode=offline),
   chooses **Offline retention** and selects **Enable offline messages**.
   Use a trusted browser. Each account has one registered browser.
2. The recipient can close the page. The sender searches for their handle,
   selects **Write message** and chooses **Disappear after**. The maximum
   length is 2,000 characters. The API permits 30 new deliveries per sender
   per minute and at most 200 active envelopes per account.
3. Return in the recipient’s registered browser. Open the generic
   notification or choose the conversation in **Offline messages**. Use
   **Compare encryption keys** to check fingerprints through another trusted
   channel. A changed fingerprint pauses messaging until accepted.
4. Use the trash button to delete one message for both people. In **Settings**,
   **Clear offline history** removes all shared messages and keeps the key.
   **Disable offline messages** also removes the registration. Live P2P stays
   available. Blocking a member clears just the conversation with that member
   and prevents future contact in either mode.

### When messages disappear

The choices are **1 hour, 24 hours, 7 days or 30 days**. The default on
enrollment is 24 hours. The earliest of the two account limits and the
sender’s per-message choice applies. Time starts when the API accepts the
encrypted message, including when the recipient is away. Reading or
retrying it never restarts the clock. Reducing a limit shortens existing
messages from their original acceptance. Raising it affects future sends.

The API filters expired messages and alerts immediately on read. A cleanup
job runs at startup and every 15 seconds while listening. After downtime,
expired rows stay unreadable and cleanup resumes. The open conversation
uses the last known deadline during a disconnect. Earlier deletion, blocks
and shorter settings on another device take effect there on the next sync.
No app timer can erase copies, screenshots or historical backups.

The [feed rehearsal](resilience.md#encrypted-delivery-in-the-live-feed) and
isolated browser tests use accelerated timers. Normal inboxes use real time.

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
  external discovery server or relay for live traffic. Some networks
  will prevent a connection. Chats end on leaving the inbox, a lost
  connection, session expiry or after 30 minutes. The client keeps up
  to 200 messages in memory during a session. Either person can still
  copy messages or capture the screen.
- For offline mail, the browser stores a non-extractable P-256 ECDH
  private key in IndexedDB. It derives a per-message AES-256-GCM key with
  HKDF-SHA-256. Message authentication includes the random ID, both member
  IDs, both key fingerprints, direction and requested lifetime. The
  service supplies acceptance and expiry times. It stores encrypted
  envelopes and sees public keys, participants, size, timing and retention
  settings. An unlinked digest of the random delivery ID remains for up to
  30 days plus cleanup time to reject repeat submissions.
- The browser remembers the first key it sees for each contact. There is no
  independent key directory, forward secrecy or recovery of a lost key.
  Clearing site data loses access. To replace the browser, disable offline
  messages in **Settings**, then opt in again. This removes existing
  messages. Remote revocation cannot erase keys already held on another
  device. A compromised device or modified client could read messages.
- Use fictional accounts for testing. The local operator controls both
  the app and its authentication service. Verification covers two local
  browser contexts and does not establish production security.

## API and tests

All routes require a valid session. The API checks the session identity
against the actor on every write. The read routes are `GET /inbox`,
`GET /inbox/count` and `GET /inbox/people?q=…`. Under `/inbox`, POST
to `settings`, `read` and `block` to update preferences, read markers and
blocks. The `chats`, `chats/:id/answer` and `chats/:id/close` routes
manage temporary connection setup. The live chat API has no message body field.

The offline mailbox is `GET /inbox/offline`. Under `/inbox/offline`, POST
to `enable`, `retention`, `delete` or `disable` to manage delivery. The
`messages` endpoint accepts encrypted envelopes, with strict validation
and both parties’ current key IDs. Resending an identical envelope returns
the same live receipt. Changed or deleted deliveries cannot be reused during
the retry window.

The database tests in `apps/api/src/inbox.integration.test.ts` exercise
permissions and cleanup. The two-account Chromium test in
`e2e/inbox.spec.ts` uses temporary sign-in sessions and a real peer
connection. Additional browser checks cover missed mail, expiry during
a disconnect, a second browser without the private key and explicit
approval of a changed key. Run these suites on isolated databases. Their fixtures reset
demo data.
