# Local-number follow-ups and number rotation — plan (v4)

Date: 2026-12-24. Status: **plan only, build not authorized.** Codex (gpt-6-astra) round 4:
`APPROVE_PLAN: YES`, `BLOCKING: 0` @ `f41b8676c`; the one non-blocking note from that
round is folded in after it (§4.2 last sentence before "Sender selected"). Code refs are `origin/main`
@ `45d8a5d7e`. v3 answers Codex (gpt-6-astra) rounds 1 (5 blocking), 2 (4) and 3 (2) and adds
Jarrad's rotation requirement; see §13.

Production and provider statements are **dated observations** (read-only SQL on
`copflsklaefwzipsrjqz` and public Sendillo pages, 2026-12-24 ~21:45 UTC). They are not
verifiable from the checkout and every one used as a gate is re-checked in §11.

## 1. Goal and non-goals

**Goal 1 — follow-ups keep the seller's number.** A seller-facing Sendillo text that has
no campaign and no reply to answer goes out from the business number Sandra last used
with that seller phone, not the env default Kansas City number. An Indianapolis seller
first texted from `+13177323892` keeps getting drips, Norma precall texts, appointment
reminders and the composer's automatic sender on `+13177323892`; Savannah on
`+19126419288`.

**Goal 2 — Jarrad can change sending numbers a couple of times a month** with a short
runbook and no engineering work per swap (§6).

**Non-goals.**
- No multi-number campaigns, no even split, no pinning-table writes. PR #971 objects
  (`sms_sender_settings`, `sms_sender_assignments`, `resolve_sms_sender`,
  `admit_sms_submission`, …) stay untouched and off.
- No change to which number a **campaign** uses (the campaign's Delivery sender, passed
  as explicit `from`, `bulk-queue.ts:173-197`, `:549`), and no change of sender on a
  campaign that already has outbound rows (the existing lock stays).
- No change to automated replies (routing-v2, held drafts, inbox bulk reply answer from
  the number the seller texted), rep SMS (rep's own number) or internal alerts
  (`REP_SMS_FROM_NUMBER`). The lead page's inline reply box **is** changed (§4.3).
- **No change to the opening-identity rule** and no seller-facing wording, rule, template
  or classifier change.
- No buying, attaching, freeing or releasing of numbers by Sandra. No texts sent and no
  campaign launched by any step of this plan.
- Does not choose a number for a seller Sandra has never texted (§9 risk 1).
- Does not move a seller from a retired number to a replacement number (§6.4 option b).

## 2. Current state

**Resolver.** `resolveOutboundFromAddress` (`src/lib/messaging/send.ts:2849-2987`),
called by immediate send (`:858`) and `queueForLater` (`:1610`, stamps `from_address`
at `:1677`). Order: explicit `from` (`:2870`) → sticky = newest inbound `to_address`
for the same contact + property + seller phone (`:2875`, `:2989-3019`) → campaign
Delivery sender if `campaignId` (`:2891`) → provider default `SENDILLO_FROM_NUMBER`
(`:2910-2919`), reached only when `allowDefaultFromWhenNoSticky || !requireStickyFrom
|| !supportsInventory`. Then the inventory gate (`:2922-2984`): the number needs a
`provider_sender_numbers` row with `status='active'` (`delivery.ts:346-369`); the gate
does **not** read `messaging_status`.

**Seller-facing paths that can reach the env default** (no campaign, seller never
replied on that contact + property):

| Path | Where | How the default is reached |
|---|---|---|
| Drips | `src/lib/sequences/tick.ts:532-538` | `requireStickyFrom` + `allowDefaultFromWhenNoSticky` |
| Norma precall SMS | `src/lib/norma/precall-sms.ts:89-99` | same |
| Seller appointment reminder | `src/lib/my-leads/seller-reminder.ts:359-366` | neither flag, so default allowed |
| Lead-page composer | `leads/[id]/page.tsx:650-669` computes newest inbound `to_address`, else the provider default; `sms-composer.tsx:55` seeds picker state once and `:92-94` fills an empty picker with the first sendable number; `:128-133` submits it; `send-sms-stamped.ts:100-108` passes it as explicit `from` | explicit |
| Lead-page inline reply | `page.tsx:698-699` uses the newest thread route's business number, else the same `preferredFromNumber`; `inline-reply.tsx:112-118` submits it as explicit `from` through the same action. A page loaded earlier keeps its number | explicit |

`sendSmsFromLeadStamped` has exactly these two callers. An inline reply given a
`sendAction` prop (`inline-reply.tsx:112`) uses that caller's own action (rep SMS), which
is out of scope.

Paths that never reach the default and are unchanged: bulk/campaign queue (explicit
campaign sender), queued release (stamped `from_address`, `send.ts:1858-1902`, sent at
`:2277-2280`), routing-v2 / held drafts (`ai-responder/dispatch.ts:6844`), asked-offer
backfill (sticky-only), rep SMS, inbox bulk reply (sender frozen from the inbound),
internal alerts (`notifications/rep-sms.ts`).

**Opening-identity rule** (`send.ts:870-901`, queue `:1624-1649`, evidence
`:181-229`): a body without the opener identity is refused unless a `sent`/`delivered`
outbound or a received inbound exists for that exact (seller phone, business number)
pair. Queued, pending and failed rows are not evidence (`:198-201`). So today an
identity-free drip follow-up to a non-replying Indianapolis seller resolves to the KC
default and is **refused** (`db_error`), which pauses the enrollment `provider_failed`
(`tick.ts:893-925`); a body that carries the identity goes out from 816.

**Campaign sender lock.** `campaign_delivery_settings` sender cannot change once the
campaign has any outbound row (`20260702143000_…lock_bypass.sql:3-46`).

**Inbound threading.** `resolveInboundThread(from, to)` narrows candidate properties by
the business number (`src/lib/messages/threading.ts:340-377`); the conversation id is
keyed on contact + property only (`:176-185`).

**Sendillo — public OpenAPI and docs (dated observation).** `from` is required on every
send and chosen by the caller; no sticky-sender or pool feature. Errors
`invalid_sender`, `invalid_campaign_sender`. Number lifecycle:
`GET /api/v1/numbers/available[/search]`, `POST /api/v1/numbers/purchase`,
`GET /api/v1/numbers/purchased`, `POST /api/v1/campaigns/{id}/numbers`
(assignment starts `PENDING`), `POST /api/v1/numbers/purchased/{id}/free-up` (stays on
the account, cleared from campaigns), `POST …/{id}/release` (removed from the account).
Free-up and release of a campaign number are allowed "only when that campaign has more
than 1 number". **Not found in any public Sendillo page:** a recommendation to rotate or
replace numbers; what happens to inbound texts after release; a hold period before a
released number is resold (the app says released numbers "go back to Buy Numbers"); how
long `PENDING` lasts; per-number limits. Sendillo's Terms list "snowshoeing" as
prohibited. §12 decision 3.

**Sendillo support — what they told Jarrad** (his WhatsApp chat; the copy read ends
2026-09-17, anything later is unread). Relayed by the parent session, not seen here.
- 2026-06-11, asked about 10,000 texts and extra numbers: "There are no carrier blocks.
  You can send as many messages as you want. One number is plenty for 10,000 messages."
  They also pointed to their carrier lookup tool.
- 2026-07-02, when he thought carriers were blocking him: "Change number / Rephrase your
  message"; delivery was good and a few messages were pending receipts because of
  T-Mobile — "remember its 2k per day", "Rest no network have limit", "Meanwhile u can
  buy 2-3 new numbers as well", pending messages "get delivered next day" if the
  T-Mobile bucket is not used that day.
- **Not in that copy:** any advice to switch numbers a couple of times a month, or to
  rest a number so it cools off. The rotation cadence is Jarrad's recollection and is
  not confirmed in writing (§12 decision 3).
- **Known constraint: T-Mobile 2,000 texts a day.** It is a daily volume cap, likely per
  registered campaign or brand rather than per number (unverified). All four BMH numbers
  sit on one Sendillo campaign, so adding or rotating numbers may not raise it.

**Production (dated observation).**
- `sms_sender_settings` 0 rows, `sms_sender_assignments` 0 rows; `campaign_sender_numbers`
  279 rows (PR #971 backfill + mirror trigger). `organizations.sendillo_brand_name` null.
- `provider_sender_numbers`: 4 rows, all `status='active'`: `+18164876899`,
  `+18164876883` (Active, "Kansas City Metro SMS Outreach", BMH Group), `+18163780213`
  (messaging Inactive, not assigned), `+18162939379` (Active, **another brand**).
  **`+13177323892` and `+19126419288` are not in the catalog.** No successful catalog
  refresh observed after 21:15:47 UTC; the health snapshot row the same cron writes
  first was also last written 21:15:44. Cause unknown until the Vercel cron log is read
  (the route may have run and failed before writing). Triggers: the
  `sendillo-health-snapshot` cron (every 15 min from 06:00 America/Chicago, needs
  `SENDILLO_ORG_ID`, additive; `route.ts:22-29`, `:51-63`) and the Campaigns-page
  refresh (`campaigns/actions.ts:900-916`, full sync, deactivates numbers missing from
  Sendillo).
- Non-rep Sendillo outbound: 165,406 seller phones. All `sent`/`delivered` rows are from
  `+18164876899` except 4 rows to one phone from `+18162939379` (August test campaigns).
  8 phones have rows from more than one number. Most rows per phone: 106.
  Older rows have a null `from_address` or a non-catalog number (`+18162804181`).
- Repliers by business number: `+18164876899` 21,069 seller phones (last inbound
  2026-12-23); `+18164876883` 1; `+18162939379` 1.
- 36 `queued` outbound rows in total (all created in October); 4,675 active drip
  enrollments; 14 enrollments paused `provider_failed`.
- Index `idx_messages_org_to_sms_outbound_created` (`messages (org_id, to_address,
  created_at desc, id desc) where direction='outbound' and channel='sms'`) exists.

## 3. Decision

**Pick: a narrow "established sender" step in the existing resolver, behind an env flag
that ships off, plus a rotation runbook.** One code PR, no migration. An optional
second PR adds a "resting number" marker if Jarrad wants it (§6.5).

**Rejected: switching on the multi-number plan's pinning (its PR 2).** Checked in the
merged SQL:
1. A **new** local-number campaign cannot allocate with allocation off:
   `sms_sender_resolve_core` (`20261112120100_…rpcs.sql:453-466`) admits only a primary
   equal to `default_sender_phone`, else `campaign_has_no_sendable_number`. (Sellers who
   already have eligible local history would be adopted by evidence at `:395-405`
   without allocation; the block is on first contacts.) Local campaigns therefore need
   pinning **and** allocation on: the plan's PRs 2–3, the inbox ledger change, and a
   ~20-minute sending pause.
2. Rollback is one-way: pinning cannot be turned off once any seller is assigned a
   non-default number (`enforce_sms_sender_settings`, `:311-323`).
3. Assignments are immutable and "no re-assignment" is a v7 non-goal. That is
   compatible with rotation as §6.1 defines it (new numbers for new outreach, existing
   sellers stay on resting numbers: existing assignments are reused, `:382-392`). It
   becomes a blocker only if Jarrad later wants existing sellers moved to a replacement
   number (§6.4 option b), which this plan does not build either. Not a deciding
   reason; listed for completeness.
4. Evidence requires the number to be sendable at that instant (`sms_sender_evidence`
   → `is_pool_sender` → `is_sendable_sender`, `:77-84`, `:89-112`, `:198`, `:216`). An
   unassigned local seller resolved during an attach blip gets no evidence, falls to
   step 5 and is assigned the KC default immutably.
5. Size: fence on three submission paths, release adoption, hold states, composer lock,
   conflict preview.

**Strongest case against the pick.**
- *It infers instead of recording.* The number is recomputed from history on each send
  and can move when a newer text is sent from another number (a campaign, or an
  operator's deliberate pick). Pinning holds one number. Answer: "follow the number we
  last actually texted this seller from" is the wanted behaviour, and no state means
  nothing to reconcile.
- *Two mechanisms.* Pinning stays dormant and a later build must absorb this rule (§10
  lists the differences). Answer: one helper and one flag, removed when
  `resolve_sms_sender` is wired.
- *No concurrency guarantee.* Two racing first contacts can use two numbers. Answer:
  true today; first contacts are campaign sends with an explicit number, untouched here.
- *It does not know a seller's market.* A never-texted seller still gets the KC default
  on a campaign-less first text (§9 risk 1). Pinning's step 5 is the same default.

## 4. Design — established sender

### 4.1 Definition

For org `O`, provider `sendillo`, seller phone `P` (normalised E.164; the send's
`to_address`).

*Candidate rows* = `messages` with `org_id = O`, `channel='sms'`, `direction='outbound'`,
`provider='sendillo'`, `to_address = P`, `from_address` not null, **not rep traffic**
(no `metadata.repSms` key), and `from_address` **in the catalog** (any
`provider_sender_numbers` row for `O` + `sendillo`, whatever its `status`,
`messaging_status`, campaign or brand).

- **E1 — last actually sent.** Among candidates with `status in ('sent','delivered')`,
  the greatest `coalesce(sent_at, created_at)`; ties by `created_at desc, id desc`.
  Release sets `sent_at` without touching `created_at` (`send.ts:2285-2295`), so a row
  queued Monday and released Wednesday outranks a row created and sent Tuesday. Legacy
  sent rows with a null `sent_at` rank by `created_at`.
- **E2 — last attempted.** Only when E1 is empty: the candidate with the greatest
  `created_at` (ties `id desc`), any status.
- Else: none.

Phone-wide on purpose: one seller phone sees one number.

**One read, one snapshot.** The helper issues a single statement that returns every
candidate row for `P` (`id, from_address, status, sent_at, created_at`, the `repSms`
key), ordered `created_at desc, id desc`, limit 500, and ranks E1/E2 in memory. A row
moving `queued → pending → sent` between two reads therefore cannot make history
disappear. 500 returned rows (prod maximum is 106) is a lookup failure: fail closed.

**Eligibility is deliberately wider than PR #971's SQL evidence**, which needs a pool
number that is sendable right now and on the org's brand. Reasons: a number that is
briefly not sendable must hold the send, not be skipped (§7.2); a freed-up or resting
number (§6) must keep its sellers. Consequence, accepted and surfaced by the pre-flip
audit: the one August test phone whose last sent text came from the other-brand
`+18162939379` would get campaign-less follow-ups from that number (§12 decision 4).

### 4.2 Resolver change (`send.ts`)

Flag `SMS_ESTABLISHED_SENDER_ENABLED` (env, **default off**, read on every call). New
`fromSource` value `"established"`.

After the campaign step and **immediately before** the default step, under exactly the
default step's existing condition, inventory providers only:

```
if (!fromAddress && flagOn && supportsInventory &&
    (allowDefaultFromWhenNoSticky || !requireStickyFrom)) {
  r = loadEstablishedSender(orgId, providerId, toAddress)        // §4.1
  if (r is error)  -> { ok:false, db_error: "established sender lookup failed: …" }
                                                    // fail closed, never the default
  if (r.number)    -> fromAddress = r.number; fromSource = "established"
}
// the existing default step runs only if fromAddress is still null
```

Inventory gate for the new source:
- catalog `status='active'` → send from it;
- otherwise → **no fallback**: `blocked_no_approved_sender` with the new optional field
  `senderSource: "established"` and a reason naming the number.

By construction: explicit, sticky and campaign results are untouched; sticky-only
callers never reach the step; with the flag off no extra query runs and the path is
today's. Cost when the step runs: the catalog read that exists today
(`delivery.ts:354`, shared with the gate) plus one indexed `messages` read.

The lookup-failure error text always starts with the fixed prefix
`established sender lookup failed:` so the drip pauses it causes can be found later
(§7.5). Precall and reminder records keep only `db_error` (`precall-sms.ts:106`,
`seller-reminder.ts:406`), so a `db_error` there during rollout is treated as
unexplained and looked at by a person until shown otherwise.

**Sender selected is not message permitted.** The opening-identity check runs after
resolution exactly as today, against the selected pair.

**Captured resolution evidence.** With the flag on, every row whose sender came from the
resolver records what the resolver decided, at the moment it decided:
`metadata.senderSource` = `explicit` | `sticky` | `campaign` | `established` | `default`,
and for `established` also `metadata.senderEvidenceId` (the message row it ranked first)
and `senderEvidenceTier` (`E1` | `E2`). Written in the pending insert (`send.ts:~905`)
and the queue insert (`:1660-1687`). Nothing reads these to send; they are what the
rollout audit checks, so the audit does not have to rebuild history. Flag off: no stamp.

### 4.3 Callers

- **Drips** (`tick.ts`): no call change. In the `blocked_no_approved_sender` case
  (`:845-864`), `senderSource === "established"` pauses the enrollment with
  `pause_reason = "established_sender_unavailable"`. That reason is added to the
  `couldnt_send` list in `src/lib/sequences/drip-status.ts:60`; `pauseReasonText`
  (`:40-42`) keeps its existing generic sentence for it (no new operator wording).
- **Norma precall** (`precall-sms.ts:104-109`): unchanged; blocked → `refused`, the call
  is still placed.
- **Seller reminder** (`seller-reminder.ts:416-418`): unchanged; blocked → `skipped`.
- **Lead-page composer and inline reply** (both call `sendSmsFromLeadStamped`). A number
  the page filled in automatically stops being an explicit override.
  - The action gains `senderMode: "explicit" | "auto"`. `explicit` requires a `from` and
    behaves as today. `auto` ignores any `from`, and — **only when the flag is on** —
    calls `sendSmsToContact` with `requireStickyFrom: true,
    allowDefaultFromWhenNoSticky: true`, so the number is resolved **at submit time**:
    sticky (the number this seller last texted on this contact + property — genuine
    reply routing) → established → default. That is the only place the action is allowed
    the default step. Rows sent this way carry `metadata.senderMode = "auto"`.
  - **Composer** (`sms-composer.tsx`): tracks whether the operator changed the picker.
    Touched → `explicit` with the pick. Untouched → `auto`. The `:92-94` auto-fill of an
    empty picker is skipped under the flag.
  - **Inline reply** (`inline-reply.tsx:112-118`, default action only): always `auto`
    under the flag; it has no picker, so nothing in it is a deliberate choice. A stale
    page, a thread with no inbound, and history on another property for the same phone
    are all resolved by the server at submit. One intended difference from today: when
    the seller texted number Y and a later outbound on the thread used X, the inline
    reply now answers from Y (sticky), the same rule every other path uses; today it
    takes the newest thread row's number.
  - **Display.** `page.tsx` (flag on) passes a sender state instead of a bare number:
    `auto` with the number the server would use now, or `unavailable` (established
    number not active), or `error`. For `unavailable` / `error` no automatic number is
    shown and an `auto` submit returns `blocked_no_approved_sender` / `db_error`
    (`inline-reply.tsx:164` already renders the former; the composer gains the same
    case), for identity-bearing bodies too. Sending from another number then takes a
    deliberate composer pick.
  - Flag off: page, composer, inline reply and action behave exactly as today
    (`senderMode` defaults to `explicit` with the number the client sent).

### 4.4 Outcomes by seller history (flag on, no reply on this contact + property)

| Non-rep Sendillo history for the phone | Sender selected | Identity-free follow-up body | Body that carries the identity |
|---|---|---|---|
| Only `+18164876899` sent/delivered (KC sellers) | `+18164876899` | sent — same as today | sent — same as today |
| Sent/delivered from 317 or 912 | that number | **sent** (today: refused on the KC pair) | sent from it (today: from 816) |
| Local opener only queued / pending / failed (E2) | that number | refused by the identity rule — same result as today | sent from it (today: from 816) |
| KC sent earlier, local sent later | local | sent | sent |
| Never texted | default | today's behaviour | today's behaviour |
| Established number not `active` in catalog | none | nothing sent: drip paused `established_sender_unavailable`, reminder skipped, precall refused, composer blocked | same |

The Norma precall template (`precall-sms.ts:19-20`) does not carry the literal identity
(`opening-identity.ts:6-10`), so it is "identity-free" in this table.

## 5. (number intentionally unused)

## 6. Number rotation

### 6.1 What rotation means here
A new number takes over **new outreach** (new campaigns). The number it replaces stops
being chosen for campaigns but stays on the account ("resting") so sellers already
texted from it keep one number: their replies still arrive on it, and §4 keeps their
follow-ups on it.

**Jarrad's decision (2026-12-24, relayed):** a rotated-out number is never released. It
is only paused for new campaign sends so it can cool off with the carriers, and it can
be rotated back in later. His stated purpose is carrier cool-off. Still open and his to
confirm with Sendillo: nothing public from Sendillo recommends rotating, their Terms
prohibit "snowshoeing", and the support chat read so far says "change number" once and
"buy 2-3 new numbers" but nothing about a rotation schedule or cool-off (§2, §12
decision 3). Note that a resting number is not silent:
replies and follow-ups to its existing sellers keep going out from it.

### 6.2 Runbook (per swap; no engineering)
1. **Buy and attach in Sendillo** (Jarrad; spend). Attaching to campaign 62 put every
   number on it to `messagingStatus` Inactive for a few minutes today (PR #971 measured
   ~8), so attach only when the **quiet gate** (§6.6) passes, and afterwards confirm
   that **every** number already on the campaign is back to Active (sync, then read the
   catalog rows), not just the new one. If any existing number is still not Active
   30 minutes before the next send window opens, tell Jarrad before it opens.
2. **Sync.** Wait for the cron or press the Campaigns-page refresh. Check the new row:
   `status` active, `messaging_status` Active, attached to the BMH campaign and brand
   (that is the sendable rule campaign create/revive already enforces,
   `campaigns/actions.ts:997`).
3. **Use it.** New campaigns select the new number in Delivery. A campaign that already
   sent from the old number keeps it (lock, §2). Production holds no campaign backlog
   (36 queued rows in total), so a swap is "next campaign uses the new number"; the
   remainder of an unfinished list goes into a new campaign (campaign defaults already
   skip contacted sellers).
4. **Rest the old number.** Stop selecting it for new campaigns. Do not free it up or
   release it.
4a. **Rotate a rested number back in.** Check its catalog row is still sendable (step 2),
   then select it for the next new campaign. Nothing else changes: its existing sellers
   never left it.
5. If the KC primary itself rotates, `SENDILLO_FROM_NUMBER` in Vercel is updated to the
   new KC number (it only decides campaign-less first texts to never-texted sellers).

### 6.3 What sellers experience
- Texted from the old number, never replied: follow-ups keep coming from the old number.
- Replied on the old number: conversation stays on the old number (sticky).
- Texts the old number after it is resting: arrives and threads normally.
- First texted after the swap: new number.

### 6.4 Retiring an old number for good — options (not chosen)

Jarrad's decision is option a without the release: numbers are kept. Options b and c
and the release inventory are recorded only in case that changes.

| Option | What happens | Cost / risk |
|---|---|---|
| **a. Keep resting numbers** (recommended) | Sellers keep their number for as long as it rests. Before any release: the quiet period Jarrad sets has passed **and** an outstanding-work inventory for that number is empty or each item has a disposition — queued/paused messages stamped with it (release fails an inactive sender terminally, `send.ts:1887-1902`), pending seller reminders and active/paused drips for its sellers, campaigns whose Delivery sender it is and that can still send | $1/month each as Jarrad reports it (the API listing sample shows a higher monthly price; confirm on the invoice). 24 swaps a year ≈ up to 24 extra numbers |
| b. Move its sellers to the replacement | Needs new code (an old→new map consulted by §4) **and** a wording decision: the identity rule refuses identity-free follow-ups on a pair with no delivered history, so drips would stop unless their text changes. The seller sees a stranger's number mid-conversation, and replies to the old number still need it alive | Not built. Jarrad-only decision, with wording |
| c. Release and let its sellers go quiet | After release and a full sync the catalog row turns inactive: drips pause `established_sender_unavailable`, reminders skip, composer needs a deliberate pick. Replies sent to the released number are lost to Sandra; Sendillo does not document a hold period, and the number returns to "Buy Numbers" | Lost replies; another buyer could receive them |

Sendillo allows free-up/release only while the campaign has more than one number.
"Free-up" detaches the number from the campaign; Sandra's catalog then shows
`attached_campaign` "not assigned" while `status` stays active, so Sandra would still
submit and Sendillo would reject with `invalid_campaign_sender`. Do not free up a number
that still has sellers.

### 6.5 Optional PR C — resting marker and numbers panel (only on Jarrad's yes)
- Migration: nullable `provider_sender_numbers.resting_since timestamptz` (additive;
  the sync never writes it).
- Campaign create/revive and the Delivery picker refuse a resting number for **new**
  campaigns; every other path ignores the marker (follow-ups and replies keep using it).
- A numbers panel: per number, sendable state, sellers whose established sender it is,
  repliers, last inbound, last outbound, active and paused drips, pending reminders,
  queued/paused messages stamped with it, campaigns that can still send from it — the
  §6.4 inventory — with "rest" / "un-rest" buttons.
- No buy / attach / release button. §12 decision 5.

### 6.6 Quiet gate (used before an attach and before the flag flip)
A clock time alone is not enough: quiet hours follow each **property's** timezone
(`quiet-hours.ts:29-75`), and an immediate send checks quiet hours early
(`send.ts:833-840`) and then keeps working. The gate is a read-only check that all of
these hold, followed by a 5-minute wait (the platform's maximum function duration) and a
re-check:
- every timezone that has an active enrollment, a queued seller message or a pending
  seller reminder is outside [08:00, 21:00) local — computed from those rows' property
  states, not assumed from Chicago time;
- no outbound SMS row is `pending` (a provider attempt in flight);
- no sequence step claim is active (`sequence_step_runs.claim_active`);
- no seller-facing outbound row was created in the last 5 minutes;
- no campaign is mid-send.
If any line fails, wait; do not attach or flip.

## 7. Required topics

### 7.1 Backfill / adoption
None; nothing is stored. For every seller texted only from KC the established sender
equals today's default. Checked by the pre-flip audit (§11 step 3), not assumed.

### 7.2 A number goes inactive
- **Catalog-inactive** (`status <> 'active'`): set only by the manual full sync when
  Sendillo no longer lists the number. Flag on: its sellers' campaign-less texts are
  held, never rerouted to KC. Recovery in §7.5.
- **Sendillo messaging blip.** Sandra's gate does not read `messaging_status` for any
  sender, before or after this change. During a blip Sendillo rejects the send
  (`invalid_campaign_sender`), nothing reaches the seller from any number, and callers
  handle `provider_failed` as today (drip paused `provider_failed`). Not made worse;
  never substitutes a number. Prevented operationally by §6.2 step 1 and the quiet gate (§6.6). A code-level
  hold-and-retry for all senders is follow-up 1 (§10).

### 7.3 Inbound threading
No inbound code changes. The seller keeps one business number, so replies arrive on it,
thread by it as today and are answered from it. Resting numbers keep receiving.

### 7.4 Outstanding work at flip time
Queued/paused rows keep their stamped `from_address`; release sends the stamp
(`send.ts:2277-2280`). The flag never restamps. The pre-flip audit lists every queued or
paused **campaign-less** seller-facing Sendillo row whose stamp differs from the
established sender the flag would compute, each with a disposition chosen by a person:
leave (send as stamped) or cancel. No automatic restamp. Campaign rows are out of scope
(explicit campaign sender, by design).

### 7.5 Rollback and what it does not undo
Unset `SMS_ESTABLISHED_SENDER_ENABLED` in Vercel production and redeploy (minutes).
Sender choice reverts immediately and has no stored state. **Not undone by the flag:**
- Enrollments paused `established_sender_unavailable` and their skipped runs. Recovery:
  list by that reason; each run was `not_attempted` (nothing sent), so resuming cannot
  duplicate a text; resume through the existing enrollment resume
  (`sequences/actions.ts:736` → `enrollment.ts:587`) after the number is active again
  (or, after a rollback, knowing the next step resolves to the default).
- **Enrollments paused by a history-lookup failure.** The resolver's `db_error` makes
  the tick write the run as skipped `provider_failed` / `not_attempted` with
  `failure_reason` = the error text and pause the enrollment `provider_failed`
  (`tick.ts:893-925`). They are told apart from unrelated provider failures by the
  fixed prefix `established sender lookup failed:` in `sequence_step_runs.failure_reason`.
  Ordinary resume refuses `provider_failed` (`enrollment.ts:610-614`); recovery is the
  audited `retrySequenceStep` (`enrollment.ts:666`), which itself only retries a claim
  whose durable outcome is `not_attempted` / `definitively_rejected`. Check that
  outcome per run first; anything else stays reconciliation-only.
- **Reminders.** A blocked reminder is `skipped` (terminal, nothing sent). A reminder
  that hit a lookup failure stays **pending with a scheduled retry**
  (`seller-reminder.ts:406`, `:456-464`) and can still send by itself; a later attempt
  can also end `uncertain` or `failed` (`:391-404`, `:421-425`). Recovery lists every
  reminder touched since the flip by state. A manual text is suggested to Jarrad **only**
  for a reminder that is terminally `skipped` with proof nothing was attempted and whose
  appointment is still ahead. A reminder that is pending or claimed is left to its own
  retry (or cancelled first, then handled as skipped) — never texted by hand alongside
  a live retry. `uncertain` and accepted outcomes are reconciliation-only, never resent.
  Expired ones are not sent.
- Rows queued while the flag was on keep their stamp and release as stamped.
During a deploy, instances may disagree for seconds; each send is valid under one rule.

## 8. Tests / acceptance matrix

Written before the code they cover. No real seller text in any fixture.

**Unit — `send.test.ts` (resolver)**

| # | Case | Expect |
|---|---|---|
| U1 | flag off, no sticky, history on 317 | default; no history query issued |
| U2 | flag on, E1 on 317 (active) | 317; `metadata.senderSource` set |
| U3 | sticky inbound on 912, history on 317 | 912 |
| U4 | explicit `from` | explicit; no history query |
| U5 | `campaignId` with Delivery sender | campaign sender |
| U6 | only rep rows on another number | default |
| U7 | newest row from a non-catalog number, older delivered from 317 | 317 |
| U8 | only queued / pending / failed rows on 317 | 317 selected (E2) |
| U9 | delivered KC (older), failed 317 (newer) | KC (E1 before E2) |
| U10 | delivered KC, then delivered 317 | 317 |
| U11 | **out-of-order release:** KC row created Mon and sent Wed; 317 row created and sent Tue | KC (`sent_at` order) |
| U12 | 317 row created Mon and sent Wed; KC row created and sent Tue | 317 |
| U13 | legacy sent row with null `sent_at` | ranked by `created_at` |
| U14 | established 317 catalog-inactive | `blocked_no_approved_sender`, `senderSource: established`; default not used |
| U15 | history lookup errors, or returns 500 rows | `db_error`; default not used |
| U16 | no history | default |
| U17 | sticky-only caller, history on 317 | today's "No sticky sending number" error |
| U18 | `queueOnly` | queued row stamped 317 + metadata |
| U19 | history only for a different phone of the same contact | default |
| U20 | **status transition:** the helper issues exactly one history statement; a fixture where the row is `queued` in one snapshot and `sent` in the next yields 317 in both | 317, never default |

**Integration — real Postgres (`send.integration.test.ts`)**
- I1 rep exclusion: a row with `metadata.repSms` is not a candidate; a row without is.
- I2 ordering ties broken by `created_at`, then `id`.
- I3 org isolation: another org's rows to the same phone are not candidates.
- I4 `explain` of the history statement uses `idx_messages_org_to_sms_outbound_created`.
- I5 identity, E1: delivered opener from 317 + identity-free body → flag off refused,
  flag on sent from 317 — through immediate send, `queueOnly`, and release.
- I6 identity, E2: opener from 317 only queued / pending / failed + identity-free body →
  **refused** on all three paths (rule not weakened); identity-bearing body → from 317.
- I7 the actual caller bodies: a drip follow-up template fixture, the Norma precall
  template, and the reminder body, each against E1 and E2 history, match §4.4.

**Callers**
- `tick.test.ts`: 317-history seller sends from 317; established-unavailable writes the
  skipped run and pauses with `established_sender_unavailable`; default-source pause
  reason unchanged.
- `drip-status.test.ts`: the new reason buckets as `couldnt_send`; text is the generic
  sentence.
- `precall-sms.test.ts`, `seller-reminder.test.ts`: blocked → `refused` / `skipped`.
- Composer (`sms-composer` RTL + `send-sms-stamped.test.ts`): untouched picker submits
  no `from`; touched picker submits the pick; `unavailable` and `error` states never
  auto-select a number and an untouched submit is blocked, including for an
  identity-bearing body; **mounted-composer history change** — page loaded with KC
  shown, a 317 text is then recorded, untouched submit sends from 317; flag off →
  today's props, auto-fill and explicit default.
- Inline reply (RTL + action): flag on always submits `auto`; **stale page** (loaded
  showing KC, a 317 text recorded afterwards) sends from 317; **no inbound** thread
  resolves established, then default; **same phone, different property** with 317
  history sends from 317; a genuine reply (seller texted 912) answers from 912; an
  identity-bearing body obeys the same results; a `sendAction`-supplied inline reply is
  untouched. Action: `auto` with the flag off behaves as today's call; `explicit`
  without `from` is rejected; the default step is reachable only for `auto` + flag on.
- Recovery: lookup error → run skipped with the prefixed `failure_reason`, enrollment
  paused `provider_failed` → flag off → ordinary resume refuses → `retrySequenceStep`
  retries and the step sends by today's path; reminder lookup error follows the
  existing retry to its terminal state and appears in the recovery list.
- Audit script (§11 step 5) against fixtures: an untagged automatic send from the
  default to a 317-history seller → **wrong**; a valid E2 send, a queued row whose
  seller was texted from another number between enqueue and release, and a seller whose
  number legitimately changed after the flip → **consistent**; a send that landed
  between resolution and insert, a candidate whose status/`sent_at` changed afterwards,
  and a legacy null-`sent_at` row → **consistent** or **reconcile**, never **wrong**;
  attempts that failed before any message row was inserted are listed.
- Reminder recovery: lookup failure → pending retry → rollback → the recovery list shows
  it as pending and offers no manual text; lookup failure → retry → `uncertain` → listed
  as reconciliation-only.
- Existing suites for bulk queue, release, routing-v2 dispatch, rep SMS, inbox reply,
  asked-offer backfill stay green **unchanged** (flag off = today).

**PR gate:** typecheck, unit, local SQL integration, delivery integration green; Claude
review; Codex (`gpt-6-astra`) `APPROVE_MERGE: YES` at the current head; CI green.

## 9. Risks
1. **Campaign-less first text to a new-market seller still uses the KC default.** Nothing
   maps a seller to a market. Mitigation: new-market first texts go through a campaign
   with the local number (§12 decision 1).
2. **Catalog lacks the new numbers; no successful refresh observed since 21:15 UTC.**
   Until both rows are active no campaign can select them. §11 step 0.
3. **A later campaign on another number** that includes the seller becomes their
   established sender once it is sent. Intended ("last actually sent"); list hygiene.
4. **Messaging blip** — §7.2; prevented by the runbook window.
5. **Flag is per deployment**, not instant — §7.5.
6. **Rotation purpose.** No public Sendillo guidance recommends rotating numbers and
   their Terms prohibit "snowshoeing". What Sendillo actually advised is Jarrad's to
   confirm with them (§12 decision 3); this plan makes rotation workable, it does not
   assert that rotation is advised.
7. **Resting numbers accumulate** — cost and catalog clutter; §6.4 a, PR C panel.
8. **Rep-row filter** behaves differently on PostgREST than assumed → I1 on real
   Postgres before merge.

### Known edge cases / follow-ups (recorded, not designed for)
- Two first contacts to one seller racing on different numbers (exists today; first
  contacts are campaign sends with an explicit number).
- A send landing in the milliseconds between another send's resolution and its insert:
  the later text may use the earlier number once. The audit shows it as **reconcile**.
- Old and new instances disagreeing for seconds during the flag deploy.
- A Sendillo messaging blip outside the runbook window (follow-up 1).
- A seller phone with 500+ outbound rows fails closed (prod maximum is 106).

## 10. Relation to the multi-number plan; slices

Untouched: every PR #971 table, trigger and RPC. Differences a future pinning build must
absorb: (a) the existing contact + property sticky step stays first here, v7 uses
phone-wide inbound; (b) E1 orders by send time, v7 evidence by `created_at`; (c) E2 has
no conflict state; (d) eligibility is any catalog number here, pool + sendable + brand
in v7; (e) a non-active number holds here, v7 evidence skips it; (f) nothing is stored
here, v7 is immutable — incompatible with rotation as written.

| PR | Content | Depends on |
|---|---|---|
| A | This plan doc | none |
| B | `loadEstablishedSender`, resolver step, flag (off), metadata stamps, drip pause reason + bucket, composer + inline-reply automatic sender, read-only audit script, §8 tests | none |
| C (optional) | Resting marker migration, picker/create/revive rule, numbers panel | none (independent of B) |

Switch-on is an env change, not a PR. Follow-ups, not planned here: (1) hold-and-retry
on Sendillo messaging status / `invalid_campaign_sender` for all senders; (2) cause of
the missed catalog refreshes on 2026-12-24.

## 11. Rollout

0. **Catalog (no code).** Re-check that `+13177323892` and `+19126419288` exist with
   `status` active, `messaging_status` Active, attached to "Kansas City Metro SMS
   Outreach" / "BMH Group". If not: read the Vercel cron log for
   `/api/cron/sendillo-health-snapshot` to learn whether it ran; the Campaigns-page
   refresh is the manual trigger. If a refresh succeeds and they are still absent,
   Sendillo's purchased list is not returning them: stop and resolve that first.
1. Merge PR B, flag off. Check: no row carries `metadata.senderSource`.
2. Jarrad creates the Indianapolis / Savannah campaigns with the local number as the
   campaign sender (his call and timing; nothing in this plan sends).
3. **Pre-flip audit (read-only SQL), results written down before the flip:**
   a. seller phones whose established sender ≠ `SENDILLO_FROM_NUMBER` — expected: the
      August test phone (decision 4) and phones texted from 317/912;
   b. queued/paused campaign-less seller-facing rows whose stamp ≠ that seller's
      established sender — each gets leave/cancel (§7.4);
   c. catalog `status` of every number that is anyone's established sender — any
      non-active number means its sellers would pause at the flip: stop;
   d. active enrollments and pending reminders due in the next 24 h for the phones in
      (a), so the first affected sends are known in advance.
   Anything unexpected stops the flip.
4. **Flip** `SMS_ESTABLISHED_SENDER_ENABLED=true` in Vercel production and redeploy,
   only when the quiet gate (§6.6) passes, so the first affected sends happen in the
   next send window under watch.
5. **Audit at the first send window, 24 h and 72 h** — the read-only script
   `scripts/audit-established-sender.sql` shipped and fixture-tested in PR B. It does
   not trust the `senderSource` tag. Population = **every automatic attempt since the
   flip**:
   - message rows written by drips (`metadata.generated_by = 'sequence_tick'`), precall
     (`'norma_precall'`), reminders (`metadata.kind = 'seller_appointment_reminder'`) and
     automatic lead-page sends (`metadata.senderMode = 'auto'`), with no `campaign_id`;
   - attempts that never inserted a message: skipped `sequence_step_runs`, reminder rows
     skipped or retried, precall results, each with its reason.
   It does not rebuild what the resolver saw (a send can land between resolution and
   insert, and receipts later change a row's status and `sent_at`). It reads the
   captured `senderSource` / `senderEvidenceId` (§4.2) and sorts every row into:
   - **consistent** — stamp present; for `established`, `from_address` equals the
     evidence row's `from_address`; for `default`, the phone has no candidate row
     created before this one; for `sticky`, an earlier inbound to that number exists;
   - **wrong** — an automatic row with **no stamp** (covers a regression that skips the
     new code), or `established` whose `from_address` differs from its evidence row;
   - **reconcile** — everything else, e.g. `default` for a phone that now shows earlier
     candidate history (ranked with `coalesce(sent_at, created_at)`, so legacy null
     `sent_at` rows count). A person looks at each; it is not auto-judged.
   Pass = zero **wrong**, every **reconcile** explained, no attempt reason that is a
   lookup failure or `established_sender_unavailable`, and `provider_failed` pauses not
   above the pre-flip baseline. Campaign rows and `explicit` picks are outside the
   population.
6. **Rollback** — §7.5, including the two recovery lists.

Rotation needs none of the above steps per swap; it is §6.2 once PR B is on.

## 12. Jarrad decisions (default in brackets)
1. New-market first texts always go through a campaign with the local number; a
   campaign-less first text to a never-texted seller still uses the KC number
   [accept for now].
2. When a seller has been texted from two numbers, follow-ups use the one last actually
   sent from [yes].
3. Rotation: confirm with Sendillo, in writing, the "couple of times a month" cadence
   and the cool-off idea. Nothing public says to rotate, their Terms prohibit
   "snowshoeing", and the support chat read so far does not contain it. Also ask whether
   the T-Mobile 2,000/day cap is per number or per campaign [Jarrad asks Sendillo].
4. Old numbers after a swap — **decided 2026-12-24: keep them, never release; paused
   for new campaign sends only, and can be rotated back in.** Still open: the one August
   test phone staying on the other-brand `+18162939379` [accept].
5. Buying and attaching numbers stays manual in Sendillo; Sandra gets no spend button
   [manual]. Build the optional resting marker + numbers panel (PR C) [no, until the
   number count makes it worth it].

## 13. Change log
**v2 (Codex round 1 + rotation requirement).**
1. Composer: the untouched picker is no longer an explicit override; the sender is
   resolved at submit time; unavailable/error never auto-select the default; empty-picker
   auto-fill disabled under the flag; stale-page test added.
2. "Newest" defined as last actually sent (`coalesce(sent_at, created_at)`), with
   out-of-order release tests; decision 2 reworded.
3. Sender selected separated from message permitted; the identity rule is explicitly
   unchanged; E2 outcomes corrected; tests through send, queue, release and the real
   caller bodies.
4. E1/E2 computed from one statement; transition test.
5. Outstanding-work audit with per-row disposition, recovery for flag-induced pauses and
   skipped reminders, monitoring scoped to affected paths, flip moved outside send hours.
Non-blocking: new pause reason bucketed for operators; pinning SQL statements narrowed
and eligibility differences enumerated, other-brand test number disclosed; cached
composer default handled by (1); production/provider facts labelled as dated
observations and the cron finding reworded.
Added: §6 rotation runbook, retirement options, optional PR C; pinning's immutability
recorded as incompatible with rotation.

**v3 (Codex round 2).**
1. Inline reply brought into scope: both lead-page callers send in `auto` mode under the
   flag and the server resolves at submit; the default step is permitted only for
   `auto`; stale-page, no-inbound and same-phone/other-property tests.
2. Clock-only windows replaced by the quiet gate (§6.6: per-timezone send windows,
   pending attempts, active claims, drain) for both the attach and the flip; after an
   attach every existing number is verified Active.
3. Lookup-failure pauses are identifiable by a fixed error prefix and recovered through
   `retrySequenceStep` after checking the durable outcome; reminder retries tracked;
   recovery test added.
4. Rollout audit covers every automatic attempt, including untagged rows and attempts
   with no message row, and compares against resolution-time evidence; fixtures prove
   it catches an untagged default regression and accepts E2 / frozen-queue cases.
Non-blocking: the pinning/rotation objection narrowed; release requires an
outstanding-work inventory.

**v4 (Codex round 3).** 1. The audit no longer rebuilds resolution-time history: the
resolver records its own decision (`senderSource`, `senderEvidenceId`, tier) on every
flag-on row, and the audit sorts rows into consistent / wrong / reconcile. 2. Reminder
recovery never suggests a manual text beside a live retry; uncertain and accepted
outcomes stay reconciliation-only. Added a short "Known edge cases" list (§9) for
unlikely timing cases that are recorded rather than designed for.

**v4.1 (wording only, after approval).** Recorded Jarrad's rotation decision: rotated-out
numbers are kept, paused for new campaign sends, and can return; purpose noted as
carrier cool-off beside the open Sendillo question. No behaviour described in the
approved plan changed.

**v4.2 (wording only).** Added what Sendillo support told Jarrad (June and July 2026),
that the rotation cadence is unconfirmed in writing, and the T-Mobile 2,000/day cap as a
known constraint. No behaviour changed.
