import { Router } from 'express';
import { verifyDesignerIdToken } from './identity';
import { installationFor, exportFor } from './store';

export const exportRouter = Router();

exportRouter.get('/api/export', async (req, res) => {
  const identity = await verifyDesignerIdToken(req.headers.authorization);
  if (!identity) return res.status(401).end();
  const installation = await installationFor(identity.userId, identity.siteId);
  if (!installation || installation.siteId !== String(req.query.siteId)) {
    return res.status(404).end();
  }
  res.json(await exportFor(installation.siteId));
});
