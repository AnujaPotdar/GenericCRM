import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import healthRoutes from './routes/healthRoutes.js';
import authRoutes from './routes/authRoutes.js';
import tenantRoutes from './routes/tenantRoutes.js';
import onboardingRoutes from './routes/onboardingRoutes.js';
import moduleRoutes from './routes/moduleRoutes.js';
import userManagementRoutes from './routes/userManagementRoutes.js';
import employeeRoutes from './routes/employeeRoutes.js';
import coreModulesRoutes from './routes/coreModulesRoutes.js';
import financialRoutes from './routes/financialRoutes.js';
import industryRoutes from './routes/industryRoutes.js';
import platformAdminRoutes from './routes/platformAdminRoutes.js';
import businessRegistrationRoutes from './routes/businessRegistrationRoutes.js';
import invitationRoutes from './routes/invitationRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import purchaseRoutes from './routes/purchaseRoutes.js';
import invoiceRoutes from './routes/invoiceRoutes.js';
import paymentRoutes from './routes/paymentRoutes.js';
import expenseRoutes from './routes/expenseRoutes.js';
import salesReturnRoutes from './routes/salesReturnRoutes.js';
import supplierReturnRoutes from './routes/supplierReturnRoutes.js';
import supplierFinanceRoutes from './routes/supplierFinanceRoutes.js';
import crmRoutes from './routes/crmRoutes.js';
import customFieldRoutes from './routes/customFieldRoutes.js';
import pricingRoutes from './routes/pricingRoutes.js';
import hotelRoutes from './routes/hotelRoutes.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';

export function createApp() {
  const app = express();
  const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const isLocalDevelopmentOrigin = (origin) => {
    if (process.env.NODE_ENV === 'production') return false;
    try {
      const url = new URL(origin);
      return url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
    } catch {
      return false;
    }
  };

  app.disable('x-powered-by');
  app.disable('etag');
  app.use(helmet());
  app.use('/api/v1', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin) || isLocalDevelopmentOrigin(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error('Origin is not allowed.'));
    }
  }));
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/v1', healthRoutes);
  app.use('/api/v1', authRoutes);
  app.use('/api/v1', tenantRoutes);
  app.use('/api/v1', onboardingRoutes);
  app.use('/api/v1', moduleRoutes);
  app.use('/api/v1', userManagementRoutes);
  app.use('/api/v1', employeeRoutes);
  app.use('/api/v1', coreModulesRoutes);
  app.use('/api/v1', financialRoutes);
  app.use('/api/v1', industryRoutes);
  app.use('/api/v1', platformAdminRoutes);
  app.use('/api/v1', businessRegistrationRoutes);
  app.use('/api/v1', invitationRoutes);
  app.use('/api/v1', dashboardRoutes);
  app.use('/api/v1', purchaseRoutes);
  app.use('/api/v1', invoiceRoutes);
  app.use('/api/v1', paymentRoutes);
  app.use('/api/v1', expenseRoutes);
  app.use('/api/v1', salesReturnRoutes);
  app.use('/api/v1', supplierReturnRoutes);
  app.use('/api/v1', supplierFinanceRoutes);
  app.use('/api/v1', crmRoutes);
  app.use('/api/v1', customFieldRoutes);
  app.use('/api/v1', pricingRoutes);
  app.use('/api/v1', hotelRoutes);
  app.use(notFound);
  app.use(errorHandler);

  return app;
}

const app = createApp();

export default app;
