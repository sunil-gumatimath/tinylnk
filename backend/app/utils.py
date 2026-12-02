"""Utility functions for URL shortening."""

import ipaddress
import os
import re
import socket
import string
from urllib.parse import urlparse

# When true (set TINYLNK_DNS_CHECK=true), is_safe_url resolves hostnames via
# DNS and rejects any that currently point at a blocked/private network. This
# closes the "public domain that resolves to 169.254.169.254" hole, but note
# the residual risk: the server never fetches destinations, only redirects
# browsers, and DNS answers can differ per resolver (rebinding) — a domain that
# resolves publicly for the server may resolve privately for the visitor. The
# check stops the simple case; it cannot stop per-victim DNS answers.
DNS_CHECK = os.getenv("TINYLNK_DNS_CHECK", "false").lower() == "true"


#: A scheme that is actually used as a URL prefix (``http://``, ``HTTPS://``).
_SCHEME_RE = re.compile(r"^([a-zA-Z][a-zA-Z0-9+.-]*)://")
#: A scheme without ``//`` (``mailto:``, ``javascript:``) — but NOT ``host:port``,
#: which is why the character after the colon must not be a digit.
_UNSLASHED_SCHEME_RE = re.compile(r"^[a-zA-Z][a-zA-Z0-9+.-]*:(?!\d)")


def normalize_scheme(url: str) -> str | None:
    """Return *url* with an http(s) scheme, or None for any other scheme.

    The scheme is matched case-insensitively by regex rather than with
    ``urlparse``: ``urlparse("example.com:8080")`` reads ``example.com`` as the
    scheme, which would reject a bare host with a port.
    """
    match = _SCHEME_RE.match(url)
    if match:
        return url if match.group(1).lower() in ("http", "https") else None
    if _UNSLASHED_SCHEME_RE.match(url):
        return None
    return "https://" + url


def is_valid_alias(alias: str) -> bool:
    """Check if a custom alias is valid (alphanumeric + hyphens, 3-50 chars)."""
    if not alias or len(alias) < 3 or len(alias) > 50:
        return False
    allowed = set(string.ascii_letters + string.digits + "-_")
    return all(c in allowed for c in alias)


def anonymize_ip(ip: str | None) -> str | None:
    """Anonymize an IP by zeroing the last octet (v4) or last 80 bits (v6)."""
    if not ip:
        return None
    try:
        addr = ipaddress.ip_address(ip)
        if isinstance(addr, ipaddress.IPv4Address):
            parts = ip.split(".")
            parts[-1] = "0"
            return ".".join(parts)
        else:
            network = ipaddress.IPv6Network(f"{ip}/48", strict=False)
            return str(network.network_address)
    except ValueError:
        return None


# Private / reserved IP ranges that must not be redirect targets
_BLOCKED_NETWORKS = [
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("169.254.0.0/16"),   # link-local / cloud metadata
    ipaddress.ip_network("100.64.0.0/10"),    # carrier-grade NAT (shared address space)
    ipaddress.ip_network("0.0.0.0/8"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fc00::/7"),          # IPv6 unique-local
    ipaddress.ip_network("fe80::/10"),         # IPv6 link-local
]


def _is_blocked_ip(addr: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    return (
        addr.is_private
        or addr.is_loopback
        or addr.is_reserved
        or addr.is_link_local
        or addr.is_multicast
        or any(addr in net for net in _BLOCKED_NETWORKS)
    )


def is_safe_url(url: str) -> bool:
    """Return True only if *url* uses http(s) and does not target a private IP."""
    try:
        parsed = urlparse(url)
        if parsed.scheme not in ("http", "https"):
            return False
        hostname = parsed.hostname
        if not hostname:
            return False
        if "." not in hostname and hostname != "localhost":
            return False
        # If hostname is a raw IP, check against blocked ranges
        try:
            addr = ipaddress.ip_address(hostname)
            return not _is_blocked_ip(addr)
        except ValueError:
            pass  # not a raw IP — it's a domain name
        # Block well-known internal hostnames
        blocked_hosts = {"localhost", "metadata.google.internal"}
        if hostname.lower() in blocked_hosts:
            return False
        if DNS_CHECK:
            try:
                infos = socket.getaddrinfo(hostname, None)
            except socket.gaierror:
                # Unresolvable hostnames make useless redirect targets.
                return False
            for info in infos:
                addr_str = info[4][0]
                try:
                    addr = ipaddress.ip_address(addr_str)
                except ValueError:
                    return False
                if _is_blocked_ip(addr):
                    return False
        return True
    except Exception:
        return False
