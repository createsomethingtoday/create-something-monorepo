# LinkedIn and Schedule delivery recovery

Both queue consumers claim an existing D1 row before dispatch. A second delivery cannot take a claim merely because it is old. A crash before the send can therefore hold an unsent item. Investigate using the row ID and Worker logs, without copying message content, tokens or recipient details into tickets.

## Read-only triage

Run the first query on Agency's create-something-db and the second on schedule-mcp-db. These are candidates for investigation, including ordinary in-flight work. Creation time is not the time a claim was taken.

```sql
SELECT id, status, scheduled_for, posted_at, post_id
FROM social_posts WHERE status IN ('queued','sending','held','failed')
ORDER BY scheduled_for LIMIT 100;

SELECT id, status, trigger_type, created_at, sent_at, error_message
FROM notification_log WHERE status IN ('queued','failed')
ORDER BY created_at LIMIT 100;
```

- Social queued means awaiting queue delivery or a safe preflight retry. Sending means a claim exists. Held means submission or receipt is uncertain. Posted confirms a LinkedIn post, while reminded confirms a reminder email only. A missing follow-up comment never authorizes reposting.
- Schedule queued with enqueue:claimed means queue publication was attempted or interrupted. A delivery:safe_retry marker permits a bounded retry after a rate limit. A delivery:held: marker blocks replay even if the status is queued or failed. Review sibling reminders sharing the same dedup key.
- Check the exact provider account and destination for evidence of acceptance. For Resend correlate the operation with schedule-notification/<notification ID> or social-reminder/<post ID>. If accepted, reconcile the receipt under the owning operator's authority. If evidence is missing, leave the claim intact and escalate. Never reset or resend solely because of a timeout, failed log entry or elapsed time. Before any separately authorized recovery verify no in-flight work, current permissions, recipient, payload and authoritative proof of non-delivery.

Reminder keys now include the event start time. Existing keys without that timestamp suppress a second enqueue for the same event and lead time. An old queued reminder without a verifiable start time is left for review. Check for these rows during cutover. The same applies if the event is cancelled or moved, or the recipient loses eligibility. A new start time can produce its own reminder for the new occurrence.

## Validation and rollout

Run from the monorepo root using Node with TypeScript stripping and node:sqlite support.

```sh
node --experimental-strip-types --test packages/agency/workers/social-poster/test/delivery.test.mjs packages/schedule-mcp/tests/notifier.test.mjs
for worker in packages/agency/workers/social-poster packages/schedule-mcp/workers/notifier; do
  (cd "$worker" && node ../../../../scripts/run-wrangler.mjs deploy --config ./wrangler.toml --dry-run) || exit 1
done
```

No schema migration is needed. Verify the target names social-poster and schedule-notifier, record current versions, and check queued work before rollout. Use the explicit Worker config to avoid selecting a parent project. Recheck bindings, schedules and consumers after release. Observe ordinary deliveries without generating external test messages.

The previous versions bypass these claims. If rollback is necessary, first pause dispatch under the owning release procedure, reconcile pending messages and quarantine uncertain work. Do not expose retained messages to a legacy consumer. Prefer a forward repair preserving the guards.
