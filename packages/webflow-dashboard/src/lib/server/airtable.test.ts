import { describe, expect, it, vi } from 'vitest';
import {
	airtableFormulaValue,
	buildAssetListFormula,
	ASSET_VERSION_WRITE_FIELDS,
	buildAssetVersionCreateFields,
	mapAssetVersionRecord,
	buildRequiredFixExceptionsFormula,
	gateRequiredFixesByVersion,
	mapRequiredFixExceptionRecord,
	buildAssetUpdateFields,
	buildAssetVersionSnapshot,
	buildCreatorEmailMatchFormula,
	buildCreatorRecordEmailMatchFormula,
	cleanMarketplaceStatus,
	cleanMarketplaceType,
	firstUpdatedAirtableRecord,
	mapAssetRecord,
	readRequestedCategories,
	REQUESTED_CATEGORIES_FIELD_NAME,
	recordMatchesCreatorEmail,
	resolveAssetType,
	validateEmail,
	type Asset
} from './airtable';

describe('cleanMarketplaceType', () => {
	it('normalizes template-like Airtable values to Template', () => {
		expect(cleanMarketplaceType('Template🏗️')).toBe('Template');
		expect(cleanMarketplaceType('template')).toBe('Template');
	});

	it('normalizes app and library Airtable values', () => {
		expect(cleanMarketplaceType('App🧩')).toBe('App');
		expect(cleanMarketplaceType('Library📚')).toBe('Library');
	});

	it('handles Airtable-style arrays and unknown values', () => {
		expect(cleanMarketplaceType(['Library📚'])).toBe('Library');
		expect(cleanMarketplaceType(undefined)).toBe('Template');
	});
});

describe('resolveAssetType', () => {
	it('prefers the text rollup over linked record ids from Airtable', () => {
		expect(
			resolveAssetType({
				'🆎Type': ['rec8UQzOkwrwQr7bf'],
				'⚙️🆎Type (Text)': 'App🖥️'
			})
		).toBe('App');

		expect(
			resolveAssetType({
				'🆎Type': ['recU07tAbkf8OjzXO'],
				'⚙️🆎Type (Text)': 'Library📚'
			})
		).toBe('Library');
	});
});

describe('mapAssetRecord', () => {
	it('maps the rocket-prefixed published date field used by Marketplace Assets', () => {
		const asset = mapAssetRecord({
			id: 'recTemplate',
			fields: {
				Name: 'GenieNova',
				'⚙️🆎Type (Text)': 'Template🏗️',
				'🚀Marketplace Status': '3️⃣Published🚀',
				'🚀📅Published Date': '2025-06-18',
				'🚀📅Decision Date': '2025-06-18T05:52:53.967Z'
			}
		} as unknown as Parameters<typeof mapAssetRecord>[0]);

		expect(asset.status).toBe('Published');
		expect(asset.publishedDate).toBe('2025-06-18');
		expect(asset.decisionDate).toBe('2025-06-18T05:52:53.967Z');
	});

	it('maps lifetime purchases from marketplace analytics', () => {
		const asset = mapAssetRecord({
			id: 'recTemplate',
			fields: {
				Name: 'GenieNova',
				'⚙️🆎Type (Text)': 'Template🏗️',
				'🚀Marketplace Status': '3️⃣Published🚀',
				'📋 Cumulative Purchases': 12
			}
		} as unknown as Parameters<typeof mapAssetRecord>[0]);

		expect(asset.cumulativePurchases).toBe(12);
	});
});

describe('firstUpdatedAirtableRecord', () => {
	it('returns null instead of dereferencing an empty or null Airtable update response', () => {
		expect(firstUpdatedAirtableRecord(null)).toBeNull();
		expect(firstUpdatedAirtableRecord([])).toBeNull();
		expect(firstUpdatedAirtableRecord([null])).toBeNull();
	});

	it('returns the write result when Airtable includes a record', () => {
		const record = { id: 'recTemplate', fields: { Name: 'Template' } };
		expect(firstUpdatedAirtableRecord([record])).toBe(record);
	});
});

describe('cleanMarketplaceStatus', () => {
	it('removes emoji prefixes from statuses', () => {
		expect(cleanMarketplaceStatus('1️⃣🆕Upcoming')).toBe('Upcoming');
		expect(cleanMarketplaceStatus('3️⃣🚀Published')).toBe('Published');
	});

	it('handles Airtable-style array and object values without throwing', () => {
		expect(cleanMarketplaceStatus(['4️⃣☠️Delisted'])).toBe('Delisted');
		expect(cleanMarketplaceStatus({ name: '2️⃣📅Scheduled' })).toBe('Scheduled');
		expect(cleanMarketplaceStatus(undefined)).toBe('');
	});
});

describe('airtableFormulaValue', () => {
	it('quotes plain values with single quotes', () => {
		expect(airtableFormulaValue('creator@example.com')).toBe("'creator@example.com'");
	});

	it('switches to double quotes for values containing an apostrophe', () => {
		expect(airtableFormulaValue("o'connor@example.com")).toBe('"o\'connor@example.com"');
	});

	it('rejects values that could break out of either quote style', () => {
		expect(() => airtableFormulaValue('a"b@example.com')).not.toThrow();
		expect(() => airtableFormulaValue('a\'b"c@example.com')).toThrow(
			/both single and double quotes/
		);
		expect(() => airtableFormulaValue('a\nb@example.com')).toThrow(/control characters/);
	});

	it('quotes a double-quoted value with single quotes so it cannot escape', () => {
		expect(airtableFormulaValue('" , TRUE(), "')).toBe("'\" , TRUE(), \"'");
	});
});

describe('validateEmail', () => {
	it('rejects addresses containing quote or escape characters', () => {
		expect(() => validateEmail('a"b@example.com')).toThrow(/Invalid email format/);
		expect(() => validateEmail('a\\b@example.com')).toThrow(/Invalid email format/);
	});

	it('still accepts apostrophes, which are legal in real addresses', () => {
		expect(validateEmail("O'Connor@Example.com")).toBe("o'connor@example.com");
	});
});

describe('Airtable asset formulas', () => {
	it('matches creator emails across all dashboard ownership fields', () => {
		const formula = buildCreatorEmailMatchFormula('Creator@Example.com');

		expect(formula).toContain("'creator@example.com'");
		expect(formula).toContain('{🎨📧 Creator Email}');
		expect(formula).toContain('{🎨📧 Creator WF Account Email}');
		expect(formula).toContain('{📧Emails (from 🎨Creator)}');
		expect(formula).not.toContain('{CREATOR_EMAIL}');
		expect(formula).not.toContain('IFERROR');
		expect(formula).toContain('LOWER(ARRAYJOIN(');
	});

	it('anchors the match to a whole address so substrings cannot match', () => {
		const formula = buildCreatorEmailMatchFormula('creator@example.com');

		// Comma-wrapped needle and haystack: ',creator@example.com,' must appear
		// as a whole token, so 'team+creator@example.com' cannot satisfy it.
		expect(formula).toContain("FIND(',' & 'creator@example.com' & ','");
		expect(formula).toContain('SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(LOWER(ARRAYJOIN(');
		expect(formula).not.toContain("FIND('creator@example.com'");
	});

	it('quotes apostrophe addresses instead of doubling them', () => {
		const formula = buildAssetListFormula("o'connor@example.com");

		expect(formula).toContain('"o\'connor@example.com"');
		expect(formula).not.toContain("o''connor@example.com");
		expect(formula).not.toContain("{🆎Type} = 'Template🏗️'");
		expect(formula.startsWith('OR(')).toBe(true);
	});

	it('builds creator-table formulas from the Creators email fields', () => {
		const formula = buildCreatorRecordEmailMatchFormula('creator@example.com');

		expect(formula).toContain('{📧Email}');
		expect(formula).toContain('{📧WF Account Email}');
		expect(formula).toContain('{📧Emails}');
		expect(formula).not.toContain('(from 🎨Creator)');
	});
});

describe('recordMatchesCreatorEmail', () => {
	const record = (fields: Record<string, unknown>) =>
		({ fields }) as unknown as Parameters<typeof recordMatchesCreatorEmail>[0];

	it('matches the owning creator on a lookup array field', () => {
		expect(
			recordMatchesCreatorEmail(
				record({ '🎨📧 Creator Email': ['Creator@Example.com'] }),
				'creator@example.com'
			)
		).toBe(true);
	});

	it('matches one address inside a comma-joined string field', () => {
		expect(
			recordMatchesCreatorEmail(
				record({ '📧Emails (from 🎨Creator)': 'other@example.com, creator@example.com' }),
				'creator@example.com'
			)
		).toBe(true);
	});

	it('rejects an email that is only a substring of the owner address', () => {
		expect(
			recordMatchesCreatorEmail(
				record({ '🎨📧 Creator Email': ['team+webflow@agency.com'] }),
				'webflow@agency.com'
			)
		).toBe(false);

		expect(
			recordMatchesCreatorEmail(record({ '🎨📧 Creator Email': ['aa@example.com'] }), 'a@example.com')
		).toBe(false);
	});

	it('still matches a display-name formatted address', () => {
		expect(
			recordMatchesCreatorEmail(
				record({ '🎨📧 Creator Email': ['Example Creator <creator@example.com>'] }),
				'creator@example.com'
			)
		).toBe(true);
	});

	it('rejects an empty email and unrelated field shapes', () => {
		expect(recordMatchesCreatorEmail(record({ '🎨📧 Creator Email': ['a@b.com'] }), '  ')).toBe(
			false
		);
		expect(recordMatchesCreatorEmail(record({ '🎨📧 Creator Email': 42 }), 'a@b.com')).toBe(false);
	});
});

describe('buildAssetVersionSnapshot', () => {
	it('preserves app review fields from the pre-change asset', () => {
		const asset: Asset = {
			id: 'recAsset',
			name: 'Workflow App',
			type: 'App',
			status: 'Published',
			descriptionShort: 'Old short',
			descriptionLongHtml: '<p>Old long</p>',
			websiteUrl: 'https://example.com',
			thumbnailUrl: 'https://example.com/icon.png',
			carouselImages: ['https://example.com/screenshot.png'],
			appCapabilities: 'Hybrid',
			appInstallUrl: 'https://example.com/install',
			appScopes: ['sites', 'cms'],
			appAvatarAltText: 'Workflow icon',
			paymentType: ['Paid'],
			visibility: 'Private',
			appCategory: ['Automation'],
			creatorName: 'Example Creator',
			creatorWebsite: 'creator@example.com',
			creatorContactEmail: 'support@example.com',
			appFeaturesOverview: ['Sync content'],
			appDeveloperNotes: 'Use test workspace',
			appAccessCredentials: 'N/A',
			appVideoUrl: 'https://example.com/promo',
			appDemoVideoUrl: 'https://example.com/demo',
			appPrivacyPolicyUrl: 'https://example.com/privacy',
			appSupportEmail: 'support@example.com',
			appSupportUrl: 'https://example.com/support',
			appTermsUrl: 'https://example.com/terms',
			appScreenshotAltTexts: ['Workflow screenshot']
		};

		expect(buildAssetVersionSnapshot(asset)).toMatchObject({
			name: 'Workflow App',
			descriptionShort: 'Old short',
			descriptionLongHtml: '<p>Old long</p>',
			appCapabilities: 'Hybrid',
			appScopes: ['sites', 'cms'],
			creatorWebsite: 'creator@example.com',
			appScreenshotAltTexts: ['Workflow screenshot']
		});
	});
});

describe('buildAssetVersionCreateFields', () => {
	const snapshot = {
		name: 'Workflow App',
		descriptionShort: 'Old short',
		descriptionLongHtml: '<p>Old long</p>',
		appCapabilities: 'Hybrid',
		appScopes: ['sites', 'cms']
	};

	// These five ids were checked against the live "🖌️Asset Versions" table,
	// and they are the same five the legacy template editor writes. A sixth
	// field named "Snapshot" was written here from June 27, 2026. The table has
	// no such field, so Airtable rejected every version record and no listing
	// edit recorded a version. Pin the exact set.
	it('writes exactly the fields the versions table has, and nothing else', () => {
		const fields = buildAssetVersionCreateFields(
			'recAsset',
			3,
			{ fldShortDescription: { from: 'Old short', to: 'New short' } },
			snapshot,
			'creator@example.com'
		);

		expect(fields).toEqual({
			fldemWilqCQcOCh5s: ['recAsset'],
			fldn2ImbgwKfCdWWA: 3,
			fldjYFJMGTerFYlol: 'Meta Update',
			fldc999gbJ8LWWoTC: JSON.stringify({ fldShortDescription: { from: 'Old short', to: 'New short' } }),
			fldLEIZMEjZvH5n23: ['zendesk']
		});
		expect(Object.keys(fields).sort()).toEqual(Object.values(ASSET_VERSION_WRITE_FIELDS).sort());
		expect(Object.keys(fields).every((key) => /^fld[A-Za-z0-9]{14}$/.test(key))).toBe(true);
	});

	it('keeps the legacy wrapper for string changes', () => {
		const fields = buildAssetVersionCreateFields(
			'recAsset',
			1,
			'Manual version capture',
			snapshot,
			'creator@example.com'
		);

		expect(JSON.parse(fields.fldc999gbJ8LWWoTC as string)).toEqual({
			changes: 'Manual version capture',
			snapshot,
			createdBy: 'creator@example.com'
		});
		expect(fields).not.toHaveProperty('Snapshot');
	});
});

describe('mapAssetVersionRecord', () => {
	const record = (fields: Record<string, unknown>) => ({
		id: 'recVersion',
		fields: fields as never,
		_rawJson: { createdTime: '2026-11-13T10:00:00.000Z' }
	});

	it('reads a listing-edit version by field id, with no snapshot', () => {
		const changes = JSON.stringify({ 'ℹ️Description (Short)': { from: 'Old', to: 'New' } });
		expect(
			mapAssetVersionRecord(record({ fldn2ImbgwKfCdWWA: 4, fldknoYakli2sqznT: 'recAsset', fldc999gbJ8LWWoTC: changes }))
		).toEqual({
			id: 'recVersion',
			assetId: 'recAsset',
			versionNumber: 4,
			createdAt: '2026-11-13T10:00:00.000Z',
			createdBy: '',
			changes,
			snapshot: null
		});
	});

	it('reads the snapshot and author of a manual version note', () => {
		const snapshot = { name: 'Template', descriptionShort: 'Short' };
		const changes = JSON.stringify({ changes: 'Manual version capture', snapshot, createdBy: 'creator@example.com' });
		const version = mapAssetVersionRecord(
			// A rollup can arrive as an array.
			record({ fldn2ImbgwKfCdWWA: 2, fldknoYakli2sqznT: ['recAsset'], fldc999gbJ8LWWoTC: changes })
		);
		expect(version).toMatchObject({ assetId: 'recAsset', versionNumber: 2, createdBy: 'creator@example.com', snapshot });
	});

	it('lists a version that has no change record, and skips a record that is not a version of an asset', () => {
		expect(mapAssetVersionRecord(record({ fldn2ImbgwKfCdWWA: 1, fldknoYakli2sqznT: 'recAsset' }))).toMatchObject({
			changes: '',
			snapshot: null
		});
		expect(mapAssetVersionRecord(record({ fldn2ImbgwKfCdWWA: 1 }))).toBeNull();
		expect(mapAssetVersionRecord(record({ fldknoYakli2sqznT: 'recAsset' }))).toBeNull();
	});

	it('does not read the plain field names the table never had', () => {
		expect(
			mapAssetVersionRecord(
				record({ 'Asset ID': 'recAsset', 'Version Number': 3, Changes: '{}', Snapshot: '{"name":"x"}' })
			)
		).toBeNull();
	});
});

// These names and IDs were verified against the live "👛Marketplace Assets"
// base. Every one of them was previously wrong, which made Airtable reject the
// whole update and silently discard the rest of the payload, so pin them.
describe('buildAssetUpdateFields', () => {
	it('writes App fields to the field IDs that actually exist', () => {
		const fields = buildAssetUpdateFields({
			appScopes: ['cms:read', 'cms:write'],
			appAvatarAltText: 'App icon',
			appDeveloperNotes: 'Notes for the reviewer',
			appScreenshotAltTexts: ['one', 'two']
		});

		// '⚙️Scope(s)' — read back by splitting on newlines, not JSON.
		expect(fields['fldlFsAqNvG8uAftq']).toBe('cms:read\ncms:write');
		expect(fields['fldKG132fWtKXhwsH']).toBe('App icon'); // '🖼️Thumbnail Alt Text'
		expect(fields['fldBVKHOno8aJlnox']).toBe('Notes for the reviewer'); // 'ℹ️Notes'
		// One field holds all five alt texts, one per line, position-significant.
		expect(fields['fldJ2HQ8HgScYomuE']).toBe('one\ntwo');
	});

	it('routes creator contact email to the writable override field', () => {
		const fields = buildAssetUpdateFields({ creatorContactEmail: 'creator@example.com' });

		// '🎨📧 Creator Email' is a rollup that resolves from this override.
		expect(fields['fldjCdCvHOy7dVwss']).toBe('creator@example.com');
		expect(fields['🎨📧 Creator Email']).toBeUndefined();
	});

	it('never writes computed fields, which would fail the entire update', () => {
		const fields = buildAssetUpdateFields({
			description: 'legacy description',
			creatorName: 'Someone',
			appCategory: ['AI', 'SEO']
		});

		expect(fields['📝Description']).toBeUndefined();
		expect(fields['🎨Creator Name']).toBeUndefined(); // rollup
		expect(fields['ℹ️🪣Categories (Text)']).toBeUndefined(); // lookup
		expect(Object.keys(fields)).toHaveLength(0);
	});

	it('still writes the plain text fields that were already correct', () => {
		const fields = buildAssetUpdateFields({
			name: 'Template',
			descriptionShort: 'Short',
			websiteUrl: 'https://example.com'
		});

		expect(fields['Name']).toBe('Template');
		expect(fields['ℹ️Description (Short)']).toBe('Short');
		expect(fields['🔗Website URL']).toBe('https://example.com');
	});
});

describe('buildRequiredFixExceptionsFormula', () => {
	it('filters on the denied flag and the asset-record-id lookup by field ID', () => {
		const formula = buildRequiredFixExceptionsFormula('recAAAABBBBCCCC12');

		expect(formula).toContain('{fldJXVOBAeKLACZtc} = 1');
		expect(formula).toContain("FIND('recAAAABBBBCCCC12', ARRAYJOIN({fld2v3CWkknayjbjA}))");
	});

	it('escapes hostile input through airtableFormulaValue', () => {
		expect(() => buildRequiredFixExceptionsFormula("rec') , OR(1=1")).not.toThrow();
		const formula = buildRequiredFixExceptionsFormula("rec'quote");
		// The quote must arrive escaped inside a string literal, not close it.
		expect(formula).toContain(airtableFormulaValue("rec'quote"));
	});
});

describe('mapRequiredFixExceptionRecord', () => {
	const record = (fields: Record<string, unknown>) =>
		({ id: 'recEXCEPTION00001', fields }) as unknown as Parameters<
			typeof mapRequiredFixExceptionRecord
		>[0];

	it('maps a denied exception row fetched by field ID', () => {
		const mapped = mapRequiredFixExceptionRecord(
			record({
				fldmJcVJCytD1VY1r: 'Unpinned runtime chooser script in the extension panel',
				fldUqjcnkOUO7RRKS: 'Security',
				fldhqW4RSpazA6421: '2026-08-24T18:56:17.000Z',
				fldqVk39RERL1tVPP: ['recVERSION0000001']
			})
		);

		expect(mapped).toEqual({
			id: 'recEXCEPTION00001',
			item: 'Unpinned runtime chooser script in the extension panel',
			type: 'Security',
			decidedAt: '2026-08-24T18:56:17.000Z',
			versionRecordId: 'recVERSION0000001'
		});
	});

	it('returns null when the item name is missing', () => {
		expect(mapRequiredFixExceptionRecord(record({ fldUqjcnkOUO7RRKS: 'Security' }))).toBeNull();
	});

	it('tolerates select-object values and missing version links', () => {
		const mapped = mapRequiredFixExceptionRecord(
			record({
				fldmJcVJCytD1VY1r: 'Support email improperly uses the Webflow name',
				fldUqjcnkOUO7RRKS: { name: 'Guideline' }
			})
		);

		expect(mapped?.type).toBe('Guideline');
		expect(mapped?.versionRecordId).toBeUndefined();
		expect(mapped?.decidedAt).toBeUndefined();
	});

	it('never exposes rationale or decision notes even when present on the record', () => {
		const mapped = mapRequiredFixExceptionRecord(
			record({
				fldmJcVJCytD1VY1r: 'Item',
				fldHNABt611HJ6JxI: 'internal rationale',
				fldZvSg7gpbBw89Hz: 'internal decision notes'
			})
		);

		expect(JSON.stringify(mapped)).not.toContain('internal rationale');
		expect(JSON.stringify(mapped)).not.toContain('internal decision notes');
	});
});

describe('gateRequiredFixesByVersion', () => {
	const item = (id: string, versionRecordId?: string) => ({
		id,
		item: `Finding ${id}`,
		versionRecordId
	});

	it('keeps items whose own version round was released, attaching the version number', () => {
		const gated = gateRequiredFixesByVersion(
			[item('a', 'recV1'), item('b', 'recV2')],
			new Map([
				['recV1', { versionNumber: 1, reviewStatus: '📤Changes Requested' }],
				['recV2', { versionNumber: 2, reviewStatus: '❌Rejected' }]
			])
		);

		expect(gated.map((g) => g.id)).toEqual(['a', 'b']);
		expect(gated[0].versionNumber).toBe(1);
		expect(gated[1].versionNumber).toBe(2);
	});

	it('drops items whose version round is unreleased, on hold, or silent', () => {
		const gated = gateRequiredFixesByVersion(
			[item('held', 'recHold'), item('silent', 'recSilent'), item('open', 'recOpen')],
			new Map([
				['recHold', { versionNumber: 2, reviewStatus: '⏸️On Hold' }],
				['recSilent', { versionNumber: 3, reviewStatus: '❌Rejected (No Notification)' }],
				['recOpen', { versionNumber: 4, reviewStatus: '🏃🏾In Review' }]
			])
		);

		expect(gated).toEqual([]);
	});

	it('fails closed on items without a resolvable version', () => {
		const gated = gateRequiredFixesByVersion(
			[item('nolink', undefined), item('missing', 'recGone')],
			new Map([['recOther', { versionNumber: 1, reviewStatus: '📤Changes Requested' }]])
		);

		expect(gated).toEqual([]);
	});

	it('does not leak a held round through a sibling released round', () => {
		// The regression: asset-level release (v3 Changes Requested) must not
		// surface v2's items while v2 itself is still on hold.
		const gated = gateRequiredFixesByVersion(
			[item('v2item', 'recV2'), item('v3item', 'recV3')],
			new Map([
				['recV2', { versionNumber: 2, reviewStatus: '⏸️On Hold' }],
				['recV3', { versionNumber: 3, reviewStatus: '📤Changes Requested' }]
			])
		);

		expect(gated.map((g) => g.id)).toEqual(['v3item']);
	});
});

describe('gateRequiredFixesByVersion — released history survives response transitions', () => {
	it('keeps items whose version moved to Response to Review after release', () => {
		const gated = gateRequiredFixesByVersion(
			[{ id: 'a', item: 'Finding a', versionRecordId: 'recV1' }],
			new Map([['recV1', { versionNumber: 1, reviewStatus: '🔁Response to Review' }]])
		);

		expect(gated.map((g) => g.id)).toEqual(['a']);
	});
});

describe('gateRequiredFixesByVersion — durable release stamps (CRE-1874)', () => {
	const item = (id: string, versionRecordId?: string) => ({
		id,
		item: `Finding ${id}`,
		versionRecordId
	});

	it('keeps stamped items through any later non-closed status transition', () => {
		const gated = gateRequiredFixesByVersion(
			[item('reviewing', 'recV1'), item('held', 'recV2')],
			new Map([
				['recV1', { versionNumber: 1, reviewStatus: '🏃🏾In Review', releasedAt: '2026-08-26T04:05:27.000Z' }],
				['recV2', { versionNumber: 2, reviewStatus: '⏸️On Hold', releasedAt: '2026-08-26T04:05:27.000Z' }]
			])
		);

		expect(gated.map((g) => g.id)).toEqual(['reviewing', 'held']);
	});

	it('hides stamped items once the round closes (approved or archived)', () => {
		const gated = gateRequiredFixesByVersion(
			[item('approved', 'recV1'), item('archived', 'recV2')],
			new Map([
				['recV1', { versionNumber: 1, reviewStatus: '✅Approved', releasedAt: '2026-08-26T04:05:27.000Z' }],
				['recV2', { versionNumber: 2, reviewStatus: '☠️Archived', releasedAt: '2026-08-26T04:05:27.000Z' }]
			])
		);

		expect(gated).toEqual([]);
	});

	it('still applies the status fallback to unstamped pre-automation rounds', () => {
		const gated = gateRequiredFixesByVersion(
			[item('legacyReleased', 'recV1'), item('legacyOpen', 'recV2')],
			new Map([
				['recV1', { versionNumber: 1, reviewStatus: '❌Rejected' }],
				['recV2', { versionNumber: 2, reviewStatus: '🏃🏾In Review' }]
			])
		);

		expect(gated.map((g) => g.id)).toEqual(['legacyReleased']);
	});
});

describe('gateRequiredFixesByVersion — silenced rounds never surface, even stamped', () => {
	it('drops items whose version is in a No-Notification status despite a release stamp', () => {
		const gated = gateRequiredFixesByVersion(
			[
				{ id: 'silentStamped', item: 'Finding', versionRecordId: 'recV1' },
				{ id: 'released', item: 'Finding', versionRecordId: 'recV2' }
			],
			new Map([
				[
					'recV1',
					{
						versionNumber: 1,
						reviewStatus: '❌Rejected (No Notification)',
						releasedAt: '2026-08-26T04:38:16.743Z'
					}
				],
				['recV2', { versionNumber: 2, reviewStatus: '❌Rejected', releasedAt: '2026-08-26T04:38:16.743Z' }]
			])
		);

		expect(gated.map((g) => g.id)).toEqual(['released']);
	});
});

describe('readRequestedCategories', () => {
	const fakeBase = (all: () => Promise<Array<{ id: string; fields: Record<string, unknown> }>>) => {
		const select = vi.fn(() => ({ all }));
		return { base: (() => ({ select })) as never, select };
	};

	it('reads the field by name and treats empty and missing values as untagged', async () => {
		const { base, select } = fakeBase(async () => [
			{ id: 'recA', fields: { [REQUESTED_CATEGORIES_FIELD_NAME]: ['Links', 'licenses'] } },
			{ id: 'recB', fields: { [REQUESTED_CATEGORIES_FIELD_NAME]: [] } },
			{ id: 'recC', fields: {} }
		]);
		const result = await readRequestedCategories(base, ['recA', 'recB', 'recC']);
		expect(REQUESTED_CATEGORIES_FIELD_NAME).toBe('Requested categories');
		expect(result.get('recA')).toEqual(['links', 'licenses']);
		expect(result.has('recB')).toBe(false);
		expect(result.has('recC')).toBe(false);
		const options = (select.mock.calls[0] as unknown[])[0] as { fields: string[]; returnFieldsByFieldId?: boolean };
		expect(options.fields).toEqual(['Requested categories']);
		expect(options.returnFieldsByFieldId).toBeUndefined();
	});

	it('gives an empty map when the field does not exist yet (Airtable refuses the read)', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const { base } = fakeBase(async () => {
			throw Object.assign(new Error('UNKNOWN_FIELD_NAME'), { statusCode: 422 });
		});
		expect((await readRequestedCategories(base, ['recA'])).size).toBe(0);
		warn.mockRestore();
	});

	it('makes no read for no versions', async () => {
		const { base, select } = fakeBase(async () => []);
		expect((await readRequestedCategories(base, [])).size).toBe(0);
		expect(select).not.toHaveBeenCalled();
	});
});
