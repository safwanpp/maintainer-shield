/** GitHub Action entry point. Read-only for now: it logs the verdict (applying it is roadmap #4). */
import * as core from '@actions/core';
import { context, getOctokit } from '@actions/github';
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
  core.info(buildMaintainerSummary(evaluate(contribution, config)));
}

run().catch((e) => core.setFailed(e instanceof Error ? e.message : String(e)));
