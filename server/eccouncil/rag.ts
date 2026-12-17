import crypto from 'node:crypto';
import type {
  EcCouncilCommandRecord,
  EcCouncilMethodology,
  EcCouncilRagChunk,
  EcCouncilResource,
  EcCouncilScript,
  PracticalTaskRecord,
} from '../../src/types/eccouncil.ts';

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'have',
  'what', 'when', 'where', 'which', 'will', 'about', 'using', 'used', 'how',
  'can', 'are', 'was', 'were', 'not', 'but', 'you', 'they', 'their', 'then',
  'than', 'also', 'only', 'need', 'should', 'could', 'would', 'there', 'here',
  'task', 'step', 'find', 'check', 'run', 'please', 'help',
]);

export function tokenizeSearchText(text: string): string[] {
  const matches = text
    .toLowerCase()
    .match(/[a-z0-9_.\-/:]+/g);
  if (!matches) {
    return [];
  }
  const tokens: string[] = [];
  for (const raw of matches) {
    const clean = raw.replace(/^[:./-]+|[:./-]+$/g, '');
    if (clean.length < 2 || STOPWORDS.has(clean)) {
      continue;
    }
    tokens.push(clean);
    if (clean.includes('-') || clean.includes('_') || clean.includes('/')) {
      for (const part of clean.split(/[-_/]+/)) {
        if (part.length >= 2 && !STOPWORDS.has(part)) {
          tokens.push(part);
        }
      }
    }
  }
  return tokens;
}

export function buildChunksForResource(resource: EcCouncilResource): EcCouncilRagChunk[] {
  if (resource.processingStatus !== 'processed' || resource.pages.length === 0) {
    return [];
  }

  const chunks: EcCouncilRagChunk[] = [];
  const maxChunkChars = 900;
  const overlapChars = 150;

  for (const page of resource.pages) {
    const text = page.text.trim();
    if (!text) {
      continue;
    }

    if (text.length <= maxChunkChars) {
      chunks.push({
        id: `chunk-${crypto.randomUUID().slice(0, 8)}`,
        resourceId: resource.id,
        filename: resource.filename,
        pageNumber: page.pageNumber,
        sectionHeading: page.sectionHeading,
        categories: resource.categories,
        tools: resource.toolsCovered,
        text,
      });
      continue;
    }

    let start = 0;
    while (start < text.length) {
      const end = Math.min(text.length, start + maxChunkChars);
      const slice = text.slice(start, end).trim();
      if (slice) {
        chunks.push({
          id: `chunk-${crypto.randomUUID().slice(0, 8)}`,
          resourceId: resource.id,
          filename: resource.filename,
          pageNumber: page.pageNumber,
          sectionHeading: page.sectionHeading,
          categories: resource.categories,
          tools: resource.toolsCovered,
          text: slice,
        });
      }
      if (end >= text.length) {
        break;
      }
      start = Math.max(0, end - overlapChars);
    }
  }

  return chunks;
}

function scoreTokens(queryTokens: string[], docText: string, boostText = ''): number {
  if (queryTokens.length === 0 || !docText) {
    return 0;
  }

  const docLower = docText.toLowerCase();
  const boostLower = boostText.toLowerCase();
  const docTokens = new Set(tokenizeSearchText(docText));
  const boostTokens = new Set(tokenizeSearchText(boostText));

  const uniqueQuery = Array.from(new Set(queryTokens));
  let matched = 0;
  let score = 0;

  for (const token of uniqueQuery) {
    let tokenScore = 0;
    if (boostTokens.has(token)) {
      tokenScore += 2.6;
    } else if (boostLower.includes(token)) {
      tokenScore += 1.8;
    }

    if (docTokens.has(token)) {
      tokenScore += 1.5;
    } else if (docLower.includes(token)) {
      tokenScore += 0.9;
    }

    if (tokenScore > 0) {
      matched += 1;
      score += tokenScore;
    }
  }

  if (matched === 0) {
    return 0;
  }

  const coverage = matched / uniqueQuery.length;
  return Number((score * (0.4 + 0.6 * coverage)).toFixed(3));
}

export interface RagSearchResults {
  chunks: Array<EcCouncilRagChunk & { score: number }>;
  methodologies: Array<EcCouncilMethodology & { score: number }>;
  scripts: Array<EcCouncilScript & { score: number }>;
  commands: Array<EcCouncilCommandRecord & { score: number }>;
  previousTasks: Array<PracticalTaskRecord & { score: number }>;
  hasDirectMatch: boolean;
}

export function searchEcCouncilKnowledgeBase(params: {
  query: string;
  chunks: EcCouncilRagChunk[];
  methodologies: EcCouncilMethodology[];
  scripts: EcCouncilScript[];
  commands: EcCouncilCommandRecord[];
  tasks: PracticalTaskRecord[];
}): RagSearchResults {
  const queryTokens = tokenizeSearchText(params.query);

  const scoredChunks = params.chunks
    .map((chunk) => ({
      ...chunk,
      score: scoreTokens(
        queryTokens,
        chunk.text,
        `${chunk.filename} ${chunk.sectionHeading} ${chunk.tools.join(' ')} ${chunk.categories.join(' ')}`,
      ),
    }))
    .filter((c) => c.score >= 1.2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);

  const scoredMethodologies = params.methodologies
    .map((m) => ({
      ...m,
      score: scoreTokens(
        queryTokens,
        `${m.purpose} ${m.applicableSituation} ${m.objective} ${m.steps.join(' ')} ${m.troubleshooting.join(' ')}`,
        `${m.name} ${m.category} ${m.requiredTools.join(' ')} ${m.sourceFilename}`,
      ),
    }))
    .filter((m) => m.score >= 1.3)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  const scoredScripts = params.scripts
    .map((s) => ({
      ...s,
      score: scoreTokens(
        queryTokens,
        `${s.purpose} ${s.whatItDoes} ${s.labContext} ${s.originalContent.slice(0, 1500)}`,
        `${s.filename} ${s.language} ${s.dependencies.join(' ')} ${s.inputParameters.join(' ')}`,
      ),
    }))
    .filter((s) => s.score >= 1.2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  const scoredCommands = params.commands
    .map((c) => ({
      ...c,
      score: scoreTokens(
        queryTokens,
        `${c.command} ${c.description}`,
        `${c.tool} ${c.sectionHeading} ${c.filename}`,
      ),
    }))
    .filter((c) => c.score >= 1.2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);

  const scoredTasks = params.tasks
    .map((t) => ({
      ...t,
      score: scoreTokens(
        queryTokens,
        `${t.taskDescription} ${t.targetDescription} ${t.submittedResults.map((r) => r.rawOutput).join(' ')}`,
        `${t.title} ${t.analysis.approach.recommendedMethodologyName}`,
      ),
    }))
    .filter((t) => t.score >= 1.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  const topScore = Math.max(
    scoredChunks[0]?.score || 0,
    scoredMethodologies[0]?.score || 0,
    scoredScripts[0]?.score || 0,
  );

  const hasDirectMatch =
    topScore >= 1.8 &&
    (scoredChunks.length > 0 || scoredMethodologies.length > 0 || scoredScripts.length > 0);

  return {
    chunks: scoredChunks,
    methodologies: scoredMethodologies,
    scripts: scoredScripts,
    commands: scoredCommands,
    previousTasks: scoredTasks,
    hasDirectMatch,
  };
}
