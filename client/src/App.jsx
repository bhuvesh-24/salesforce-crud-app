import React, { useState, useEffect, useCallback, useRef } from 'react';

const API_BASE = import.meta.env.VITE_API_URL || '';

const OBJECTS = [
  { value: 'Account', label: 'Account' },
  { value: 'Opportunity', label: 'Opportunity' },
  { value: 'Lead', label: 'Lead' },
  { value: 'Contact', label: 'Contact' },
  { value: 'Case', label: 'Case' }
];

function App() {
  const [authenticated, setAuthenticated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [objectName, setObjectName] = useState('Account');
  const [fields, setFields] = useState([]);
  const [records, setRecords] = useState([]);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [modal, setModal] = useState(null); // { type: 'create'|'edit'|'view', record }
  const [formData, setFormData] = useState({});
  const [saving, setSaving] = useState(false);
  const observerRef = useRef(null);
  const loadMoreRef = useRef(null);

  // Check auth status on mount
  useEffect(() => {
    fetch(`${API_BASE}/auth/status`, { credentials: 'include' })
      .then(r => r.json())
      .then(data => {
        setAuthenticated(data.authenticated);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  // Load fields when object changes
  useEffect(() => {
    if (!authenticated) return;
    setError(null);
    setRecords([]);
    setOffset(0);
    setHasMore(true);

    fetch(`${API_BASE}/api/objects/${objectName}/fields`, { credentials: 'include' })
      .then(r => {
        if (!r.ok) throw new Error('Failed to load fields');
        return r.json();
      })
      .then(data => setFields(data.fields || []))
      .catch(err => setError(err.message));
  }, [authenticated, objectName]);

  // Load records
  const loadRecords = useCallback(async (reset = false) => {
    if (!authenticated) return;
    const currentOffset = reset ? 0 : offset;

    if (reset) {
      setLoadingMore(true);
    } else {
      setLoadingMore(true);
    }

    try {
      const res = await fetch(
        `${API_BASE}/api/objects/${objectName}/records?limit=20&offset=${currentOffset}`,
        { credentials: 'include' }
      );
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to load records');
      }
      const data = await res.json();
      if (reset) {
        setRecords(data.records || []);
      } else {
        setRecords(prev => [...prev, ...(data.records || [])]);
      }
      setOffset(data.nextOffset || currentOffset + 20);
      setHasMore(data.hasMore !== false && (data.records || []).length === 20);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingMore(false);
    }
  }, [authenticated, objectName, offset]);

  // Initial load + when object changes
  useEffect(() => {
    if (authenticated && fields.length > 0) {
      loadRecords(true);
    }
  }, [authenticated, fields]); // eslint-disable-line

  // Infinite scroll observer
  useEffect(() => {
    if (!hasMore || loadingMore) return;

    const observer = new IntersectionObserver(
      entries => {
        if (entries[0].isIntersecting) {
          loadRecords(false);
        }
      },
      { threshold: 0.1 }
    );

    if (loadMoreRef.current) {
      observer.observe(loadMoreRef.current);
    }
    observerRef.current = observer;

    return () => observer.disconnect();
  }, [hasMore, loadingMore, loadRecords]);

  const handleLogin = () => {
    window.location.href = `${API_BASE}/auth/login`;
  };

  const handleLogout = async () => {
    await fetch(`${API_BASE}/auth/logout`, { method: 'POST', credentials: 'include' });
    setAuthenticated(false);
    setRecords([]);
    setFields([]);
  };

  const openModal = (type, record = null) => {
    if (type === 'create') {
      const empty = {};
      fields.forEach(f => {
        if (f.name !== 'Id' && f.createable) empty[f.name] = '';
      });
      setFormData(empty);
    } else if (record) {
      const data = {};
      fields.forEach(f => {
        data[f.name] = record[f.name] ?? '';
      });
      setFormData(data);
    }
    setModal({ type, record });
  };

  const closeModal = () => {
    setModal(null);
    setFormData({});
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      let res;
      // Only send fields that are allowed for create/update
      const payload = {};
      fields.forEach(f => {
        if (f.name === 'Id' || f.name === 'CreatedDate' || f.name === 'CaseNumber') return;
        if (modal.type === 'create' && !f.createable) return;
        if (modal.type === 'edit' && !f.updateable) return;
        if (formData[f.name] !== undefined && formData[f.name] !== '') {
          payload[f.name] = formData[f.name];
        }
      });

      if (modal.type === 'create') {
        res = await fetch(`${API_BASE}/api/objects/${objectName}/records`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      } else if (modal.type === 'edit') {
        res = await fetch(`${API_BASE}/api/objects/${objectName}/records/${modal.record.Id}`, {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      }

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || JSON.stringify(err.errors) || 'Save failed');
      }

      closeModal();
      // Reload from start
      setOffset(0);
      setRecords([]);
      setHasMore(true);
      // small delay then reload
      setTimeout(() => loadRecords(true), 300);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this record?')) return;
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/api/objects/${objectName}/records/${id}`, {
        method: 'DELETE',
        credentials: 'include'
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Delete failed');
      }
      setRecords(prev => prev.filter(r => r.Id !== id));
    } catch (err) {
      setError(err.message);
    }
  };

  const formatValue = (val, field) => {
    if (val === null || val === undefined) return '—';
    if (field?.type === 'datetime' || field?.type === 'date') {
      try {
        return new Date(val).toLocaleString();
      } catch {
        return String(val);
      }
    }
    if (typeof val === 'boolean') return val ? 'Yes' : 'No';
    if (typeof val === 'object') return JSON.stringify(val);
    return String(val);
  };

  if (loading) {
    return <div className="app"><div className="loading">Loading...</div></div>;
  }

  if (!authenticated) {
    return (
      <div className="app">
        <div className="login-container">
          <h2>Salesforce CRUD Application</h2>
          <p>Connect to your Salesforce Developer Org to manage Accounts, Opportunities, Leads, Contacts & Cases.</p>
          <button className="btn btn-primary" onClick={handleLogin} style={{ fontSize: '1rem', padding: '12px 28px' }}>
            Login with Salesforce
          </button>
        </div>
      </div>
    );
  }

  // Display fields (exclude Id for table if too many, but show it)
  const displayFields = fields.filter(f => f.name !== 'attributes').slice(0, 8);

  return (
    <div className="app">
      <header>
        <h1>Salesforce CRUD App</h1>
        <button className="btn btn-secondary" onClick={handleLogout}>Logout</button>
      </header>

      {error && <div className="error">{error}</div>}

      <div className="controls">
        <label>
          Object:{' '}
          <select value={objectName} onChange={e => setObjectName(e.target.value)}>
            {OBJECTS.map(o => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </label>
        <button className="btn btn-success" onClick={() => openModal('create')}>
          + Create New
        </button>
        <span className="badge">{records.length} records loaded</span>
      </div>

      <div className="table-wrapper">
        {records.length === 0 && !loadingMore ? (
          <div className="empty">No records found. Create one or check your Salesforce data.</div>
        ) : (
          <table>
            <thead>
              <tr>
                {displayFields.map(f => (
                  <th key={f.name}>{f.label || f.name}</th>
                ))}
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {records.map(rec => (
                <tr key={rec.Id}>
                  {displayFields.map(f => (
                    <td key={f.name}>{formatValue(rec[f.name], f)}</td>
                  ))}
                  <td>
                    <div className="actions">
                      <button className="btn btn-sm btn-secondary" onClick={() => openModal('view', rec)}>View</button>
                      <button className="btn btn-sm btn-primary" onClick={() => openModal('edit', rec)}>Edit</button>
                      <button className="btn btn-sm btn-danger" onClick={() => handleDelete(rec.Id)}>Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {hasMore && (
          <div ref={loadMoreRef} className="infinite-loader">
            {loadingMore ? 'Loading more records...' : 'Scroll for more'}
          </div>
        )}
      </div>

      {modal && (
        <div className="modal-overlay" onClick={closeModal}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h3>
              {modal.type === 'create' && `Create ${objectName}`}
              {modal.type === 'edit' && `Edit ${objectName}`}
              {modal.type === 'view' && `View ${objectName}`}
            </h3>

            {fields.map(f => {
              const isReadOnly = modal.type === 'view' || f.name === 'Id' || f.name === 'CreatedDate' || !f.updateable;
              if (modal.type === 'create' && !f.createable && f.name !== 'Id') return null;
              if (f.name === 'Id' && modal.type === 'create') return null;

              return (
                <div className="form-group" key={f.name}>
                  <label>{f.label || f.name}</label>
                  <input
                    type={f.type === 'double' || f.type === 'currency' || f.type === 'int' ? 'number' : 'text'}
                    value={formData[f.name] ?? ''}
                    disabled={isReadOnly || modal.type === 'view'}
                    onChange={e => setFormData(prev => ({ ...prev, [f.name]: e.target.value }))}
                  />
                </div>
              );
            })}

            <div className="modal-actions">
              <button className="btn btn-secondary" onClick={closeModal}>Cancel</button>
              {modal.type !== 'view' && (
                <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
                  {saving ? 'Saving...' : 'Save'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
