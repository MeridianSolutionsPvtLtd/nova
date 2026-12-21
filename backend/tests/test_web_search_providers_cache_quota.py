"""Focused tests for Exa/Tavily/SerpApi fallback, search caching, and daily web search quota."""

import asyncio
import importlib
import json
import os
import unittest
from unittest.mock import patch

from fastapi import HTTPException

from nova.settings import settings
from nova.orchestration.steps import execute as execution
# nova.tools.builtin exports a tool object called web_search, which hides the
# module of the same name, so import the module explicitly.
ws_module = importlib.import_module("nova.tools.builtin.web_search")
from nova.auth import quota as daily_quota_service


class FakeDailyQuotaCollection:
    """In-memory Mongo-like collection implementing the atomic quota counter operations."""

    def __init__(self):
        self.docs = {}

    async def find_one_and_update(self, filter_query, update, return_document=None):
        key = (filter_query["user_id"], filter_query["date"])
        doc = self.docs.get(key)
        if not doc:
            return None
        for field, cond in filter_query.items():
            if field in ("user_id", "date"):
                continue
            current = int(doc.get(field, 0))
            if isinstance(cond, dict) and "$lt" in cond and not (current < cond["$lt"]):
                return None
        for field, inc in (update.get("$inc") or {}).items():
            doc[field] = int(doc.get(field, 0)) + inc
        for field, val in (update.get("$set") or {}).items():
            doc[field] = val
        return dict(doc)

    async def find_one(self, filter_query):
        key = (filter_query["user_id"], filter_query["date"])
        doc = self.docs.get(key)
        return dict(doc) if doc else None

    async def insert_one(self, doc):
        self.docs[(doc["user_id"], doc["date"])] = dict(doc)

    async def update_one(self, filter_query, update):
        key = (filter_query["user_id"], filter_query["date"])
        doc = self.docs.get(key)
        if not doc:
            return
        for field, cond in filter_query.items():
            if field in ("user_id", "date"):
                continue
            if isinstance(cond, dict) and "$gte" in cond and int(doc.get(field, 0)) < cond["$gte"]:
                return
        for field, inc in (update.get("$inc") or {}).items():
            doc[field] = int(doc.get(field, 0)) + inc


class WebSearchProvidersCacheQuotaTests(unittest.TestCase):
    def setUp(self):
        ws_module._SEARCH_CACHE.clear()

    def tearDown(self):
        ws_module._SEARCH_CACHE.clear()

    def test_provider_fallback_exa_to_tavily_to_serpapi(self):
        env_patch = {
            "WEB_SEARCH_PROVIDER": "auto",
            "WEB_SEARCH_PROVIDERS": "",
            "EXA_API_KEY": "exa-test",
            "TAVILY_API_KEY": "tavily-test",
            "SERPAPI_API_KEY": "serp-test",
        }
        calls = []

        def fail_exa(tool_self, query, region, max_results):
            calls.append("exa")
            raise RuntimeError("HTTP 429 quota exceeded")

        def fail_tavily(tool_self, query, region, max_results):
            calls.append("tavily")
            return []

        def ok_serp(tool_self, query, region, max_results, checkin="", checkout="", adults=2):
            calls.append("serpapi")
            return [{"title": "Serp Hit", "url": "https://example.com/a", "snippet": "verified"}]

        with (
            patch.dict(os.environ, env_patch, clear=False),
            patch.object(ws_module.WebSearchTool, "_exa_search", fail_exa),
            patch.object(ws_module.WebSearchTool, "_tavily_search", fail_tavily),
            patch.object(ws_module.WebSearchTool, "_serpapi_search", ok_serp),
        ):
            raw = ws_module.web_search._run(query="latest security news", strict_mode=False)

        payload = json.loads(raw)
        self.assertEqual(calls, ["exa", "tavily", "serpapi"])
        self.assertEqual(payload["provider"], "serpapi")
        self.assertFalse(payload["cache_hit"])
        self.assertEqual(len(payload["results"]), 1)

    def test_search_result_cache_avoids_duplicate_provider_calls(self):
        env_patch = {
            "WEB_SEARCH_PROVIDER": "exa",
            "WEB_SEARCH_PROVIDERS": "exa",
            "EXA_API_KEY": "exa-test",
            "WEB_SEARCH_CACHE_ENABLED": "true",
            "WEB_SEARCH_CACHE_TTL_SECONDS": "600",
        }
        calls = []

        def ok_exa(tool_self, query, region, max_results):
            calls.append(query)
            return [{"title": "Exa Hit", "url": "https://example.com/exa", "snippet": "cached body"}]

        with (
            patch.dict(os.environ, env_patch, clear=False),
            patch.object(ws_module.WebSearchTool, "_exa_search", ok_exa),
        ):
            first = json.loads(ws_module.web_search._run(query="python 3.13 release", strict_mode=False))
            second = json.loads(ws_module.web_search._run(query="python 3.13 release", strict_mode=False))

        self.assertEqual(len(calls), 1)
        self.assertFalse(first["cache_hit"])
        self.assertTrue(second["cache_hit"])
        self.assertEqual(second["results"], first["results"])

    def test_empty_or_error_results_are_not_cached(self):
        env_patch = {
            "WEB_SEARCH_PROVIDERS": "exa",
            "EXA_API_KEY": "exa-test",
            "WEB_SEARCH_CACHE_ENABLED": "true",
        }
        attempts = {"count": 0}

        def flaky_exa(tool_self, query, region, max_results):
            attempts["count"] += 1
            if attempts["count"] == 1:
                raise RuntimeError("transient outage")
            return [{"title": "Recovered", "url": "https://example.com/ok", "snippet": "good"}]

        with (
            patch.dict(os.environ, env_patch, clear=False),
            patch.object(ws_module.WebSearchTool, "_exa_search", flaky_exa),
        ):
            first = json.loads(ws_module.web_search._run(query="flaky query", strict_mode=False))
            second = json.loads(ws_module.web_search._run(query="flaky query", strict_mode=False))

        self.assertEqual(first["results"], [])
        self.assertIn("error", first)
        self.assertEqual(len(second["results"]), 1)
        self.assertEqual(attempts["count"], 2)

    def test_daily_web_search_quota_limit_10_per_user(self):
        fake_col = FakeDailyQuotaCollection()

        async def scenario():
            user_a = {"_id": "user-a", "is_admin": False}
            user_b = {"_id": "user-b", "is_admin": False}

            for expected_used in range(1, 11):
                res = await daily_quota_service.enforce_daily_web_search_quota(user_a)
                self.assertTrue(res.allowed)
                self.assertEqual(res.used, expected_used)
                self.assertEqual(res.remaining, 10 - expected_used)

            with self.assertRaises(HTTPException) as ctx:
                await daily_quota_service.enforce_daily_web_search_quota(user_a)
            self.assertEqual(ctx.exception.status_code, 429)

            res_b = await daily_quota_service.enforce_daily_web_search_quota(user_b)
            self.assertTrue(res_b.allowed)
            self.assertEqual(res_b.remaining, 9)

        with (
            patch.object(daily_quota_service, "get_daily_web_search_usage_collection", lambda: fake_col),
            patch.object(settings, "DAILY_WEB_SEARCH_LIMIT", 10),
            patch.object(settings, "DAILY_WEB_SEARCH_LIMIT_ENABLED", True),
        ):
            asyncio.run(scenario())

    def test_call_tool_enforces_and_refunds_daily_web_search_quota(self):
        fake_col = FakeDailyQuotaCollection()

        class StubTool:
            def __init__(self, payload):
                self.payload = payload

            def _run(self, **_kwargs):
                return self.payload

        state = {
            "blueprint": {"tool_refs": [], "tool_governance": {}, "crew_roles": []},
            "query": "search test",
            "user_id": "user-exec-1",
            "tenant_id": "user-exec-1",
            "agent_id": "agent-1",
            "trace_id": "trace-1",
            "thread_id": "thread-1",
            "file_ids": [],
            "file_paths": [],
            "blackboard": {},
        }

        async def fake_resolve_user(uid):
            return {"_id": str(uid), "is_admin": False}

        async def scenario():
            with patch.object(
                execution.registry,
                "get_tool",
                lambda _tid: StubTool(json.dumps({"query": "q", "results": [], "error": "all failed"})),
            ):
                await execution._call_tool(
                    "web_search",
                    {"step": 1, "task": "search q", "resolved_input": {"query": "q"}},
                    {"query": "q"},
                    state,
                )
            status_after_fail = await daily_quota_service.get_daily_web_search_quota_status("user-exec-1")
            self.assertEqual(status_after_fail.used, 0)

            with patch.object(
                execution.registry,
                "get_tool",
                lambda _tid: StubTool(json.dumps({"query": "q", "results": [{"url": "https://example.com"}]})),
            ):
                await execution._call_tool(
                    "web_search",
                    {"step": 1, "task": "search q", "resolved_input": {"query": "q"}},
                    {"query": "q"},
                    state,
                )

            with patch.object(
                execution.registry,
                "get_tool",
                lambda _tid: StubTool(json.dumps({"query": "q2", "results": [{"url": "https://example.com/2"}]})),
            ), self.assertRaises(execution.GovernedToolFailed) as ctx:
                await execution._call_tool(
                    "web_search",
                    {"step": 2, "task": "search q2", "resolved_input": {"query": "q2"}},
                    {"query": "q2"},
                    state,
                )
            self.assertEqual(ctx.exception.code, "web_search_quota_exceeded")

        with (
            patch.object(daily_quota_service, "get_daily_web_search_usage_collection", lambda: fake_col),
            patch.object(daily_quota_service, "_resolve_quota_user", fake_resolve_user),
            patch.object(settings, "DAILY_WEB_SEARCH_LIMIT", 1),
            patch.object(settings, "DAILY_WEB_SEARCH_LIMIT_ENABLED", True),
            patch.object(settings, "ENABLE_GOVERNED_TOOL_RUNTIME", False),
        ):
            asyncio.run(scenario())


if __name__ == "__main__":
    unittest.main()
