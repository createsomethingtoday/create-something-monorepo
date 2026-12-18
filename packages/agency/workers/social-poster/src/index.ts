/**
 * Social Poster Worker
 *
 * Zuhandenheit: The infrastructure disappears; the content distributes itself.
 *
 * - Cron trigger: Every 15 minutes, check for pending posts
 * - Queue consumer: Process posts from queue, call LinkedIn API
 * - Retry only before provider submission; ambiguous deliveries require reconciliation
 */

interface Env {
	DB: D1Database;
	SESSIONS: KVNamespace;
	POSTING_QUEUE: Queue<PostMessage>;
	LINKEDIN_API_VERSION: string;
	RESEND_API_KEY?: string;
}

interface PostMessage {
	postId: string;
	platform: 'linkedin';
	content: string;
	metadata?: {
		commentLink?: string;
		organizationId?: string;
	};
}

interface StoredToken {
	access_token: string;
	expires_at: number;
	scope: string;
}

interface PostRow {
	id: string;
	platform: string;
	content: string;
	scheduled_for: number;
	status: string;
	metadata: string | null;
}

const LINKEDIN_API = 'https://api.linkedin.com/v2';
const RESEND_API = 'https://api.resend.com/emails';
const FROM_ADDRESS = 'CREATE SOMETHING <noreply@createsomething.io>';
const NOTIFY_EMAIL = 'micah@createsomething.io';

// Organization ID → Name mapping
const ORGANIZATIONS: Record<string, { name: string; adminUrl: string }> = {
	'110433670': {
		name: 'CREATE SOMETHING',
		adminUrl: 'https://www.linkedin.com/company/110433670/admin/feed/'
	},
	'35463531': {
		name: 'WORKWAY',
		adminUrl: 'https://www.linkedin.com/company/35463531/admin/feed/'
	}
};

/**
 * Send reminder email for scheduled organization posts
 * (Until LinkedIn approves org posting scopes)
 */
async function sendOrgPostReminder(
	apiKey: string,
	organizationId: string,
	postContent: string,
	postId: string
): Promise<void> {
	const org = ORGANIZATIONS[organizationId];
	const orgName = org?.name || `Organization ${organizationId}`;
	const adminUrl =
		org?.adminUrl || `https://www.linkedin.com/company/${organizationId}/admin/feed/`;

	const escapedContent = postContent
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;');

	const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <style>
    :root { color-scheme: dark; }
  </style>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #000000; color: #ffffff;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #000000;">
    <tr>
      <td align="center" style="padding: 48px 24px;">
        <table width="560" cellpadding="0" cellspacing="0" border="0" style="max-width: 560px;">
          <tr>
            <td style="font-size: 11px; letter-spacing: 0.2em; text-transform: uppercase; color: #757575; padding-bottom: 48px;">
              Create Something
            </td>
          </tr>
          <tr>
            <td style="font-size: 24px; font-weight: 600; color: #ffffff; line-height: 1.3; padding-bottom: 16px;">
              ${orgName}
            </td>
          </tr>
          <tr>
            <td style="font-size: 14px; color: #757575; padding-bottom: 32px;">
              Scheduled post ready for manual publish
            </td>
          </tr>
          <tr>
            <td style="padding-bottom: 32px;">
              <a href="${adminUrl}" style="display: inline-block; background-color: #ffffff; color: #000000; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: 500; font-size: 14px;">Open LinkedIn Admin →</a>
            </td>
          </tr>
          <tr>
            <td style="font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; color: #757575; padding-bottom: 12px;">
              Content
            </td>
          </tr>
          <tr>
            <td style="background-color: #0d0d0d; border: 1px solid #1a1a1a; border-radius: 8px; padding: 20px; font-size: 14px; line-height: 1.7; color: #e5e5e5; white-space: pre-wrap;">
              ${escapedContent}
            </td>
          </tr>
          <tr>
            <td style="padding-top: 48px; border-top: 1px solid #1a1a1a; margin-top: 48px;">
              <p style="font-size: 13px; color: #4d4d4d; margin: 0;">
                Manual posting required for organization pages.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

	const response = await fetch(RESEND_API, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${apiKey}`,
			'Idempotency-Key': `social-reminder/${postId}`,
			'Content-Type': 'application/json'
		},
		body: JSON.stringify({
			from: FROM_ADDRESS,
			to: NOTIFY_EMAIL,
			subject: `${orgName} — Post Ready`,
			html
		})
	});

	if (!response.ok) {
		throw new Error(`Reminder rejected or uncertain: HTTP ${response.status}`);
	}
	const receipt = (await response.json()) as { id?: string };
	if (typeof receipt.id !== 'string' || !receipt.id) throw new Error('Missing reminder receipt');
}

export default {
	/**
	 * Cron handler: Find pending posts and queue them
	 */
	async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
		const now = Date.now();

		console.log(`[Cron] Checking for pending posts at ${new Date(now).toISOString()}`);

		// Find posts ready to send
		const posts = await env.DB.prepare(
			`SELECT id, platform, content, metadata
			 FROM social_posts
			 WHERE status = 'pending' AND platform = 'linkedin' AND scheduled_for <= ?
			 ORDER BY scheduled_for ASC
			 LIMIT 10`
		)
			.bind(now)
			.all<PostRow>();

		if (posts.results.length === 0) {
			console.log('[Cron] No pending posts found');
			return;
		}

		console.log(`[Cron] Found ${posts.results.length} posts to queue`);

		// Queue each post
		for (const post of posts.results) {
			// Claim before queue publication. A lost publication receipt stays visibly queued;
			// cron must never reset a row another consumer may already have claimed.
			const claim = await env.DB.prepare(
				`UPDATE social_posts SET status = 'queued', error = 'Queue publication in progress; reconcile if no delivery' WHERE id = ? AND status = 'pending' AND scheduled_for <= ?`
			)
				.bind(post.id, now)
				.run();
			if (claim.meta.changes !== 1) continue;
			const metadata = post.metadata ? JSON.parse(post.metadata) : undefined;

			await env.POSTING_QUEUE.send({
				postId: post.id,
				platform: post.platform as 'linkedin',
				content: post.content,
				metadata
			});

			console.log(`[Cron] Queued post ${post.id}`);
		}
	},

	/**
	 * Queue handler: Process posts and call LinkedIn API
	 */
	async queue(batch: MessageBatch<PostMessage>, env: Env): Promise<void> {
		for (const msg of batch.messages) {
			const { postId, platform, content, metadata } = msg.body;

			console.log(`[Queue] Processing post ${postId}`);

			let claimed = false;
			let sendStarted = false;
			const owner = `Delivery in progress or interrupted; reconcile before resetting: ${crypto.randomUUID()}`;
			try {
				const row = await env.DB.prepare(`SELECT * FROM social_posts WHERE id = ?`)
					.bind(postId)
					.first<PostRow>();
				if (
					!row ||
					platform !== 'linkedin' ||
					row.status !== 'queued' ||
					row.platform !== platform ||
					row.content !== content ||
					JSON.stringify(row.metadata ? JSON.parse(row.metadata) : {}) !==
						JSON.stringify(metadata ?? {})
				) {
					msg.ack();
					continue;
				}
				const claim = await env.DB.prepare(
					`UPDATE social_posts SET status = 'sending', error = ? WHERE id = ? AND status = 'queued' AND platform = ? AND content = ? AND metadata IS ? AND scheduled_for <= ?`
				)
					.bind(owner, postId, platform, content, row.metadata, Date.now())
					.run();
				if (claim.meta.changes !== 1) {
					msg.ack();
					continue;
				}
				claimed = true;
				// Organization posts: send reminder instead of posting (until scopes approved)
				if (metadata?.organizationId) {
					if (!env.RESEND_API_KEY) {
						throw new Error('RESEND_API_KEY not configured for org post reminders');
					}

					sendStarted = true;
					await sendOrgPostReminder(env.RESEND_API_KEY, metadata.organizationId, content, postId);

					// Mark as reminded (not posted - manual action required)
					const receiptWrite = await env.DB.prepare(
						`UPDATE social_posts SET status = 'reminded', posted_at = ?, error = NULL WHERE id = ? AND status = 'sending' AND error = ?`
					)
						.bind(Date.now(), postId, owner)
						.run();

					if (receiptWrite.meta.changes !== 1) throw new Error('Reminder receipt ownership lost');
					console.log(`[Queue] Sent reminder for org post ${postId}`);
					msg.ack();
					continue;
				}

				// Personal posts: actually post to LinkedIn
				// Get LinkedIn token
				const tokenData = await env.SESSIONS.get('linkedin_access_token');

				if (!tokenData) {
					throw new Error('No LinkedIn access token. Re-authenticate at /api/linkedin/auth');
				}

				const token: StoredToken = JSON.parse(tokenData);

				if (Date.now() > token.expires_at) {
					await env.SESSIONS.delete('linkedin_access_token');
					throw new Error('LinkedIn token expired. Re-authenticate at /api/linkedin/auth');
				}

				// Get user ID for personal post
				const userResponse = await fetch(`${LINKEDIN_API}/userinfo`, {
					headers: { Authorization: `Bearer ${token.access_token}` }
				});

				if (!userResponse.ok) {
					throw new Error(`Failed to get user info: HTTP ${userResponse.status}`);
				}

				const userInfo = (await userResponse.json()) as { sub: string };
				const author = `urn:li:person:${userInfo.sub}`;

				// Post to LinkedIn
				sendStarted = true;
				const postResponse = await fetch(`${LINKEDIN_API}/ugcPosts`, {
					method: 'POST',
					headers: {
						Authorization: `Bearer ${token.access_token}`,
						'Content-Type': 'application/json',
						'X-Restli-Protocol-Version': '2.0.0'
					},
					body: JSON.stringify({
						author,
						lifecycleState: 'PUBLISHED',
						specificContent: {
							'com.linkedin.ugc.ShareContent': {
								shareCommentary: { text: content.substring(0, 3000) },
								shareMediaCategory: 'NONE'
							}
						},
						visibility: { 'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC' }
					})
				});

				if (!postResponse.ok) {
					throw new Error(`LinkedIn post failed: HTTP ${postResponse.status}`);
				}

				const result = (await postResponse.json()) as { id: string };
				if (typeof result.id !== 'string' || !result.id)
					throw new Error('Missing LinkedIn receipt');
				const linkedInPostId = result.id;
				const postUrl = `https://www.linkedin.com/feed/update/${linkedInPostId}`;

				console.log(`[Queue] Posted successfully: ${postUrl}`);

				// Update D1 with success
				const receiptWrite = await env.DB.prepare(
					`UPDATE social_posts
					 SET status = 'posted', post_id = ?, post_url = ?, posted_at = ?, error = NULL
					 WHERE id = ? AND status = 'sending' AND error = ?`
				)
					.bind(linkedInPostId, postUrl, Date.now(), postId, owner)
					.run();
				if (receiptWrite.meta.changes !== 1) throw new Error('Post receipt ownership lost');
				// Add comment with link if needed (best practice: links in comments)
				if (metadata?.commentLink) {
					try {
						const comment = await fetch(
							`${LINKEDIN_API}/socialActions/${linkedInPostId}/comments`,
							{
								method: 'POST',
								headers: {
									Authorization: `Bearer ${token.access_token}`,
									'Content-Type': 'application/json',
									'X-Restli-Protocol-Version': '2.0.0'
								},
								body: JSON.stringify({
									actor: author, // Same author as the post (person or organization)
									message: { text: metadata.commentLink }
								})
							}
						);
						if (!comment.ok) throw new Error('Comment rejected');
						console.log(`[Queue] Added comment with link`);
					} catch {
						// Non-fatal: log but don't fail the post
						console.warn('[Queue] Comment delivery uncertain; do not replay the primary post');
					}
				}

				msg.ack();
			} catch (error) {
				const detail = error instanceof Error ? error.message : 'Unknown error';
				const permanent =
					detail.includes('token expired') ||
					detail.includes('No LinkedIn access token') ||
					detail.includes('not configured');
				const errorMessage = sendStarted
					? 'Provider delivery or receipt uncertain'
					: permanent
						? 'Delivery configuration requires operator attention'
						: 'Preflight failed before provider submission';
				console.error(`[Queue] Error processing post ${postId}: ${errorMessage}`);

				if (!claimed) {
					msg.retry();
					continue;
				}
				// No retry after entering a side-effecting request: timeouts, HTTP failures,
				// malformed receipts and receipt writes may all hide an accepted delivery.
				await env.DB.prepare(
					`UPDATE social_posts SET status = ?, error = ? WHERE id = ? AND status = 'sending' AND error = ?`
				)
					.bind(
						sendStarted ? 'held' : permanent || msg.attempts >= 3 ? 'failed' : 'queued',
						sendStarted
							? `Delivery uncertain; manual reconciliation required: ${errorMessage}`
							: errorMessage,
						postId,
						owner
					)
					.run();
				if (sendStarted || permanent || msg.attempts >= 3) msg.ack();
				else msg.retry();
			}
		}
	}
};
