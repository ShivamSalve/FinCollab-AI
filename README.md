# Axia Finance 🚀

Axia Finance is a premium, AI-powered financial dashboard designed to help users track their spending, manage budgets, and visualize investments with a modern, glassmorphism-inspired UI. It leverages AI for category hinting and dynamic financial insights to promote better financial discipline.

![Axia Finance Banner](https://img.shields.io/badge/Axia-Finance-blue?style=for-the-badge&logo=appveyor)
![Status](https://img.shields.io/badge/Status-Active-brightgreen?style=for-the-badge)

## ✨ Generative AI Features

### 🤖 AxiaBot: Intelligent Financial Assistant
- **Context-Aware Chat**: Talk to an AI that knows your balance, spending habits, and top categories.
- **Financial Advisory**: Get real-time advice on investments, budgeting, and savings strategies.
- **Powered by Llama 3**: High-performance natural language processing via Groq SDK.

### ✦ AI-Generated Insights
- **Personalized Tips**: One-click generation of savings strategies based on your actual transaction history.
- **Smart Categorization**: AI automatically predicts and fills the category when you type an expense description.
- **Dynamic Risk Simulation**: AI-driven investment forecasts based on market risk profiles.

## 🛠️ Tech Stack

### Frontend
- **HTML5 & Vanilla JavaScript**: Core structure and logic.
- **Vanilla CSS3**: Modern UI with **Glassmorphism**, Custom Properties, and responsive layouts.
- **Chart.js**: High-performance financial data visualization.

### Backend
- **Node.js & Express**: Scalable backend API.
- **Groq SDK**: Integration with **Llama 3 (8B/70B)** for generative text and analysis.
- **MongoDB Atlas**: Cloud-hosted NoSQL database for secure data storage.
- **JWT Authentication**: Secure user sessions and data protection.


## 🚀 Getting Started

### Prerequisites
- [Node.js](https://nodejs.org/) (v14 or higher)
- [MongoDB Atlas](https://www.mongodb.com/cloud/atlas) account
- [Groq API Key](https://wow.groq.com/)

### Installation & Setup

1. **Clone the Repository**
   ```bash
   git clone https://github.com/Amritaa10/FSD-mini-project.git
   cd FSD-mini-project
   ```

2. **Backend Setup**
   - Navigate to the `backend` folder:
     ```bash
     cd backend
     ```
   - Install dependencies:
     ```bash
     npm install
     ```
   - Create a `.env` file in the `backend` directory (or edit the existing one) and add your credentials:
     ```env
     MONGO_URI=your_mongodb_connection_string
     PORT=5000
     GROQ_API_KEY=your_groq_api_key
     ```
   - Start the backend server:
     ```bash
     npm start
     ```

3. **Frontend Setup**
   - Simply open `index.html` in your browser (or use a Live Server extension in VS Code).
   - Ensure the backend is running on `http://localhost:5000` to enable data syncing.

## 📱 User Interface
Axia Finance features a premium dark theme with:
- **Glassmorphism**: Translucent panels with subtle blur effects.
- **Micro-animations**: Smooth transitions and hover effects.
- **Responsive Design**: Optimized for various screen sizes.

## 🤝 Contributing
Contributions are what make the open-source community such an amazing place to learn, inspire, and create. Any contributions you make are **greatly appreciated**.

1. Fork the Project
2. Create your Feature Branch (`git checkout -b feature/AmazingFeature`)
3. Commit your Changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the Branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

---
*Developed as part of the FSD Mini Project.*

## Reproducing Results for Academic Research

To reproduce the exact ablation study and backtest results presented in the paper, follow these steps:

1. **Configure Environment:** Ensure you have your GROQ_API_KEY set in ackend/.env.
2. **Run the Backtester:**
   \\\ash
   cd backend
   node smoke_test.js
   \\\
3. **Analyze Results:** The engine will automatically generate the baseline and ablation scenarios (e.g., \ull_system\, \
o_supervisor\, \
o_rag\, \single_agent\). The deterministic LLM cache ensures that runs are cheap and reproducible. 
4. **Data Exports:** The generated CSV and JSON metrics for each scenario will be saved directly into \ackend/data/runs/\. 
