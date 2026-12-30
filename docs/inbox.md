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
   chooses **Offline retention** and selects **Create recovery code**.
   Save this code somewhere separate, such as a password manager. Confirm
   **I saved my recovery code**, then choose **Enable offline messages**.
   The app shows the code only during setup.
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

### Link or recover devices

Use **Settings → Linked devices** to check your browsers, their short IDs,
link dates and numbers of remaining one-time keys. Separate profiles on
one computer count as different devices. Each account can have five.
Start by signing in to the same account on the new browser and opening
[Offline messages](http://127.0.0.1:3000/inbox?tab=messages&mode=offline).

| Situation | Action | Effect |
| --- | --- | --- |
| Adding another browser | Enter the saved code and select **Link this device**. | Existing browsers stay linked. New messages reach all linked browsers, including the sender’s. |
| One device lost | On a remaining device, select **Revoke** for the missing browser in Settings and confirm. | Its server copies and unused keys are removed. Remaining devices keep their copies. |
| Replacing all devices | On a fresh browser, enter the saved code, select **Recover and replace devices** and confirm **Revoke and recover**. | The account keeps its messaging identity. All previous devices lose future delivery. The replacement starts with an empty history. |
| Lost recovery code | Use a still-linked device to read remaining mail. If needed, disable offline messages, then enroll again. | Disabling permanently retires that identity and removes the shared history for both sides. Contacts must verify the new identity. |
| Earlier single-browser enrollment | Read unexpired mail in the original browser. To upgrade, disable offline messages, then opt in again. | This is an explicit reset. Older mail has no one-time keys and cannot be restored after reset. |

A recovery code authorizes devices **only with a signed-in account**.
It cannot log you in. The code opens an encrypted backup of the account
signing key locally. It does not recover old message keys, device keys,
trusted contact fingerprints or prior conversations. A wrong code fails
locally. Recheck contact fingerprints on each new browser.

Revocation stops future deliveries to an endpoint. It cannot erase
information someone saved or terminate the account’s login session.
A closed or disconnected device drops revoked keys on its next successful
sync. If the code itself is compromised, simply replacing devices leaves
that code valid. Disable and enroll again to create a new identity and code.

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
- The server sees participant identifiers, public keys, sizes, times,
  device membership and retention settings. It holds ciphertext and an
  encrypted identity backup while the account is enrolled. An unlinked
  digest of the random delivery ID remains for up to 30 days plus cleanup
  time. Separate unlinked digests of account, device and one-time public
  key IDs are retained indefinitely to prevent their reuse.
- Each browser remembers the first messaging identity it sees per contact.
  There is no independently verified directory. The local operator serves
  the client code and authentication service. Use fictional accounts.
  These implementation checks do not establish production security.

### Forward secrecy for offline delivery

The browser generates a random 32-byte recovery code. It wraps the P-256
account signing key with AES-256-GCM under that secret. It uses the account
key to certify independent device signing keys. Each device signs a pool of
one-time P-256 receiving keys. Enrollment supplies 32. Open the inbox on a
device when it has fewer than 12 left to trigger replenishment. If one
device runs out, sending pauses until it reconnects or is removed.

For every device on both sides, the sender creates a fresh ephemeral ECDH
key pair, derives a separate AES-256-GCM key with HKDF-SHA-256 and signs
the encrypted copy. The authenticated context includes both identities,
the device IDs, the one-time key ID, the message ID and requested lifetime.
The sender drops the ephemeral private keys. The service accepts all copies
together and consumes each selected public key once. A stale set fails
without partial delivery.

After successful decryption the browser atomically discards the matching
private delivery key and stores a separately encrypted local copy until
expiry or deletion. This limits what a later loss of long-term signing
keys can reveal about recorded deliveries. A device that has yet to process
a message may still hold its one-time key. A compromised browser can read
locally retained history. Browser storage does not guarantee physical
erasure. This design has no continuous ratchet or automatic recovery after
a device compromise. See the [X3DH discussion of key deletion](https://signal.org/docs/specifications/x3dh/#receiving-the-initial-message)
for background on one-time keys. This prototype uses its own signed
per-device format and needs independent review.

## API and tests

All routes require a valid session. The API checks the session identity
against the actor on every write. The read routes are `GET /inbox`,
`GET /inbox/count` and `GET /inbox/people?q=…`. Under `/inbox`, POST
to `settings`, `read` and `block` to update preferences, read markers and
blocks. The `chats`, `chats/:id/answer` and `chats/:id/close` routes
manage temporary connection setup. The live chat API has no message body field.

Read a linked device’s encrypted copies using
`GET /inbox/offline?deviceId=…`. Without a device ID the V2 route returns
registration and recovery data with an empty message list. A peer ID
also requests available signed destination keys. Under `/inbox/offline`,
POST to `enable`, `link`, `revoke`, `prekeys`, `retention`, `delete` or
`disable` to manage delivery. The
`messages` endpoint accepts encrypted envelopes, with strict validation
and both parties’ current key IDs. Resending an identical envelope returns
the same live receipt. Changed or deleted deliveries cannot be reused during
the retry window.

The database tests in `apps/api/src/inbox.integration.test.ts` and
`apps/api/src/offline-devices.integration.test.ts` exercise
permissions and cleanup. The two-account Chromium test in
`e2e/inbox.spec.ts` uses temporary sign-in sessions and a real peer
connection. Additional browser checks cover missed mail, expiry during
a disconnect, linking and revoking browsers, incorrect codes, recovery
without old mail and explicit approval of a changed identity. Run these suites on isolated databases. Their fixtures reset
demo data.
