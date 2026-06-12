import React, { useState, FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';

export default function AdminLogin() {
  const { step, loading, error, authenticated, requestCode, verifyCode } = useAuth();
  const navigate = useNavigate();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');

  if (authenticated) {
    navigate('/admin');
    return null;
  }

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await requestCode(login, password);
  };

  const handleVerifySubmit = async (e: FormEvent) => {
    e.preventDefault();
    await verifyCode(code);
    navigate('/admin');
  };

  return (
    <div className="login-page gradient-hero">
      <div className="card login-card card-elevated">
        <h1>Gossip</h1>
        <p className="text-center text-muted mb-lg" style={{ fontSize: '0.9rem' }}>
          {step === 'login' ? 'Sign in to manage your site' : 'Enter the code sent to your email'}
        </p>

        {step === 'login' ? (
          <form onSubmit={handleLoginSubmit}>
            <div className="form-group">
              <label>Login</label>
              <input
                className="form-input"
                type="text"
                value={login}
                onChange={e => setLogin(e.target.value)}
                placeholder="admin"
                autoFocus
                required
              />
            </div>
            {/*<div className="form-group">*/}
            {/*  <label>Password</label>*/}
            {/*  <input*/}
            {/*    className="form-input"*/}
            {/*    type="password"*/}
            {/*    value={password}*/}
            {/*    onChange={e => setPassword(e.target.value)}*/}
            {/*    placeholder="••••••••"*/}
            {/*    required*/}
            {/*  />*/}
            {/*</div>*/}
            <button className="btn btn-primary btn-lg" style={{ width: '100%' }} disabled={loading}>
              {loading ? 'Sending code...' : 'Send Verification Code'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifySubmit}>
            <div className="form-group">
              <label>Verification Code</label>
              <input
                className="form-input code-input"
                type="text"
                value={code}
                onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                maxLength={6}
                autoFocus
                required
              />
            </div>
            <button className="btn btn-primary btn-lg" style={{ width: '100%' }} disabled={loading}>
              {loading ? 'Verifying...' : 'Verify & Sign In'}
            </button>
          </form>
        )}

        {error && <p className="error-msg">{error}</p>}
      </div>
    </div>
  );
}
