/**
 * What counts as a link to the template's Licenses page.
 *
 * The rule: the last segment of the link path is "license", "licenses" or "licensing" (any letter case, a
 * trailing slash, a query or a fragment allowed), at any depth. So /licenses, /license, /licensing, and
 * /info/licenses all count. A link to any other page does not count, whatever its text says, and a site
 * with no such link still fails. The slug of the page itself is checked separately: the guideline asks for
 * exactly /licenses (see the required pages check), so a link to /license passes the link check and the
 * wrong slug is reported there.
 */
const LICENSES_SEGMENT = /^licen(?:ses?|sing)$/;

export function isLicensesPath(pathname: string): boolean {
	const clean = pathname.split(/[?#]/)[0].toLowerCase().replace(/\/+$/, '');
	const last = clean.split('/').pop() ?? '';
	return LICENSES_SEGMENT.test(last);
}
