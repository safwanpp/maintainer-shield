/** GitHub Action entry point: logs the verdict and, unless dry_run is on, applies it. */
import * as core from '@actions/core';
import { context, getOctokit } from '@actions/github';
import { applyVerdict, describeDryRun } from './apply.js';
import { buildMaintainerSummary } from './comment.js';
import { loadConfig } from './config.js';
import { buildContribution, fetchConfigText, parseEvent } from './github.js';
import { evaluate } from './score.js';

async function run(): Promise<void> {
  const event = parseEvent(context.eventName, context.payload);
  if (!event) {
    core.notice(`Nothing to do for event "${context.eventName}" (action: ${context.payload.action ?? 'none'}).`);
    return;
  }

  const octokit = getOctokit(core.getInput('github-token', { required: true }));
  const config = loadConfig(await fetchConfigText(octokit, event, core.getInput('config-path') || '.shield.yml'));
  const contribution = await buildContribution(octokit, event, config, {
    ownRunId: context.runId,
    warn: (message) => core.warning(message),
  });

  core.info(`${event.kind} #${event.number}`);
  const result = evaluate(contribution, config);
  core.info(buildMaintainerSummary(result));
  if (config.auto_close) core.warning('auto_close is not implemented yet, so nothing will be closed.');
  if (result.skipped) return;

  if (config.dry_run) {
    core.info(describeDryRun(result, event.kind, config));
    return;
  }
  const changes = await applyVerdict(octokit, event, result, config);
  core.info(changes.length > 0 ? changes.join('\n') : 'Nothing to change.');
}

run().catch((e) => core.setFailed(e instanceof Error ? e.message : String(e)));
