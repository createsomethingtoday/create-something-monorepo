import { createHash } from 'node:crypto';

import { hashArgs, isRateLimited, newAuditId, rateWindowStart, type AuditStore } from './audit.js';
import { maskCredentialText, maskResourceResult } from './credentials-mask.js';
import { accountOf } from './proposals.js';

/**
 * Access profiles: which tools a caller gets, chosen by the URL path the caller connected to.
 * `reviewer` is every tool (the behavior before profiles). The bot profiles are an allow list by
 * tool class. A tool with no entry in TOOL_CLASS is refused for every bot profile (default deny).
 */
export type AccessProfile = 'reviewer' | 'bot-read' | 'bot-draft' | 'bot-decide';

export type ToolClass =
  | 'read'
  | 'script'
  | 'listing-script'
  | 'draft'
  | 'decision'
  | 'proposal'
  | 'approval'
  | 'record-write'
  | 'ticket-write'
  | 'exception-write'
  | 'governance-write'
  | 'comment-write'
  | 'listing-write';

/**
 * Classified from what each handler does. A tool that reads and writes is a write class.
 * `script` tools read the live listing and return a console script; they write nothing.
 * `listing-script` tools return a console script that changes a listing when a person runs it; no bot profile has them.
 * set_review_status is `decision` (it can set Approved or Rejected), the stricter class.
 */
export const TOOL_CLASS: Record<string, ToolClass> = {
  app_review_session: 'read',
  app_review_health: 'read',
  app_review_list_queue: 'read',
  app_review_queue_stats: 'read',
  app_review_get_asset: 'read',
  app_review_list_versions: 'read',
  app_review_get_version: 'read',
  app_review_get_field_map: 'read',
  governance_database_health: 'read',
  app_review_list_governance_findings: 'read',
  governance_database_list_findings: 'read',
  app_review_get_governance_finding: 'read',
  governance_database_get_finding: 'read',
  app_review_get_review_context: 'read',
  app_review_list_comments: 'read',
  app_review_comment_metrics: 'read',
  app_review_search_comments: 'read',
  app_review_get_video: 'read',
  app_review_get_ticket_thread: 'read',
  app_review_search_tickets: 'read',
  app_review_list_exceptions: 'read',
  app_review_list_exception_queue: 'read',
  app_review_list_exception_items: 'read',
  app_review_list_asset_exceptions: 'read',
  app_review_get_live_listing: 'read',
  app_review_search_developer_docs: 'read',

  app_review_prepare_admin_listing_verify: 'script',
  app_review_prepare_admin_listing_update_execute: 'listing-script',
  app_review_prepare_admin_listing_fill: 'listing-script',

  app_review_save_draft_feedback: 'draft',

  app_review_approve_version: 'decision',
  app_review_reject_version: 'decision',
  app_review_request_changes: 'decision',
  app_review_release_feedback: 'decision',
  app_review_set_review_status: 'decision',

  // A bot can store, read and run its own proposals; only a person (reviewer profile) can approve lines of one.
  app_review_get_proposal: 'proposal',
  app_review_list_proposals: 'proposal',
  app_review_propose_decisions: 'proposal',
  app_review_execute_proposal: 'proposal',
  app_review_approve_proposal: 'approval',
  app_review_reject_proposal: 'approval',

  app_review_update_version_review: 'record-write',
  app_review_update_asset_metadata: 'record-write',
  app_review_set_marketplace_status: 'record-write',

  app_review_create_ticket: 'ticket-write',
  app_review_link_version_ticket: 'ticket-write',
  app_review_update_ticket_status: 'ticket-write',
  app_review_send_ticket_followup: 'ticket-write',

  app_review_create_exception_item: 'exception-write',
  app_review_update_exception_item: 'exception-write',
  app_review_resolve_exception_item: 'exception-write',

  app_review_create_governance_finding: 'governance-write',
  governance_database_create_finding: 'governance-write',
  app_review_update_governance_finding: 'governance-write',
  governance_database_update_finding: 'governance-write',

  app_review_add_comment: 'comment-write',
  app_review_edit_comment: 'comment-write',
  app_review_delete_comment: 'comment-write',
  app_review_resolve_comment: 'comment-write',
  app_review_create_video_upload: 'comment-write',

  app_review_set_live_listing: 'listing-write',
  // No bot profile calls a listing write. bot-decide can put this one step in a proposal line (PROPOSAL_ACTIONS).
  app_review_set_listing_private_approved: 'listing-write',
};

const BOT_READ: readonly ToolClass[] = ['read'];
const BOT_DRAFT: readonly ToolClass[] = ['read', 'script', 'draft'];
// Decision tools are never allowed directly; bot-decide may only propose and run approved proposals.
const BOT_DECIDE: readonly ToolClass[] = [...BOT_DRAFT, 'proposal'];

const BOT_CLASSES: Record<Exclude<AccessProfile, 'reviewer'>, readonly ToolClass[]> = {
  'bot-read': BOT_READ,
  'bot-draft': BOT_DRAFT,
  'bot-decide': BOT_DECIDE,
};

/** The class of a tool for the call record; a tool with no class reads as `unclassified`. */
export function toolClassOf(toolName: string): ToolClass | 'unclassified' {
  return Object.hasOwn(TOOL_CLASS, toolName) ? TOOL_CLASS[toolName]! : 'unclassified';
}

export function isBotProfile(profile: AccessProfile): boolean {
  return profile !== 'reviewer';
}

export function isToolAllowed(profile: AccessProfile, toolName: string): boolean {
  if (profile === 'reviewer') return true;
  const toolClass = Object.hasOwn(TOOL_CLASS, toolName) ? TOOL_CLASS[toolName] : undefined;
  return toolClass !== undefined && BOT_CLASSES[profile].includes(toolClass);
}

const BOT_PROFILES = ['bot-read', 'bot-draft', 'bot-decide'] as const;

/** Rank of a bot profile: a bot identity may connect to its mapped profile or a lower one. */
export function botProfileRank(profile: AccessProfile): number {
  return (BOT_PROFILES as readonly string[]).indexOf(profile);
}

/** Resources that list other callers' accounts and error text. A bot profile gets none of them. */
const BOT_HIDDEN_RESOURCES = new Set(['telemetry-activity']);

/** Where a bot's resource reads are recorded, and under which actor. */
export interface ResourceRecord {
  audit: AuditStore | null;
  actor: string;
  /** The clock of the rate limit; the system clock when absent. */
  now?: () => number;
}

/**
 * Wraps a server so that, for a bot profile, the hidden resources are never registered and every other
 * resource read is recorded first and then answered with its text passed through the credentials mask.
 * The row (`resource:<uri or name>`, class `read`) is written and awaited BEFORE the callback runs, like a
 * tool call; when the insert fails, or there is no call record, the read is refused and the callback never runs.
 * A read counts toward the per-bot rate limit like a tool call (`RATE_LIMITED`), and an error the read throws
 * goes to the bot with its message passed through the same mask (same error type and code).
 */
export function withoutHiddenResources<T extends object>(server: T, profile: AccessProfile, record: ResourceRecord = { audit: null, actor: 'operator' }): T {
  if (!isBotProfile(profile)) return server;
  return new Proxy(server, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop !== 'resource' || typeof value !== 'function') return value;
      return (name: unknown, ...rest: unknown[]) => {
        if (BOT_HIDDEN_RESOURCES.has(String(name))) return undefined;
        const last = rest.length - 1;
        const read = rest[last];
        if (typeof read === 'function') {
          rest[last] = async (...args: unknown[]) => {
            const first = args[0];
            const where = first instanceof URL ? first.href : String(name);
            const row = {
              id: newAuditId(),
              at: new Date().toISOString(),
              actor: record.actor,
              profile,
              tool: `resource:${where}`,
              toolClass: 'read',
              versionIds: [],
              argsHash: hashArgs({ resource: where }),
              outcome: 'started' as const,
              errorCode: null,
              approver: null,
            };
            let limited = false;
            try {
              if (!record.audit) throw new Error('no call record');
              limited = isRateLimited(await record.audit.countSince(accountOf(record.actor), rateWindowStart((record.now ?? Date.now)())));
              if (!limited) await record.audit.insert(row);
            } catch (error) {
              console.error(`app-review call record: insert failed for ${row.tool}: ${error instanceof Error ? error.message : String(error)}`);
              throw new Error('AUDIT_WRITE_FAILED: The call record could not be written, so the resource was not read.');
            }
            if (limited) throw new Error('RATE_LIMITED: This bot account made too many calls in the last minute. Wait and try again.');
            try {
              const answer = maskResourceResult(await (read as (...a: unknown[]) => Promise<never>)(...args));
              await record.audit.setOutcome(row.id, 'ok', null).catch(() => undefined);
              return answer;
            } catch (error) {
              await record.audit.setOutcome(row.id, 'error', 'UNEXPECTED_ERROR').catch(() => undefined);
              if (error instanceof Error) error.message = maskCredentialText(error.message);
              else if (typeof error === 'string') throw maskCredentialText(error);
              throw error;
            }
          };
        }
        return (value as (...a: unknown[]) => unknown).call(target, name, ...rest);
      };
    },
  });
}

const MAX_RECORDED_TOOL_NAME = 64;

/** The `tools/call` error text of the SDK that means the call never reached a tool handler; null for any other answer. */
function missedCallCode(name: string, result: unknown): 'TOOL_NOT_IN_PROFILE' | 'INVALID_ARGUMENTS' | null {
  const answer = result as { isError?: boolean; content?: Array<{ text?: unknown }> } | null;
  if (!answer?.isError) return null;
  // McpError text starts with "MCP error <code>: ".
  const text = String(answer.content?.[0]?.text ?? '').replace(/^MCP error -?\d+: /, '');
  if (text === `Tool ${name} not found` || text === `Tool ${name} disabled`) return 'TOOL_NOT_IN_PROFILE';
  if (text.startsWith(`Input validation error: Invalid arguments for tool ${name}:`) || text.startsWith(`Invalid arguments for tool ${name}:`)) return 'INVALID_ARGUMENTS';
  return null;
}

/**
 * For a bot profile, records the tool calls that never reach the tool wrapper: a tool the profile does not
 * register (TOOL_NOT_IN_PROFILE) and arguments that fail the schema (INVALID_ARGUMENTS). The SDK answers
 * both inside its own `tools/call` handler, so this wraps that handler where the SDK installs it. Call it
 * before the first tool is registered. The row (outcome `refused`) also counts toward the rate limit.
 * The answer to the caller is the SDK's answer, unchanged.
 */
export function recordCallsOutsideTools(server: { server: { setRequestHandler: (...args: never[]) => unknown } }, profile: AccessProfile, record: ResourceRecord): void {
  if (!isBotProfile(profile)) return;
  const inner = server.server as unknown as { setRequestHandler: (schema: unknown, handler: (request: unknown, extra: unknown) => unknown) => unknown };
  const original = inner.setRequestHandler.bind(inner);
  inner.setRequestHandler = (schema, handler) => {
    // The method literal of the request schema; the schema object itself can be another copy of the SDK module.
    if ((schema as { shape?: { method?: { value?: unknown } } } | null)?.shape?.method?.value !== 'tools/call') return original(schema, handler);
    return original(schema, async (request: unknown, extra: unknown) => {
      const result = await handler(request, extra);
      const params = (request as { params?: { name?: unknown; arguments?: unknown } }).params;
      const name = String(params?.name ?? '');
      const code = missedCallCode(name, result);
      if (code) {
        try {
          if (!record.audit) throw new Error('no call record');
          await record.audit.insert({
            id: newAuditId(),
            at: new Date().toISOString(),
            actor: record.actor,
            profile,
            tool: name.slice(0, MAX_RECORDED_TOOL_NAME),
            toolClass: toolClassOf(name),
            versionIds: [],
            argsHash: hashArgs(params?.arguments ?? null),
            outcome: 'refused',
            errorCode: code,
            approver: null,
          });
        } catch (error) {
          console.error(`app-review call record: insert failed for a refused call: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      return result;
    });
  };
}

/** Maps a Cloudflare Access path to its profile; null when the path is not an Access MCP path. */
export function profileFromAccessPath(pathname: string): AccessProfile | null {
  const under = (base: string) => pathname === base || pathname.startsWith(`${base}/`);
  if (under('/access/mcp') || under('/access/sse')) return 'reviewer';
  for (const profile of BOT_PROFILES) {
    if (under(`/access/${profile}/mcp`) || under(`/access/${profile}/sse`)) return profile;
  }
  return null;
}

/**
 * An account id as a bot may see it. The fallback id `oauth:<email>` holds an email, so a bot gets a
 * stable short hash instead (`acct_` + 12 hex of the SHA-256 of the account part). A `#<profile>` suffix
 * stays. The stored value is not changed. A reviewer sees the id as it is.
 */
export function accountIdForProfile(profile: AccessProfile, accountId: string): string;
export function accountIdForProfile(profile: AccessProfile, accountId: string | null | undefined): string | null | undefined;
export function accountIdForProfile(profile: AccessProfile, accountId: string | null | undefined): string | null | undefined {
  if (!accountId || !isBotProfile(profile) || !accountId.includes('@')) return accountId;
  const suffix = /#(?:reviewer|bot-read|bot-draft|bot-decide)$/.exec(accountId)?.[0] ?? '';
  const account = accountId.slice(0, accountId.length - suffix.length);
  return `acct_${createHash('sha256').update(account).digest('hex').slice(0, 12)}${suffix}`;
}

/**
 * The transport an Access path serves, read from its path segments (`mcp` = streamable HTTP, `sse` = SSE),
 * whatever the order or depth (`/access/<profile>/sse/message`, `/access/<profile>/mcp/sse`). Null when the
 * path is not an Access path or names no transport. A path with both segments counts as SSE.
 */
export function transportFromAccessPath(pathname: string): 'streamable-http' | 'sse' | null {
  const segments = pathname.split('/').filter(Boolean);
  if (segments[0] !== 'access') return null;
  if (segments.includes('sse')) return 'sse';
  return segments.includes('mcp') ? 'streamable-http' : null;
}
