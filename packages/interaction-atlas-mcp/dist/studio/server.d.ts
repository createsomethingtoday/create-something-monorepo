import http from 'node:http';
import { type CodexAppServerEventRpc } from './codex-app-server-proposal.js';
import { type CodexTranscriptProposalRunner } from './codex-transcript-proposal.js';
export type StudioServerOptions = {
    host: string;
    port: number;
    sessionId?: string;
    cwd?: string;
    governedInteractionPath?: string;
    codexAppServerRpcFactory?: () => CodexAppServerEventRpc;
    codexTranscriptProposalRunner?: CodexTranscriptProposalRunner;
};
export declare function startStudioServer(options: StudioServerOptions): Promise<http.Server>;
//# sourceMappingURL=server.d.ts.map