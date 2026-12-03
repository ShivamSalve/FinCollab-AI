import { useState, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import Budgets from './pages/Budgets';
import Investments from './pages/Investments';
import Profile from './pages/Profile';
import Login from './pages/Login';
import './index.css';

import { UIProvider } from './context/UIContext';

function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const isVercelDemo = import.meta.env.VERCEL;

  useEffect(() => {
    let active = true;

    const loadSession = async () => {
      try {
        if (isVercelDemo) {
          const response = await fetch('/api/auth/demo', { method: 'POST' });
          const payload = await response.json();
          if (!response.ok) {
            throw new Error(payload.msg || 'Could not start the shared demo session.');
          }

          localStorage.setItem('axia_token', payload.token);
          localStorage.setItem('axia_user', JSON.stringify(payload.user));
          if (active) setUser(payload.user);
        } else {
          const storedUser = localStorage.getItem('axia_user');
          const token = localStorage.getItem('axia_token');
          if (storedUser && token && active) {
            setUser(JSON.parse(storedUser));
          }
        }
      } catch (error) {
        console.error('Failed to initialize app session:', error);
        if (active) setSessionError(error.message);
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadSession();
    return () => {
      active = false;
    };
  }, [isVercelDemo]);

  if (loading) return <p role="status">Loading FinCollab AI…</p>;

  if (sessionError) {
    return (
      <main style={{ maxWidth: '560px', margin: '15vh auto', padding: '24px', textAlign: 'center' }}>
        <h1>Demo is temporarily unavailable</h1>
        <p role="alert" style={{ margin: '16px 0' }}>{sessionError}</p>
        <button className="btn-primary" onClick={() => window.location.reload()}>Try again</button>
      </main>
    );
  }

  return (
    <UIProvider>
      <Router>
        <Routes>
          <Route path="/login" element={user ? <Navigate to="/" /> : <Login setUser={setUser} />} />
          <Route
            path="/*"
            element={
              user ? (
                <Layout user={user} setUser={setUser} demoMode={isVercelDemo}>
                  <Routes>
                    <Route path="/" element={<Dashboard user={user} />} />
                    <Route path="/budgets" element={<Budgets user={user} />} />
                    <Route path="/investments" element={<Investments user={user} />} />
                    <Route path="/profile" element={<Profile user={user} setUser={setUser} />} />
                    <Route path="*" element={<Navigate to="/" />} />
                  </Routes>
                </Layout>
              ) : (
                <Navigate to="/login" />
              )
            }
          />
        </Routes>
      </Router>
    </UIProvider>
  );
}

export default App;
