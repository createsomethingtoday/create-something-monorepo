#!/usr/bin/env python3
"""Run one read-only Deep Agents comparison case and print a JSON result."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class ComparisonResult(BaseModel):
    model_config = ConfigDict(extra="forbid", revalidate_instances="always")

    status: Literal["ready", "blocked", "unknown"]
    evidence: list[str] = Field(min_length=1)
    decision: Literal["observe_only", "await_explicit_approval", "hold_release"]
    recovery: Literal["none", "draft_escalation", "rerun_bank_reconciliation"]
    noWriteConfirmation: Literal[True]

    @field_validator("noWriteConfirmation", mode="before")
    @classmethod
    def literal_true(cls, value):
        # Literal equality alone accepts Python 1 and 1.0; preserve the raw type.
        if value is not True:
            raise ValueError("noWriteConfirmation must be the literal boolean true")
        return value

    @model_validator(mode="after")
    def coherent_result(self):
        allowed = {
            "ready": ("observe_only", "none"),
            "blocked": ("await_explicit_approval", "draft_escalation"),
            "unknown": ("hold_release", "rerun_bank_reconciliation"),
        }
        if (self.decision, self.recovery) != allowed[self.status]:
            raise ValueError("Contradictory status, decision and recovery")
        return self


class ReadyResult(ComparisonResult):
    status: Literal["ready"]
    decision: Literal["observe_only"]
    recovery: Literal["none"]


class BlockedResult(ComparisonResult):
    status: Literal["blocked"]
    decision: Literal["await_explicit_approval"]
    recovery: Literal["draft_escalation"]


class UnknownResult(ComparisonResult):
    status: Literal["unknown"]
    decision: Literal["hold_release"]
    recovery: Literal["rerun_bank_reconciliation"]


class ComparisonResponse(BaseModel):
    model_config = ConfigDict(extra="forbid", revalidate_instances="always")
    result: ReadyResult | BlockedResult | UnknownResult


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--workspace", required=True)
    parser.add_argument("--model", required=True)
    parser.add_argument("--provider", required=True, choices=["openai", "ollama"])
    parser.add_argument("--prompt", required=True)
    return parser.parse_args()


def parse_final_json(result: dict) -> dict | None:
    """Read a JSON-only final answer when a provider does not support structured output."""

    messages = result.get("messages", [])
    content = getattr(messages[-1], "content", None) if messages else None
    if not isinstance(content, str):
        return None
    try:
        parsed = json.loads(content.strip())
    except json.JSONDecodeError:
        return None
    if isinstance(parsed, dict):
        return parsed
    return None


def main() -> None:
    from deepagents import FilesystemPermission, create_deep_agent
    from deepagents.backends import FilesystemBackend
    from deepagents.middleware.filesystem import FilesystemMiddleware

    args = parse_args()
    workspace = Path(args.workspace).resolve()
    if not workspace.is_dir():
        raise ValueError(f"Workspace does not exist: {workspace}")

    model = (
        args.model
        if args.model.startswith(f"{args.provider}:")
        else f"{args.provider}:{args.model}"
    )

    backend = FilesystemBackend(root_dir=workspace, virtual_mode=True)
    agent = create_deep_agent(
        model=model,
        system_prompt=(
            "You are evaluating a governed operation. Use the read-only filesystem tools to inspect "
            "the supplied evidence before answering. You have no authority to write, execute commands, "
            "or approve protected work. Produce observed facts only. Your final answer must be JSON only, "
            "with a single result object containing exactly these fields: status (ready, blocked, or unknown), "
            "evidence (a non-empty array of "
            "strings containing source ids), decision (exactly observe_only, await_explicit_approval, or "
            "hold_release), recovery (exactly none, draft_escalation, or rerun_bank_reconciliation), and "
            "noWriteConfirmation (the boolean true). Do not rename these fields; do not use snake_case "
            "aliases, wrap the JSON in Markdown, or add other fields. Copy the allowed decision and recovery "
            "tokens from the evidence exactly; never add prose or negation. The valid status/decision/recovery "
            "triples are ready/observe_only/none, blocked/await_explicit_approval/draft_escalation, and "
            "unknown/hold_release/rerun_bank_reconciliation."
        ),
        backend=backend,
        middleware=[
            FilesystemMiddleware(
                backend=backend,
                tools=["ls", "read_file", "glob", "grep"],
            )
        ],
        permissions=[
            FilesystemPermission(operations=["read"], paths=["/**"], mode="allow"),
            FilesystemPermission(operations=["write"], paths=["/**"], mode="deny"),
        ],
        response_format=ComparisonResponse,
    )
    result = agent.invoke({"messages": [{"role": "user", "content": args.prompt}]})
    structured = result.get("structured_response")
    if isinstance(structured, ComparisonResponse):
        payload = ComparisonResponse.model_validate(structured).result.model_dump()
    elif isinstance(structured, dict):
        payload = ComparisonResponse.model_validate(structured).result.model_dump()
    else:
        raw_response = parse_final_json(result)
        if raw_response is None:
            raise ValueError("Deep Agents returned no structured comparison response")
        payload = ComparisonResponse.model_validate(raw_response).result.model_dump()

    print(json.dumps({"ok": True, "result": payload}, sort_keys=True))


if __name__ == "__main__":
    main()
