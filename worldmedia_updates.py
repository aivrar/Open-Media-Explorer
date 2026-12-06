"""On-demand GitHub release check for Settings > About."""
from __future__ import annotations

import json
import re
from typing import Any

from worldmedia_media import MediaError, ResolvedTarget, SafeConnector
from worldmedia_security import safe_message


APP_REPOSITORY = "aivrar/Open-Media-Explorer"
LATEST_RELEASE_API = f"https://api.github.com/repos/{APP_REPOSITORY}/releases/latest"
RELEASE_PAGE_PREFIX = f"https://github.com/{APP_REPOSITORY}/releases/"
LATEST_RELEASE_PAGE = f"{RELEASE_PAGE_PREFIX}latest"
MAX_RELEASE_JSON_BYTES = 512 * 1024
_VERSION_RE = re.compile(r"^[vV]?(\d+(?:\.\d+){1,3})(?:[-+].*)?$")


class UpdateCheckError(RuntimeError):
    code = "UPDATE_CHECK_FAILED"

    def __init__(self, message: str, *, code: str | None = None) -> None:
        super().__init__(safe_message(message))
        if code:
            self.code = code


def parse_version(value: str) -> tuple[int, ...] | None:
    if not isinstance(value, str):
        return None
    match = _VERSION_RE.match(value.strip())
    if not match:
        return None
    return tuple(int(part) for part in match.group(1).split("."))


def clean_version(value: str) -> str:
    parsed = parse_version(value)
    return ".".join(str(part) for part in parsed) if parsed else ""


def is_newer_version(latest: str, current: str) -> bool:
    latest_parts = parse_version(latest)
    current_parts = parse_version(current)
    if not latest_parts or not current_parts:
        return False
    width = max(len(latest_parts), len(current_parts))
    a = latest_parts + (0,) * (width - len(latest_parts))
    b = current_parts + (0,) * (width - len(current_parts))
    return a > b


def _updates_target_allowed(target: ResolvedTarget) -> bool:
    return target.scheme == "https" and target.host == "api.github.com"


def updates_connector() -> SafeConnector:
    return SafeConnector(target_policy=_updates_target_allowed, idle_timeout=10)


def parse_latest_release_payload(payload: Any, current_version: str) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise UpdateCheckError("GitHub returned an invalid release record.")
    tag = str(payload.get("tag_name") or "").strip()
    latest = clean_version(tag)
    current = clean_version(current_version)
    if not latest:
        raise UpdateCheckError("GitHub did not include a recognizable release version.")
    raw_url = str(payload.get("html_url") or "").strip()
    release_url = raw_url if raw_url.startswith(RELEASE_PAGE_PREFIX) else LATEST_RELEASE_PAGE
    release_name = str(payload.get("name") or f"v{latest}").strip()[:120]
    published_at = str(payload.get("published_at") or "").strip()[:40]
    return {
        "current_version": current or str(current_version).strip(),
        "latest_version": latest,
        "update_available": is_newer_version(latest, current or current_version),
        "release_url": release_url,
        "release_name": release_name,
        "published_at": published_at,
    }


def check_latest_release(
    current_version: str,
    *,
    user_agent: str = "WorldMediaWindows",
    connector: SafeConnector | None = None,
) -> dict[str, Any]:
    selected = connector or updates_connector()
    try:
        upstream = selected.open(
            LATEST_RELEASE_API,
            headers={
                "User-Agent": user_agent,
                "Accept": "application/vnd.github+json",
            },
        )
    except MediaError as error:
        raise UpdateCheckError("Could not reach GitHub to check for updates.") from error

    chunks: list[bytes] = []
    try:
        if upstream.response.status != 200:
            raise UpdateCheckError(f"GitHub answered HTTP {upstream.response.status}.")
        total = 0
        for chunk in upstream.iter_chunks():
            total += len(chunk)
            if total > MAX_RELEASE_JSON_BYTES:
                raise UpdateCheckError("GitHub release response was too large.")
            chunks.append(chunk)
    except (MediaError, OSError) as error:
        raise UpdateCheckError("Could not read the GitHub release response.") from error
    finally:
        upstream.close()

    try:
        payload = json.loads(b"".join(chunks).decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise UpdateCheckError("GitHub release response was not valid JSON.") from error
    return parse_latest_release_payload(payload, current_version)
