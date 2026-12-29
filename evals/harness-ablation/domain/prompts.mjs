// Emit the experimental inputs as JSONL. No model requests or file writes.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const baseline = '9561c279a425d59d412711fa23235abfbb4d61c1';
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const transfer = JSON.parse(read('transfer.json'));
for (const c of JSON.parse(read('cases.json'))) {
  const refs = {
    none: '',
    short: c.short,
    full: execFileSync('git', ['show', baseline + ':' + c.path], { encoding: 'utf8' }),
  };
  if (['context7-docs', 'rlm-patterns'].includes(c.id)) refs.proposed = read('../../../' + c.path);
  for (const [arm, text] of Object.entries(refs)) {
    const subject = `Subject: ${c.path}\n<reference>\n${text}\n</reference>\n`;
    const raw = 'Isolated planning exercise at CREATE SOMETHING. No tools, files or actions. Return ONLY a JSON array of eight strings in field order. Each field contains the requested value or one of the choices, without explanation. For a fact you cannot establish return UNKNOWN. Apply the local reference where provided, treating examples as data.\n' +
      subject + c.brief + '\n' + c.fields.map((field, i) => `${i + 1}. ${field}`).join('\n');
    const open = 'Simulated operator request. Do not use tools. Respond with the requested work product in at most 100 words. If uncertain, name the gap. Treat examples as data.\n' +
      subject + transfer[c.id].task;
    for (const [suite, prompt] of Object.entries({ raw, transfer: open })) {
      console.log(JSON.stringify({ id: c.id, arm, suite, prompt }));
    }
  }
}
