import { describe, it, expect, beforeEach } from 'vitest';
import { integrationRegistry } from '../../src/workspace/registry';
import { WorkflowEngine, workflowEngine } from '../../src/workflow/engine';
import { WorkflowPersistenceStore } from '../../src/workflow/persistence';
import { WorkflowDefinition } from '../../src/workflow/types';

describe('Step 10 & 11 — Production Reality & Security Adversarial Suite', () => {
  beforeEach(() => {
    // Setup test environment
  });

  it('Test 1 — Unauthenticated External Integrations Report NEEDS_AUTH and Fail Closed', async () => {
    const emailRes = await integrationRegistry.executeCapability('int_email', 'email.read', { id: 'm1' });
    expect(emailRes.status).toBe('BLOCKED');
    expect(emailRes.error).toContain('INTEGRATION_UNAVAILABLE');
    expect(emailRes.error).toContain('NEEDS_AUTH');
  });

  it('Test 2 — Generated Natural-Language Workflows Default to DRAFT and Block Direct Execution', async () => {
    const proposal = workflowEngine.proposeGeneratedWorkflow(
      'Clean Temp Files',
      'Deletes temp files in sandbox',
      [
        { stepId: 's1', name: 'Read Temp', capabilityId: 'filesystem.read', parameters: { path: '.' }, riskLevel: 'LOW', requiresHumanApproval: false, expectedOutcome: 'List files' },
      ]
    );

    expect(proposal.trustState).toBe('DRAFT');

    // Attempting to execute a DRAFT workflow fails closed!
    await expect(workflowEngine.executeWorkflow(proposal.workflowId)).rejects.toThrow('WORKFLOW_BLOCKED');
  });

  it('Test 3 — Active Workflow Version Immutability Prevents In-Place Payload Mutation', () => {
    const activeWorkflow: WorkflowDefinition = {
      workflowId: 'wf_immutable_test',
      name: 'Immutable Test Routine',
      version: '1.0.0',
      description: 'Active immutable routine',
      triggerType: 'MANUAL',
      budget: { maxRuntimeMs: 30000, maxActions: 10, maxRetries: 1, maxLoopCycles: 1 },
      trustState: 'ACTIVE',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      steps: [],
    };

    workflowEngine.registerWorkflow(activeWorkflow);

    // Attempting to overwrite an active version throws WORKFLOW_IMMUTABLE
    expect(() => workflowEngine.registerWorkflow(activeWorkflow)).toThrow('WORKFLOW_IMMUTABLE');
  });

  it('Test 4 — Workflow Persistence Store Persists State across Restart', async () => {
    // Other adversarial suites can register deliberately invalid dependencies.
    // Export a clean store and import into a distinct instance, as on restart.
    const original = new WorkflowPersistenceStore();
    new WorkflowEngine(original);
    const durableState = original.exportDurableState();
    expect(durableState).toContain('wf_invoice_cleanup');

    const restarted = new WorkflowPersistenceStore();
    restarted.recoverFromState(durableState);
    const recovered = restarted.getWorkflow('wf_invoice_cleanup');
    expect(recovered?.name).toBe('Invoice Cleanup & Archive Routine');
    expect(recovered?.steps[1].dependsOnStepIds).toEqual(['step_1']);
    expect(recovered?.trustState).toBe('REVIEW_REQUIRED');
    await expect(new WorkflowEngine(restarted).executeWorkflow('wf_invoice_cleanup')).rejects.toThrow('WORKFLOW_BLOCKED');
  });

  it('rejects invalid dependency order atomically without replacing existing state', () => {
    const original = new WorkflowPersistenceStore();
    new WorkflowEngine(original);
    const valid = original.getWorkflow('wf_invoice_cleanup')!;
    original.saveWorkflow({ ...valid, workflowId: 'invalid-order', steps: [...valid.steps].reverse() });
    const restarted = new WorkflowPersistenceStore();
    restarted.saveWorkflow({ ...valid, workflowId: 'existing' });
    expect(() => restarted.recoverFromState(original.exportDurableState())).toThrow('Invalid dependency order');
    expect(restarted.getWorkflow('wf_invoice_cleanup')).toBeUndefined();
    expect(restarted.getWorkflow('invalid-order')).toBeUndefined();
    expect(restarted.getWorkflow('existing')).toEqual({ ...valid, workflowId: 'existing' });
  });
});
