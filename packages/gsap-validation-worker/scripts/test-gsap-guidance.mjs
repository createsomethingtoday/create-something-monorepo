import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { analyseSvgStyles, findProhibitedMarketplaceCustomCode } from '../src/font-custom-code-policy.js';

// A script that uses GSAP but fails "Mixed GSAP usage with unapproved code"
// must come back with guidance a creator can act on: what the script does
// besides GSAP, the line that does it, and the Designer or GSAP way to do the
// same thing. Guidance is advisory: it must never change pass or fail. The
// one exception is a rule with `blocking` (a write of text or HTML: textContent,
// innerText, innerHTML, jQuery .text() and .html()): it fails a script that
// the share-of-GSAP count passes.

const source = fs.readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
const start = source.indexOf('var IX2_REJECTION_MESSAGE');
const endMarker = '__name(containsPotentiallyHarmfulCode, "containsPotentiallyHarmfulCode");';
const end = source.indexOf(endMarker) + endMarker.length;
assert.notEqual(start, -1, 'validator slice start not found');
assert.notEqual(end, endMarker.length - 1, 'validator slice end not found');

const sandbox = { console, Set, URL, analyseSvgStyles, findProhibitedMarketplaceCustomCode, __name: (target) => target };
vm.createContext(sandbox);
vm.runInContext(source.slice(start, end), sandbox);

const url = 'https://guidance-fixture.webflow.io/';
const page = (script) => `<!doctype html><html data-wf-site="000000000000000000000000"><head></head><body><script>${script}</script></body></html>`;
const run = (script) => sandbox.validateGsapUsage(page(script), url);
// Arrays from the vm sandbox have another realm's prototype; copy them before comparing.
const mixed = (result) => Array.from(result.details.flaggedCode).filter((item) => item.message === 'Mixed GSAP usage with unapproved code');
const ids = (result) => mixed(result).flatMap((item) => Array.from(item.guidance, (entry) => entry.id));

// A count-up that writes the number itself.
const countUp = `gsap.registerPlugin(ScrollTrigger);

  document.querySelectorAll('[count-up]').forEach((el) => {
    const match = el.textContent.trim().match(/^([+\\-]?)(\\d+)(.*)$/);
    if (!match) return;

    const prefix = match[1];
    const target = Number(match[2]);
    const suffix = match[3];
    const delay = Math.max(0, parseFloat(el.getAttribute('count-up-delay')) || 0);
    const counter = { value: 0 };

    el.textContent = prefix + '0' + suffix;

    const animation = gsap.to(counter, {
      value: target,
      duration: 1.2,
      delay: delay,
      ease: 'power3.out',
      paused: true,
      onUpdate: () => {
        el.textContent = prefix + Math.round(counter.value) + suffix;
      },
    });

    function replay() {
      counter.value = 0;
      el.textContent = prefix + '0' + suffix;
      animation.invalidate().restart(true);
    }

    ScrollTrigger.create({
      trigger: el,
      start: 'top 85%',
      once: true,
      onEnter: replay,
    });
  });`;
const countUpResult = run(countUp);
assert.equal(countUpResult.passed, false, 'count-up with its own text write stays flagged');
assert.deepEqual(ids(countUpResult), ['text-write']);
const [textWrite] = mixed(countUpResult)[0].guidance;
assert.equal(textWrite.line, "el.textContent = prefix + '0' + suffix;");
assert.match(textWrite.fix, /snap: \{ textContent: 1 \}/);

// The same effect written so GSAP does the write: passes, so no guidance at all.
const gsapOnlyCountUp = `gsap.registerPlugin(ScrollTrigger);
gsap.utils.toArray('[count-up]').forEach((el) => {
  gsap.from(el, {
    textContent: 0,
    duration: 1.2,
    ease: 'power3.out',
    snap: { textContent: 1 },
    scrollTrigger: { trigger: el, start: 'top 85%', once: true }
  });
});`;
assert.equal(run(gsapOnlyCountUp).passed, true, 'the GSAP-only count-up named in the guidance must pass');

// A text write fails the script whatever share of the script is GSAP. With
// long tween and ScrollTrigger settings around the write, the count passed
// these two count-ups.
const denseCountUp = `document.addEventListener('DOMContentLoaded', function() {
  if (typeof gsap === 'undefined') return;
  gsap.registerPlugin(ScrollTrigger);
  const counters = document.querySelectorAll('[data-count]');
  if (!counters.length) return;
  counters.forEach(function(element) {
    const target = parseFloat(element.getAttribute('data-count'));
    if (isNaN(target)) return;
    const counter = { value: 0 };
    gsap.to(counter, {
      value: target,
      duration: 2,
      ease: "power2.out",
      scrollTrigger: {
        trigger: element,
        start: "top 85%",
        once: true
      },
      onUpdate: function() {
        element.textContent = counter.value.toFixed(0);
      }
    });
  });
});`;
const denseResult = run(denseCountUp);
assert.equal(denseResult.passed, false, 'a count-up that writes its own text fails, however much of the script is GSAP');
assert.equal(denseResult.details.validGsapUsage.length, 0);
assert.deepEqual(ids(denseResult), ['text-write']);
assert.equal(mixed(denseResult)[0].guidance[0].line, 'element.textContent = counter.value.toFixed(0);');
assert.deepEqual(Array.from(mixed(denseResult)[0].flaggedCode), ['element.textContent = counter.value.toFixed(0);']);
assert.match(mixed(denseResult)[0].guidance[0].fix, /snap: \{ textContent: 1 \}/);

// The tween already writes innerText; the extra write in onUpdate is the script's own.
const tweenPlusWrite = `gsap.registerPlugin(ScrollTrigger);
document.querySelectorAll(".counter").forEach(counter => {
  const targetValue = Number(counter.getAttribute("data-target"));
  gsap.fromTo(counter,
    { innerText: 0 },
    {
      innerText: targetValue,
      duration: 2,
      ease: "power1.out",
      snap: { innerText: 1 },
      scrollTrigger: {
        trigger: counter,
        start: "top 80%",
        once: true
      },
      onUpdate: function () {
        counter.innerText = Math.floor(counter.innerText);
      }
    }
  );
});`;
const tweenPlusWriteResult = run(tweenPlusWrite);
assert.equal(tweenPlusWriteResult.passed, false);
assert.deepEqual(ids(tweenPlusWriteResult), ['text-write']);
assert.equal(mixed(tweenPlusWriteResult)[0].guidance[0].line, 'counter.innerText = Math.floor(counter.innerText);');
// The same script with no write of its own: GSAP writes the value, so it passes.
const tweenOnly = tweenPlusWrite.replace(/,\s*onUpdate: function \(\) \{[^}]*\}/, '');
assert.ok(!tweenOnly.includes('onUpdate'), 'fixture: the write is removed');
assert.equal(run(tweenOnly).passed, true, 'the tween with snap and no write of its own passes');

// A blocking rule reads executable code only: a text write in a comment or
// inside a string does not fail a script, and a read of the text is not a write.
const notAWrite = denseCountUp.replace(
  'element.textContent = counter.value.toFixed(0);',
  "// element.textContent = counter.value.toFixed(0);\n        const label = element.textContent.trim(); const note = 'el.textContent = value';"
);
assert.ok(notAWrite.includes('const note'), 'fixture: the write is replaced');
const notAWriteResult = run(notAWrite);
assert.equal(notAWriteResult.passed, true, 'a comment, a string and a read are not a text write');
assert.equal(notAWriteResult.details.flaggedCode.length, 0);

// A script the count already flags keeps its full guidance: the blocking
// check does not replace it.
assert.deepEqual(Array.from(sandbox.findBlockingGsapBehavior(countUp), (entry) => entry.id), ['text-write']);
assert.deepEqual(Array.from(sandbox.findBlockingGsapBehavior(gsapOnlyCountUp)), []);

// The same count-up through innerHTML, jQuery .text() and jQuery .html() fails too.
const ownWrite = 'element.textContent = counter.value.toFixed(0);';
for (const [write, id] of [
  ['element.innerHTML = counter.value.toFixed(0);', 'markup'],
  ["element.innerHTML += '<b>' + counter.value.toFixed(0) + '</b>';", 'markup'],
  ['$(element).text(counter.value.toFixed(0));', 'text-write'],
  ['jQuery(element).text(function () { return counter.value.toFixed(0); });', 'text-write'],
  ['$(element).html(counter.value.toFixed(0));', 'markup'],
  ["$(element).text('');", 'text-write'],
  // The argument starts on the next line.
  ['$(element).text(\n          counter.value.toFixed(0)\n        );', 'text-write']
]) {
  const script = denseCountUp.replace(ownWrite, write);
  assert.ok(script.includes(write), `fixture: ${write}`);
  const result = run(script);
  assert.equal(result.passed, false, write);
  assert.deepEqual(ids(result), [id], write);
  assert.equal(mixed(result)[0].guidance[0].line, write.split('\n')[0].trim(), write);
  assert.match(mixed(result)[0].guidance[0].fix, /snap: \{ textContent: 1 \}/, write);
}
// A read is not a write: a jQuery getter has no argument, and innerHTML or
// outerHTML on the right of an assignment or in a comparison is a read.
for (const read of [
  'const label = $(element).text();',
  // The ")" of a getter on the next line, also with a comment between.
  'const label = $(element).text(\n        );',
  'const saved = $(element).html(\n          // no argument: a read\n        ).trim();',
  'const label = $(element).text( /* a read */\n          /* still\n             a read */ );',
  'const saved = $(element).html();',
  'const saved = element.innerHTML;',
  'if (element.innerHTML === "") return;',
  "const note = '$(el).text(value) and el.innerHTML = value';",
  '// $(element).html(counter.value);'
]) {
  const script = denseCountUp.replace(ownWrite, read);
  assert.ok(script.includes(read), `fixture: ${read}`);
  const result = run(script);
  assert.equal(result.passed, true, read);
  assert.equal(result.details.flaggedCode.length, 0, read);
}
// The text of a regex literal is not code: a pattern that names a write does
// not fail a script, and a quote or a comment marker inside a pattern does not
// hide the code after it.
for (const read of [
  "const label = element.textContent.replace(/\\.textContent =/g, '');",
  "const clean = element.textContent.replace(/el\\.innerHTML = |\\$\\(el\\)\\.text\\(v\\)/, '');",
  "const parts = element.textContent.split(/['\"]/); const size = parts.length / 2;",
  "if (/^\\/\\/.textContent = /.test(element.textContent)) return;"
]) {
  const script = denseCountUp.replace(ownWrite, read);
  assert.ok(script.includes(read), `fixture: ${read}`);
  const result = run(script);
  assert.equal(result.passed, true, read);
  assert.equal(result.details.flaggedCode.length, 0, read);
}
const afterRegex = (code) => Array.from(sandbox.findBlockingGsapBehavior(code), (entry) => [entry.id, entry.line]);
// A write after a pattern on the same line is still read.
assert.deepEqual(afterRegex("const ok = /['\"]/.test(name); el.textContent = name;"), [['text-write', "const ok = /['\"]/.test(name); el.textContent = name;"]]);
assert.deepEqual(afterRegex("const ok = /[/]\\/\\//.test(name); el.innerHTML = name;"), [['markup', "const ok = /[/]\\/\\//.test(name); el.innerHTML = name;"]]);
assert.deepEqual(afterRegex("return /x/.test(name) ? el.textContent = name : null;"), [['text-write', "return /x/.test(name) ? el.textContent = name : null;"]]);
// A division is not a pattern: the code after it is still read.
assert.deepEqual(afterRegex("const half = total / 2; el.textContent = half; const third = total / 3;"), [['text-write', "const half = total / 2; el.textContent = half; const third = total / 3;"]]);
assert.deepEqual(afterRegex("const ratio = (a + b) / items[0] / 'x'.length; $(el).text(ratio / 2);"), [['text-write', "const ratio = (a + b) / items[0] / 'x'.length; $(el).text(ratio / 2);"]]);
// A division after "++" or after a property with a keyword's name does not
// start a pattern, so a comment with a "/" in it stays a comment.
assert.deepEqual(afterRegex("const step = index++ / 2; // a / el.textContent = step;"), []);
assert.deepEqual(afterRegex("const part = range.in / 2; // a / el.innerHTML = part;"), []);
// A comment after a pattern is still a comment.
assert.deepEqual(afterRegex("const ok = /x/.test(name); // el.textContent = name;"), []);

// A call that is open at the end of the script has no argument to read.
assert.deepEqual(afterRegex('$(el).text('), []);
// The argument of a setter can start after a comment line.
assert.deepEqual(afterRegex('$(el).html(\n  // the new value\n  value\n);'), [['markup', '$(el).html(']]);

// Only these writes block. Each other rule, and the other ways to create
// elements in the markup rule, stay advisory.
assert.deepEqual(Array.from(sandbox.findBlockingGsapBehavior("const node = document.createElement('span');\nel.insertAdjacentHTML('beforeend', '<b>x</b>');\nel.outerHTML = '<b>x</b>';\nsetTimeout(run, 100);\nbox.classList.add('on');\nel.style.color = 'red';\nconst body = await response.text();")), []);
// A script the count already flags names a jQuery write in its guidance.
assert.deepEqual(Array.from(sandbox.describeUnapprovedGsapScript('$(el).text(value);\n$(el).html(value);'), (entry) => entry.id), ['markup', 'text-write']);

// A one-time gsap.set with values read from the page: no motion.
const staticMask = `/*
 * Progress Bar SVG Mask
 */
document.querySelectorAll('[progress-track]').forEach(track => {
  const fill = track.querySelector('[progress-fill]');
  if (!fill) return;
  const bg = getComputedStyle(track);
  gsap.set(fill, {
    maskImage: bg.backgroundImage,
    WebkitMaskImage: bg.backgroundImage,
    maskSize: bg.backgroundSize,
    WebkitMaskSize: bg.backgroundSize,
    maskRepeat: 'repeat-x',
    WebkitMaskRepeat: 'repeat-x'
  });
});`;
const staticResult = run(staticMask);
assert.equal(staticResult.passed, false);
assert.deepEqual(ids(staticResult), ['static-style']);
assert.match(mixed(staticResult)[0].guidance[0].fix, /Custom properties/);
// Comment lines are never quoted back as the offending line.
assert.equal(mixed(staticResult)[0].guidance[0].line, 'gsap.set(fill, {');

// The same set inside a resize listener can run again, so it is not a static
// style and must not get the "no script is needed" advice.
const responsiveMask = `function applyMask() {
  document.querySelectorAll('[progress-track]').forEach(track => {
    const fill = track.querySelector('[progress-fill]');
    const bg = getComputedStyle(track);
    gsap.set(fill, {
      maskImage: bg.backgroundImage,
      maskSize: bg.backgroundSize,
      maskRepeat: 'repeat-x'
    });
  });
}
applyMask();
window.addEventListener('resize', applyMask);`;
const responsiveResult = run(responsiveMask);
assert.equal(responsiveResult.passed, false);
assert.deepEqual(ids(responsiveResult), ['unrecognized']);
// A set that waits for the page to load still runs once.
const onLoad = sandbox.describeUnapprovedGsapScript(`document.addEventListener('DOMContentLoaded', () => {
  const bg = getComputedStyle(track);
  gsap.set(fill, { maskImage: bg.backgroundImage });
});`);
assert.deepEqual(Array.from(onLoad, (entry) => entry.id), ['static-style']);
for (const rerun of ["gsap.ticker.add(update);", "new ResizeObserver(update).observe(el);", "window.matchMedia('(min-width: 992px)').addEventListener('change', update);", "el.onpointermove = update;"]) {
  const result = sandbox.describeUnapprovedGsapScript(`gsap.set(fill, { maskImage: bg.backgroundImage });\n${rerun}`);
  assert.deepEqual(Array.from(result, (entry) => entry.id), ['unrecognized'], rerun);
}

// Several kinds of non-GSAP work: one entry per kind, in a fixed order, capped.
const menu = `document.addEventListener('DOMContentLoaded', () => {
  const panel = document.querySelector('[data-panel]');
  const toggle = document.querySelector('[data-toggle]');
  const saved = panel.getAttribute('style');
  toggle.addEventListener('mouseenter', () => {
    toggle.setAttribute('aria-expanded', 'true');
    panel.classList.add('is-open');
    gsap.to(panel, { height: 240, duration: 0.4 });
  });
  toggle.addEventListener('mouseleave', () => {
    panel.setAttribute('style', saved);
    setTimeout(() => panel.removeAttribute('data-open'), 150);
    panel.textContent = '';
    panel.innerHTML = '<span></span>';
  });
});`;
const menuResult = run(menu);
assert.equal(menuResult.passed, false);
const menuIds = ids(menuResult);
assert.equal(menuIds.length, 4, 'guidance is capped');
assert.deepEqual(menuIds, ['markup', 'timer', 'text-write', 'style-write']);
for (const entry of mixed(menuResult)[0].guidance) {
  assert.ok(entry.reason && entry.fix, 'every entry has a reason and a fix');
  assert.ok(entry.line.length <= 143, 'quoted line is bounded');
}

// Code the rules do not name still gets a usable fallback.
const direct = sandbox.describeUnapprovedGsapScript('const x = somethingUnusual(a, b);\nconst y = other(x);');
assert.deepEqual(Array.from(direct, (entry) => entry.id), ['unrecognized']);
assert.equal(direct[0].line, undefined);

// Comments are not code: a block comment whose lines do not start with "*",
// an inline block comment, and a line comment never produce guidance or a quote.
const commented = sandbox.describeUnapprovedGsapScript(`/*
  The old version called fetch('/old-endpoint') and used setTimeout(run, 100).
  el.innerHTML = '<b>removed</b>';
*/
// localStorage.setItem('seen', '1');
const el = document.querySelector('.counter'); /* el.style.color = 'red'; */
el.textContent = 'done';`);
assert.deepEqual(Array.from(commented, (entry) => entry.id), ['text-write']);
assert.equal(commented[0].line, "el.textContent = 'done';");
// Code after a comment that closes mid-line is still read.
const afterClose = sandbox.describeUnapprovedGsapScript(`/* note
   continues */ setTimeout(run, 100);`);
assert.deepEqual(Array.from(afterClose, (entry) => [entry.id, entry.line]), [['timer', 'setTimeout(run, 100);']]);

// A trailing line comment is not code, and "//" inside a string is not a comment.
const trailing = sandbox.describeUnapprovedGsapScript(`const tween = gsap.to(box, { x: 100 }); // was: setTimeout(run, 100)
const docs = 'https://example.com/docs'; // el.innerHTML = '<b>x</b>'
box.classList.add('is-ready'); // fetch('/old')`);
assert.deepEqual(Array.from(trailing, (entry) => [entry.id, entry.line]), [['class-change', "box.classList.add('is-ready');"]]);
const inString = sandbox.describeUnapprovedGsapScript(`const note = "/* not a comment */ // still a string";
el.textContent = note;`);
assert.deepEqual(Array.from(inString, (entry) => [entry.id, entry.line]), [['text-write', 'el.textContent = note;']]);

// Words inside a string or template literal are text, not code: they never
// produce guidance. The line is still quoted as written when real code on it matches.
const literalText = sandbox.describeUnapprovedGsapScript(`const help = "Call fetch('/api') or setTimeout(run, 100) to refresh";
const example = \`el.innerHTML = '<b>x</b>'; localStorage.clear()\`;
label.textContent = "uses classList.add('x') and location";`);
assert.deepEqual(Array.from(literalText, (entry) => [entry.id, entry.line]), [
  ['text-write', 'label.textContent = "uses classList.add(\'x\') and location";']
]);
// Code inside a template interpolation runs, so it is still read as code; the
// text around it is not.
const interpolation = sandbox.describeUnapprovedGsapScript("const label = `fetch is not called here ${box.classList.add('on')} nor setTimeout`;\nconst nested = `${items.map((item) => `${item.name}`).join(', ')} localStorage`;");
assert.deepEqual(Array.from(interpolation, (entry) => entry.id), ['class-change']);

// Short identifier-like arguments are still read: the style attribute is a style write.
const styleAttribute = sandbox.describeUnapprovedGsapScript("el.setAttribute('style', saved);\nel.setAttribute('aria-expanded', 'true');");
assert.deepEqual(Array.from(styleAttribute, (entry) => entry.id), ['style-write', 'attribute-write']);

// Reading a property is not writing it: only an assignment or a call counts.
const reads = sandbox.describeUnapprovedGsapScript(`const saved = el.innerHTML;
if (el.outerHTML === saved) return;
const label = el.textContent.trim();
const same = el.className === 'x' || el.style.color == 'red' || link.href !== '';`);
assert.deepEqual(Array.from(reads, (entry) => entry.id), ['unrecognized']);
const writes = sandbox.describeUnapprovedGsapScript("el.innerHTML += '<b>x</b>';");
assert.deepEqual(Array.from(writes, (entry) => entry.id), ['markup']);

// A script that only reads the page address is not told that it changes it.
const addressRead = run(`gsap.from('.material-card', { opacity: 0, y: 16, stagger: 0.05 });
const initialFilters = new URLSearchParams(location.search);
const keyword = (initialFilters.get('q') || '').toLowerCase();
const active = initialFilters.getAll('filter');
const cards = document.querySelectorAll('.material-card');
const inputs = document.querySelectorAll('[data-filter]');
function matches(card) {
  const name = card.getAttribute('data-name').toLowerCase();
  const tags = card.getAttribute('data-tags').split(',');
  return name.includes(keyword) && active.every((tag) => tags.includes(tag));
}
function apply() {
  cards.forEach((card) => {
    card.hidden = !matches(card);
  });
}
inputs.forEach((input) => {
  input.checked = active.includes(input.value);
  input.addEventListener('change', apply);
});
apply();`);
assert.equal(addressRead.passed, false, 'a filter script that reads the page address stays flagged');
assert.deepEqual(ids(addressRead), ['url-read']);
const [urlRead] = mixed(addressRead)[0].guidance;
assert.equal(urlRead.reason, 'It reads the page address.');
assert.equal(urlRead.line, 'const initialFilters = new URLSearchParams(location.search);');
const urlIds = (script) => Array.from(sandbox.describeUnapprovedGsapScript(script), (entry) => entry.id);
assert.deepEqual(urlIds("if (window.location.pathname === '/materials' || location.hash == '#a') start();"), ['url-read']);
// A write to the page address, a link or a source is still a write.
for (const write of [
  "window.location.href = '/thanks';",
  "location = '/thanks';",
  "location.hash += 'x';",
  "location.assign('/thanks');",
  'document.location.replace(next);',
  'location.reload();',
  'link.href = next;'
]) {
  assert.deepEqual(urlIds(write), ['url-write'], write);
}
// A script that does both gets both entries.
assert.deepEqual(urlIds("const next = '/sample' + location.search;\nlocation.href = next;"), ['url-write', 'url-read']);

// Scripts that pass carry no guidance.
const valid = run(`gsap.to('.hero', { opacity: 1, duration: 1 });`);
assert.equal(valid.passed, true);
assert.equal(valid.details.flaggedCode.length, 0);

console.log('gsap guidance: ok');
