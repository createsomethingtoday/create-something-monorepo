import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

// These published experiment URLs predate the move to Data Studio.
const views = new Set([
	'', 'clutch', 'defensive-impact', 'duo-synergy', 'league-insights',
	'overtime', 'pace', 'shot-network'
]);

export const GET: RequestHandler = ({ params, url }) => {
	const view = params.view ?? '';
	if (!views.has(view)) error(404, 'NBA view not found');
	redirect(308, `/data/nba${view ? `/${view}` : ''}${url.search}`);
};
