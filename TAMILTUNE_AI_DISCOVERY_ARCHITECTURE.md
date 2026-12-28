# TamilTune AI Discovery Architecture

```mermaid
flowchart LR
    UI["React UI (/discover, Home, Player)"] --> API["Express API (/api/discovery/*)"]
    API --> Engine["Node.js Discovery Engine"]
    Engine -->|"ML_SERVICE_URL (2.5s timeout)"| ML["Python FastAPI + Scikit-learn (ml-service)"]
    Engine -->|"Fallback if ML offline"| Fallback["Node Hybrid Content + Co-occurrence Ranker"]
    API --> DB[("PostgreSQL / Prisma")]
    UI --> Audio["AudioContext (JioSaavn + Official YouTube IFrame)"]
```

## Components
- **Frontend:** `Discovery.jsx`, `discoveryApi.js`, `AudioContext.jsx`, `services/queue/*`
- **Node.js Backend:** `discoveryRoutes.js`, `discoveryController.js`, `services/discovery/*`
- **Python ML Microservice:** `ml-service/app/main.py`, `recommender.py`, `evaluation.py`
- **Storage:** Additive Prisma models in `backend/prisma/schema.prisma`
