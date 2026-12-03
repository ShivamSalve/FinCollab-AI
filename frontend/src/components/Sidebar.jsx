import { Link, useLocation } from 'react-router-dom';
import { useState } from 'react';
import { useUI } from '../context/UIContext';
import axios from 'axios';

const Sidebar = ({ user }) => {
  const location = useLocation();
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickAmount, setQuickAmount] = useState('');
  const [quickCategory, setQuickCategory] = useState('');
  const { openExpenseModal } = useUI();

  const navItems = [
    { path: '/', label: 'Dashboard', icon: '⬡' },
    { path: '/budgets', label: 'Smart Budgets', icon: '💳' },
    { path: '/investments', label: 'Investments', icon: '📈' },
    { path: '/profile', label: 'Profile & Settings', icon: '👤' },
  ];

  const getInitials = (name) => {
    return name ? name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2) : 'FC';
  };

  const handleQuickSave = async () => {
    if (!quickAmount) return;
    try {
      const ticker = quickAmount.toUpperCase();
      const shares = parseInt(quickCategory, 10) || 10;
      await axios.post('http://localhost:5000/api/fincollab/paper-order', {
        ticker,
        shares,
        action: 'BUY'
      }).catch(err => {
        console.warn('Paper order simulation:', err.message);
      });
      setQuickAmount('');
      setQuickCategory('');
      setQuickOpen(false);
      window.dispatchEvent(new CustomEvent('fincollab:order-placed', { detail: { ticker, shares } }));
    } catch (err) {
      console.error('Quick Order Error:', err);
    }
  };

  return (
    <aside className="sidebar" id="sidebar">
      <div className="sidebar-logo">
        <div className="logo-icon">FC</div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <span className="logo-text">FinCollab AI</span>
          <span style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: '600', letterSpacing: '0.5px' }}>MULTI-AGENT DECISION</span>
        </div>
      </div>

      <nav className="sidebar-nav">
        <ul>
          {navItems.map((item) => (
            <li key={item.path}>
              <Link
                to={item.path}
                className={`nav-item ${location.pathname === item.path ? 'active' : ''}`}
              >
                <span className="nav-icon">{item.icon}</span>
                <span className="nav-label">{item.label}</span>
                <span className="nav-indicator"></span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className="sidebar-add-btn-wrap">
        <button className="btn-add-expense" onClick={openExpenseModal}>
          <span className="add-icon">✦</span>
          <span>New Query</span>
        </button>
      </div>

      <div className="quick-add-panel">
        <div className="quick-add-header" onClick={() => setQuickOpen(!quickOpen)}>
          <span>⚡ Paper Order</span>
          <span className={`chevron ${quickOpen ? 'open' : ''}`}>▾</span>
        </div>
        {quickOpen && (
          <div className="quick-add-body">
            <div className="quick-add-row">
              <input 
                type="text" 
                className="quick-input" 
                placeholder="Ticker (NVDA)" 
                value={quickAmount}
                onChange={(e) => setQuickAmount(e.target.value)}
              />
              <input 
                type="number" 
                className="quick-input" 
                placeholder="Shares" 
                value={quickCategory}
                onChange={(e) => setQuickCategory(e.target.value)}
              />
            </div>
            <button className="btn-quick-save" onClick={handleQuickSave}>Simulate →</button>
          </div>
        )}
      </div>

      <div className="sidebar-footer">
        <div className="sidebar-user">
          <div className="avatar">{getInitials(user?.name)}</div>
          <div className="user-info">
            <span className="user-name">{user?.name || 'Demo User'}</span>
            <span className="user-role">Research / Paper Trader</span>
          </div>
          <span className="chevron-right">›</span>
        </div>
      </div>
    </aside>
  );
};

export default Sidebar;
