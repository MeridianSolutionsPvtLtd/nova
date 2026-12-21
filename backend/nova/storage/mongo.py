from motor.motor_asyncio import AsyncIOMotorClient
from nova.settings import settings
from nova.storage.indexes import ensure_index
from nova.observability.logger import get_logger

logger = get_logger(__name__)

client: AsyncIOMotorClient = None
db = None


async def connect_to_mongo():
    """Initialize MongoDB connection on app startup."""
    global client, db
    try:
        client = AsyncIOMotorClient(settings.MONGODB_URI)
        db = client[settings.MONGODB_NAME]
        # Verify connection
        await client.admin.command("ping")
        # Create indexes for token revocation.
        revoked_tokens = db["revoked_tokens"]

        await ensure_index(
            revoked_tokens,
            "jti",
            unique=True,
            name="jti_1",
        )

        await ensure_index(
            revoked_tokens,
            "expires_at",
            expireAfterSeconds=0,
            name="expires_at_1",
        )

        # Create indexes for daily usage quota
        daily_usage = db["daily_usage"]
        await ensure_index(
            daily_usage,
            [("user_id", 1), ("date", 1)],
            unique=True,
            name="user_id_1_date_1",
        )
        await ensure_index(
            daily_usage,
            "expire_at",
            expireAfterSeconds=0,
            name="expire_at_1",
        )

        # Create indexes for daily file upload quota
        daily_file_usage = db["daily_file_usage"]
        await ensure_index(
            daily_file_usage,
            [("user_id", 1), ("date", 1)],
            unique=True,
            name="user_id_1_date_1",
        )
        await ensure_index(
            daily_file_usage,
            "expire_at",
            expireAfterSeconds=0,
            name="expire_at_1",
        )

        # Create indexes for daily web search quota
        daily_web_search_usage = db["daily_web_search_usage"]
        await ensure_index(
            daily_web_search_usage,
            [("user_id", 1), ("date", 1)],
            unique=True,
            name="user_id_1_date_1",
        )
        await ensure_index(
            daily_web_search_usage,
            "expire_at",
            expireAfterSeconds=0,
            name="expire_at_1",
        )
        logger.info(f"Connected to MongoDB Atlas — database: {settings.MONGODB_NAME}")
    except Exception as e:
        logger.critical(f"Failed to connect to MongoDB: {e}", exc_info=True)
        raise e


async def close_mongo_connection():
    """Close MongoDB connection on app shutdown."""
    global client
    if client:
        client.close()
        logger.info("MongoDB connection closed")


def get_db():
    """Return the database instance."""
    return db


def get_users_collection():
    """Return the users collection."""
    return db[settings.MONGODB_COLLECTION_NAME]

def get_revoked_tokens_collection():
    """Return the revoked tokens collection."""
    return db["revoked_tokens"]


def get_daily_usage_collection():
    """Return the daily usage collection."""
    return db["daily_usage"]


def get_daily_file_usage_collection():
    """Return the daily file upload usage collection."""
    return db["daily_file_usage"]


def get_daily_web_search_usage_collection():
    """Return the daily web search usage collection."""
    return db["daily_web_search_usage"]
