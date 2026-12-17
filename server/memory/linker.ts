import type {
  KnowledgeMemoryRecord,
  MemoryCategoryFolder,
  MemoryConflictNotice,
  MemoryLink,
  MemoryProvenanceType,
} from '../../src/types/memory.ts';
import type { EcCouncilPersistedData } from '../eccouncil/store.ts';
import { tokenizeSearchText } from '../eccouncil/rag.ts';

function jaccardAndOverlap(aTokens: string[], bTokens: string[]): {
  score: number;
  shared: string[];
} {
  if (aTokens.length === 0 || bTokens.length === 0) {
    return { score: 0, shared: [] };
  }
  const setA = new Set(aTokens);
  const setB = new Set(bTokens);
  const shared: string[] = [];
  for (const token of setA) {
    if (setB.has(token)) {
      shared.push(token);
    }
  }
  if (shared.length === 0) {
    return { score: 0, shared: [] };
  }
  const unionSize = new Set([...setA, ...setB]).size;
  return {
    score: Number((shared.length / Math.max(1, unionSize)).toFixed(3)),
    shared,
  };
}

function detectPotentialConflict(
  entryA: KnowledgeMemoryRecord,
  entryB: KnowledgeMemoryRecord,
  sharedTokens: string[],
): string | null {
  if (sharedTokens.length < 3) {
    return null;
  }

  const textA = entryA.originalText;
  const textB = entryB.originalText;

  // Check conflicting numeric limits / durations / ports on the same subject
  const numsA = new Set(textA.match(/\b\d{1,5}\s*(?:hours?|mins?|minutes?|days?|attempts?|ports?|gb|mb)\b/gi) || []);
  const numsB = new Set(textB.match(/\b\d{1,5}\s*(?:hours?|mins?|minutes?|days?|attempts?|ports?|gb|mb)\b/gi) || []);
  if (numsA.size > 0 && numsB.size > 0) {
    const arrA = Array.from(numsA).map((s) => s.toLowerCase());
    const arrB = Array.from(numsB).map((s) => s.toLowerCase());
    const differs = arrA.some((x) => !arrB.includes(x)) && arrB.some((y) => !arrA.includes(y));
    if (differs) {
      return `Different numeric constraints detected on shared topic (${sharedTokens.slice(0, 4).join(', ')}): "${arrA[0]}" vs "${arrB[0]}". Both original entries are preserved for review.`;
    }
  }

  // Check direct prohibition vs permission contradiction on shared terms
  const aProhibits = /\b(not allowed|prohibited|forbidden|never use|do not use|disabled)\b/i.test(textA);
  const bAllows = /\b(allowed|permitted|required|recommended|enable|must use)\b/i.test(textB);
  const bProhibits = /\b(not allowed|prohibited|forbidden|never use|do not use|disabled)\b/i.test(textB);
  const aAllows = /\b(allowed|permitted|required|recommended|enable|must use)\b/i.test(textA);

  if ((aProhibits && bAllows) || (bProhibits && aAllows)) {
    return `Potential rule or guidance conflict detected around "${sharedTokens.slice(0, 4).join(', ')}". Both original entries remain preserved without choosing one automatically.`;
  }

  return null;
}

export function discoverMemoryLinksAndConflicts(params: {
  target: KnowledgeMemoryRecord;
  existingMemories: KnowledgeMemoryRecord[];
  ecData: EcCouncilPersistedData;
}): {
  links: MemoryLink[];
  conflicts: MemoryConflictNotice[];
} {
  const targetTokens = tokenizeSearchText(
    `${params.target.title} ${params.target.originalText} ${params.target.tags.join(' ')} ${params.target.analysis.toolsIdentified.join(' ')}`,
  );

  const links: MemoryLink[] = [];
  const conflicts: MemoryConflictNotice[] = [];
  const now = new Date().toISOString();

  // 1. Link to existing memories & detect duplicates/conflicts
  for (const other of params.existingMemories) {
    if (other.id === params.target.id) {
      continue;
    }
    const otherTokens = tokenizeSearchText(
      `${other.title} ${other.originalText} ${other.tags.join(' ')} ${other.analysis.toolsIdentified.join(' ')}`,
    );
    const { score, shared } = jaccardAndOverlap(targetTokens, otherTokens);

    if (shared.length >= 2 && score >= 0.08) {
      const isNearDuplicate = score >= 0.55;
      links.push({
        targetType: 'memory',
        targetId: other.id,
        targetTitle: other.title,
        reason: isNearDuplicate
          ? `Similar/overlapping entry linked (not merged): shared ${shared.slice(0, 5).join(', ')}`
          : `Shared concepts: ${shared.slice(0, 5).join(', ')}`,
        score,
      });

      const conflictReason = detectPotentialConflict(params.target, other, shared);
      if (conflictReason) {
        conflicts.push({
          conflictingMemoryId: other.id,
          conflictingTitle: other.title,
          conflictSummary: conflictReason,
          detectedAt: now,
        });
      }
    }
  }

  // 2. Link to EC-Council resources
  for (const res of params.ecData.resources) {
    if (res.processingStatus !== 'processed') {
      continue;
    }
    const resTokens = tokenizeSearchText(
      `${res.filename} ${res.topics.join(' ')} ${res.toolsCovered.join(' ')} ${res.categories.join(' ')}`,
    );
    const { score, shared } = jaccardAndOverlap(targetTokens, resTokens);
    if (shared.length >= 2 && score >= 0.06) {
      links.push({
        targetType: 'resource',
        targetId: res.id,
        targetTitle: res.filename,
        reason: `Matches EC-Council resource (${shared.slice(0, 4).join(', ')})`,
        score,
      });
    }
  }

  // 3. Link to Methodologies
  for (const meth of params.ecData.methodologies) {
    const methTokens = tokenizeSearchText(
      `${meth.name} ${meth.category} ${meth.requiredTools.join(' ')} ${meth.objective}`,
    );
    const { score, shared } = jaccardAndOverlap(targetTokens, methTokens);
    if (shared.length >= 2 && score >= 0.08) {
      links.push({
        targetType: 'methodology',
        targetId: meth.id,
        targetTitle: meth.name,
        reason: `Related methodology (${shared.slice(0, 4).join(', ')})`,
        score,
      });
    }
  }

  // 4. Link to Scripts
  for (const script of params.ecData.scripts) {
    const scriptTokens = tokenizeSearchText(
      `${script.filename} ${script.purpose} ${script.dependencies.join(' ')} ${script.labContext}`,
    );
    const { score, shared } = jaccardAndOverlap(targetTokens, scriptTokens);
    if (shared.length >= 2 && score >= 0.07) {
      links.push({
        targetType: 'script',
        targetId: script.id,
        targetTitle: script.filename,
        reason: `Related script (${shared.slice(0, 4).join(', ')})`,
        score,
      });
    }
  }

  // 5. Link to Previous Practical Tasks
  for (const task of params.ecData.tasks) {
    const taskTokens = tokenizeSearchText(
      `${task.title} ${task.taskDescription} ${task.analysis.approach.recommendedMethodologyName}`,
    );
    const { score, shared } = jaccardAndOverlap(targetTokens, taskTokens);
    if (shared.length >= 2 && score >= 0.08) {
      links.push({
        targetType: 'task',
        targetId: task.id,
        targetTitle: task.title,
        reason: `Related practical task (${shared.slice(0, 4).join(', ')})`,
        score,
      });
    }
  }

  links.sort((a, b) => b.score - a.score);
  return {
    links: links.slice(0, 12),
    conflicts,
  };
}

export function searchPermanentMemories(params: {
  query: string;
  memories: KnowledgeMemoryRecord[];
  categoryFilter?: MemoryCategoryFolder | 'all';
  provenanceFilter?: MemoryProvenanceType | 'all';
  verificationFilter?: 'all' | 'unverified' | 'confirmed';
}): Array<KnowledgeMemoryRecord & { score: number }> {
  const qLower = params.query.trim().toLowerCase();
  const queryTokens = tokenizeSearchText(params.query);

  const filtered = params.memories.filter((m) => {
    if (params.categoryFilter && params.categoryFilter !== 'all' && m.category !== params.categoryFilter) {
      return false;
    }
    if (
      params.provenanceFilter &&
      params.provenanceFilter !== 'all' &&
      m.provenance !== params.provenanceFilter
    ) {
      return false;
    }
    if (params.verificationFilter === 'unverified' && m.verificationLabel !== '[UNVERIFIED]') {
      return false;
    }
    if (
      params.verificationFilter === 'confirmed' &&
      m.verificationLabel !== '[USER-CONFIRMED RESULT]' &&
      m.verificationLabel !== '[OFFICIAL REFERENCE]'
    ) {
      return false;
    }
    return true;
  });

  if (!qLower) {
    return filtered.map((m) => ({ ...m, score: 1 }));
  }

  const scored: Array<KnowledgeMemoryRecord & { score: number }> = [];
  for (const mem of filtered) {
    const searchable = [
      mem.title,
      mem.description,
      mem.originalText,
      mem.analysis.mainTopic,
      mem.analysis.aiSummary,
      mem.tags.join(' '),
      mem.analysis.commandsIdentified.join(' '),
      mem.analysis.toolsIdentified.join(' '),
      mem.sourceInfo,
    ].join(' ');

    const searchableLower = searchable.toLowerCase();
    let score = 0;

    if (searchableLower.includes(qLower)) {
      score += 4;
    }

    const memTokens = new Set(tokenizeSearchText(searchable));
    const titleTokens = new Set(tokenizeSearchText(`${mem.title} ${mem.tags.join(' ')}`));
    const uniqueQ = Array.from(new Set(queryTokens));
    let hits = 0;

    for (const token of uniqueQ) {
      if (titleTokens.has(token)) {
        score += 2.5;
        hits += 1;
      } else if (memTokens.has(token)) {
        score += 1.4;
        hits += 1;
      } else if (searchableLower.includes(token)) {
        score += 0.9;
        hits += 1;
      }
    }

    if (hits > 0 && score >= 1.2) {
      scored.push({ ...mem, score: Number(score.toFixed(2)) });
    }
  }

  return scored.sort((a, b) => b.score - a.score);
}
