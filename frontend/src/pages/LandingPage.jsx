import { useState } from 'react';
import { Link } from 'react-router-dom';

const capabilities = [
  {
    icon: 'fa-solid fa-users',
    tone: 'p1',
    title: 'CRM & Relationships',
    detail: 'Track customers, deals, follow-up tasks, and full activity history in one organized timeline.',
  },
  {
    icon: 'fa-solid fa-boxes-stacked',
    tone: 'p2',
    title: 'Daily Operations',
    detail: 'Manage inventory, suppliers, purchases, returns, sales invoices, and physical stock counts.',
  },
  {
    icon: 'fa-solid fa-chart-pie',
    tone: 'p3',
    title: 'Finance & Insights',
    detail: 'Monitor revenue, expenses, receivables, tax settings, accounts, and industry workflows.',
  },
];

const industries = [
  ['fa-solid fa-gem', 'Jewellery'],
  ['fa-solid fa-shirt', 'Clothing'],
  ['fa-solid fa-hotel', 'Hotels'],
  ['fa-solid fa-utensils', 'Restaurants'],
  ['fa-solid fa-basket-shopping', 'Grocery'],
  ['fa-solid fa-microchip', 'Electronics'],
  ['fa-solid fa-kit-medical', 'Medical'],
];

export default function LandingPage() {
  const [getStartedOpen, setGetStartedOpen] = useState('');
  const getStartedOptions = (
    <div className="ix-get-started-options" role="group" aria-label="Get started options">
      <Link to="/login" onClick={() => setGetStartedOpen('')}>Sign In</Link>
      <Link to="/register-business" onClick={() => setGetStartedOpen('')}>Register Business</Link>
    </div>
  );

  return (
    <main className="ix-public-page">
      <div className="ix-landing-frame">
        <header className="ix-public-header">
          <Link className="ix-brand" to="/" aria-label="GenericCRM home">
            <span className="ix-brand-badge"><i className="fa-solid fa-shapes" aria-hidden="true" /></span>
            <span className="ix-brand-copy"><strong>GenericCRM</strong><small>Business Workspace</small></span>
          </Link>
          <nav className="ix-public-nav" aria-label="Public navigation">
            <a href="#capabilities">Platform</a>
            <a href="#industries">Industries</a>
            <Link className="ix-public-signin" to="/login">Sign in</Link>
            <div className="ix-get-started">
              <button
                type="button"
                className="ix-btn ix-btn-ink"
                aria-expanded={getStartedOpen === 'header'}
                onClick={() => setGetStartedOpen((current) => current === 'header' ? '' : 'header')}
              >
                Get started <i className="fa-solid fa-arrow-right" aria-hidden="true" />
              </button>
              {getStartedOpen === 'header' && getStartedOptions}
            </div>
          </nav>
        </header>

        <section className="ix-hero">
          <div className="ix-hero-copy">
            <span className="ix-eyebrow-pill">
              <i className="fa-solid fa-layer-group" aria-hidden="true" /> One workspace. Every moving part.
            </span>
            <h1>Your next big idea starts here.</h1>
            <p className="ix-hero-sub">
              Bring customers, sales, inventory, billing, and daily operations together—so you can spend less time switching tools and more time growing.
            </p>
            <div className="ix-hero-actions">
              <div className="ix-get-started">
                <button
                  type="button"
                  className="ix-btn ix-btn-ink"
                  aria-expanded={getStartedOpen === 'hero'}
                  onClick={() => setGetStartedOpen((current) => current === 'hero' ? '' : 'hero')}
                >
                  Start for free <i className="fa-solid fa-arrow-right" aria-hidden="true" />
                </button>
                {getStartedOpen === 'hero' && getStartedOptions}
              </div>
              <a className="ix-btn ix-btn-soft" href="#capabilities">
                Explore the platform
              </a>
            </div>
          </div>

          <div className="ix-hero-art">
            <div className="ix-art-stage">
              <img
                className="ix-workspace-illustration"
                src="/images/landing-illustration.png"
                alt="A business owner working on a laptop at a desk"
              />
            </div>
            <article className="ix-art-metric-card ix-art-revenue">
              <small>EXAMPLE · POSTED REVENUE</small>
              <strong>INR 5,000.00</strong>
              <svg viewBox="0 0 120 22" aria-hidden="true"><path d="M2 18C18 14 19 9 32 13S50 17 61 10 79 15 91 8 108 7 118 3" /></svg>
            </article>
            <article className="ix-art-metric-card ix-art-stock">
              <small>EXAMPLE · INVENTORY</small>
              <strong>Low-stock alerts</strong>
              <span>1 sample item</span>
            </article>
            <article className="ix-art-metric-card ix-art-collection">
              <small>EXAMPLE · COLLECTIONS</small>
              <strong><i className="fa-solid fa-chart-pie" aria-hidden="true" /> 83%</strong>
              <span>Invoice collection</span>
            </article>
          </div>
        </section>

        <section className="ix-landing-ecosystem" aria-label="Connected business tools">
          <span>ONE CONNECTED WORKSPACE</span>
          <div><i className="fa-solid fa-users" /> Customers</div>
          <div><i className="fa-solid fa-boxes-stacked" /> Inventory</div>
          <div><i className="fa-solid fa-file-invoice-dollar" /> Billing</div>
          <div><i className="fa-solid fa-chart-line" /> Insights</div>
        </section>

        <section className="ix-landing-stats" aria-label="Platform highlights">
          <article><strong>01</strong><span>Connected workspace</span></article>
          <article><strong>08</strong><span>Business categories</span></article>
          <article><strong>RBAC</strong><span>Role-based access</span></article>
        </section>
      </div>

      <section className="ix-industry-strip" id="industries" aria-label="Supported business categories">
        <span className="ix-strip-label">Built for:</span>
        {industries.map(([icon, label]) => (
          <span className="ix-industry-pill" key={label}>
            <i className={icon} aria-hidden="true" /> {label}
          </span>
        ))}
      </section>

      <section className="ix-cap-grid" id="capabilities" aria-label="Platform capabilities">
        {capabilities.map((cap) => (
          <article className="ix-cap-card" key={cap.title}>
            <span className={`ix-cap-icon ${cap.tone}`}>
              <i className={cap.icon} aria-hidden="true" />
            </span>
            <h2>{cap.title}</h2>
            <p>{cap.detail}</p>
          </article>
        ))}
      </section>

      <footer className="ix-public-footer">
        <span>GenericCRM · Business management, organized.</span>
        <span>
          <Link to="/login">Sign in</Link> · <Link to="/admin/login">Admin sign in</Link>
        </span>
      </footer>
    </main>
  );
}
