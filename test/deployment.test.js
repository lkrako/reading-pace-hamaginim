import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parse } from 'yaml';

const workflow = parse(fs.readFileSync(new URL('../.github/workflows/ci-deploy.yml', import.meta.url), 'utf8'));
const config = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));

test('production deploy requires lint and all tests, and only runs on main outside pull requests', () => {
  assert.deepEqual(workflow.jobs.deploy.needs, ['lint', 'test']);
  assert.equal(workflow.jobs.deploy.if, "github.ref == 'refs/heads/main' && github.event_name != 'pull_request'");
  assert.deepEqual(workflow.on.push.branches, ['main']);
  assert.ok(Object.hasOwn(workflow.on, 'pull_request'));
  assert.equal(workflow.jobs.lint.steps.at(-1).run, 'npm run lint');
  assert.equal(workflow.jobs.test.steps.at(-1).run, 'npm test');
  assert.deepEqual(workflow.jobs.test.strategy.matrix.node, ['22', '26']);
  for (const job of Object.values(workflow.jobs)) {
    assert.notEqual(job['continue-on-error'], true);
    for (const step of job.steps) assert.notEqual(step['continue-on-error'], true);
  }
});

test('deploy uses the built artifact, checks main freshness, and keeps credentials out of checks', () => {
  const steps = workflow.jobs.deploy.steps;
  const build = steps.findIndex((s) => s.run?.includes('vercel build --prod'));
  const freshness = steps.findIndex((s) => s.name?.includes('latest main commit'));
  const deploy = steps.findIndex((s) => s.run?.includes('vercel deploy --prebuilt --prod'));
  assert.ok(build >= 0 && freshness > build && deploy > freshness);
  assert.match(steps[freshness].run, /test "\$latest_sha" = "\$GITHUB_SHA"/);
  assert.doesNotMatch(JSON.stringify([workflow.jobs.lint, workflow.jobs.test]), /secrets\.|VERCEL_TOKEN/);
  assert.equal(workflow.permissions.contents, 'read');
  assert.equal(workflow.concurrency['cancel-in-progress'], false);
  for (const job of Object.values(workflow.jobs)) {
    for (const step of job.steps.filter((s) => s.uses)) assert.match(step.uses, /@[a-f0-9]{40}$/);
  }
});

test('automatic Vercel Git deployment cannot bypass Actions; application routing remains intact', () => {
  assert.equal(config.git.deploymentEnabled, false);
  assert.equal(config.outputDirectory, 'public');
  assert.ok(config.rewrites.some((r) => r.source === '/api/:path*'));
  assert.ok(config.rewrites.some((r) => r.source === '/p/:token'));
  assert.equal(config.crons.length, 3);
});
