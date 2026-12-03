import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import test from 'node:test';

const importerPath = resolve(process.cwd(), '../../scripts/sync-nppes-family-np.py');

test('NPPES dissemination dates are normalized before nationwide ingestion', () => {
	const program = String.raw`
import importlib.util
import json
import sys

spec = importlib.util.spec_from_file_location("sync_nppes_family_np", sys.argv[1])
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

row = {
    "NPI": "1234567890",
    "Entity Type Code": "1",
    "Provider First Name": "JANE",
    "Provider Last Name (Legal Name)": "DOE",
    "Provider Enumeration Date": "01/15/2010",
    "Last Update Date": "09/02/2026",
    "Certification Date": "08/31/2026",
    "Healthcare Provider Taxonomy Code_1": "363LF0000X",
    "Healthcare Provider Primary Taxonomy Switch_1": "Y",
}
provider, removal = module.provider_from_row(row, "2026-09-02T00:00:00Z")
row["Entity Type Code"] = "2"
organization, organization_removal = module.provider_from_row(row, "2026-09-02T00:00:00Z")
row["Entity Type Code"] = "1"
row["NPI Deactivation Date"] = "09/01/2026"
row["NPI Reactivation Date"] = "08/01/2026"
redeactivated, _ = module.provider_from_row(row, "2026-09-02T00:00:00Z")
row["NPI Reactivation Date"] = "09/02/2026"
reactivated, _ = module.provider_from_row(row, "2026-09-02T00:00:00Z")

import zipfile
member = zipfile.ZipInfo("npidata.csv", date_time=(2026, 8, 31, 3, 6, 0))
weekly_urls = [
    "https://download.cms.gov/nppes/NPPES_Data_Dissemination_080326_080926_Weekly_V2.zip",
    "https://download.cms.gov/nppes/NPPES_Data_Dissemination_081026_081626_Weekly_V2.zip",
    "https://download.cms.gov/nppes/NPPES_Data_Dissemination_081726_082326_Weekly_V2.zip",
]
filtered_weeklies = module.filter_weeklies_after_full_snapshot(weekly_urls, [{
    "source_kind": "monthly_full",
    "source_published_at": "2026-08-10T03:06:00Z",
}])
cross_year_weeklies = module.sort_weekly_urls([
    "https://download.cms.gov/nppes/NPPES_Data_Dissemination_010427_011027_Weekly_V2.zip",
    "https://download.cms.gov/nppes/NPPES_Data_Dissemination_122126_122726_Weekly_V2.zip",
])
print(json.dumps({
	"request_user_agent": module.REQUEST_USER_AGENT,
    "provider": provider,
    "removal": removal,
    "redeactivated_status": redeactivated["status"],
    "reactivated_status": reactivated["status"],
    "source_published_at": module.zip_member_published_at(member),
    "organization": organization,
    "organization_removal": organization_removal,
    "filtered_weeklies": filtered_weeklies,
    "cross_year_weeklies": cross_year_weeklies,
}))
`;
	const output = execFileSync('python3', ['-c', program, importerPath], {
		encoding: 'utf8'
	});
	const result = JSON.parse(output);

	assert.equal(result.request_user_agent, 'CREATE-SOMETHING-NPPES-Sync/1.0');
	assert.equal(result.removal, null);
	assert.equal(result.provider.enumeration_date, '2010-01-15');
	assert.equal(result.provider.last_updated_date, '2026-09-02');
	assert.equal(result.provider.certification_date, '2026-08-31');
	assert.equal(result.redeactivated_status, 'deactivated');
	assert.equal(result.reactivated_status, 'active');
	assert.equal(result.source_published_at, '2026-08-31T03:06:00Z');
	assert.equal(result.organization, null);
	assert.equal(result.organization_removal, '1234567890');
	assert.deepEqual(result.filtered_weeklies, [
		'https://download.cms.gov/nppes/NPPES_Data_Dissemination_081026_081626_Weekly_V2.zip',
		'https://download.cms.gov/nppes/NPPES_Data_Dissemination_081726_082326_Weekly_V2.zip'
	]);
	assert.match(result.cross_year_weeklies[0], /122126_122726/);
	assert.match(result.cross_year_weeklies[1], /010427_011027/);
});


test('broad importer retains secondary NP membership and preserves the original primary taxonomy', () => {
 const program=String.raw`
import importlib.util,json,sys
spec=importlib.util.spec_from_file_location("sync",sys.argv[1]);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
r={"NPI":"1234567890","Entity Type Code":"1","Healthcare Provider Taxonomy Code_1":"163W00000X","Healthcare Provider Primary Taxonomy Switch_1":"Y","Healthcare Provider Taxonomy Code_2":"363LA2200X","Provider License Number State Code_2":"NY"}
legacy,_=m.provider_from_row(r,"2026-09-11")
broad,_=m.provider_from_row(r,"2026-09-11","all_np_taxonomies")
r["Healthcare Provider Taxonomy Code_2"]="207Q00000X"
non_np,removed=m.provider_from_row(r,"2026-09-11","all_np_taxonomies")
print(json.dumps(dict(legacy=legacy,broad=broad,non_np=non_np,removed=removed)))
`;
 const r=JSON.parse(execFileSync('python3',['-c',program,importerPath],{encoding:'utf8'}));
 assert.equal(r.legacy,null);assert.equal(r.non_np,null);assert.equal(r.removed,'1234567890');
 assert.equal(r.broad.primary_taxonomy_code,'163W00000X');
 assert.equal(r.broad.primary_taxonomy_description,undefined);
 assert.equal(JSON.parse(r.broad.taxonomies_json)[1].code,'363LA2200X');
 assert.equal(JSON.parse(r.broad.taxonomies_json)[1].license_state,'NY');
});

test('weekly importer seeds through repeated server pages before processing archive rows', () => {
	const program = String.raw`
import csv, importlib.util, io, json, sys, zipfile
spec=importlib.util.spec_from_file_location("sync",sys.argv[1])
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
calls=[]
def download(url, destination):
    out=io.StringIO()
    writer=csv.DictWriter(out, fieldnames=["NPI","Entity Type Code","Healthcare Provider Taxonomy Code_1","Healthcare Provider Primary Taxonomy Switch_1"])
    writer.writeheader()
    writer.writerow({"NPI":"1234567890","Entity Type Code":"1","Healthcare Provider Taxonomy Code_1":"363LF0000X","Healthcare Provider Primary Taxonomy Switch_1":"Y"})
    with zipfile.ZipFile(destination,"w") as archive: archive.writestr("npidata.csv",out.getvalue())
    return "a"*64
def request(url, token, payload=None):
    action=payload["action"]
    calls.append(action)
    if action=="seed_base": return {"complete": calls.count(action)==2}
    if action=="finalize": return {"run":{"status":"succeeded"}}
    if action=="maintenance": return {"has_more":calls.count(action)==1}
    return {}
m.download=download
m.request_json=request
m.maintain_snapshots("https://example.invalid","fixture")
result=m.import_zip("https://example.invalid","fixture","https://example.invalid/source.zip","weekly_incremental")
print(json.dumps({"calls":calls,"result":result}))
`;
	const result = JSON.parse(execFileSync('python3', ['-c', program, importerPath], { encoding: 'utf8' }));
	assert.deepEqual(result.calls, ['maintenance', 'maintenance', 'begin', 'seed_base', 'seed_base', 'chunk', 'finalize']);
	assert.equal(result.result.status, 'succeeded');
});
