/**
 * Schedule Notifier Worker
 *
 * Cron-triggered reminder scanner + Queue-based email delivery via Resend.
 * Reads from the same D1 database as the Schedule MCP server.
 *
 * Three-Tier Framework:
 *   Orchestration (cross-cutting) — cron scans, queue processes
 *   Automation (Tools tier) — Resend email delivery
 *   Insight (cross-cutting) — notification_log audit trail
 */

interface Env {
  DB: D1Database;
  NOTIFICATION_QUEUE: Queue;
  RESEND_API_KEY: string;
  // Twilio removed — Resend handles all notification delivery
}

interface NotificationMessage {
  notification_id: string;
  phone: string; // kept for log compatibility — delivery goes to email
  email: string;
  message: string;
  member_id: string;
  trigger_type: string;
}

// =============================================================================
// Fetch Handler (Health Check)
// =============================================================================

async function handleFetch(request: Request, env: Env): Promise<Response> {
  return new Response(
    JSON.stringify(
      {
        name: 'schedule-notifier',
        version: '1.1.0',
        description: 'Email notification worker for Schedule MCP (via Resend)',
        triggers: {
          cron: '*/5 * * * * (reminder scanner)',
          queue: 'schedule-notifications (email delivery via Resend)',
        },
      },
      null,
      2,
    ),
    {
      headers: { 'Content-Type': 'application/json' },
    },
  );
}

// =============================================================================
// Cron Handler — Reminder Scanner
// =============================================================================

async function handleScheduled(env: Env): Promise<void> {
  const nowSeconds = Math.floor(Date.now() / 1000);

  // 1. Process pending notifications (from tool hooks — changes, conflicts, manual)
  await processPendingNotifications(env, nowSeconds);

  // 2. Scan for upcoming event reminders
  await scanForReminders(env, nowSeconds);
  await processPendingNotifications(env, nowSeconds);
}

/**
 * Pick up notifications written by the MCP tools (status = 'pending')
 * and enqueue them for email delivery.
 */
async function processPendingNotifications(env: Env, nowSeconds: number): Promise<void> {
  const pending = await env.DB.prepare(
    `SELECT nl.*, m.email as member_email
       FROM notification_log nl
       JOIN members m ON m.id = nl.member_id
       WHERE nl.status = 'pending'
         AND m.email IS NOT NULL AND trim(m.email) != ''
         AND (nl.scheduled_for IS NULL OR nl.scheduled_for <= ?)
       ORDER BY nl.created_at ASC
       LIMIT 50`,
  )
    .bind(nowSeconds)
    .all<{
      id: string;
      member_id: string;
      phone: string;
      member_email: string | null;
      message: string;
      trigger_type: string;
    }>();

  if (pending.results.length === 0) return;

  const messages: MessageSendRequest<NotificationMessage>[] = [];

  for (const row of pending.results) {
    if (!row.member_email) {
      console.warn(`[notifier] Skipping ${row.id}: member ${row.member_id} has no email`);
      continue;
    }

    // Claim before enqueueing. A crash or ambiguous queue response stays visible
    // as queued; never automatically re-enqueue uncertain submissions.
    const claimed = await env.DB.prepare(
      `UPDATE notification_log SET status = 'queued', error_message = 'enqueue:claimed' WHERE id = ? AND status = 'pending'`,
    )
      .bind(row.id)
      .run();
    if (claimed.meta.changes !== 1) continue;
    messages.push({
      body: {
        notification_id: row.id,
        phone: row.phone,
        email: row.member_email,
        message: row.message,
        member_id: row.member_id,
        trigger_type: row.trigger_type,
      },
    });
  }

  if (messages.length > 0) {
    await env.NOTIFICATION_QUEUE.sendBatch(messages);
    console.log(`[notifier] Enqueued ${messages.length} pending notifications`);
  }
}

/**
 * Scan for events that need reminder notifications.
 * For each member with reminders enabled, check their reminder windows.
 */
async function scanForReminders(env: Env, nowSeconds: number): Promise<void> {
  // Get all members with reminders enabled and email set
  const members = await env.DB.prepare(
    `SELECT m.id, m.name, m.email, m.phone, np.reminder_minutes_1, np.reminder_minutes_2, np.reminder_minutes_3
       FROM members m
       JOIN notification_preferences np ON np.member_id = m.id
       WHERE np.reminders_enabled = 1 AND np.sms_enabled = 1 AND m.email IS NOT NULL`,
  ).all<{
    id: string;
    name: string;
    email: string;
    phone: string | null;
    reminder_minutes_1: number;
    reminder_minutes_2: number;
    reminder_minutes_3: number;
  }>();

  if (members.results.length === 0) return;

  // For each member, check each reminder window
  for (const member of members.results) {
    const windows = [
      member.reminder_minutes_1,
      member.reminder_minutes_2,
      member.reminder_minutes_3,
    ].filter((m) => m > 0);

    for (const minutesBefore of windows) {
      const windowStart = nowSeconds + minutesBefore * 60 - 150; // 2.5 min tolerance
      const windowEnd = nowSeconds + minutesBefore * 60 + 150;

      // Find events starting within this reminder window
      // that this member is a participant of (or owns the calendar)
      const events = await env.DB.prepare(
        `SELECT DISTINCT e.id, e.title, e.start_time, e.calendar_id, c.name as calendar_name
           FROM events e
           JOIN calendars c ON c.id = e.calendar_id
           LEFT JOIN event_participants ep ON ep.event_id = e.id
           WHERE e.start_time >= ? AND e.start_time <= ?
             AND e.status != 'cancelled'
             AND (c.owner_id = ? OR ep.member_id = ?)`,
      )
        .bind(windowStart, windowEnd, member.id, member.id)
        .all<{
          id: string;
          title: string;
          start_time: number;
          calendar_id: string;
          calendar_name: string;
        }>();

      for (const event of events.results) {
        // Bind new reminders to the exact occurrence. Respect pre-upgrade keys
        // when scanning to avoid duplicating a reminder already delivered.
        const legacyKey = `reminder:${member.id}:${event.id}:${minutesBefore}`;
        const dedupKey = `${legacyKey}:${event.start_time}`;

        // Format the reminder message
        const timeStr = formatTime(event.start_time);
        const leadStr = formatLeadTime(minutesBefore);
        const message = `Reminder: "${event.title}" starts ${leadStr} (${timeStr})`;

        // Create notification log entry
        const notifId = crypto.randomUUID();
        await env.DB.prepare(
          `INSERT INTO notification_log
               (id, member_id, event_id, trigger_type, phone, message, status, dedup_key, created_at)
             SELECT ?, ?, ?, 'reminder', ?, ?, 'pending', ?, ?
             WHERE NOT EXISTS (SELECT 1 FROM notification_log WHERE dedup_key IN (?, ?))`,
        )
          .bind(
            notifId,
            member.id,
            event.id,
            member.phone ?? '',
            message,
            dedupKey,
            nowSeconds,
            dedupKey,
            legacyKey,
          )
          .run();
      }
    }
  }
}

// =============================================================================
// Queue Handler — Email Delivery via Resend
// =============================================================================

async function handleQueue(batch: MessageBatch<NotificationMessage>, env: Env): Promise<void> {
  for (const msg of batch.messages) {
    const { notification_id, email, message, member_id, trigger_type } = msg.body;

    // Durable one-way claim: redelivery cannot cross the provider boundary twice.
    // A claimed row with no receipt is held for operator reconciliation.
    const claimed = await env.DB.prepare(
      `UPDATE notification_log SET error_message = 'delivery:held:claim_without_receipt'
       WHERE id = ? AND status = 'queued'
       AND (error_message IS NULL OR error_message = 'enqueue:claimed' OR error_message = 'delivery:safe_retry')
       AND message = ? AND member_id = ? AND trigger_type = ? AND member_id IN (SELECT id FROM members WHERE email = ?)
       AND (scheduled_for IS NULL OR scheduled_for <= unixepoch())
       AND (trigger_type != 'reminder' OR (
         EXISTS (
           SELECT 1 FROM events e
           JOIN calendars c ON c.id = e.calendar_id
           JOIN notification_preferences p ON p.member_id = notification_log.member_id
           WHERE e.id = notification_log.event_id AND e.status != 'cancelled'
             AND e.start_time > unixepoch() AND p.reminders_enabled = 1 AND p.sms_enabled = 1
             AND (c.owner_id = p.member_id OR EXISTS (
               SELECT 1 FROM event_participants ep WHERE ep.event_id = e.id AND ep.member_id = p.member_id
             ))
             AND notification_log.dedup_key IN (
               'reminder:' || p.member_id || ':' || e.id || ':' || p.reminder_minutes_1 || ':' || e.start_time,
               'reminder:' || p.member_id || ':' || e.id || ':' || p.reminder_minutes_2 || ':' || e.start_time,
               'reminder:' || p.member_id || ':' || e.id || ':' || p.reminder_minutes_3 || ':' || e.start_time
             )
         ) AND id = (
         SELECT original.id FROM notification_log original
         WHERE original.dedup_key = notification_log.dedup_key ORDER BY original.created_at, original.id LIMIT 1
       ) AND NOT EXISTS (
         SELECT 1 FROM notification_log other
         WHERE other.dedup_key = notification_log.dedup_key AND other.id != notification_log.id
         AND (other.status IN ('sent', 'failed') OR other.error_message LIKE 'delivery:held:%')
       )))`,
    )
      .bind(notification_id, message, member_id, trigger_type, email)
      .run();
    if (claimed.meta.changes !== 1) {
      msg.ack();
      continue;
    }

    try {
      await sendNotificationEmail(env, email, message, notification_id);
    } catch (error) {
      const detail =
        error instanceof SafeRetryError
          ? 'rate_limit_retry_exhausted'
          : error instanceof Error && /^(provider_|RESEND_API_KEY)/.test(error.message)
            ? error.message
            : 'provider_outcome_unknown';
      if (error instanceof SafeRetryError && msg.attempts < 4) {
        await env.DB.prepare(
          `UPDATE notification_log SET error_message = 'delivery:safe_retry' WHERE id = ? AND status = 'queued' AND error_message = 'delivery:held:claim_without_receipt'`,
        )
          .bind(notification_id)
          .run();
        msg.retry();
      } else {
        await env.DB.prepare(
          `UPDATE notification_log SET status = 'failed', error_message = ? WHERE id = ? AND status = 'queued' AND error_message = 'delivery:held:claim_without_receipt'`,
        )
          .bind(`delivery:held:${detail}`, notification_id)
          .run();
        msg.ack();
      }
      continue;
    }
    // Receipt persistence is deliberately outside the send catch. If it fails,
    // the durable claim remains held and a redelivery cannot resend the email.
    await env.DB.prepare(
      `UPDATE notification_log SET status = 'sent', sent_at = ?, error_message = NULL WHERE id = ? AND status = 'queued' AND error_message = 'delivery:held:claim_without_receipt'`,
    )
      .bind(Math.floor(Date.now() / 1000), notification_id)
      .run();
    msg.ack();
  }
}

/**
 * Send notification email via Resend API.
 * Uses the same pattern as identity-worker/src/services/email.ts.
 */
async function sendNotificationEmail(
  env: Env,
  to: string,
  body: string,
  notificationId: string,
): Promise<void> {
  if (!env.RESEND_API_KEY) {
    throw new Error('RESEND_API_KEY not configured');
  }

  // Extract a subject from the body (first line or first 60 chars)
  const subject = body.length > 60 ? body.slice(0, 57) + '...' : body;

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    body { margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #000000; color: #ffffff; }
    .container { max-width: 560px; margin: 0 auto; padding: 32px 24px; }
    .logo { font-size: 12px; letter-spacing: 0.1em; color: rgba(255, 255, 255, 0.4); margin-bottom: 24px; }
    .message { font-size: 18px; line-height: 1.5; color: #ffffff; margin: 0; }
    .footer { margin-top: 32px; padding-top: 16px; border-top: 1px solid rgba(255, 255, 255, 0.1); font-size: 13px; color: rgba(255, 255, 255, 0.3); }
  </style>
</head>
<body>
  <div class="container">
    <div class="logo">SCHEDULE</div>
    <p class="message">${body}</p>
    <div class="footer">Johnson Family Calendar</div>
  </div>
</body>
</html>`;

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `schedule-notification/${notificationId}`,
    },
    body: JSON.stringify({
      from: 'Schedule <noreply@createsomething.io>',
      to,
      subject: `📅 ${subject}`,
      html,
    }),
  });

  if (!response.ok) {
    if (response.status === 429) throw new SafeRetryError('provider_rate_limit');
    throw new Error(`provider_rejected_http_${response.status}`);
  }
  const receipt = (await response.json()) as { id?: unknown };
  if (typeof receipt.id !== 'string' || !receipt.id) throw new Error('provider_receipt_invalid');
}

// =============================================================================
// Helpers
// =============================================================================

class SafeRetryError extends Error {}

function formatTime(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000);
  const hours = d.getUTCHours();
  const minutes = d.getUTCMinutes();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  const h = hours % 12 || 12;
  const m = minutes.toString().padStart(2, '0');
  return `${h}:${m} ${ampm} UTC`;
}

function formatLeadTime(minutes: number): string {
  if (minutes < 60) return `in ${minutes} minutes`;
  if (minutes === 60) return 'in 1 hour';
  if (minutes < 1440) return `in ${Math.round(minutes / 60)} hours`;
  if (minutes === 1440) return 'tomorrow';
  return `in ${Math.round(minutes / 1440)} days`;
}

// =============================================================================
// Worker Entry Point
// =============================================================================

export default {
  fetch: handleFetch,

  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(handleScheduled(env));
  },

  async queue(batch: MessageBatch<NotificationMessage>, env: Env): Promise<void> {
    await handleQueue(batch, env);
  },
};
