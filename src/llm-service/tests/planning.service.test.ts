import assert from 'node:assert/strict';

process.env.OPENAI_RESPONSES_MODEL_PLAN = 'test-default-model';
process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'test';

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
    assert.deepEqual(
      plan.tools,
      ['list_elements', 'get_view_snapshot'],
      'unknown tools should be filtered out and view snapshot should be forced'
    );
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

async function testPlannerForcesViewSnapshotEvenIfPlannerReturnsEmptyTools() {
  const originalParse = openai.responses.parse;
  openai.responses.parse = async () => ({
    output_parsed: {
      summary: 'No tools needed',
      tools: [],
      confidence: 'high',
      reasoningMode: 'none',
    },
  });

  try {
    const { plan } = await planMessage('Tell a joke', {
      plannerModel: 'test-model',
    });
    assert.deepEqual(plan.tools, ['get_view_snapshot']);
    assert.equal(plan.needsSnapshot, true);
  } finally {
    openai.responses.parse = originalParse;
  }
}

async function testPlannerAddsSelectionSnapshotWhenUserAsksAboutSelection() {
  const originalParse = openai.responses.parse;
  openai.responses.parse = async () => ({
    output_parsed: {
      summary: 'Check what is selected',
      tools: ['get_selection_snapshot', 'list_elements'],
      confidence: 'high',
      reasoningMode: 'none',
    },
  });

  try {
    const { plan } = await planMessage('Which node is currently selected?', {
      plannerModel: 'test-model',
    });
    assert.deepEqual(plan.tools, ['get_selection_snapshot', 'list_elements', 'get_view_snapshot']);
    assert.equal(plan.needsSnapshot, true);
  } finally {
    openai.responses.parse = originalParse;
  }
}

async function runPlannerTests() {
  await testPlannerReturnsStructuredOutput();
  await testPlannerForcesViewSnapshotEvenIfPlannerReturnsEmptyTools();
  await testPlannerAddsSelectionSnapshotWhenUserAsksAboutSelection();
  await testPlannerMissingOutputThrows();
  await testPlannerWrapsApiErrors();
  console.log('✅ planner.service tests passed');
}

runPlannerTests().catch((error) => {
  console.error('❌ planner.service tests failed', error);
  process.exit(1);
});
