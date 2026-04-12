import { Injectable } from '@nestjs/common';
import {
  WorkflowSelectionInput,
  WorkflowSelectionResult,
} from './workflow-engine.types';

@Injectable()
export class WorkflowResolverService {
  resolve(input: WorkflowSelectionInput): WorkflowSelectionResult {
    const workflows = [...(input.workflows || [])].sort(
      (a, b) => a.priority - b.priority,
    );

    if (!workflows.length) {
      return { workflow: null, reason: 'none' };
    }

    if (input.currentWorkflowId) {
      const current = workflows.find(
        (workflow) => workflow.id === input.currentWorkflowId,
      );
      if (current) {
        return { workflow: current, reason: 'current' };
      }
    }

    const intentMatches = workflows.filter((workflow) => {
      if (!workflow.triggerIntents?.length) {
        return false;
      }
      const intents = workflow.triggerIntents.map((value) =>
        String(value).toUpperCase(),
      );
      return intents.includes(String(input.intent).toUpperCase());
    });

    if (intentMatches.length === 1) {
      return { workflow: intentMatches[0], reason: 'intent-match' };
    }

    if (intentMatches.length > 1) {
      const message = this.normalizeText(input.latestUserMessage);
      const scored = intentMatches
        .map((workflow) => ({
          workflow,
          score: this.matchKeywordScore(
            message,
            workflow.triggerKeywords || [],
          ),
        }))
        .sort(
          (a, b) =>
            b.score - a.score || a.workflow.priority - b.workflow.priority,
        );

      if (scored[0]?.score > 0) {
        return { workflow: scored[0].workflow, reason: 'keyword-match' };
      }

      return {
        workflow: scored[0]?.workflow || intentMatches[0],
        reason: 'intent-match',
      };
    }

    const message = this.normalizeText(input.latestUserMessage);
    const keywordMatched = workflows
      .map((workflow) => ({
        workflow,
        score: this.matchKeywordScore(message, workflow.triggerKeywords || []),
      }))
      .sort(
        (a, b) =>
          b.score - a.score || a.workflow.priority - b.workflow.priority,
      )
      .find((candidate) => candidate.score > 0);

    if (keywordMatched) {
      return { workflow: keywordMatched.workflow, reason: 'keyword-match' };
    }

    return { workflow: workflows[0], reason: 'fallback' };
  }

  private matchKeywordScore(message: string, keywords: string[]): number {
    if (!message || !keywords.length) {
      return 0;
    }

    const normalizedKeywords = keywords
      .map((keyword) => this.normalizeText(keyword))
      .filter(Boolean);

    return normalizedKeywords.reduce((score, keyword) => {
      if (!keyword) return score;
      if (message === keyword) return score + 3;
      if (message.includes(keyword)) return score + 2;
      return score;
    }, 0);
  }

  private normalizeText(value: string): string {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
}
