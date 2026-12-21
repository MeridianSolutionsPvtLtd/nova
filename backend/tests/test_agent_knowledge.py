import json
import re
import tempfile
import unittest
from contextlib import ExitStack
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from bson import ObjectId
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from nova.agents.runtime import service as runtime
from nova.files import store
from nova.orchestration.steps import planner, shield
from nova.auth.dependencies import get_current_user
from nova.api.routes import agent_files, agents
from nova.agents import service as agent_service
from nova.auth import quota as quota_service
from nova.auth.quota import DailyQuotaResult


OWNER = "test_owner"
CONTENT = b"The warranty period is 27 months."
BLUEPRINT = {"name": "Warranty", "system_prompt": "Answer warranty questions", "tools": []}


class AgentKnowledgeTests(unittest.IsolatedAsyncioTestCase):
    def test_tool_plan_parser_accepts_the_format_shown_to_the_model(self):
        state = {
            "is_safe": True,
            "query": "Search for hotels in Chennai.",
            "intent": {"mode": "agentic", "required_tools": ["web_search"]},
            "blueprint": {"tools": ["web_search"], "system_prompt": "Help with travel."},
        }

        def follow_example(*, messages, **kwargs):
            prompt = messages[-1]["content"]
            example = json.loads(prompt.split("OUTPUT FORMAT (STRICT JSON ONLY):")[-1])
            steps = example["steps"] if isinstance(example, dict) else example
            steps[0].update(role="Guide", task="Find hotels in Chennai", tool="web_search")
            message = SimpleNamespace(content=json.dumps(example))
            return SimpleNamespace(choices=[SimpleNamespace(message=message)])

        for scoped in (True, False):
            with self.subTest(scoped=scoped), patch.object(
                planner, "model_completion", side_effect=follow_example
            ) as llm:
                result = planner.planner_node({
                    **state,
                    "context_policy": {"has_agent_knowledge": scoped},
                    "attachment_context": "Chennai hotel guide" if scoped else "",
                })
                llm.assert_called_once()
                prompt = llm.call_args.kwargs["messages"][-1]["content"]
                example = json.loads(prompt.split("OUTPUT FORMAT (STRICT JSON ONLY):")[-1])
                self.assertIsInstance(example, dict if scoped else list)
                self.assertEqual(result["structured_plan"][0]["tool"], "web_search")
                self.assertEqual(result["error"], "HITL_REQUIRED")

    def test_scoped_web_search_requires_an_explicit_scope_decision(self):
        state = {
            "is_safe": True,
            "query": "Search the web for the President of India.",
            "intent": {"mode": "agentic", "required_tools": ["web_search"]},
            "blueprint": {"tools": ["web_search"], "system_prompt": "Help with travel."},
            "context_policy": {"has_agent_knowledge": True},
            "attachment_context": "Chennai tours start at 9 AM.",
        }
        steps = '[{"step":1,"role":"Guide","task":"Find tours","tool":"web_search"}]'
        for raw in ('{"in_scope":false,"steps":' + steps + '}', steps, "invalid JSON"):
            with self.subTest(raw=raw), patch.object(planner, "model_completion") as complete:
                complete.return_value.choices[0].message.content = raw
                result = planner.planner_node(state)
                self.assertTrue(result["direct_response"])
                self.assertEqual(result["structured_plan"], [])
                self.assertEqual(result["plan"], "")
                self.assertNotIn("HITL_REQUIRED", result.values())
                if raw.startswith("{"):
                    self.assertEqual(result["final_response"],
                                     "I can only help with requests related to this agent's knowledge.")

        with patch.object(planner, "model_completion") as complete:
            complete.return_value.choices[0].message.content = '{"in_scope":true,"steps":' + steps + '}'
            result = planner.planner_node({**state, "query": "Search for Chennai tours."})
            self.assertEqual(result["structured_plan"][0]["tool"], "web_search")

    def test_direct_answer_scope_depends_on_agent_knowledge(self):
        travel = "Chennai tours start at 9 AM."
        question = "Who is the President of India?"
        for knowledge, attached, context in (
            (True, False, travel),
            (True, True, travel),
            (True, False, ""),
            (False, False, ""),
            (False, True, travel),
        ):
            with self.subTest(knowledge=knowledge, attached=attached, context=context):
                with patch.object(planner, "model_completion") as complete:
                    planner.planner_node({
                        "is_safe": True,
                        "query": question,
                        "intent": {"mode": "conversation", "use_attachment": attached},
                        "context_policy": {"has_agent_knowledge": knowledge},
                        "attachment_context": context,
                    })
                complete.assert_called_once()
                system, user = complete.call_args.kwargs["messages"]
                self.assertEqual(system["role"], "system")
                self.assertIn(question, user["content"])
                if knowledge:
                    self.assertIn("only from the supplied reference documents", system["content"])
                    self.assertIn("without answering the question", system["content"])
                    self.assertIn(context or "(none available)", user["content"])
                elif attached:
                    self.assertIn("Attached-document context:", user["content"])
                else:
                    self.assertEqual(user["content"], question)
                    self.assertNotIn("reference documents", system["content"])

    async def test_first_chat_and_download_after_local_storage_replacement(self):
        app = FastAPI()
        app.include_router(agent_files.router)
        app.include_router(agents.router)
        current_user = {"_id": OWNER}
        app.dependency_overrides[get_current_user] = lambda: current_user

        blob_service = MagicMock()
        blob = blob_service.get_container_client.return_value.get_blob_client.return_value
        blob.url = "https://storage.example/attachments/original?sig=secret"
        blob_service.get_blob_client.return_value = blob
        stored_blobs = []
        blob.upload_blob.side_effect = stored_blobs.append
        blob.download_blob.return_value.readall.side_effect = lambda: stored_blobs[0]

        attachments = {}
        agents_db = {}

        async def replace_attachment(query, document, **_):
            attachments[query["_id"]] = dict(document)

        async def find_attachment(query):
            item = attachments.get(query["_id"])
            return dict(item) if item and item["user_id"] == query["user_id"] else None

        def find_attachments(query):
            cursor = MagicMock()
            cursor.__aiter__.return_value = [
                dict(item) for item in attachments.values()
                if all(item.get(key) in value["$in"] if isinstance(value, dict) else item.get(key) == value
                       for key, value in query.items())
            ]
            cursor.sort.return_value = cursor
            return cursor

        async def insert_agent(document):
            agent_id = ObjectId()
            agents_db[agent_id] = {**document, "_id": agent_id}
            return SimpleNamespace(inserted_id=agent_id)

        async def find_agent(query, *_):
            if "$and" in query:
                identifier, access = query["$and"]
                # Pick the owner clause by content, not position: the clause list grows.
                owner_clause = next(c for c in access["$or"] if c.get("agent_kind") == "custom")
                query = {**identifier, **owner_clause}
            return next(
                (dict(agent) for agent in agents_db.values() if all(agent.get(k) == v for k, v in query.items())),
                None,
            )

        async def update_agent(query, update, **_):
            agent = await find_agent(query)
            if agent:
                agent.update(update["$set"])
                for key in update.get("$unset", {}):
                    agent.pop(key, None)
                agents_db[agent["_id"]] = agent
            return agent

        attachment_collection = SimpleNamespace(
            replace_one=replace_attachment, find_one=find_attachment, find=find_attachments
        )
        agent_collection = SimpleNamespace(insert_one=insert_agent, find_one=find_agent, find_one_and_update=update_agent)
        runs = SimpleNamespace(
            insert_one=AsyncMock(return_value=SimpleNamespace(inserted_id=ObjectId())), update_one=AsyncMock()
        )

        def answer_from_prompt(*, messages, **_):
            match = re.search(r"The warranty period is (\d+ months)\.", messages[-1]["content"])
            answer = match.group(1) if match else "Warranty period unknown"
            return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=answer))])

        with ExitStack() as stack:
            uploads = stack.enter_context(tempfile.TemporaryDirectory())
            stack.enter_context(patch.object(store, "UPLOADS_DIR", uploads))
            client_factory = stack.enter_context(patch.object(store, "get_blob_service_client"))
            client_factory.return_value.__enter__.return_value = blob_service
            stack.enter_context(patch.object(store, "_collection", return_value=attachment_collection))
            stack.enter_context(patch.object(agent_service, "_collection", return_value=agent_collection))
            stack.enter_context(patch.object(agent_service, "_name_claims", return_value=AsyncMock()))
            stack.enter_context(patch.object(agent_service, "_runs_collection", return_value=runs))
            stack.enter_context(patch.object(agent_service, "increment_hit_count", AsyncMock()))
            stack.enter_context(patch.object(agent_service.settings, "ENABLE_GOVERNED_TOOL_RUNTIME", False))
            stack.enter_context(patch.object(agent_files, "_queue_indexing", AsyncMock()))
            # Daily chat quota is also stored in MongoDB.
            stack.enter_context(patch.object(quota_service, "enforce_daily_quota", AsyncMock()))
            # Daily upload quota lives in MongoDB; treat the user as unlimited here.
            unlimited = DailyQuotaResult(True, 0, 10, 10, 0, "", is_exempt=True)
            for quota_call, value in (("get_daily_file_quota_status", unlimited),
                                      ("consume_daily_file_quota", unlimited),
                                      ("refund_daily_file_quota", None)):
                stack.enter_context(patch.object(agent_files, quota_call, AsyncMock(return_value=value)))
            stack.enter_context(patch.object(runtime.AgentRuntimeStore, "collection", agent_collection))
            for name, result in {
                "ensure_thread": None, "append_message": None, "get_recent_messages": [],
                "get_latest_summary": None, "search_memory_vectors": [], "get_thread_turn_count": 0,
                "record_token_usage": None, "get_thread_token_totals": {}, "get_cumulative_token_usage": {},
            }.items():
                stack.enter_context(patch.object(runtime.AgentRuntimeStore, name, AsyncMock(return_value=result)))
            stack.enter_context(patch.object(runtime.ChromaMemoryStore, "is_available", return_value=False))
            stack.enter_context(patch.object(
                shield, "_classify_intent_via_llm",
                side_effect=lambda **_: {"mode": "conversation", "task_type": "conversation", "confidence": 1.0},
            ))
            stack.enter_context(patch.object(planner, "model_completion", side_effect=answer_from_prompt))

            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
                upload = await client.post(
                    "/api/agents/files", files={"files": ("warranty.txt", CONTENT, "text/plain")}
                )
                self.assertEqual(upload.status_code, 200, upload.text)
                uploaded = upload.json()["files"][0]
                file_id = uploaded["file_id"]
                self.assertEqual(stored_blobs, [CONTENT])
                self.assertIsNone(attachments[file_id]["stored_path"])
                self.assertFalse(any(path.is_file() for path in Path(uploads).rglob("*")))

                create_request = {"blueprint": {
                    **BLUEPRINT,
                    "attached_file_ids": [file_id],
                    "attached_files": [{"file_id": file_id, "index_status": "queued"}],
                }}
                current_user["_id"] = "another_owner"
                self.assertEqual((await client.post("/api/agents/blueprint", json=create_request)).status_code, 404)
                self.assertEqual((await client.get(uploaded["download_url"])).status_code, 404)
                current_user["_id"] = OWNER

                created = await client.post("/api/agents/blueprint", json=create_request)
                self.assertEqual(created.status_code, 201, created.text)
                agent = created.json()
                self.assertEqual(agent["knowledge_files"][0]["download_url"], uploaded["download_url"])
                record = agents_db[ObjectId(agent["id"])]["knowledge_files"][0]
                self.assertEqual(record["blob_url"], "https://storage.example/attachments/original")
                config_url = f"/api/agents/{agent['id']}/config"
                config = await client.get(config_url)
                self.assertEqual(config.status_code, 200, config.text)
                self.assertEqual(config.json()["config"]["attached_file_ids"], [file_id])
                self.assertEqual(config.json()["config"]["attached_files"][0]["name"], "warranty.txt")
                current_user["_id"] = "another_owner"
                self.assertEqual((await client.get(config_url)).status_code, 404)
                current_user["_id"] = OWNER

                store.stage_original(attachments[file_id])
                fresh_uploads = stack.enter_context(tempfile.TemporaryDirectory())
                stack.enter_context(patch.object(store, "UPLOADS_DIR", fresh_uploads))
                download = await client.get(uploaded["download_url"])
                self.assertEqual(download.status_code, 200, download.text)
                self.assertEqual(download.content, CONTENT)
                with open(store.stage_original(attachments[file_id]), "rb") as original:
                    self.assertEqual(original.read(), CONTENT)

                chat = await client.post(
                    f"/api/agents/{agent['agent_id']}/run", json={"message": "How long is the warranty?"}
                )
                self.assertEqual(chat.status_code, 200, chat.text)
                self.assertEqual(chat.json()["response"], "27 months")

                # Reproduce the existing Nova-guide record and a pending vector index.
                legacy_agent = agents_db[ObjectId(agent["id"])]
                legacy_agent.update(knowledge_files=[], attached_file_ids=[file_id])
                attachments[file_id]["index_status"] = "queued"
                config = await client.get(config_url)
                self.assertEqual(config.status_code, 200, config.text)
                self.assertEqual(config.json()["config"]["attached_files"][0]["index_status"], "queued")
                chat = await client.post(
                    f"/api/agents/{agent['agent_id']}/run", json={"message": "How long is the warranty?"}
                )
                self.assertEqual(chat.status_code, 200, chat.text)
                self.assertEqual(chat.json()["response"], "27 months")

                updated = await client.patch(f"/api/agents/{agent['id']}", json={"knowledge_file_ids": []})
                self.assertEqual(updated.status_code, 200, updated.text)
                self.assertEqual(updated.json()["knowledge_files"], [])
                chat = await client.post(
                    f"/api/agents/{agent['agent_id']}/run", json={"message": "How long is the warranty?"}
                )
                self.assertEqual(chat.status_code, 200, chat.text)
                self.assertEqual(chat.json()["response"], "Warranty period unknown")
