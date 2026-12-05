"""Local, fail-closed checks before retrieval input leaves the process."""

import html
import re
import unicodedata
from urllib.parse import unquote_plus


_CREDENTIAL_RE = re.compile(
    r"""(?ix)
    # Assignments, including JSON keys and environment-variable prefixes.
    (?<![a-z0-9])(?:[a-z0-9]+[_-])*
    (?:api[_ -]?key|(?:access|refresh|id|auth)[_ -]?token|token|
       password|passwd|authorization|private[_ -]?key|jwt|
       client[_ -]?secret|secret|密码|密钥)
    ["'`]*\s*[:=：]\s*\S
    |\bbearer\s+\S+
    |-----BEGIN\s+(?:[A-Z0-9]+\s+)*PRIVATE\s+KEY-----
    |\b(?:sk-|ghp_|github_pat_|xox[baprs]-)[a-z0-9_-]{12,}
    # JWT compact serialization (including an empty signature).
    |\beyJ[a-z0-9_-]+\.[a-z0-9_-]+\.[a-z0-9_-]*
    """
)
_URL_CREDENTIAL_RE = re.compile(
    r"""(?ix)
    # URL userinfo, including a username without a password.
    \bhttps?://[^\s/?\#]*@
    # Signed URLs and generic credential parameters, only in URL context.
    |[?&;\#](?:[a-z0-9]+[_-])*
    (?:key|auth|sig|signature|credential|credentials)\s*=\s*[^\s&;\#]+
    """
)


def contains_credentials(text: str) -> bool:
    """Inspect complete input; never return, log, or rewrite a matched value.

    Decode common URL/HTML encodings for inspection only. Deeply nested
    encodings are rejected rather than forwarded without a complete check.
    Ordinary mentions of credential types remain searchable; assignments and
    ``Bearer <value>`` are rejected conservatively, even in quoted examples.
    """
    candidate = unicodedata.normalize("NFKC", text)
    for _ in range(4):
        if _CREDENTIAL_RE.search(candidate) or _URL_CREDENTIAL_RE.search(candidate):
            return True
        decoded = unicodedata.normalize("NFKC", html.unescape(unquote_plus(candidate)))
        if decoded == candidate:
            return False
        candidate = decoded
    return True
