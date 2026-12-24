# Local-number follow-ups — plan (v1)

Date: 2026-12-24. Status: **plan only, build not authorized.** Code refs are `origin/main`
@ `45d8a5d7e`. Production facts are read-only SQL on `copflsklaefwzipsrjqz`, 2026-12-24
~21:45 UTC.

## 1. Goal and non-goals

**Goal.** When Sandra sends a seller-facing Sendillo text that has no campaign and no
reply to answer, it goes out from the business number Sandra last used with that seller
phone, instead of the env default Kansas City number. An Indianapolis seller first
texted from `+13177323892` keeps getting drips, Norma precall texts and appointment
reminders from `+13177323892`; a Savannah seller from `+19126419288`.

**Non-goals.**
- No multi-number campaigns, no even split, no pinning table writes. The PR #971 objects
  (`sms_sender_settings`, `sms_sender_assignments`, `resolve_sms_sender`,
  `admit_sms_submission`, …) stay untouched and off.
- No change to which number a **campaign** uses (still the campaign's Delivery sender,
  passed as explicit `from` by `bulk-queue.ts:173-197`, `:549`).
- No change to replies (routing-v2, inline reply, inbox bulk reply already answer from
  the number the seller texted), rep SMS (rep's own number), or internal alerts
  (`REP_SMS_FROM_NUMBER`).
- No seller-facing wording, rule, template or classifier change.
- No migration. No texts sent and no campaign launched by any step of this plan.
- Does not choose a number for a seller Sandra has never texted (§7 risk 1).
- Does not add a Sendillo messaging-status pre-check to the send gate (§5.2).

## 2. Current state (verified)

**Resolver.** `resolveOutboundFromAddress` (`src/lib/messaging/send.ts:2849-2987`),
called by immediate send (`:858`) and `queueForLater` (`:1610`, stamps `from_address`
at `:1677`). Order: explicit `from` (`:2870`) → sticky = newest inbound `to_address`
for the same contact + property + seller phone (`:2875`, `:2989-3019`) → campaign
Delivery sender if `campaignId` (`:2891`) → provider default `SENDILLO_FROM_NUMBER`
(`:2910-2919`), reached only when `allowDefaultFromWhenNoSticky || !requireStickyFrom
|| !supportsInventory`. Then the inventory gate (`:2922-2984`): the number must have a
`provider_sender_numbers` row with `status='active'` (`delivery.ts:346-369`); the gate
does **not** read `messaging_status`.

**Seller-facing callers that reach the env default** (no campaign, seller never replied
on that contact + property):

| Caller | Call | Flags |
|---|---|---|
| Drips | `src/lib/sequences/tick.ts:532-538` | `requireStickyFrom`, `allowDefaultFromWhenNoSticky` |
| Norma precall SMS | `src/lib/norma/precall-sms.ts:89-99` | same |
| Seller appointment reminder | `src/lib/my-leads/seller-reminder.ts:359-366` | neither (so default allowed) |
| Lead-page composer default | `src/app/(dashboard)/leads/[id]/page.tsx:650-669` picks newest inbound `to_address`, else the provider default, and the composer sends it as explicit `from` (`send-sms-stamped.ts:100-108`) | explicit |

Callers that never reach the default and are unchanged: bulk/campaign queue (explicit
campaign sender), queued release (stamped `from_address`, `send.ts:1858-1902`),
routing-v2 / held drafts (`ai-responder/dispatch.ts:6844`, inbound's number),
asked-offer backfill (sticky-only), rep SMS (`rep-sms.ts`), inbox bulk reply
(`inbox/reply-dispatch-sql.ts`, sender frozen from the inbound), hot-seller / hold
alerts and rep reminders (internal recipient, `notifications/rep-sms.ts`).

**Opening-identity rule** (`send.ts:870-901`, `:181-229`): a body without the opener
identity is refused unless a `sent`/`delivered` outbound or a received inbound exists for
that exact (seller phone, business number) pair. So today a drip follow-up to a
non-replying Indianapolis seller resolves to the KC default and is then **refused**
(`db_error`), which pauses the enrollment as `provider_failed` (`tick.ts:893-925`). The
defect is "follow-ups do not go out, or go out from 816 when the body carries the
identity" — both are fixed by resolving the number the seller already knows.

**Inbound threading.** `resolveInboundThread(from, to)` narrows candidate properties by
the business number (`src/lib/messages/threading.ts:340-377`); the conversation id is
keyed on contact + property only (`:176-185`). Status receipts match on provider
message id.

**Sendillo** (public OpenAPI `https://www.sendillo.com/api/v1/openapi` + public docs,
read 2026-12-24): `from` is required on every send and is chosen by the caller; no
sticky-sender, pool or messaging-service feature; errors `invalid_sender` and
`invalid_campaign_sender`; no documented per-number rate limit; inbound webhook carries
`data.from` (seller) and `data.to` (business number), no thread id.
`GET /api/v1/numbers/purchased` returns `numberStatus`, `messagingStatus`,
`attachedBrand`, `attachedCampaign`.

**Production.**
- `sms_sender_settings` 0 rows, `sms_sender_assignments` 0 rows (pinning off, never used);
  `campaign_sender_numbers` 279 rows (PR #971 backfill + mirror trigger).
- `provider_sender_numbers`: 4 rows, all `status='active'`: `+18164876899` and
  `+18164876883` (Active, "Kansas City Metro SMS Outreach", BMH Group), `+18163780213`
  (messaging Inactive, not assigned), `+18162939379` (Active, another brand).
  **`+13177323892` and `+19126419288` are not in the catalog.** Last sync
  2026-12-24 21:15:47 UTC. The sync runs inside the `sendillo-health-snapshot` cron
  (`vercel.json`, every 15 min, from 06:00 America/Chicago, needs `SENDILLO_ORG_ID`;
  `route.ts:22-29`, additive). The snapshot row was also last written 21:15:44, so the
  cron missed its 21:30 and 21:45 runs. The other trigger is the Campaigns page refresh
  (`campaigns/actions.ts:900-916`, full sync, deactivates numbers missing from Sendillo).
- Sendillo outbound history, non-rep: 165,406 seller phones; all `sent`/`delivered` rows
  are from `+18164876899` except 4 rows to one phone from `+18162939379` (August test
  campaigns). 8 phones have rows from more than one number. Older rows have a null
  `from_address` or a number that is not in the catalog (`+18162804181`).
- Index `idx_messages_org_to_sms_outbound_created`
  (`messages (org_id, to_address, created_at desc, id desc) where direction='outbound'
  and channel='sms'`) exists in production (PR #971).
- 4,675 active drip enrollments.

## 3. Decision

**Pick: a narrow "established sender" step in the existing resolver, behind an env flag
that ships off.** One code PR, no migration.

**Rejected: switching on the multi-number plan's pinning (its PR 2).** Reasons, each
checked in the merged SQL:
1. It cannot express this use case with allocation off. `sms_sender_resolve_core`
   (`20261112120100_…rpcs.sql:453-466`) lets a campaign allocate only when its primary
   equals `default_sender_phone`; an Indianapolis campaign whose primary is the 317
   number answers `campaign_has_no_sendable_number`. Using a non-default number needs
   pinning **and** allocation on, which the plan gates behind its PRs 2, 3 and (for the
   adoption runner) 4, the inbox ledger change, and a ~20-minute sending pause.
2. Rollback is one-way: pinning cannot be turned off once any seller is assigned to a
   non-default number (`enforce_sms_sender_settings`, `:311-323`). The first 317 send
   would make it permanent.
3. A listed PR #971 follow-up is live in the SQL: evidence requires the number to be
   sendable at that instant (`sms_sender_evidence` → `is_pool_sender`, `:198`, `:216`).
   An unassigned Indianapolis seller resolved during a blip — like today's, while
   numbers were being attached — gets no evidence, falls to step 5, and is assigned the
   KC default **immutably**.
4. Size: fence on three submission paths, release adoption, hold states, composer lock,
   conflict preview. Weeks of work and review for a two-market need.

**Strongest case against the pick.**
- *It infers instead of recording.* The number is recomputed from history on each send,
  so it can move: a manual composer send from another number makes later automation
  follow that number. Pinning would hold one number forever. Answer: "follow the number
  the seller last saw from us" is the behaviour wanted here, the only actors who can
  move it are Jarrad's own explicit picks, and no state means nothing to reconcile or
  unwind.
- *Two mechanisms.* The pinning schema stays dormant and this adds a second, weaker
  rule that a later pinning build must absorb. Answer: the rule is the plan's own
  evidence step 2b (newest non-rep `sent`/`delivered` outbound), so adoption under
  pinning would assign the same number; §8 lists the differences. The step is ~60 lines
  behind one flag and is deleted when `resolve_sms_sender` is wired.
- *No concurrency guarantee.* Two first contacts racing can use two numbers. Answer:
  true today as well; first contacts are campaign sends with an explicit number, and
  this change does not touch them.
- *It does not know a seller's market.* A seller Sandra has never texted still gets the
  KC default on a campaign-less first text (§7 risk 1). Pinning does not solve that
  either (its step 5 is the same default).

If Jarrad later wants several numbers inside one campaign, the multi-number plan is
still the route; this change neither blocks nor advances it.

## 4. Design

### 4.1 Established sender (definition)

For org `O`, provider `sendillo`, seller phone `P` (normalised E.164, the send's
`to_address`):

*Candidate rows* = `messages` with `org_id = O`, `channel='sms'`, `direction='outbound'`,
`provider='sendillo'`, `to_address = P`, `from_address` not null, **not rep traffic**
(`metadata->repSms` is null; rep rows are written with that key by
`rep-sms.ts` through the shared pipeline), and `from_address` **is a catalog number**
(any `provider_sender_numbers` row for `O` + `sendillo`, whatever its status). Rows from
numbers Sandra's catalog has never held (legacy `+18162804181`, null) are not candidates.

1. **E1** — newest candidate with `status in ('sent','delivered')`
   (`created_at desc, id desc`).
2. **E2** — else newest candidate of any other status (queued, paused, pending, failed).
   This covers a seller whose local-number opener is still queued, in flight, or failed:
   the number Sandra last tried for them is still their number; a failed 317 opener must
   not turn into an 816 follow-up.
3. Else: no established sender.

Phone-wide on purpose (not per contact/property): one seller phone sees one number.

### 4.2 Resolver change (`send.ts`)

New flag `SMS_ESTABLISHED_SENDER_ENABLED` (env, parsed like `envFlag`, **default off**,
read on every call). New `fromSource` value `"established"`.

In `resolveOutboundFromAddress`, after the campaign step and **immediately before** the
default step, under exactly the default step's existing condition and only for
inventory providers:

```
if (!fromAddress && flagOn && supportsInventory &&
    (allowDefaultFromWhenNoSticky || !requireStickyFrom)) {
  established = loadEstablishedSender(orgId, providerId, toAddress)   // §4.1
  if (lookup error)  -> { ok:false, db_error }          // fail closed, never the default
  if (established)   -> fromAddress = it; fromSource = "established"
}
// existing default step runs only if fromAddress is still null
```

Inventory gate, extended for the new source only:
- established number `approved` → send from it.
- established number in the catalog but not `active` → **no fallback to the default**:
  return `blocked_no_approved_sender` with `senderSource: "established"` (new optional
  field on that outcome) and a reason naming the number.

Consequences by construction:
- Explicit, sticky and campaign results are untouched (the step runs only when all
  three produced nothing).
- Sticky-only callers (asked-offer backfill, composer without a pick) never reach it.
- With the flag off the function is byte-for-byte today's path (no extra query).
- The catalog rows are read once per resolution and shared by the candidate filter and
  the gate (today `getSenderInventoryState` already reads them all; `delivery.ts:354`).
  Cost when the step runs: one catalog read (existing) + one or two indexed `messages`
  reads on `idx_messages_org_to_sms_outbound_created`.

Rows whose number came from this step carry `metadata.senderSource = "established"`
(merged into the pending insert at `send.ts:~905` and the queue insert at `:1660-1687`).
Evidence for the rollout checks; nothing reads it.

### 4.3 Callers

- **Drips** (`tick.ts`): no call change. In the `blocked_no_approved_sender` case
  (`:845-864`), when `outcome.senderSource === "established"` the enrollment is paused
  with `pause_reason = "established_sender_unavailable"` instead of the first-touch
  reason (`pause_reason` is free text; `20261008143600_…:5`). Same skip + pause
  mechanics as today.
- **Norma precall** (`precall-sms.ts:104-109`): no change; a blocked outcome is already
  `refused` (no text, call still placed).
- **Seller reminder** (`seller-reminder.ts:416-418`): no change; blocked outcomes are
  already `skipped` with the status as reason.
- **Lead-page composer default** (`leads/[id]/page.tsx:650-669`): with the flag on,
  `preferredFromNumber` = newest inbound `to_address` → **established sender for the
  page's destination phone, if `active` in the catalog** → provider default. Uses the
  same exported helper. The picker stays free; an explicit pick still wins.

### 4.4 What a seller sees, by case (flag on)

| Seller history (non-rep Sendillo) | Drip / precall / reminder / composer default |
|---|---|
| Only `+18164876899` (every KC seller today) | `+18164876899` — same as today |
| Opener `sent`/`delivered` from 317 or 912 | that number |
| Opener from 317 still queued, pending or failed | 317 |
| Seller replied on this contact + property | number they texted (sticky, unchanged) |
| KC earlier, then a newer 317 campaign text | 317 (newest) |
| Never texted | default (unchanged) |
| Established number deactivated in catalog | nothing sent; drip paused `established_sender_unavailable`; reminder skipped; precall refused |

## 5. Required topics

### 5.1 Backfill / adoption
None. Nothing is stored, so there is nothing to backfill. For every seller already
texted from KC the established sender equals today's default, so flipping the flag
changes nothing for them. This is checked, not assumed: rollout step 3 runs a read-only
query listing every seller phone whose established sender differs from
`SENDILLO_FROM_NUMBER` (expected: the one August test phone on `+18162939379`, plus
anything texted from 317/912 by then). Any unexpected row stops the flip.

### 5.2 A number goes inactive
Two different things, kept separate:
- **Catalog-inactive** (`provider_sender_numbers.status <> 'active'`): only the manual
  full sync sets this, when Sendillo no longer lists the number (released). Flag on:
  those sellers' campaign-less texts are held (§4.4 last row), never rerouted to KC.
  Recovery: number back in Sendillo → sync → resume the paused enrollments (filter
  `pause_reason = 'established_sender_unavailable'`).
- **Sendillo messaging blip** (`messagingStatus` Inactive while numbers are being
  attached; PR #971 measured ~8 minutes for every number on the campaign). Sandra's send
  gate does not look at `messaging_status` for any sender, today or after this change.
  Sendillo rejects the send (`invalid_campaign_sender`), nothing reaches the seller from
  any number, and the caller handles `provider_failed` as it does today (drip paused
  `provider_failed`, 14 such enrollments exist now). This change does not make that
  worse and never substitutes another number. Turning the blip into a hold-and-retry is
  a separate, all-senders change (§9 follow-up 1); operationally: attach numbers outside
  send hours.

### 5.3 Inbound threading
No change to inbound code. The seller keeps one business number in their phone, so
replies arrive on it, thread by that number as today, and are answered from it (sticky).
Today's wrong-number follow-up would instead invite a reply to a second number, which
the matcher may resolve to a contact-level thread.

### 5.4 Rollback switch
Unset `SMS_ESTABLISHED_SENDER_ENABLED` in Vercel production and redeploy (minutes).
Stateless: no rows to repair, no assignment to unwind; rows already queued keep their
stamped number and release as stamped. During a deploy, old and new instances may
disagree for seconds; each send is individually valid under one rule or the other.
After rollback, sellers revert to today's behaviour.

## 6. Tests / acceptance matrix

All written before the implementation they cover. No real seller text in any fixture.

**Unit — `send.test.ts` (resolver, mocked client)**

| # | Case | Expect |
|---|---|---|
| U1 | flag off, no sticky, history on 317 | default; no history query issued |
| U2 | flag on, E1 on 317 (active) | 317, `senderSource: established` in metadata |
| U3 | flag on, sticky inbound on 912, history on 317 | 912 (sticky wins) |
| U4 | flag on, explicit `from` | explicit; no history query |
| U5 | flag on, `campaignId` with Delivery sender | campaign sender |
| U6 | flag on, only rep rows on another number | default |
| U7 | flag on, newest row from a non-catalog number, older `delivered` from 317 | 317 |
| U8 | flag on, only queued / pending / failed rows on 317 | 317 (E2) |
| U9 | flag on, `delivered` on KC older, `failed` on 317 newer | KC (E1 before E2) |
| U10 | flag on, `delivered` KC then newer `delivered` 317 | 317 |
| U11 | flag on, established 317 catalog-inactive | `blocked_no_approved_sender`, `senderSource: established`; default not used |
| U12 | flag on, history lookup errors | `db_error`; default not used |
| U13 | flag on, no history | default (today's result) |
| U14 | flag on, sticky-only caller (`requireStickyFrom`, no allow-default), history on 317 | today's "No sticky sending number" error |
| U15 | flag on, `queueOnly` | queued row stamped 317 + metadata |
| U16 | flag on, history only for a different seller phone of the same contact | default |

**Integration — real Postgres (`send.integration.test.ts`)**
- I1: the `metadata->repSms is null` filter excludes a rep row and keeps a non-rep row.
- I2: E1/E2 ordering with ties on `created_at` broken by `id`.
- I3: org isolation — another org's rows to the same phone are not candidates.
- I4: `explain` of the E1 query uses `idx_messages_org_to_sms_outbound_created`.
- I5: opening identity — seller with a `delivered` opener from 317 and a follow-up body
  without identity: flag off → refused (today); flag on → sent from 317.

**Callers**
- `tick.test.ts`: drip to a 317-history seller sends from 317; established-unavailable
  pauses with `established_sender_unavailable` and writes the skipped run; first-touch
  pause reason unchanged for the default source.
- `precall-sms.test.ts`, `seller-reminder.test.ts`: number passed through; blocked
  outcome maps to `refused` / `skipped` as today.
- Lead page: default picker value is 317 for a 317-history seller with no inbound; flag
  off → provider default.
- Existing suites for bulk queue, release, routing-v2 dispatch, rep SMS, inbox reply,
  asked-offer backfill stay green **unchanged** (golden: flag off = today).

**Gate for the PR:** typecheck, unit, local SQL integration, delivery integration green;
Claude review; Codex (`gpt-6-astra`) `APPROVE_MERGE: YES` at the current head; CI green.

## 7. Risks

1. **Campaign-less first text to a new-market seller still uses the KC default.**
   Nothing in Sandra maps a seller to a market. Mitigation: Indianapolis and Savannah
   first texts go out through a campaign with the local number selected (already
   supported). Flagged for Jarrad (§10).
2. **The catalog does not contain the new numbers yet**, and the sync cron has missed
   two runs. Until both rows exist and are `active`, no campaign can select them and
   this change has nothing to follow. Rollout step 0.
3. **A later KC campaign that includes an Indianapolis seller** texts them from the KC
   number (campaign sender is explicit) and, being newest, becomes their established
   sender. Campaign list hygiene; unchanged by this plan.
4. **Messaging-status blip** — §5.2; unchanged from today.
5. **Flag is per deployment**, not instant — §5.4.
6. **PostgREST JSON filter** for rep exclusion behaves differently than assumed → I1
   proves it on real Postgres before merge.

## 8. Relation to the multi-number plan
Untouched: every PR #971 table, trigger and RPC. Same rule as its evidence step 2b.
Differences a future pinning build must absorb: (a) this keeps the existing
contact + property sticky step first, the plan uses phone-wide inbound; (b) this has E2
(any-status fallback) where the plan has commitments with a conflict state; (c) this
holds on a catalog-inactive number where the plan's evidence skips a non-sendable one.
When `resolve_sms_sender` is wired, this step and its flag are removed.

## 9. Slices

| PR | Content | Depends on |
|---|---|---|
| A | This plan doc | none |
| B | `loadEstablishedSender` + resolver step + flag (off) + metadata stamp; drip pause reason; lead-page default; tests in §6 | none |

No migration. Switch-on is an env change, not a PR.

Follow-ups (not in B): (1) hold-and-retry on Sendillo `messagingStatus` for all senders;
(2) find why `sendillo-health-snapshot` missed runs on 2026-12-24.

## 10. Rollout

0. **Catalog (no code).** Confirm `+13177323892` and `+19126419288` exist in
   `provider_sender_numbers` with `status='active'`, `messaging_status` Active,
   `attached_campaign` "Kansas City Metro SMS Outreach", `attached_brand` "BMH Group".
   If the cron has not added them, find out why it stopped (Vercel cron log for
   `/api/cron/sendillo-health-snapshot`); the Campaigns-page refresh is the manual
   trigger. If a sync runs and they are still absent, Sendillo's purchased list is not
   returning them: stop and resolve that first.
1. Merge PR B, flag off. Check: production behaviour identical (no row carries
   `metadata.senderSource`).
2. Jarrad creates the Indianapolis / Savannah campaigns with the local number as the
   campaign sender (his call and timing; nothing in this plan sends).
3. **Pre-flip diff (read-only SQL).** List seller phones whose established sender ≠
   `SENDILLO_FROM_NUMBER`. Expected: the August test phone, plus phones texted from
   317/912. Anything else stops the flip.
4. **Flip** `SMS_ESTABLISHED_SENDER_ENABLED=true` in Vercel production, redeploy. Any
   time of day; it sends nothing by itself.
5. **Checks, 24 h and 72 h.** Rows with `metadata.senderSource='established'`: every one
   has `from_address` equal to that seller's previous number; zero outbound rows from the
   KC default to a phone whose prior history is only 317/912; zero enrollments paused
   `established_sender_unavailable`; `provider_failed` pause count not above baseline.
6. **Rollback** — §5.4.

## 11. Jarrad decisions (default in brackets)
1. New-market first texts always go through a campaign with the local number; a
   campaign-less first text still uses the KC number [accept for now].
2. When a seller has been texted from two numbers, follow-ups use the newest one
   [yes].
