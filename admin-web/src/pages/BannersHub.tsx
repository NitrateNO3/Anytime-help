import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Image as ImageIcon, Sliders, LogIn } from 'lucide-react';
import StaffBanners from './StaffBanners';
import BottomBanners from './BottomBanners';
import Banners from './Banners';
import '../index.css';

type Category = 'top' | 'bottom' | 'login';

const CATEGORIES: { key: Category; label: string; hint: string; icon: ReactNode }[] = [
  {
    key: 'top',
    label: 'Home Top Banners',
    hint: 'Header slider. Residents & Members share one set, Staff has its own.',
    icon: <ImageIcon size={18} />,
  },
  {
    key: 'bottom',
    label: 'Bottom / Featured Banners',
    hint: 'Featured updates slider lower on the home screen.',
    icon: <Sliders size={18} />,
  },
  {
    key: 'login',
    label: 'Login Screen Banners',
    hint: 'Shown on the app login screen before sign-in.',
    icon: <LogIn size={18} />,
  },
];

export default function BannersHub() {
  const [params, setParams] = useSearchParams();

  const visible = CATEGORIES;

  const requested = params.get('cat') as Category | null;
  const active: Category =
    visible.find((c) => c.key === requested)?.key || visible[0]?.key || 'top';
  const activeInfo = CATEGORIES.find((c) => c.key === active)!;

  return (
    <div className="page-container fade-in">
      <header className="page-header" style={{ marginBottom: 16 }}>
        <div>
          <h1 className="page-title">Banners</h1>
          <p className="page-subtitle">Same banners in every area. Pick a category to see which banner goes where in the app</p>
        </div>
      </header>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
        {visible.map((c) => {
          const selected = c.key === active;
          return (
            <button
              key={c.key}
              onClick={() => setParams({ cat: c.key }, { replace: true })}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '10px 18px',
                borderRadius: 12,
                border: selected ? 'none' : '1px solid var(--border-color)',
                background: selected ? 'var(--primary)' : '#FFFFFF',
                color: selected ? '#FFFFFF' : 'var(--text-muted)',
                fontWeight: 600,
                fontSize: 14,
                cursor: 'pointer',
                transition: 'all 0.2s',
                boxShadow: selected ? '0 4px 12px rgba(29, 78, 216, 0.25)' : 'none',
              }}
            >
              {c.icon}
              {c.label}
            </button>
          );
        })}
      </div>
      <p style={{ color: 'var(--text-muted)', fontSize: 13, margin: '0 0 20px' }}>{activeInfo.hint}</p>

      <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: 20 }}>
        {active === 'top' && <StaffBanners embedded />}
        {active === 'bottom' && <BottomBanners embedded />}
        {active === 'login' && <Banners embedded />}
      </div>
    </div>
  );
}
