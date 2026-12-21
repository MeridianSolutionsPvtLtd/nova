from datetime import datetime, timezone

from nova.storage.mongo import get_revoked_tokens_collection


async def revoke_token(jti: str, user_id: str, exp: int) -> None:
    """
    Store a revoked access token in MongoDB.
    The record remains until the token expires.
    """

    now = int(datetime.now(timezone.utc).timestamp())
    remaining_seconds = exp - now

    if remaining_seconds <= 0:
        return

    collection = get_revoked_tokens_collection()

    await collection.update_one(
        {"jti": jti},
        {
            "$setOnInsert": {
                "jti": jti,
                "user_id": user_id,
                "expires_at": datetime.fromtimestamp(
                    exp, tz=timezone.utc
                ),
                "revoked_at": datetime.now(timezone.utc),
            }
        },
        upsert=True,
    )


async def is_token_revoked(jti: str) -> bool:
    """
    Check whether a JWT has been revoked.
    """

    collection = get_revoked_tokens_collection()

    revoked_token = await collection.find_one(
        {"jti": jti},
        {"_id": 1},
    )

    return revoked_token is not None