import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parse } from 'yaml';

const workflow = parse(fs.readFileSync(new URL('../.github/workflows/ci-deploy-conference.yml', import.meta.url), 'utf8'));

test('conference deploy requires lint and all tests, and only runs on conference branch outside pull requests', () => {
  assert.deepEqual(workflow.jobs.deploy.needs, ['lint', 'test']);
  assert.equal(workflow.jobs.deploy.if, "github.ref == 'refs/heads/conference' && github.event_name != 'pull_request'");
  assert.deepEqual(workflow.on.push.branches, ['conference']);
  assert.equal(workflow.jobs.lint.steps.at(-1).run, 'npm run lint');
  assert.equal(workflow.jobs.test.steps.at(-1).run, 'npm test');
  assert.deepEqual(workflow.jobs.test.strategy.matrix.node, ['22', '26']);
  for (const job of Object.values(workflow.jobs)) {
    assert.notEqual(job['continue-on-error'], true);
    for (const step of job.steps) assert.notEqual(step['continue-on-error'], true);
  }
});

test('conference deploy targets VERCEL_V2_PROJECT_ID and never passes production visit-doc credentials', () => {
  const raw = JSON.stringify(workflow);
  assert.match(raw, /VERCEL_V2_PROJECT_ID/);
  assert.doesNotMatch(raw, /VISIT_DOCS_CREDENTIALS/);
  assert.doesNotMatch(JSON.stringify([workflow.jobs.lint, workflow.jobs.test]), /secrets\.|VERCEL_TOKEN/);
  assert.equal(workflow.permissions.contents, 'read');
  assert.equal(workflow.concurrency['cancel-in-progress'], false);
  for (const job of Object.values(workflow.jobs)) {
    for (const step of job.steps.filter((s) => s.uses)) assert.match(step.uses, /@[a-f0-9]{40}$/);
  }
});
