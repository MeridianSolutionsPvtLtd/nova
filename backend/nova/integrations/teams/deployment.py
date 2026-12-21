from datetime import datetime, timezone

from fastapi import HTTPException

from nova.storage.mongo import get_db

TEAMS_DEPLOYMENTS_COLLECTION = "teams_deployments"


def _utcnow():
    return datetime.now(timezone.utc)


async def get_active_deployment(tenant_id: str, owner_aad_object_id: str):
    db = get_db()

    return await db[TEAMS_DEPLOYMENTS_COLLECTION].find_one({
        "tenant_id": tenant_id,
        "owner_aad_object_id": owner_aad_object_id,
        "status": "active",
    })


async def activate_deployment(
    agent: dict,
    tenant_id: str,
    owner_aad_object_id: str,
    replace_existing: bool = False,
):
    db = get_db()
    deployments = db[TEAMS_DEPLOYMENTS_COLLECTION]
    agents = db["agents"]

    user_id = agent["user_id"]
    agent_id = agent["agent_id"]

    existing = await get_active_deployment(
        tenant_id,
        owner_aad_object_id,
    )

    if existing and existing.get("active_agent_id") != agent_id:
        if not replace_existing:
            raise HTTPException(
                status_code=409,
                detail="Another Nova agent is already connected to this Teams identity.",
            )

        previous_agent_id = existing.get("active_agent_id")

        if previous_agent_id:
            await agents.update_one(
                {
                    "agent_id": previous_agent_id,
                    "user_id": existing.get("user_id"),
                    "agent_kind": "custom",
                },
                {
                    "$set": {
                        "teams_integration.status": "not_connected",
                        "teams_integration.updated_at": _utcnow(),
                    },
                    "$unset": {
                        "teams_integration.owner_aad_object_id": "",
                    },
                },
            )

    now = _utcnow()

    await deployments.update_one(
        {
            "tenant_id": tenant_id,
            "owner_aad_object_id": owner_aad_object_id,
        },
        {
            "$set": {
                "user_id": user_id,
                "active_agent_id": agent_id,
                "status": "active",
                "updated_at": now,
            },
            "$setOnInsert": {
                "created_at": now,
            },
        },
        upsert=True,
    )

    await agents.update_one(
        {
            "_id": agent["_id"],
            "user_id": user_id,
            "agent_kind": "custom",
        },
        {
            "$set": {
                "teams_integration.status": "connected",
                "teams_integration.publishing_type": "personal",
                "teams_integration.owner_aad_object_id": owner_aad_object_id,
                "teams_integration.updated_at": now,
                "updated_at": now,
            },
        },
    )

    return {
        "status": "connected",
        "agent_id": agent_id,
        "replaced_agent": bool(
            existing and existing.get("active_agent_id") != agent_id
        ),
    }