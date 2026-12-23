import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GradingRubric, rubricHashId } from '../src/components/marketplace/GradingRubric';
import { createRubricAgentTools } from '../src/components/marketplace/gradingRubricAgentTools';
import { RUBRIC_MARKDOWN_URL, rubricMarkdown } from '../src/components/marketplace/gradingRubricMarkdown';
import { RUBRIC_GROUPS, RUBRIC_LEVELS, rubricCriterionIds } from '../src/components/marketplace/gradingRubricContent';

const count = (html: string, part: string) => html.split(part).length - 1;

test('rubric content has ten criteria with unique ids and three levels each', () => {
  const ids = rubricCriterionIds();
  assert.equal(ids.length, 10);
  assert.equal(new Set(ids).size, 10);
  for (const group of RUBRIC_GROUPS) {
    for (const criterion of group.criteria) {
      for (const level of RUBRIC_LEVELS) {
        assert.ok(criterion.levels[level.key].length > 0, `${criterion.id} ${level.key}`);
      }
    }
  }
  assert.deepEqual(RUBRIC_LEVELS.filter((level) => level.standard).map((level) => level.key), ['good']);
});

test('rubric text has the corrected words and current guideline links', () => {
  const text = JSON.stringify(RUBRIC_GROUPS);
  assert.ok(!text.includes('Gesalt'));
  assert.ok(!text.includes('pagespeed insights'));
  assert.ok(!text.includes('submission_content-tab-item'));
  assert.ok(!/[<>]/.test(text), 'no markup in a text run');
  assert.ok(text.includes('https://webflow.com/templates/submission-guidelines#design-systems-07'));
  assert.ok(text.includes('https://webflow.com/templates/submission-guidelines#layout-and-content'));
});

test('server render shows every criterion with its id and marks Good as the standard', () => {
  const html = renderToStaticMarkup(<GradingRubric />);
  assert.ok(!/<style>[^<]*&(quot|gt|amp|#x27);/.test(html), 'style text is not escaped');
  for (const id of rubricCriterionIds()) assert.ok(html.includes(`<section class="grubric-crit" id="${id}"`), id);
  // One tag in the header and one per criterion.
  assert.equal(count(html, '<span class="grubric-tag">The standard</span>'), 11);
  assert.equal(count(html, '<h1>'), 1);
  assert.ok(html.includes('https://webflow.com/templates/featured'));
  assert.ok(!html.includes('Linked criterion'));
});

test('heading, levels and examples can be turned off', () => {
  const html = renderToStaticMarkup(<GradingRubric heading="  " showLevels={false} showExamples={false} />);
  assert.equal(count(html, '<h1>'), 0);
  assert.ok(!html.includes('grubric-hero"'));
  assert.ok(!html.includes('https://webflow.com/templates/featured'));
  assert.equal(count(html, '<span class="grubric-tag">The standard</span>'), 10);
});

test('rubricHashId accepts only a criterion id', () => {
  assert.equal(rubricHashId('#typography'), 'typography');
  assert.equal(rubricHashId('site-optimization'), 'site-optimization');
  assert.equal(rubricHashId('#required-pages'), null);
  assert.equal(rubricHashId('#%E0%A4%A'), null);
  assert.equal(rubricHashId(''), null);
});

test('rubric as Markdown: full document, one criterion, and the agent tool', async () => {
  const full = rubricMarkdown();
  assert.ok(full.startsWith('# Webflow template grading rubric\n'));
  assert.equal(full.match(/^### .+ \[[a-z-]+\]$/gm)?.length, 10);
  assert.equal(full.match(/^\*\*Good \(the standard\)\*\*$/gm)?.length, 10);
  assert.ok(full.includes('[PageSpeed Insights](https://pagespeed.web.dev/)'));
  assert.ok(!/<\/?(a|br|p)\b/i.test(full));

  const one = rubricMarkdown('typography');
  assert.ok(one.includes('## Typography [typography]'));
  assert.ok(!one.includes('[accessibility]'));

  const [tool] = createRubricAgentTools();
  assert.equal(tool.name, 'get_template_grading_rubric');
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.equal(await tool.execute({}), full);
  assert.equal(await tool.execute({ criterion: 'typography' }), one);
  await assert.rejects(() => tool.execute({ criterion: 'nope' }), /Unknown criterion/);
});

test('the Markdown link follows the markdownUrl prop', () => {
  assert.ok(renderToStaticMarkup(<GradingRubric />).includes(`href="${RUBRIC_MARKDOWN_URL}"`));
  const html = renderToStaticMarkup(<GradingRubric markdownUrl="" />);
  assert.ok(html.includes('Copy as Markdown'));
  assert.ok(!html.includes('View as Markdown'));
});
