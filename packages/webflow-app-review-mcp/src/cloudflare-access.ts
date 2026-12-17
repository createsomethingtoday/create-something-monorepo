import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTVerifyGetKey,
} from 'jose';

import { botProfileRank, isBotProfile, profileFromAccessPath, type AccessProfile } from './profiles.js';

type ReviewerProfile = {
  accountId: string;
  email: string;
  name: string | null;
  authEmailAliases: string[];
};

export type ReviewerDirectory = Map<string, ReviewerProfile>;

export type BotServiceToken = {
  bot: string;
  profile: Exclude<AccessProfile, 'reviewer'>;
  /** Reviewer account id in the directory; the reviewer whose name a bot's calls run under. */
  onBehalfOf: string;
};

/** Access service tokens that may act as a bot, keyed by the token's client id (`common_name`). */
export type BotServiceTokenMap = Map<string, BotServiceToken>;

export type CloudflareAccessRequestResult =
  | {
      ok: true;
      subject: string;
      accountId: string;
      email: string;
      name: string | null;
      /** Set only for a service token. A person's result has none of these. */
      identity?: 'service-token';
      botName?: string;
      onBehalfOf?: string;
    }
  | {
      ok: false;
      status: 401 | 403 | 500;
      code: 'unauthorized' | 'forbidden' | 'misconfigured';
      message: string;
    };

const remoteJwksByTeamDomain = new Map<string, JWTVerifyGetKey>();

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function parseAllowedEmails(raw?: string | null): Set<string> {
  return new Set(
    (raw ?? '')
      .split(',')
      .map(normalizeEmail)
      .filter(Boolean),
  );
}

export function parseReviewerDirectory(raw?: string | null, rawAliases?: string | null): ReviewerDirectory {
  const directory: ReviewerDirectory = new Map();
  if (raw?.trim()) {
    const parsed = JSON.parse(raw) as unknown;
    if (isObject(parsed)) {
      for (const [accountId, value] of Object.entries(parsed)) {
        if (!isObject(value) || typeof value.email !== 'string') continue;
        const email = normalizeEmail(value.email);
        if (!accountId.trim() || !email) continue;
        directory.set(accountId, {
          accountId,
          email,
          name: typeof value.name === 'string' && value.name.trim() ? value.name.trim() : null,
          authEmailAliases: Array.isArray(value.authEmailAliases)
            ? value.authEmailAliases
                .filter((entry): entry is string => typeof entry === 'string')
                .map(normalizeEmail)
                .filter(Boolean)
            : [],
        });
      }
    }
  }

  if (!rawAliases?.trim()) return directory;
  const aliases = JSON.parse(rawAliases) as unknown;
  if (!isObject(aliases)) return directory;
  for (const [accountId, values] of Object.entries(aliases)) {
    const profile = directory.get(accountId);
    if (!profile || !Array.isArray(values)) continue;
    profile.authEmailAliases = [
      ...new Set([
        ...profile.authEmailAliases,
        ...values
          .filter((entry): entry is string => typeof entry === 'string')
          .map(normalizeEmail)
          .filter(Boolean),
      ]),
    ];
  }
  return directory;
}

const BOT_NAME = /^[^#:\s]{1,40}$/;

/**
 * BOT_SERVICE_TOKENS: `{ "<common_name>": { "bot", "profile", "onBehalfOf" } }`. An entry that is
 * malformed is dropped, and so is a map that is not valid JSON: no map means no bot identity.
 */
export function parseBotServiceTokens(raw?: string | null): BotServiceTokenMap {
  const tokens: BotServiceTokenMap = new Map();
  if (!raw?.trim()) return tokens;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return tokens;
  }
  if (!isObject(parsed)) return tokens;
  for (const [commonName, value] of Object.entries(parsed)) {
    if (!commonName.trim() || !isObject(value)) continue;
    const { bot, profile, onBehalfOf } = value;
    // The bot name is part of the actor string `bot:<name>#<profile>`: it holds none of its separators.
    if (typeof bot !== 'string' || !BOT_NAME.test(bot.trim()) || typeof onBehalfOf !== 'string' || !onBehalfOf.trim()) continue;
    if (typeof profile !== 'string' || botProfileRank(profile as AccessProfile) < 0) continue;
    tokens.set(commonName, { bot: bot.trim(), profile: profile as BotServiceToken['profile'], onBehalfOf: onBehalfOf.trim() });
  }
  return tokens;
}

export function isCloudflareAccessMcpPath(pathname: string): boolean {
  return profileFromAccessPath(pathname) !== null;
}

/** Base path to serve: `/access/{mcp|sse}`, or `/access/{bot profile}/{mcp|sse}` for a bot profile. */
export function cloudflareAccessServePath(pathname: string): string {
  const profile = profileFromAccessPath(pathname);
  const prefix = profile && profile !== 'reviewer' ? `/access/${profile}` : '/access';
  return pathname === `${prefix}/sse` || pathname.startsWith(`${prefix}/sse/`) ? `${prefix}/sse` : `${prefix}/mcp`;
}

function normalizeTeamDomain(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    if (
      url.protocol !== 'https:'
      || !url.hostname.endsWith('.cloudflareaccess.com')
      || url.username
      || url.password
      || url.port
      || url.pathname !== '/'
      || url.search
      || url.hash
    ) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function remoteJwks(teamDomain: string): JWTVerifyGetKey {
  const cached = remoteJwksByTeamDomain.get(teamDomain);
  if (cached) return cached;
  const jwks = createRemoteJWKSet(new URL(`${teamDomain}/cdn-cgi/access/certs`));
  remoteJwksByTeamDomain.set(teamDomain, jwks);
  return jwks;
}

function findReviewer(directory: ReviewerDirectory, email: string): ReviewerProfile | null {
  let match: ReviewerProfile | null = null;
  for (const profile of directory.values()) {
    if (profile.email !== email && !profile.authEmailAliases.includes(email)) continue;
    if (match && match.accountId !== profile.accountId) return null;
    match = profile;
  }
  return match;
}

export async function resolveCloudflareAccessRequest(input: {
  request: Request;
  teamDomain: string;
  audience: string;
  allowedDomain: string;
  allowedEmails: Set<string>;
  directory: ReviewerDirectory;
  /** Unset or empty: no bot identity exists and every service token is refused. */
  botTokens?: BotServiceTokenMap;
  /** Profile of the path the caller connected to. */
  profile?: AccessProfile;
  jwks?: JWTVerifyGetKey;
}): Promise<CloudflareAccessRequestResult> {
  const teamDomain = normalizeTeamDomain(input.teamDomain);
  // One Access application audience, or several separated by commas (one for each address in front of this endpoint).
  const audience = input.audience.split(',').map((value) => value.trim()).filter(Boolean);
  if (!teamDomain || audience.length === 0) {
    return {
      ok: false,
      status: 500,
      code: 'misconfigured',
      message: 'Cloudflare Access authentication is not configured.',
    };
  }

  const assertion = input.request.headers.get('Cf-Access-Jwt-Assertion')?.trim();
  if (!assertion) {
    return {
      ok: false,
      status: 401,
      code: 'unauthorized',
      message: 'Missing Cloudflare Access application assertion.',
    };
  }

  let payload: Awaited<ReturnType<typeof jwtVerify>>['payload'];
  try {
    ({ payload } = await jwtVerify(assertion, input.jwks ?? remoteJwks(teamDomain), {
      algorithms: ['RS256'],
      issuer: teamDomain,
      audience,
    }));
  } catch {
    return {
      ok: false,
      status: 401,
      code: 'unauthorized',
      message: 'Invalid Cloudflare Access application assertion.',
    };
  }

  const subject = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  const email = typeof payload.email === 'string' ? normalizeEmail(payload.email) : '';

  // A service token carries no email, an empty `sub` and the token's client id in `common_name`.
  const commonName = typeof payload.common_name === 'string' ? payload.common_name : '';
  const bot = !email && !subject && payload.type === 'app' && commonName ? input.botTokens?.get(commonName) : undefined;
  if (bot) {
    const pathProfile = input.profile ?? 'reviewer';
    if (!isBotProfile(pathProfile) || botProfileRank(pathProfile) > botProfileRank(bot.profile)) {
      return {
        ok: false,
        status: 403,
        code: 'forbidden',
        message: `This service token may use the ${bot.profile} endpoint or a lower bot endpoint only.`,
      };
    }
    const reviewer = input.directory.get(bot.onBehalfOf);
    if (!reviewer) {
      return { ok: false, status: 403, code: 'forbidden', message: 'This service token is not mapped to a reviewer.' };
    }
    return {
      ok: true,
      subject: commonName,
      accountId: `bot:${bot.bot}`,
      email: reviewer.email,
      name: reviewer.name,
      identity: 'service-token',
      botName: bot.bot,
      onBehalfOf: reviewer.accountId,
    };
  }

  if (!subject || !email || payload.type !== 'app') {
    return {
      ok: false,
      status: 401,
      code: 'unauthorized',
      message: 'Cloudflare Access application assertion is missing required identity claims.',
    };
  }

  const allowedDomain = input.allowedDomain.trim().toLowerCase();
  const allowlisted = input.allowedEmails.size > 0
    ? input.allowedEmails.has(email)
    : Boolean(allowedDomain) && email.endsWith(`@${allowedDomain}`);
  if (!allowlisted) {
    return {
      ok: false,
      status: 403,
      code: 'forbidden',
      message: input.allowedEmails.size > 0
        ? 'You are not on the App Review access list. Ask the review team lead to add you.'
        : `App Review MCP is limited to @${allowedDomain} accounts.`,
    };
  }

  const reviewer = findReviewer(input.directory, email);
  return {
    ok: true,
    subject,
    accountId: reviewer?.accountId ?? `oauth:${email}`,
    email,
    name: reviewer?.name ?? null,
  };
}
