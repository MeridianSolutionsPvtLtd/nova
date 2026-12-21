
import logging

from microsoft_teams.apps import App, FastAPIAdapter
from nova.integrations.teams.service import process_teams_message

logger = logging.getLogger(__name__)


def create_teams_app(fastapi_app):
    """Attach the Microsoft Teams bot to the existing FastAPI app."""

    adapter = FastAPIAdapter(app=fastapi_app)
    teams_app = App(http_server_adapter=adapter)

    @teams_app.on_message
    async def handle_message(ctx):
        try:
            logger.info("Incoming Teams message")

            activity = ctx.activity

            # Retrieve uploaded files
            files = await ctx.files.list()

            logger.info("Teams uploaded files detected: %s", len(files))

            response = await process_teams_message(
                activity,
                files=files,
            )

            await ctx.send(response)

            logger.info("Teams message processed successfully")

        except Exception:
            logger.exception("Error processing Teams message")
            await ctx.send(
                "Sorry, something went wrong while processing your request."
            )

    return teams_app
