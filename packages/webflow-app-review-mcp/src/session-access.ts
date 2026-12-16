/**
 * Who a session is and what it may do, decided here and only here. The Worker passes what it was
 * given (the path, the Access result, the environment) to these functions and acts on the answer;
 * it holds no profile or identity rule of its own, so vitest can test every rule without a Workers
 * runtime.
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import type { BotServiceTokenMap, CloudflareAccessRequestResult } from './cloudflare-access.js';
import { accountIdForProfile, botProfileRank, isBotProfile, profileFromAccessPath, recordCallsOutsideTools, transportFromAccessPath, withoutHiddenResources, type AccessProfile } from './profiles.js';
import type { AuditStore } from './audit.js';
import type { ProposalStore } from './proposals.js';
import { registerPrompts } from './prompts.js';
import { registerResources } from './resources.js';
import { reviewerSession } from './session-identity.js';
import { registerTools } from './tools.js';

export type SessionProps = {
  accountId?: string;
  email?: string;
  name?: string | null;
  authMode?: 'legacy' | 'cloudflare-access';
  profile?: AccessProfile;
  identity?: 'person' | 'service-token';
  botName?: string;
  onBehalfOf?: string;
};

export type SessionRefusal = {
  ok: false;
  status: 401 | 403 | 500 | 503;
  code: 'UNAUTHORIZED' | 'FORBIDDEN' | 'MISCONFIGURED' | 'AUDIT_UNAVAILABLE' | 'SESSION_PROFILE_MISMATCH';
  message: string;
};

const ACCESS_REFUSAL_CODES = { unauthorized: 'UNAUTHORIZED', forbidden: 'FORBIDDEN', misconfigured: 'MISCONFIGURED' } as const;

const refuse = (status: SessionRefusal['status'], code: SessionRefusal['code'], message: string): SessionRefusal => ({ ok: false, status, code, message });

/**
 * The props of a session on a Cloudflare Access path, or the reason to refuse it. The profile is the
 * path's. A service token never gets the reviewer profile and never a profile above its map entry;
 * a bot profile never starts without a call record (`auditAvailable` = the telemetry database is bound).
 */
export function resolveSessionAccess(
  pathname: string,
  access: CloudflareAccessRequestResult,
  botMap: BotServiceTokenMap,
  env: { auditAvailable: boolean },
): { ok: true; props: SessionProps } | SessionRefusal {
  if (access.ok === false) return refuse(access.status, ACCESS_REFUSAL_CODES[access.code], access.message);
  const profile = profileFromAccessPath(pathname);
  if (!profile) return refuse(403, 'FORBIDDEN', 'This path is not a Cloudflare Access endpoint.');

  const identity = access.identity ?? 'person';
  if (identity === 'service-token') {
    const entry = botMap.get(access.subject);
    if (!entry || entry.bot !== access.botName || !isBotProfile(profile) || botProfileRank(profile) > botProfileRank(entry.profile)) {
      return refuse(403, 'FORBIDDEN', 'This service token may use its own bot endpoint or a lower one only.');
    }
  }
  if (isBotProfile(profile) && !env.auditAvailable) {
    return refuse(503, 'AUDIT_UNAVAILABLE', 'A bot cannot connect while the call record is unavailable.');
  }

  return {
    ok: true,
    props: {
      authMode: 'cloudflare-access',
      accountId: access.accountId,
      email: access.email,
      name: access.name,
      profile,
      identity,
      ...(access.botName ? { botName: access.botName, onBehalfOf: access.onBehalfOf } : {}),
    },
  };
}

/** The profile the Access request for a path is resolved against. A path that is not an Access path gets the lowest bot profile. */
export function pathProfile(pathname: string): AccessProfile {
  return profileFromAccessPath(pathname) ?? 'bot-read';
}

/** The props of a legacy shared-token session: the full reviewer profile, no identity, no mask, no mark. */
export function legacyProps(accountId?: string | null): SessionProps {
  return { authMode: 'legacy', profile: 'reviewer', ...(accountId?.trim() ? { accountId: accountId.trim() } : {}) };
}

/**
 * The profile a session runs with. Fail closed: props that hold no profile give `bot-read` unless
 * the session is a legacy shared-token one, and a service token never runs as `reviewer`.
 */
export function sessionProfile(props: SessionProps | undefined): AccessProfile {
  if (props?.identity === 'service-token') return props.profile && isBotProfile(props.profile) ? props.profile : 'bot-read';
  return props?.profile ?? (props?.authMode === 'legacy' ? 'reviewer' : 'bot-read');
}

/** The name in the call record. A bot call carries the profile, so it is told apart from a person's call. */
export function telemetryActor(props: SessionProps | undefined, fallback: string): string {
  const actor = props?.accountId ?? fallback;
  const profile = sessionProfile(props);
  return isBotProfile(profile) ? `${actor}#${profile}` : actor;
}

/** The options `registerTools` gets for a session. */
export function registrationOptions(
  props: SessionProps | undefined,
  env: { maskCredentialsForReviewers?: string; telemetryBound: boolean; fallbackActor?: string },
) {
  return {
    profile: sessionProfile(props),
    maskCredentialsForReviewers: env.maskCredentialsForReviewers?.trim() === '1',
    identity: props?.identity,
    onBehalfOf: props?.onBehalfOf,
    actor: telemetryActor(props, env.fallbackActor?.trim() || 'operator'),
    // No database means no proposals: they never fall back to memory in the Worker.
    proposalsEnabled: env.telemetryBound,
  };
}

type ToolRegistration = Parameters<typeof registerTools>;

export interface SessionDeps {
  env: { maskCredentialsForReviewers?: string; fallbackActor?: string };
  /** True when the Airtable automation sends the decision feedback (REVIEW_COMMENTS_DECISIONS=airtable). */
  decisionFeedbackByAutomation?: boolean;
  getClient: ToolRegistration[1];
  getZendesk: ToolRegistration[3];
  getReviewComments: ToolRegistration[4];
  getLiveListing: ToolRegistration[5];
  getDeveloperDocs: ToolRegistration[6];
  /** Null when the telemetry database is not bound. Registers the telemetry tools and resources. */
  telemetry: ((server: McpServer, actor: () => string) => void) | null;
  /** Null when the telemetry database is not bound. */
  proposals: ProposalStore | null;
  /** The call record of a bot. Null when the telemetry database is not bound; a bot tool then answers AUDIT_WRITE_FAILED. */
  audit: AuditStore | null;
}

/**
 * Everything a session registers: telemetry (the activity resource stays hidden from a bot), resources
 * (masked for a bot), tools (the session tool is the first of them), prompts.
 * The profile is fixed here for the life of the session, like the tool set.
 */
export function registerSession(server: McpServer, props: SessionProps | undefined, deps: SessionDeps): void {
  const options = registrationOptions(props, { ...deps.env, telemetryBound: deps.telemetry !== null });
  const { profile } = options;
  const bot = isBotProfile(profile);
  const resourceRecord = { audit: deps.audit, actor: options.actor };
  // Before the first tool: the SDK installs its tools/call handler then, and this hook wraps it.
  recordCallsOutsideTools(server, profile, resourceRecord);

  // The session tool is registered by `registerTools` (the `sessionTool` option below), never directly on the server:
  // under a bot profile its call is recorded first, counts toward the rate limit and passes the mask, like every other tool.
  const sessionTool = {
    description: 'Return the current reviewer identity verified by Cloudflare Access. Legacy shared-token sessions cannot identify a user.',
    handler: async () => {
      const session = reviewerSession(props);
      // A bot is never shown the email or name of the reviewer it acts for, nor an account id that holds an email.
      if (bot && session.ok && session.data) {
        const data = session.data as Partial<typeof session.data>;
        delete data.email;
        delete data.name;
        session.data.accountId = accountIdForProfile(profile, session.data.accountId);
        if (session.data.onBehalfOf) session.data.onBehalfOf = accountIdForProfile(profile, session.data.onBehalfOf);
      }
      return { content: [{ type: 'text' as const, text: JSON.stringify({ ...session, profile }) }] };
    },
  };
  deps.telemetry?.(withoutHiddenResources(server, profile, resourceRecord), () => options.actor);
  registerResources(withoutHiddenResources(server, profile, resourceRecord), deps.getClient);
  registerTools(
    server,
    deps.getClient,
    // Read per call: props belong to the session, and only Cloudflare Access sets an email.
    () => (props?.email ? { email: props.email } : null),
    deps.getZendesk,
    deps.getReviewComments,
    deps.getLiveListing,
    deps.getDeveloperDocs,
    {
      profile,
      maskCredentialsForReviewers: options.maskCredentialsForReviewers,
      identity: options.identity,
      actor: options.actor,
      onBehalfOf: options.onBehalfOf,
      audit: deps.audit,
      proposals: options.proposalsEnabled ? deps.proposals : null,
      sessionTool,
      decisionFeedbackByAutomation: deps.decisionFeedbackByAutomation,
    },
  );
  registerPrompts(server, profile);
}

/** What makes a session "the same": the profile, the identity, the account, the bot name and the reviewer the bot acts for. */
function bindingOf(props: SessionProps | undefined) {
  return {
    profile: props ? sessionProfile(props) : null,
    identity: props?.identity ?? null,
    accountId: props?.accountId ?? null,
    botName: props?.botName ?? null,
    onBehalfOf: props?.onBehalfOf ?? null,
  };
}

/**
 * True when a request that names an existing session may use it. Fail closed: props that cannot be
 * read (undefined, null, or no profile in them) never match, so a session whose binding is unknown is refused.
 * A request with no session id starts a new session and never reaches this function.
 */
export function sessionBindingMatches(stored: SessionProps | undefined | null, incoming: SessionProps): boolean {
  if (!stored || !stored.profile) return false;
  return JSON.stringify(bindingOf(stored)) === JSON.stringify(bindingOf(incoming));
}

/**
 * The Durable Object names of the sessions a request addresses: one for each session id it carries,
 * in the header (`Mcp-Session-Id`) and in the query (`sessionId`), prefixed with the transport of the
 * path (`streamable-http:<id>` or `sse:<id>`, the names the `agents` package gives). An empty list means
 * the request starts a new session. Null means the request names a session id and no name can be derived
 * (the path names no transport): the caller must refuse.
 */
export function sessionObjectNames(pathname: string, sessionHeader: string | null, sessionQuery: string | null): string[] | null {
  const ids = [sessionHeader, sessionQuery].filter((id): id is string => typeof id === 'string' && id !== '');
  if (ids.length === 0) return [];
  const transport = transportFromAccessPath(pathname);
  if (!transport) return null;
  return [...new Set(ids.map((id) => `${transport}:${id}`))];
}

/**
 * Refuses a request whose resolved props differ from the props the session started with. It holds for
 * both transports and every path form because it runs before the request reaches the session. Every
 * session id the request carries is checked. `readStored` reads the props the Durable Object keeps for a session name.
 */
export async function checkSessionBinding(
  request: { pathname: string; sessionHeader: string | null; sessionQuery: string | null },
  incoming: SessionProps,
  readStored: (objectName: string) => Promise<SessionProps | undefined | null>,
): Promise<SessionRefusal | null> {
  const names = sessionObjectNames(request.pathname, request.sessionHeader, request.sessionQuery);
  const refusal = refuse(403, 'SESSION_PROFILE_MISMATCH', 'This session was started with a different profile or identity, or its profile cannot be read. Start a new session.');
  // A session id with no name to look up is a binding nobody can show: refuse.
  if (names === null) return refusal;
  for (const name of names) {
    let stored: SessionProps | undefined | null;
    try {
      stored = await readStored(name);
    } catch {
      // A read that fails is a binding nobody can show: refuse, never allow.
      stored = null;
    }
    if (!sessionBindingMatches(stored, incoming)) return refusal;
  }
  return null;
}

/** The shared-token paths. `LEGACY_TOKEN_PATHS=off` turns them off; unset keeps them. */
export function isLegacyTokenPath(pathname: string): boolean {
  const under = (base: string) => pathname === base || pathname.startsWith(`${base}/`);
  return under('/mcp') || under('/sse');
}

/** True when the Worker must answer 404 for this path because the legacy shared-token paths are off. */
export function legacyPathIsOff(pathname: string, setting: string | undefined): boolean {
  return setting?.trim().toLowerCase() === 'off' && isLegacyTokenPath(pathname);
}
