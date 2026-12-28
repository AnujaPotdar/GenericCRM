import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { api } from '../services/api';
import HotelBookings from './HotelBookings';
import IndustryWorkspace from './IndustryWorkspace';
import Invoices from './Invoices';

export default function SalesWorkspace() {
  const { tenantId } = useParams();
  const [searchParams] = useSearchParams();
  const [pricing, setPricing] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api.get(`/tenants/${tenantId}/pricing`)
      .then((response) => {
        if (active) {
          setPricing(response.data);
          setError('');
        }
      })
      .catch((cause) => {
        if (active) setError(cause.response?.data?.error?.message || cause.message);
      });
    return () => { active = false; };
  }, [tenantId]);

  if (error) return <main className="module-page"><p className="setup-error" role="alert">{error}</p></main>;
  if (!pricing) return <main className="module-page"><p>Loading sales workflow…</p></main>;
  if (pricing.categoryId === 'hotel' && searchParams.get('view') === 'invoices') {
    return <Invoices categoryId="hotel" readOnly />;
  }
  if (pricing.categoryId === 'hotel') return <HotelBookings tenantId={tenantId} />;
  if (pricing.categoryId === 'restaurant') return <IndustryWorkspace salesOnly />;
  return <Invoices categoryId={pricing.categoryId} pricingConfig={pricing.configuration} />;
}
