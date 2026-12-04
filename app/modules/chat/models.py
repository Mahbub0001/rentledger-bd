from dataclasses import dataclass, field
from typing import Any


@dataclass
class ChatTurnContext:
    user_query: str
    policy_snippets: list[dict[str, Any]] = field(default_factory=list)
    sources: list[str] = field(default_factory=list)
