import { forgetToken, stopJobs } from './store';

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

export async function webflowGet(accountId: string, token: string, path: string) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const res = await fetch(`https://api.webflow.com/v2${path}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (res.status === 401) {
      await stopJobs(accountId);
      await forgetToken(accountId);
      throw new Error('Webflow access revoked');
    }
    if (res.status === 429 || res.status >= 500) {
      await sleep(2 ** attempt * 1000);
      continue;
    }
    return res.json();
  }
  throw new Error('Webflow API unavailable');
}
