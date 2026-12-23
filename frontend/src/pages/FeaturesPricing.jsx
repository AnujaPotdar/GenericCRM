import { Link } from 'react-router-dom';

const plans = [
  {
    name: 'Starter',
    tone: 'p1',
    icon: 'fa-solid fa-seedling',
    users: 'Up to 5 users',
    modules: 'Dashboard, customers, inventory, billing, and reports.',
  },
  {
    name: 'Professional',
    tone: 'p2',
    icon: 'fa-solid fa-briefcase',
    users: 'Up to 25 users',
    modules: 'Starter modules, plus purchases, suppliers, and accounts.',
  },
  {
    name: 'Enterprise',
    tone: 'p3',
    icon: 'fa-solid fa-building',
    users: 'Unlimited users',
    modules: 'Configurable industry modules, custom roles, and full capacity.',
  },
];

export default function FeaturesPricing() {
  return (
    <main className="ix-public-page">
      <header className="ix-public-header">
        <Link className="ix-brand" to="/" aria-label="GenericCRM home">
          <span className="ix-brand-badge"><i className="fa-solid fa-shapes" aria-hidden="true" /></span>
          <span>GenericCRM</span>
        </Link>
        <nav className="ix-public-nav" aria-label="Public navigation">
          <Link to="/">Home</Link>
          <Link to="/login">Sign in</Link>
          <Link className="ix-btn ix-btn-ink" to="/register">
            Get started <i className="fa-solid fa-arrow-right" aria-hidden="true" />
          </Link>
        </nav>
      </header>

      <section className="ix-plans-hero">
        <span className="ix-eyebrow-pill">
          <i className="fa-solid fa-layer-group" aria-hidden="true" /> Explore the platform
        </span>
        <h1>Choose the capabilities your business needs.</h1>
        <p className="ix-hero-sub">
          Compare available plan limits and included modules. Plan pricing and white-label themes are configured by your platform administrator.
        </p>
      </section>

      <section className="ix-plan-cards" aria-label="Available plans">
        {plans.map((plan) => (
          <article className="ix-plan-card" key={plan.name}>
            <div className={`ix-plan-head ${plan.tone}`}>
              <i className={plan.icon} aria-hidden="true" />
              <span>{plan.users}</span>
            </div>
            <div className="ix-plan-body">
              <h2>{plan.name}</h2>
              <p>{plan.modules}</p>
              <Link className="ix-btn ix-btn-ink" to="/register">
                Start with {plan.name} <i className="fa-solid fa-arrow-right" aria-hidden="true" />
              </Link>
            </div>
          </article>
        ))}
      </section>

      <footer className="ix-public-footer">
        <Link to="/">← Back to home</Link>
        <span>GenericCRM · Multi-tenant business platform</span>
      </footer>
    </main>
  );
}
