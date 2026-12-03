# FinCollab AI 🚀
### Multi-Agent AI-Powered Paper Trading Simulator

FinCollab AI is an intelligent, multi-agent financial paper trading simulator designed to analyze financial markets, generate trading strategies, and support investment decision-making through collaborative AI agents.

The platform uses a multi-agent architecture in which specialized AI agents collaborate to analyze market conditions, evaluate financial data, assess risks, and generate trading recommendations. It aims to demonstrate how Large Language Models (LLMs), agent collaboration, and memory-based reasoning can improve automated financial analysis.

![Project](https://img.shields.io/badge/Project-FinCollab%20AI-blue?style=for-the-badge)
![AI](https://img.shields.io/badge/AI-Multi--Agent-purple?style=for-the-badge)
![Status](https://img.shields.io/badge/Status-Development-brightgreen?style=for-the-badge)

## ✨ Key Features

### 🤖 Multi-Agent Financial Analysis
- **Collaborative AI Agents:** Multiple specialized agents work together to analyze financial information.
- **Market Analysis:** Evaluates market trends and financial indicators.
- **Trading Strategy Generation:** Generates trading decisions based on collected financial insights.
- **Risk Assessment:** Evaluates potential risks before generating trading recommendations.

### 🧠 Generative AI Integration
- **LLM-Powered Reasoning:** Uses Large Language Models for financial analysis and decision support.
- **Agent Communication:** Enables agents to exchange information and coordinate their analysis.
- **Memory-Based Context:** Maintains relevant information to support consistent decision-making.
- **Explainable Decisions:** Provides reasoning and supporting information behind generated recommendations.

### 📊 Paper Trading Simulation
- Simulates trading activities without using real money.
- Evaluates trading strategies using financial performance metrics.
- Tracks portfolio performance and trading decisions.
- Supports comparative analysis of different trading approaches.

## 🛠️ Technology Stack

### Application
- React and Vite frontend
- Node.js and Express backend
- MongoDB persistence
- Multi-agent evaluation packages managed with pnpm

## 🏗️ System Architecture

The FinCollab AI framework consists of multiple specialized agents that collaborate to perform financial analysis and trading-related tasks.

The system follows a collaborative workflow:

1. Collect financial and market information.
2. Analyze the collected information using specialized AI agents.
3. Exchange insights between agents.
4. Evaluate trading opportunities and associated risks.
5. Generate trading recommendations.
6. Simulate paper trading decisions.
7. Evaluate performance using financial metrics.

## 🚀 Getting Started

### Prerequisites

- Node.js 22 or newer and npm
- Corepack (included with supported Node.js distributions) for pnpm
- A MongoDB instance and its connection URI
- On Windows, Visual Studio Build Tools with the **Desktop development with C++** workload to build `better-sqlite3` if a prebuilt binary is unavailable
- A Groq API key for LLM-powered features (optional for the rest of the app)

### Installation

Install the workspace and application dependencies from the repository root:

```powershell
corepack pnpm install --frozen-lockfile
Set-Location backend
npm ci
Set-Location ..\frontend
npm ci
```

Configure the backend environment:

```powershell
Set-Location ..\backend
Copy-Item .env.example .env
```

Edit `backend/.env` and set `MONGO_URI` to your MongoDB connection string and `JWT_SECRET` to a private, randomly generated value. Set `GROQ_API_KEY` if you want to use LLM-powered features. Do not commit `.env` or real credentials.

Run the backend and frontend in separate terminals:

```powershell
# Terminal 1
Set-Location backend
npm start
```

```powershell
# Terminal 2
Set-Location frontend
npm run dev
```

The Vite development server proxies `/api` requests to the backend on port `5000`.

### Vercel shared demo

On Vercel, the frontend automatically starts a shared demo session and skips the login page. The backend creates or reuses the `demo@fincollab.local` MongoDB user; set `DEMO_ACCOUNT_EMAIL` in Vercel if you want another demo identity. Set `MONGO_URI` and a private `JWT_SECRET` for the backend in Vercel's project environment variables.

The shared demo is writable: profile, income, and transaction changes are visible to all visitors using the same database. Do not use a production database or real user data for the public demo. Local development keeps the normal login flow unless `DEMO_MODE=true` is set for the backend.

Run the workspace tests and type-check from the repository root:

```powershell
corepack pnpm test
corepack pnpm typecheck
```

Build the frontend with `npm run build` from `frontend`.

## 📈 Performance Evaluation

The framework can be evaluated using the following financial and AI performance metrics:

- Cumulative Return
- Annualized Return
- Sharpe Ratio
- Maximum Drawdown
- Directional Accuracy
- F1-Score
- Decision Latency
- Token Consumption and Cost

These metrics help assess the financial performance, reliability, and efficiency of the multi-agent framework.

## 🎯 Project Objective

The primary objective of FinCollab AI is to explore the application of collaborative AI agents in financial analysis and paper trading. By combining LLM-based reasoning, agent coordination, and performance evaluation, the framework demonstrates the potential of multi-agent systems in intelligent financial decision support.

## 🤝 Contributors

Developed as an AI-based academic capstone and research project.

## 📜 Disclaimer

FinCollab AI is an educational and research-oriented paper trading simulator. It does not execute real financial transactions and does not provide guaranteed investment returns.

---

**Developed as part of the Gen-AI Capstone Project.**