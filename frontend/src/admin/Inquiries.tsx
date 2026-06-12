import React, { useEffect, useState } from 'react';
import { adminApi } from '../hooks/api';
import { Inquiry } from '../types/models';

export default function AdminInquiries() {
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = () => {
    adminApi.listInquiries().then(data => {
      setInquiries(data.inquiries || []);
      setTotal(data.total);
      setLoading(false);
    });
  };

  useEffect(() => { load(); }, []);

  const toggleRead = async (id: string, read: boolean) => {
    await adminApi.markInquiryRead(id, read);
    load();
  };

  return (
    <div>
      <div className="admin-header">
        <h1>Inquiries ({total})</h1>
      </div>

      {loading ? (
        <p className="text-muted">Loading...</p>
      ) : inquiries.length === 0 ? (
        <div className="card text-center" style={{ padding: 'var(--space-2xl)' }}>
          <p className="text-muted">No inquiries yet. They will appear here when visitors submit forms.</p>
        </div>
      ) : (
        <div className="card">
          {inquiries.map(inq => (
            <div key={inq.id} className="object-item" style={{
              opacity: inq.read ? 0.6 : 1,
              background: inq.read ? 'transparent' : 'var(--sunset-cream)',
            }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: inq.read ? 400 : 600 }}>
                  {inq.subject || '(no subject)'}
                </div>
                <div className="text-sm text-muted">
                  From: {inq.name} &lt;{inq.email}&gt;
                </div>
                <div className="text-sm mt-sm" style={{ whiteSpace: 'pre-wrap' }}>
                  {inq.body}
                </div>
                {Object.keys(inq.fields || {}).length > 0 && (
                  <div className="text-sm text-muted mt-sm">
                    {Object.entries(inq.fields).map(([k, v]) => (
                      <span key={k} style={{ marginRight: 12 }}><strong>{k}:</strong> {v}</span>
                    ))}
                  </div>
                )}
                <div className="text-sm text-muted mt-sm">
                  {new Date(inq.created_at).toLocaleString()}
                </div>
              </div>
              <button className="btn btn-ghost btn-sm" onClick={() => toggleRead(inq.id, !inq.read)}>
                {inq.read ? 'Mark unread' : 'Mark read'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
