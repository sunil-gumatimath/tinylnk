"""Tests for the ``POST /api/shorten`` endpoint — URL creation, validation,
alias handling, SSRF prevention, and schema checks."""

from datetime import datetime, timedelta

from fastapi.testclient import TestClient


class TestCreateShortUrl:
    """Happy-path: successfully creating shortened URLs."""

    def test_create_with_valid_url(self, client: TestClient):
        """A well-formed URL returns a 200 with all expected fields."""
        response = client.post(
            "/api/shorten",
            json={"url": "https://example.com/hello"},
        )
        assert response.status_code == 200
        data = response.json()
        assert data["original_url"] == "https://example.com/hello"
        assert len(data["short_code"]) > 0
        assert data["short_url"].startswith("http://testserver/")
        assert data["click_count"] == 0
        assert data["expires_at"] is None
        assert data["max_clicks"] is None
        assert data["tag"] is None

    def test_auto_prepend_https(self, client: TestClient):
        """A URL without a scheme should have https:// automatically
        prepended."""
        response = client.post(
            "/api/shorten",
            json={"url": "example.com/no-scheme"},
        )
        assert response.status_code == 200
        assert response.json()["original_url"] == "https://example.com/no-scheme"

    def test_http_scheme_is_allowed(self, client: TestClient):
        """http:// URLs are also accepted (not just https://)."""
        response = client.post(
            "/api/shorten",
            json={"url": "http://example.com/insecure"},
        )
        assert response.status_code == 200
        assert response.json()["original_url"] == "http://example.com/insecure"

    def test_url_response_schema(self, client: TestClient):
        """The response body contains every field described in URLResponse."""
        response = client.post(
            "/api/shorten",
            json={"url": "https://schema.example/path"},
        )
        assert response.status_code == 200
        data = response.json()
        expected_keys = {
            "id", "original_url", "short_code", "short_url",
            "created_at", "expires_at", "max_clicks", "tag", "click_count",
            "custom_alias",
        }
        assert set(data.keys()) == expected_keys
        # The alias is reported separately from short_code so the edit modal can
        # prefill (and clear) it; short_code stays the routing value.
        assert data["custom_alias"] is None

    def test_response_timestamps_carry_utc_offset(self, client: TestClient):
        """SQLite returns naive datetimes — the API must re-attach UTC.

        Without an explicit offset the browser parses the value as local time
        and every date in the UI shifts by the viewer's UTC offset.
        """
        response = client.post(
            "/api/shorten",
            json={"url": "https://tz.example/path", "expires_in_hours": 1},
        )
        data = response.json()
        assert data["created_at"].endswith("Z")
        assert data["expires_at"].endswith("Z")
        parsed = datetime.fromisoformat(data["created_at"].replace("Z", "+00:00"))
        assert parsed.tzinfo is not None
        assert parsed.utcoffset() == timedelta(0)


class TestCustomAlias:
    """Custom alias creation and validation."""

    def test_create_with_custom_alias(self, client: TestClient):
        """A valid custom alias is accepted and returned as the short_code."""
        response = client.post(
            "/api/shorten",
            json={"url": "https://example.com/alias", "custom_alias": "my-test-alias"},
        )
        assert response.status_code == 200
        data = response.json()
        assert data["short_code"] == "my-test-alias"
        assert data["short_url"].endswith("/my-test-alias")
        # short_code carries the alias for routing, but the alias itself is
        # reported separately so the edit modal can prefill it.
        assert data["custom_alias"] == "my-test-alias"

    def test_response_without_alias_reports_null(self, client: TestClient):
        """A generated link reports custom_alias=null, not the random code."""
        response = client.post(
            "/api/shorten", json={"url": "https://example.com/no-alias"}
        )
        data = response.json()
        assert data["custom_alias"] is None
        assert data["short_code"] != ""

    def test_alias_too_short(self, client: TestClient):
        """An alias shorter than 3 characters is rejected."""
        response = client.post(
            "/api/shorten",
            json={"url": "https://example.com/x", "custom_alias": "ab"},
        )
        assert response.status_code == 400
        assert "alias" in response.json()["detail"].lower()

    def test_alias_too_long(self, client: TestClient):
        """An alias longer than 50 characters is rejected."""
        response = client.post(
            "/api/shorten",
            json={"url": "https://example.com/x", "custom_alias": "a" * 51},
        )
        assert response.status_code == 400
        assert "alias" in response.json()["detail"].lower()

    def test_alias_invalid_chars(self, client: TestClient):
        """An alias with characters other than alphanumeric, hyphens, or
        underscores is rejected."""
        response = client.post(
            "/api/shorten",
            json={"url": "https://example.com/x", "custom_alias": "hello world!"},
        )
        assert response.status_code == 400
        assert "alias" in response.json()["detail"].lower()

    def test_alias_with_underscore_is_valid(self, client: TestClient):
        """Underscores are explicitly allowed in aliases."""
        response = client.post(
            "/api/shorten",
            json={"url": "https://example.com/x", "custom_alias": "my_test_alias"},
        )
        assert response.status_code == 200
        assert response.json()["short_code"] == "my_test_alias"

    def test_alias_uniqueness_conflict(self, client: TestClient):
        """Using an already-taken alias returns 409."""
        client.post(
            "/api/shorten",
            json={"url": "https://example.com/first", "custom_alias": "dup-alias"},
        )
        response = client.post(
            "/api/shorten",
            json={"url": "https://example.com/second", "custom_alias": "dup-alias"},
        )
        assert response.status_code == 409
        assert "taken" in response.json()["detail"].lower()

    def test_reserved_alias_rejection(self, client: TestClient):
        """Reserved words (api, stats, docs, redoc, __continue, etc.) cannot be used as aliases."""
        for alias in ["api", "stats", "docs", "redoc", "__continue", "assets", "recent", "shorten"]:
            response = client.post(
                "/api/shorten",
                json={"url": f"https://example.com/{alias}", "custom_alias": alias},
            )
            assert response.status_code == 400, f"Alias '{alias}' should be reserved"
            assert "reserved" in response.json()["detail"].lower()

    def test_reserved_alias_case_insensitive(self, client: TestClient):
        """Reserved-words check is case-insensitive."""
        response = client.post(
            "/api/shorten",
            json={"url": "https://example.com/x", "custom_alias": "API"},
        )
        assert response.status_code == 400
        assert "reserved" in response.json()["detail"].lower()


class TestSsrPrevention:
    """SSRF (Server-Side Request Forgery) prevention checks."""

    def test_block_localhost_hostname(self, client: TestClient):
        """Shortening localhost URLs is blocked."""
        response = client.post(
            "/api/shorten",
            json={"url": "http://localhost/some-path"},
        )
        assert response.status_code == 400
        assert "not allowed" in response.json()["detail"].lower()

    def test_block_private_ip_10_dot(self, client: TestClient):
        """10.x.x.x addresses are blocked."""
        response = client.post(
            "/api/shorten",
            json={"url": "http://10.0.0.1/admin"},
        )
        assert response.status_code == 400

    def test_block_private_ip_172_16(self, client: TestClient):
        """172.16.x.x addresses are blocked."""
        response = client.post(
            "/api/shorten",
            json={"url": "http://172.16.0.1/admin"},
        )
        assert response.status_code == 400

    def test_block_private_ip_192_168(self, client: TestClient):
        """192.168.x.x addresses are blocked."""
        response = client.post(
            "/api/shorten",
            json={"url": "http://192.168.1.1/admin"},
        )
        assert response.status_code == 400

    def test_block_loopback_127(self, client: TestClient):
        """127.0.0.1 and other loopback addresses are blocked."""
        response = client.post(
            "/api/shorten",
            json={"url": "http://127.0.0.1/service"},
        )
        assert response.status_code == 400

    def test_block_link_local_169_254(self, client: TestClient):
        """169.254.x.x (link-local / cloud metadata) addresses are blocked."""
        response = client.post(
            "/api/shorten",
            json={"url": "http://169.254.169.254/latest/meta-data/"},
        )
        assert response.status_code == 400

    def test_block_bare_hostname_without_dot(self, client: TestClient):
        """A bare hostname with no dot is rejected (potential internal
        service)."""
        response = client.post(
            "/api/shorten",
            json={"url": "http://internal-service/config"},
        )
        assert response.status_code == 400

    def test_block_metadata_google(self, client: TestClient):
        """metadata.google.internal is a well-known cloud metadata endpoint
        and must be blocked."""
        response = client.post(
            "/api/shorten",
            json={"url": "http://metadata.google.internal/computeMetadata/v1/"},
        )
        assert response.status_code == 400

    def test_block_zero_dot(self, client: TestClient):
        """0.0.0.0 is a reserved / catch-all address and is blocked."""
        response = client.post(
            "/api/shorten",
            json={"url": "http://0.0.0.0/config"},
        )
        assert response.status_code == 400

    def test_block_ipv6_link_local(self, client: TestClient):
        """IPv6 link-local (fe80::) addresses are blocked."""
        response = client.post(
            "/api/shorten",
            json={"url": "http://[fe80::1]/config"},
        )
        assert response.status_code == 400

    def test_block_ipv6_unique_local(self, client: TestClient):
        """IPv6 unique-local (fc00::/7) addresses are blocked."""
        response = client.post(
            "/api/shorten",
            json={"url": "http://[fc00::1]/config"},
        )
        assert response.status_code == 400

    def test_block_ipv6_loopback(self, client: TestClient):
        """IPv6 loopback (::1) is blocked."""
        response = client.post(
            "/api/shorten",
            json={"url": "http://[::1]/config"},
        )
        assert response.status_code == 400


class TestSelfReferencing:
    """Preventing users from shortening URLs that point back to the same
    tinylnk instance."""

    def test_self_referencing_domain_blocked(self, db_session):
        """When the base_url matches the target domain, the request should
        be rejected with a clear message."""
        from app.main import app
        client = TestClient(app, base_url="https://example.com")
        response = client.post(
            "/api/shorten",
            json={"url": "https://example.com/some-page"},
        )
        assert response.status_code == 400
        detail = response.json()["detail"].lower()
        assert "cannot shorten" in detail or "pointing to this domain" in detail

    def test_self_referencing_different_scheme_blocked(self, db_session):
        """Self-referencing domain is blocked even if scheme differs (http vs https)."""
        from app.main import app
        client = TestClient(app, base_url="https://example.com")
        response = client.post(
            "/api/shorten",
            json={"url": "http://example.com/some-page"},
        )
        assert response.status_code == 400
        detail = response.json()["detail"].lower()
        assert "cannot shorten" in detail or "pointing to this domain" in detail

    def test_matching_prefix_external_domain_allowed(self, db_session):
        """A domain sharing prefix with base_url (e.g. example.com.attacker.org) is not blocked."""
        from app.main import app
        client = TestClient(app, base_url="https://example.com")
        response = client.post(
            "/api/shorten",
            json={"url": "https://example.com.attacker.org/some-page"},
        )
        assert response.status_code == 200


class TestOptionalParameters:
    """expires_in_hours, max_clicks, and tag parameters."""

    def test_expires_in_hours(self, client: TestClient):
        """Setting expires_in_hours should result in a non-null expires_at."""
        response = client.post(
            "/api/shorten",
            json={"url": "https://example.com/expiring", "expires_in_hours": 1},
        )
        assert response.status_code == 200
        assert response.json()["expires_at"] is not None

    def test_fractional_expires_in_hours(self, client: TestClient):
        """The UI's '30 minutes' option sends 0.5 — must not 422."""
        response = client.post(
            "/api/shorten",
            json={"url": "https://example.com/half-hour", "expires_in_hours": 0.5},
        )
        assert response.status_code == 200
        assert response.json()["expires_at"] is not None

    def test_max_clicks(self, client: TestClient):
        """Setting max_clicks should be reflected in the response."""
        response = client.post(
            "/api/shorten",
            json={"url": "https://example.com/limited", "max_clicks": 5},
        )
        assert response.status_code == 200
        assert response.json()["max_clicks"] == 5

    def test_tag(self, client: TestClient):
        """Setting a tag should be returned in the response."""
        response = client.post(
            "/api/shorten",
            json={"url": "https://example.com/tagged", "tag": "promo"},
        )
        assert response.status_code == 200
        assert response.json()["tag"] == "promo"

    def test_all_optional_params_together(self, client: TestClient):
        """All three optional fields can be used together."""
        response = client.post(
            "/api/shorten",
            json={
                "url": "https://example.com/all-options",
                "custom_alias": "all-options",
                "expires_in_hours": 24,
                "max_clicks": 100,
                "tag": "campaign",
            },
        )
        assert response.status_code == 200
        data = response.json()
        assert data["short_code"] == "all-options"
        assert data["expires_at"] is not None
        assert data["max_clicks"] == 100
        assert data["tag"] == "campaign"


class TestEdgeCases:
    """Edge cases and error conditions."""

    def test_empty_url_rejected(self, client: TestClient):
        """An empty URL string should be rejected."""
        response = client.post(
            "/api/shorten",
            json={"url": ""},
        )
        assert response.status_code in (400, 422)

    def test_missing_url_field(self, client: TestClient):
        """Omitting the required 'url' field should return 422."""
        response = client.post(
            "/api/shorten",
            json={},
        )
        assert response.status_code == 422

    def test_very_long_url(self, client: TestClient):
        """Very long URLs should still be accepted (there is no explicit URL
        length limit in the schema)."""
        long_url = "https://example.com/" + "a" * 5000
        response = client.post(
            "/api/shorten",
            json={"url": long_url},
        )
        assert response.status_code == 200
        assert response.json()["original_url"] == long_url

    def test_uppercase_scheme_accepted_unchanged(self, client: TestClient):
        """``HTTP://example.com`` must not be mangled into
        ``https://HTTP://example.com`` by a case-sensitive prefix check."""
        response = client.post("/api/shorten", json={"url": "HTTP://example.com/Upper"})
        assert response.status_code == 200, response.text
        assert response.json()["original_url"] == "HTTP://example.com/Upper"

    def test_bare_host_with_port_accepted(self, client: TestClient):
        """A host:port must not be read as a scheme (urlparse would)."""
        response = client.post("/api/shorten", json={"url": "example.com:8080/path"})
        assert response.status_code == 200, response.text
        assert response.json()["original_url"] == "https://example.com:8080/path"

    def test_non_http_scheme_rejected(self, client: TestClient):
        """Non-http(s) schemes are rejected explicitly, not prefixed."""
        for bad in ("ftp://example.com/file", "mailto:someone@example.com"):
            response = client.post("/api/shorten", json={"url": bad})
            assert response.status_code == 400, f"{bad} -> {response.status_code}"
            assert "http" in response.json()["detail"].lower()


class TestParameterValidation:
    """max_clicks, expires_in_hours, and tag must pass schema validation."""

    def test_negative_max_clicks_rejected(self, client: TestClient):
        """A negative max_clicks must be rejected (it used to be stored,
        producing a born-dead link)."""
        response = client.post(
            "/api/shorten",
            json={"url": "https://example.com/neg-clicks", "max_clicks": -5},
        )
        assert response.status_code == 422

    def test_zero_max_clicks_rejected(self, client: TestClient):
        """max_clicks=0 allows zero clicks; only None or >= 1 is valid."""
        response = client.post(
            "/api/shorten",
            json={"url": "https://example.com/zero-clicks", "max_clicks": 0},
        )
        assert response.status_code == 422

    def test_zero_expires_in_hours_rejected_on_create(self, client: TestClient):
        """On create, expires_in_hours must be a positive number of hours."""
        response = client.post(
            "/api/shorten",
            json={"url": "https://example.com/zero-expiry", "expires_in_hours": 0},
        )
        assert response.status_code == 422

    def test_negative_expires_in_hours_rejected_on_create(self, client: TestClient):
        """Negative expires_in_hours is rejected on create."""
        response = client.post(
            "/api/shorten",
            json={"url": "https://example.com/neg-expiry", "expires_in_hours": -3},
        )
        assert response.status_code == 422

    def test_tag_over_50_chars_rejected(self, client: TestClient):
        """A tag longer than the String(50) column is rejected with 422
        instead of being silently truncated/failing on strict databases."""
        response = client.post(
            "/api/shorten",
            json={"url": "https://example.com/long-tag", "tag": "t" * 60},
        )
        assert response.status_code == 422

    def test_tag_of_exactly_50_chars_accepted(self, client: TestClient):
        """A 50-character tag fits the column and is accepted verbatim."""
        tag = "t" * 50
        response = client.post(
            "/api/shorten",
            json={"url": "https://example.com/max-tag", "tag": tag},
        )
        assert response.status_code == 200
        assert response.json()["tag"] == tag

    def test_update_with_zero_expires_in_hours_clears_expiry(
        self, client: TestClient, auth_headers: dict
    ):
        """PUT with expires_in_hours=0 clears an existing expiry — update
        semantics intentionally allow 0 even though create rejects it."""
        created = client.post(
            "/api/shorten",
            json={
                "url": "https://example.com/clear-me",
                "expires_in_hours": 24,
                "custom_alias": "clear-expiry-test",
            },
            headers=auth_headers,
        )
        assert created.status_code == 200
        assert created.json()["expires_at"] is not None

        updated = client.put(
            "/api/urls/clear-expiry-test",
            json={"expires_in_hours": 0},
            headers=auth_headers,
        )
        assert updated.status_code == 200
        assert updated.json()["expires_at"] is None

    def test_update_with_empty_alias_clears_alias(
        self, client: TestClient, auth_headers: dict
    ):
        """PUT with custom_alias="" removes the alias (the edit-modal "clear")."""
        client.post(
            "/api/shorten",
            json={
                "url": "https://example.com/alias-clear",
                "custom_alias": "alias-to-drop",
            },
            headers=auth_headers,
        )

        updated = client.put(
            "/api/urls/alias-to-drop",
            json={"custom_alias": ""},
            headers=auth_headers,
        )
        assert updated.status_code == 200
        data = updated.json()
        assert data["custom_alias"] is None
        # The response still routes through the generated code.
        assert data["short_code"] != "alias-to-drop"
        assert data["short_url"].endswith(data["short_code"])

    def test_update_omitting_alias_keeps_it(
        self, client: TestClient, auth_headers: dict
    ):
        """A tag-only edit must not wipe an existing alias."""
        client.post(
            "/api/shorten",
            json={"url": "https://example.com/keep-alias", "custom_alias": "keep-alias"},
            headers=auth_headers,
        )

        updated = client.put(
            "/api/urls/keep-alias",
            json={"tag": "retagged"},
            headers=auth_headers,
        )
        assert updated.status_code == 200
        assert updated.json()["custom_alias"] == "keep-alias"
        assert updated.json()["tag"] == "retagged"

    def test_update_with_zero_max_clicks_clears_limit(
        self, client: TestClient, auth_headers: dict
    ):
        """PUT with max_clicks=0 removes the cap so the link lives on."""
        created = client.post(
            "/api/shorten",
            json={"url": "https://example.com/limit", "max_clicks": 2},
            headers=auth_headers,
        )
        code = created.json()["short_code"]
        assert created.json()["max_clicks"] == 2

        updated = client.put(
            f"/api/urls/{code}",
            json={"max_clicks": 0},
            headers=auth_headers,
        )
        assert updated.status_code == 200
        assert updated.json()["max_clicks"] is None

    def test_update_rejects_negative_max_clicks(
        self, client: TestClient, auth_headers: dict
    ):
        """Only 0 is a sentinel; negative values stay invalid."""
        created = client.post(
            "/api/shorten", json={"url": "https://example.com/neg-limit"}
        )
        code = created.json()["short_code"]
        response = client.put(
            f"/api/urls/{code}",
            json={"max_clicks": -1},
            headers=auth_headers,
        )
        assert response.status_code == 422

    def test_update_rejects_self_referencing_domain(
        self, auth_headers: dict
    ):
        """Updating an existing link to point to the shortener's own domain is blocked."""
        from app.main import app
        client = TestClient(app, base_url="https://example.com")
        created = client.post(
            "/api/shorten",
            json={"url": "https://example.org/safe-init"},
            headers=auth_headers,
        )
        code = created.json()["short_code"]
        response = client.put(
            f"/api/urls/{code}",
            json={"original_url": "http://example.com/loop"},
            headers=auth_headers,
        )
        assert response.status_code == 400
        detail = response.json()["detail"].lower()
        assert "cannot shorten" in detail or "pointing to this domain" in detail

    def test_update_rejects_alias_colliding_with_existing_short_code(
        self, client: TestClient, auth_headers: dict
    ):
        """Updating custom_alias to match another link's generated short_code is rejected."""
        link_a = client.post(
            "/api/shorten",
            json={"url": "https://example.com/target-a"},
            headers=auth_headers,
        ).json()
        link_b = client.post(
            "/api/shorten",
            json={"url": "https://example.com/target-b"},
            headers=auth_headers,
        ).json()
        code_a = link_a["short_code"]
        code_b = link_b["short_code"]

        response = client.put(
            f"/api/urls/{code_b}",
            json={"custom_alias": code_a},
            headers=auth_headers,
        )
        assert response.status_code in (400, 409)
        detail = response.json()["detail"].lower()
        assert "already taken" in detail or "already exists" in detail


class TestRecentSearchWildcardEscaping:
    """GET /api/recent search must treat user-supplied % and _ literally."""

    def test_search_percent_matched_literally(self, client, auth_headers: dict):
        """Searching '100%' finds only URLs containing the literal text, and a
        bare '%' does not act as a match-all wildcard."""
        client.post(
            "/api/shorten",
            json={"url": "https://example.com/100%_discount"},
            headers=auth_headers,
        )
        client.post(
            "/api/shorten",
            json={"url": "https://example.com/plain-offer"},
            headers=auth_headers,
        )

        response = client.get(
            "/api/recent",
            params={"search": "100%"},
            headers=auth_headers,
        )
        assert response.status_code == 200
        urls = [item["original_url"] for item in response.json()]
        assert any("100%" in u for u in urls)
        assert all("plain-offer" not in u for u in urls)

        # A bare '%' must match only URLs containing a literal '%', not every
        # URL (this is the LIKE-wildcard injection being guarded against).
        response = client.get(
            "/api/recent",
            params={"search": "%"},
            headers=auth_headers,
        )
        assert response.status_code == 200
        assert response.json() == [
            {
                "id": response.json()[0]["id"],
                "original_url": "https://example.com/100%_discount",
                "short_code": response.json()[0]["short_code"],
                "short_url": response.json()[0]["short_url"],
                "created_at": response.json()[0]["created_at"],
                "expires_at": None,
                "max_clicks": None,
                "tag": None,
                "click_count": 0,
                "custom_alias": None,
            }
        ]

    def test_search_plain_text_still_works(self, client, auth_headers: dict):
        """An ordinary text search still matches the target URL."""
        client.post(
            "/api/shorten",
            json={"url": "https://example.com/docs-page"},
            headers=auth_headers,
        )

        response = client.get(
            "/api/recent",
            params={"search": "docs-page"},
            headers=auth_headers,
        )
        assert response.status_code == 200
        urls = [item["original_url"] for item in response.json()]
        assert any("docs-page" in u for u in urls)
