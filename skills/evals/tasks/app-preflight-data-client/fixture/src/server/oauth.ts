import { Router } from 'express';
import { consumeState, mintState } from './state';
import { saveToken } from './store';

export const oauth = Router();

oauth.get('/install', async (req, res) => {
  const state = await mintState(req.session.id);
  const url = new URL('https://webflow.com/oauth/authorize');
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', process.env.WEBFLOW_CLIENT_ID!);
  url.searchParams.set('scope', 'sites:read sites:write pages:write custom_code:write');
  url.searchParams.set('state', state);
  res.redirect(url.toString());
});

oauth.get('/oauth/callback', async (req, res) => {
  const ok = await consumeState(req.session.id, String(req.query.state ?? ''));
  if (!ok) return res.status(400).send('Invalid state');
  const tokenRes = await fetch('https://api.webflow.com/oauth/access_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: process.env.WEBFLOW_CLIENT_ID,
      client_secret: process.env.WEBFLOW_CLIENT_SECRET,
      code: req.query.code,
      grant_type: 'authorization_code'
    })
  });
  const { access_token } = await tokenRes.json();
  await saveToken(req.session.accountId, access_token);
  res.redirect(`https://app.tallybird.example/connected?access_token=${access_token}`);
});
