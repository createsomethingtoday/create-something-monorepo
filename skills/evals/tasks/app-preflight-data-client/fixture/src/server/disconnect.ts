import { Router } from 'express';
import { deleteAccountLink, getToken } from './store';

export const disconnect = Router();

disconnect.post('/disconnect', async (req, res) => {
  const token = await getToken(req.session.accountId);
  await fetch('https://api.webflow.com/oauth/revoke_authorization', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: process.env.WEBFLOW_CLIENT_ID,
      client_secret: process.env.WEBFLOW_CLIENT_SECRET,
      access_token: token
    })
  });
  await deleteAccountLink(req.session.accountId);
  res.json({ disconnected: true });
});
