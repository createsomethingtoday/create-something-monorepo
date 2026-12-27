#!/usr/bin/env node

import { readFile } from 'node:fs/promises';

import {
  acceptSuggestion,
  addEdge,
  addNode,
  addObservation,
  attachGovernanceRecord,
  createSession,
  exportClientHandoffMarkdown,
  exportSessionMarkdown,
  getSessionPath,
  listSessions,
  readSession
} from './store.js';
import { healSessionProductionBindings } from './production-bindings.js';
import {
  evaluateOperatingBundleInput,
  importSessionOperatingBundle
} from './operating-bundle.js';
import { startStudioServer } from './server.js';
import type {
  AtlasCanvasNodeKind,
  AtlasCanvasNodeStatus,
  AtlasGovernanceRecordProductId,
  AtlasWritebackActionStatus
} from './types.js';
import {
  createWritebackProposal,
  exportWritebackProposalHandoffForSession,
  reviewWritebackProposalAction
} from './writeback-proposals.js';

type ParsedArgs = {
  command: string;
  flags: Record<string, string | boolean>;
};

function parseArgs(argv: string[]): ParsedArgs {
  const [command = 'help', ...rest] = argv;
  const flags: Record<string, string | boolean> = {};
  for (let index = 0; index < rest.length; index += 1) {
    const item = rest[index] ?? '';
    if (!item.startsWith('--')) continue;
    const key = item.slice(2);
    const next = rest[index + 1];
    if (!next || next.startsWith('--')) {
      flags[key] = true;
      continue;
    }
    flags[key] = next;
    index += 1;
  }
  return { command, flags };
}

function str(flags: ParsedArgs['flags'], key: string): string | undefined {
  const value = flags[key];
  return typeof value === 'string' ? value : undefined;
}

function bool(flags: ParsedArgs['flags'], key: string): boolean {
  return flags[key] === true || flags[key] === 'true';
}

function required(flags: ParsedArgs['flags'], key: string): string {
  const value = str(flags, key);
  if (!value) throw new Error(`Missing required flag --${key}`);
  return value;
}

function printHelp(): void {
  console.log(`CREATE SOMETHING Atlas Studio

Usage:
  pnpm atlas:studio create --client "Client" --workflow "Workflow" [--owner "Name"]
  pnpm atlas:studio serve --session SESSION_ID [--port 5198] [--governed-interaction PATH]
  pnpm atlas:studio observe --session SESSION_ID --suggest --text "Client says approval is needed"
  pnpm atlas:studio node --session SESSION_ID --kind ai --label "Draft response" [--status wait]
  pnpm atlas:studio edge --session SESSION_ID --source NODE_ID --target NODE_ID [--label "passes"]
  pnpm atlas:studio record --session SESSION_ID --node NODE_ID --type signal|decision|proof --id RECORD_ID --title "Record title"
  pnpm atlas:studio accept --session SESSION_ID --suggestion SUGGESTION_ID
  pnpm atlas:studio heal --session SESSION_ID [--profile template-system]
  pnpm atlas:studio propose --session SESSION_ID [--profile template-system]
  pnpm atlas:studio proposal-action --session SESSION_ID --proposal PROPOSAL_ID --action ACTION_ID --status approved|rejected|proposed [--note "..."]
  pnpm atlas:studio proposal-handoff --session SESSION_ID [--proposal PROPOSAL_ID]
  pnpm atlas:studio client-handoff --session SESSION_ID
  pnpm atlas:studio bundle-check --file PATH [--baseline PATH]
  pnpm atlas:studio bundle-import --session SESSION_ID --file PATH
  pnpm atlas:studio export --session SESSION_ID
  pnpm atlas:studio list
`);
}

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));

  switch (parsed.command) {
    case 'create': {
      const session = await createSession({
        client: required(parsed.flags, 'client'),
        workflow: required(parsed.flags, 'workflow'),
        owner: str(parsed.flags, 'owner')
      });
      console.log(
        JSON.stringify(
          {
            id: session.id,
            path: getSessionPath(session.id),
            serve: `pnpm atlas:studio serve --session ${session.id}`,
            observe: `pnpm atlas:studio observe --session ${session.id} --suggest --text "client says..."`
          },
          null,
          2
        )
      );
      return;
    }

    case 'serve': {
      const port = Number(str(parsed.flags, 'port') ?? '5198');
      const host = str(parsed.flags, 'host') ?? '127.0.0.1';
      const sessionId = str(parsed.flags, 'session');
      const governedInteractionPath = str(parsed.flags, 'governed-interaction');
      await startStudioServer({
        host,
        port,
        sessionId,
        governedInteractionPath,
      });
      const sessions = sessionId ? [{ id: sessionId }] : await listSessions();
      const activeId = sessionId ?? sessions[0]?.id;
      console.log(`Atlas Studio running at http://${host}:${port}/sessions/${activeId}`);
      await new Promise(() => undefined);
      return;
    }

    case 'list': {
      const sessions = await listSessions();
      console.log(
        JSON.stringify(
          sessions.map((session) => ({
            id: session.id,
            client: session.client,
            workflow: session.workflow,
            updatedAt: session.updatedAt
          })),
          null,
          2
        )
      );
      return;
    }

    case 'show': {
      console.log(JSON.stringify(await readSession(required(parsed.flags, 'session')), null, 2));
      return;
    }

    case 'observe': {
      const session = await addObservation(required(parsed.flags, 'session'), {
        text: required(parsed.flags, 'text'),
        source: bool(parsed.flags, 'operator') ? 'operator' : 'agent',
        suggest: bool(parsed.flags, 'suggest')
      });
      console.log(
        JSON.stringify(
          {
            id: session.id,
            observations: session.observations.length,
            queuedSuggestions: session.suggestions.filter(
              (suggestion) => suggestion.status === 'queued'
            ).length
          },
          null,
          2
        )
      );
      return;
    }

    case 'node': {
      const session = await addNode(required(parsed.flags, 'session'), {
        kind: required(parsed.flags, 'kind') as AtlasCanvasNodeKind,
        label: str(parsed.flags, 'label'),
        atlasId: str(parsed.flags, 'atlas-id'),
        owner: str(parsed.flags, 'owner'),
        status: str(parsed.flags, 'status') as AtlasCanvasNodeStatus | undefined,
        notes: str(parsed.flags, 'notes'),
        evidence: str(parsed.flags, 'evidence'),
        createdBy: bool(parsed.flags, 'operator') ? 'operator' : 'agent'
      });
      const node = session.canvas.nodes.at(-1);
      console.log(JSON.stringify({ session: session.id, node }, null, 2));
      return;
    }

    case 'edge': {
      const session = await addEdge(required(parsed.flags, 'session'), {
        source: required(parsed.flags, 'source'),
        target: required(parsed.flags, 'target'),
        label: str(parsed.flags, 'label'),
        evidence: str(parsed.flags, 'evidence'),
        createdBy: bool(parsed.flags, 'operator') ? 'operator' : 'agent'
      });
      console.log(
        JSON.stringify({ session: session.id, edge: session.canvas.edges.at(-1) }, null, 2)
      );
      return;
    }

    case 'record':
    case 'governance-record': {
      const session = await attachGovernanceRecord(
        required(parsed.flags, 'session'),
        required(parsed.flags, 'node'),
        {
          id: required(parsed.flags, 'id'),
          productId: required(parsed.flags, 'type') as AtlasGovernanceRecordProductId,
          title: required(parsed.flags, 'title'),
          summary: str(parsed.flags, 'summary'),
          status: str(parsed.flags, 'status'),
          href: str(parsed.flags, 'href'),
          source: str(parsed.flags, 'source'),
          attachedBy: bool(parsed.flags, 'operator') ? 'operator' : 'agent'
        }
      );
      const node = session.canvas.nodes.find((item) => item.id === required(parsed.flags, 'node'));
      console.log(
        JSON.stringify(
          {
            session: session.id,
            node: node?.id,
            governanceRecords: node?.governanceRecords?.length ?? 0
          },
          null,
          2
        )
      );
      return;
    }

    case 'accept': {
      const session = await acceptSuggestion(
        required(parsed.flags, 'session'),
        required(parsed.flags, 'suggestion')
      );
      console.log(
        JSON.stringify(
          {
            id: session.id,
            nodes: session.canvas.nodes.length,
            queuedSuggestions: session.suggestions.filter(
              (suggestion) => suggestion.status === 'queued'
            ).length
          },
          null,
          2
        )
      );
      return;
    }

    case 'heal':
    case 'sync': {
      const result = await healSessionProductionBindings(required(parsed.flags, 'session'), {
        profile: (str(parsed.flags, 'profile') ?? 'template-system') as 'template-system'
      });
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    case 'propose':
    case 'writeback': {
      const result = await createWritebackProposal(required(parsed.flags, 'session'), {
        profile: (str(parsed.flags, 'profile') ?? 'template-system') as 'template-system'
      });
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    case 'proposal-action':
    case 'review-action': {
      const status = required(parsed.flags, 'status') as AtlasWritebackActionStatus;
      if (status === 'applied' || !['approved', 'rejected', 'proposed'].includes(status)) {
        throw new Error('Expected --status approved, rejected, or proposed');
      }
      const result = await reviewWritebackProposalAction(required(parsed.flags, 'session'), {
        actionId: required(parsed.flags, 'action'),
        actor: bool(parsed.flags, 'agent') ? 'agent' : 'operator',
        note: str(parsed.flags, 'note'),
        proposalId: required(parsed.flags, 'proposal'),
        status
      });
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    case 'proposal-handoff':
    case 'handoff': {
      process.stdout.write(
        await exportWritebackProposalHandoffForSession(required(parsed.flags, 'session'), {
          proposalId: str(parsed.flags, 'proposal')
        })
      );
      return;
    }

    case 'export': {
      const session = await readSession(required(parsed.flags, 'session'));
      process.stdout.write(exportSessionMarkdown(session));
      return;
    }

    case 'client-handoff': {
      const session = await readSession(required(parsed.flags, 'session'));
      process.stdout.write(exportClientHandoffMarkdown(session));
      return;
    }

    case 'bundle-check': {
      const file = required(parsed.flags, 'file');
      const baselineFile = str(parsed.flags, 'baseline');
      const bundle = JSON.parse(await readFile(file, 'utf8')) as unknown;
      const baseline = baselineFile
        ? (JSON.parse(await readFile(baselineFile, 'utf8')) as unknown)
        : undefined;
      const result = evaluateOperatingBundleInput(bundle, { baseline });
      console.log(
        JSON.stringify(
          {
            evaluation: result.evaluation,
            plan: result.plan,
            zoom: result.zoom
          },
          null,
          2
        )
      );
      if (
        (result.plan && !result.plan.protectedContractsSatisfied) ||
        !result.evaluation.simulation.allPassed ||
        result.evaluation.simulation.failedCount > 0
      ) {
        process.exitCode = 1;
      }
      return;
    }

    case 'bundle-import': {
      const sessionId = required(parsed.flags, 'session');
      const file = required(parsed.flags, 'file');
      const bundle = JSON.parse(await readFile(file, 'utf8')) as unknown;
      const result = await importSessionOperatingBundle(sessionId, bundle, {
        setBaseline: !bool(parsed.flags, 'keep-baseline')
      });
      console.log(
        JSON.stringify(
          {
            session: result.session.id,
            nodes: result.session.canvas.nodes.length,
            evaluation: result.evaluation,
            zoom: result.zoom
          },
          null,
          2
        )
      );
      return;
    }

    case 'help':
    default:
      printHelp();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
