"""Feed download and models.

The client is exported lazily so ``tbp.config`` can import ``tbp.feeds.models`` without a
circular import (the client itself depends on the settings).
"""

from typing import Any

from tbp.feeds.models import City, FeedName, FeedSnapshot

__all__ = [
    "City",
    "FeedClient",
    "FeedFetchError",
    "FeedFormatError",
    "FeedName",
    "FeedSnapshot",
    "parse_feed",
]


def __getattr__(name: str) -> Any:
    if name in {"FeedClient", "FeedFetchError", "FeedFormatError", "parse_feed"}:
        from tbp.feeds import client

        return getattr(client, name)
    raise AttributeError(name)
