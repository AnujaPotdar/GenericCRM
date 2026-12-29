import { useState } from 'react';
import { Link } from 'react-router-dom';

const capabilities = [
  {
    icon: 'fa-solid fa-users',
    tone: 'p1',
    eyebrow: 'Customer relationships',
    title: 'CRM & Relationships',
    detail: 'Track customers, deals, follow-up tasks, and full activity history in one organized timeline.',
    action: 'Explore CRM & deals',
    preview: 'relationships',
  },
  {
    icon: 'fa-solid fa-boxes-stacked',
    tone: 'p2',
    eyebrow: 'Operations & inventory',
    title: 'Daily Operations',
    detail: 'Manage inventory, suppliers, purchases, returns, sales invoices, and physical stock counts.',
    action: 'Manage operations',
    preview: 'operations',
  },
  {
    icon: 'fa-solid fa-chart-pie',
    tone: 'p3',
    eyebrow: 'Financial intelligence',
    title: 'Finance & Insights',
    detail: 'Monitor revenue, expenses, receivables, tax settings, accounts, and industry workflows.',
    action: 'View financial insights',
    preview: 'finance',
  },
];

const industries = [
  ['fa-solid fa-gem', 'Jewellery', 'p1'],
  ['fa-solid fa-shirt', 'Clothing', 'p2'],
  ['fa-solid fa-hotel', 'Hotels', 'p3'],
  ['fa-solid fa-utensils', 'Restaurants', 'p4'],
  ['fa-solid fa-basket-shopping', 'Grocery', 'p3'],
  ['fa-solid fa-microchip', 'Electronics', 'p2'],
  ['fa-solid fa-kit-medical', 'Medical', 'p4'],
];

function CapabilityPreview({ type }) {
  if (type === 'relationships') {
    return (
      <div className="ix-cap-preview ix-preview-relationships" aria-hidden="true">
        <div className="ix-preview-contact">
          <span className="ix-preview-avatar">S</span>
          <span><strong>Sarah K.</strong><i /></span>
        </div>
        <div className="ix-preview-timeline">
          <span className="ix-preview-timeline-dot"><i className="fa-solid fa-clock" /></span>
          <span>In Progress · ₹1.5L</span>
        </div>
        <div className="ix-preview-timeline">
          <span className="ix-preview-timeline-dot is-muted"><i className="fa-solid fa-calendar-check" /></span>
          <span>Follow-up scheduled</span>
        </div>
      </div>
    );
  }

  if (type === 'operations') {
    return (
      <div className="ix-cap-preview ix-preview-operations" aria-hidden="true">
        <div className="ix-preview-stock-head"><span>Stock level</span><strong>92%</strong></div>
        <div className="ix-preview-stock-bar"><span /></div>
        <div className="ix-preview-stock-row"><span>Inventory</span><b>In transit</b></div>
        <div className="ix-preview-stock-row">
          <span>Suppliers</span>
          <span className="ix-preview-avatars"><i /><i /><i /></span>
        </div>
      </div>
    );
  }

  return (
    <div className="ix-cap-preview ix-preview-finance" aria-hidden="true">
      <div className="ix-preview-revenue">
        <span>Revenue</span>
        <strong>₹5,000.00</strong>
        <svg viewBox="0 0 160 48"><path d="M3 40c18-10 22-21 38-15s22 12 38 1 24 11 40 1 24-19 38-25" /></svg>
      </div>
      <div className="ix-preview-expenses">
        <span className="ix-preview-donut" />
        <span><strong>Expenses</strong><small>Tax &amp; receivables</small></span>
      </div>
    </div>
  );
}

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
        <ul className="ix-industry-pills">
          {industries.map(([icon, label, tone]) => (
            <li className={`ix-industry-pill ${tone}`} key={label}>
              <i className={icon} aria-hidden="true" /> {label}
            </li>
          ))}
        </ul>
        <Link className="ix-explore-industries" to="/register-business">
          Explore industries <i className="fa-solid fa-arrow-right" aria-hidden="true" />
        </Link>
      </section>

      <section className="ix-cap-grid" id="capabilities" aria-label="Platform capabilities">
        {capabilities.map((cap) => (
          <article className="ix-cap-card" key={cap.title}>
            <div className="ix-cap-copy">
              <div className="ix-cap-heading">
                <span className={`ix-cap-icon ${cap.tone}`}>
                  <i className={cap.icon} aria-hidden="true" />
                </span>
                <div>
                  <span className="ix-cap-eyebrow">{cap.eyebrow}</span>
                  <h2>{cap.title}</h2>
                </div>
              </div>
              <p>{cap.detail}</p>
              <Link className={`ix-cap-action ${cap.tone}`} to="/login">
                {cap.action} <i className="fa-solid fa-arrow-right" aria-hidden="true" />
              </Link>
            </div>
            <CapabilityPreview type={cap.preview} />
          </article>
        ))}
      </section>

      <footer className="ix-public-footer">
        <span>GenericCRM · Business management, organized.</span>
        <span>
          <Link to="/login">Sign in</Link>
        </span>
      </footer>
    </main>
  );
}
