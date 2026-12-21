# Nova

Nova is an agent platform: build custom agents, connect tools and Teams, and run them with approvals and tracing.

| Folder | What it is |
| --- | --- |
| [`backend/`](backend) | FastAPI service on MongoDB. Agent builder and runtime, orchestration, governed MCP tools, file handling, auth, Teams integration. |
| [`frontend/`](frontend) | React app built with Vite and Tailwind. Dashboard, agent library, builder, chat, integrations and settings. |

## Run it locally

You need Python 3.11, Node.js 22, and a MongoDB instance.

**Backend**

```powershell
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt -r requirements-dev.txt
copy .env.example .env      # then fill in your own values
python run.py --reload      # http://127.0.0.1:5000
```

**Frontend**

```powershell
cd frontend
npm install
copy .env.example .env.development.local   # set VITE_BACKEND_URL=http://127.0.0.1:5000
npm run dev
```

## Tests

```powershell
cd backend;  pytest
cd frontend; npm test
```

The backend also has `python scripts/pr_checks.py run --base origin/main`, which runs lint, import rules and only the tests affected by your changes.

## More documentation

- Backend overview, layout and setup: [`backend/README.md`](backend/README.md)
- API, data model, deployment and agent lifecycle: [`backend/docs/`](backend/docs)

## Notes

- Never commit `.env` files or real keys. Only the `.env.example` files belong in the repository.
- Some documentation and defaults still point at the original hosted deployment. Replace them with your own domains and settings.

## License

Copyright (c) 2026 Meridian Solutions Pvt Ltd. All rights reserved. The source is available for viewing only; see [`LICENSE`](LICENSE).
