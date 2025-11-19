import assert from 'node:assert/strict';

process.env.OPENAI_RESPONSES_MODEL_PLAN = 'test-default-model';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { planMessage, PlannerServiceError } = require('../services/planning.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { openai } = require('../services/openai.service');

async function testPlannerReturnsStructuredOutput() {
  const originalParse = openai.responses.parse;
  openai.responses.parse = async () => ({
    output_parsed: {
      summary: 'List canvas elements',
      tools: ['list_elements', 'unknown_tool'],
      confidence: 'high',
      reasoningMode: 'medium',
    },
  });

  try {
    const { planId, plan, modelUsed, droppedTools } = await planMessage('List canvas elements', {
      plannerModel: 'test-model',
    });

    assert.ok(planId, 'planId should be returned');
    assert.equal(modelUsed, 'test-model', 'planner model override should be respected');
    assert.deepEqual(plan.tools, ['list_elements'], 'unknown tools should be filtered out');
    assert.equal(plan.reasoningMode, 'medium', 'reasoning mode should be surfaced');
    assert.deepEqual(droppedTools, ['unknown_tool'], 'dropped tools should be reported');
  } finally {
    openai.responses.parse = originalParse;
  }
}

async function testPlannerMissingOutputThrows() {
  const originalParse = openai.responses.parse;
  openai.responses.parse = async () => ({
    output_parsed: undefined,
  });

  try {
    await assert.rejects(planMessage('hi'), (err: any) => {
      if (!(err instanceof PlannerServiceError)) return false;
      return /no structured output/i.test(err.message);
    });
  } finally {
    openai.responses.parse = originalParse;
  }
}

async function testPlannerWrapsApiErrors() {
  const originalParse = openai.responses.parse;
  openai.responses.parse = async () => {
    throw new Error('boom');
  };

  try {
    await assert.rejects(planMessage('hi'), (err: any) => {
      if (!(err instanceof PlannerServiceError)) return false;
      return /boom|planner api error/i.test(err.message);
    });
  } finally {
    openai.responses.parse = originalParse;
  }
}

async function runPlannerTests() {
  await testPlannerReturnsStructuredOutput();
  await testPlannerMissingOutputThrows();
  await testPlannerWrapsApiErrors();
  console.log('✅ planner.service tests passed');
}

runPlannerTests().catch((error) => {
  console.error('❌ planner.service tests failed', error);
  process.exit(1);
});
