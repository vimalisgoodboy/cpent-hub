import type {
  EcCouncilRagChunk,
  EcCouncilResource,
} from '../../src/types/eccouncil.ts';
import type { EcCouncilPersistedData } from '../eccouncil/store.ts';
import type {
  HybridKnowledgeSearchHit,
  KnowledgeChunkRecord,
  KnowledgeMemoryRecord,
  MemoryCategoryFolder,
  MemoryProvenanceType,
} from '../../src/types/memory.ts';
import { tokenizeSearchText } from '../eccouncil/rag.ts';

const SEMANTIC_CONCEPT_CLUSTERS: Record<string, string[]> = {
  smb: ['smb', '445', '139', 'smbclient', 'enum4linux', 'cifs', 'netbios', 'shares', 'crackmapexec', 'nxc', 'rpcclient'],
  kerberos: ['kerberos', 'kerberoasting', 'asreproast', 'tgs', 'tgt', 'spn', 'impacket', 'getuserspns', '88', 'active', 'directory', 'ldap'],
  ldap: ['ldap', '389', '636', 'ldaps', 'ldapsearch', 'bloodhound', 'sharphound', 'domain', 'controller', 'active', 'directory'],
  web: ['http', 'https', '80', '443', '8080', 'gobuster', 'ffuf', 'dirb', 'feroxbuster', 'nikto', 'burp', 'curl', 'apache', 'nginx', 'cgi'],
  sqli: ['sqli', 'sql', 'injection', 'sqlmap', 'union', 'database', 'mysql', 'postgres', 'mssql', 'dump'],
  xss: ['xss', 'script', 'cross', 'site', 'javascript', 'cookie', 'dom', 'reflected', 'stored'],
  ssrf: ['ssrf', 'metadata', '169', '254', 'internal', 'localhost', 'proxy', 'fetch'],
  privesc: ['privesc', 'privilege', 'escalation', 'suid', 'sudo', 'linpeas', 'winpeas', 'gtfobins', 'capabilities', 'root', 'system', 'token'],
  pivot: ['pivot', 'pivoting', 'chisel', 'socks', 'proxychains', 'ligolo', 'ssh', 'tunnel', 'port', 'forward', 'subnet', 'lateral'],
  nmap: ['nmap', 'scan', 'enumeration', 'ports', 'service', 'banner', 'version', 'sc', 'sv', 'oa'],
  exploit: ['exploit', 'msfconsole', 'metasploit', 'searchsploit', 'cve', 'payload', 'reverse', 'shell', 'nc', 'netcat', 'listener'],
  password: ['password', 'hash', 'john', 'hashcat', 'hydra', 'wordlist', 'rockyou', 'crack', 'ntlm', 'credentials'],
  exam: ['cppta', 'cpent', 'ec-council', 'exam', 'proctor', 'rules', 'scope', 'report', 'flag', 'subnet', 'deadline', 'duration'],
};

const REVERSE_CONCEPT_MAP = new Map<string, string[]>();
for (const [clusterKey, members] of Object.entries(SEMANTIC_CONCEPT_CLUSTERS)) {
  for (const term of members) {
    const existing = REVERSE_CONCEPT_MAP.get(term) || [];
    existing.push(clusterKey, ...members);
    REVERSE_CONCEPT_MAP.set(term, Array.from(new Set(existing)));
  }
}

export function extractSemanticTerms(text: string): string[] {
  const baseTokens = tokenizeSearchText(text);
  const expanded = new Set<string>();
  for (const tok of baseTokens) {
    expanded.add(tok);
    const cluster = REVERSE_CONCEPT_MAP.get(tok);
    if (cluster) {
      for (const c of cluster) {
        expanded.add(c);
      }
    }
  }
  return Array.from(expanded).slice(0, 75);
}

export function buildChunkSearchMetadata(text: string): {
  tokens: string[];
  semanticTerms: string[];
} {
  const tokens = Array.from(new Set(tokenizeSearchText(text))).slice(0, 120);
  const semanticTerms = extractSemanticTerms(text).slice(0, 60);
  return { tokens, semanticTerms };
}

function buildTermFrequencyVector(terms: string[]): Map<string, number> {
  const freq = new Map<string, number>();
  for (const t of terms) {
    freq.set(t, (freq.get(t) || 0) + 1);
  }
  return freq;
}

function cosineSimilarity(vecA: Map<string, number>, vecB: Map<string, number>): number {
  if (vecA.size === 0 || vecB.size === 0) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (const [term, weightA] of vecA.entries()) {
    normA += weightA * weightA;
    const weightB = vecB.get(term);
    if (weightB) {
      dot += weightA * weightB;
    }
  }
  for (const weightB of vecB.values()) {
    normB += weightB * weightB;
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) {
    return 0;
  }
  return Number((dot / denom).toFixed(4));
}

function buildQueryVector(query: string): {
  rawLower: string;
  exactTokens: string[];
  semanticVector: Map<string, number>;
} {
  const rawLower = query.trim().toLowerCase();
  const exactTokens = Array.from(new Set(tokenizeSearchText(query)));
  const semanticTerms = extractSemanticTerms(query);
  const vec = new Map<string, number>();

  for (const t of exactTokens) {
    vec.set(t, (vec.get(t) || 0) + 2.2);
  }
  for (const s of semanticTerms) {
    if (!vec.has(s)) {
      vec.set(s, 0.85);
    }
  }

  return { rawLower, exactTokens, semanticVector: vec };
}

function computeFullTextScore(params: {
  rawLower: string;
  exactTokens: string[];
  titleLower: string;
  bodyLower: string;
  commandsLower: string;
}): number {
  if (!params.rawLower) {
    return 0;
  }
  let score = 0;

  if (params.titleLower.includes(params.rawLower)) {
    score += 4.5;
  }
  if (params.bodyLower.includes(params.rawLower)) {
    score += 4.0;
  }
  if (params.commandsLower.includes(params.rawLower)) {
    score += 4.5;
  }

  // Flag/command literal detection (e.g. --path-as-is, -sC, 10.10.20.15)
  const literals =
    params.rawLower.match(/(?:--?[a-z0-9_-]{2,}|(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?)/gi) || [];
  for (const lit of literals) {
    if (params.bodyLower.includes(lit) || params.commandsLower.includes(lit)) {
      score += 3.5;
    }
  }

  for (const tok of params.exactTokens) {
    if (params.titleLower.includes(tok)) {
      score += 2.0;
    } else if (params.commandsLower.includes(tok)) {
      score += 1.6;
    } else if (params.bodyLower.includes(tok)) {
      score += 1.1;
    }
  }

  return Number(score.toFixed(2));
}

function buildExcerpt(text: string, queryTokens: string[]): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= 280) {
    return clean;
  }
  const lower = clean.toLowerCase();
  for (const tok of queryTokens) {
    const idx = lower.indexOf(tok.toLowerCase());
    if (idx !== -1) {
      const start = Math.max(0, idx - 80);
      const end = Math.min(clean.length, idx + 220);
      return `${start > 0 ? '...' : ''}${clean.slice(start, end)}${end < clean.length ? '...' : ''}`;
    }
  }
  return `${clean.slice(0, 277)}...`;
}

export function hybridSearchKnowledge(params: {
  query: string;
  memories: KnowledgeMemoryRecord[];
  memoryChunks?: KnowledgeChunkRecord[];
  ecData?: EcCouncilPersistedData;
  categoryFilter?: MemoryCategoryFolder | 'all';
  provenanceFilter?: MemoryProvenanceType | 'all';
  verificationFilter?: 'all' | 'unverified' | 'confirmed';
  limit?: number;
}): HybridKnowledgeSearchHit[] {
  const filteredMemories = params.memories.filter((m) => {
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

  const { rawLower, exactTokens, semanticVector } = buildQueryVector(params.query);
  const maxResults = params.limit ?? 30;

  if (!rawLower) {
    return filteredMemories.slice(0, maxResults).map((mem) => ({
      recordId: mem.id,
      title: mem.title,
      sourceType: mem.recordType === 'uploaded_file' ? 'uploaded_file' : 'memory_record',
      category: mem.category,
      verificationLabel: mem.verificationLabel,
      filename: mem.originalFilename || mem.title,
      pageNumber: mem.pageCount ? 1 : null,
      sectionHeading: mem.analysis.mainTopic || mem.category,
      excerpt: buildExcerpt(mem.originalText || mem.analysis.aiSummary, []),
      sourceFilePath: mem.originalFilePath || mem.storagePath || '',
      storageBackend: mem.storageBackend,
      storageDownloadUrl: mem.storageDownloadUrl,
      score: 1,
      fullTextScore: 1,
      vectorScore: 1,
      record: mem,
    }));
  }

  const hits: HybridKnowledgeSearchHit[] = [];

  // Map chunks by recordId so uploaded files / chunked records match exact page + section!
  const chunksByRecord = new Map<string, KnowledgeChunkRecord[]>();
  for (const ch of params.memoryChunks || []) {
    const arr = chunksByRecord.get(ch.recordId) || [];
    arr.push(ch);
    chunksByRecord.set(ch.recordId, arr);
  }

  for (const mem of filteredMemories) {
    const titleLower = `${mem.title} ${mem.tags.join(' ')} ${mem.originalFilename || ''}`.toLowerCase();
    const commandsLower = [
      ...mem.analysis.commandsIdentified,
      ...mem.analysis.toolsIdentified,
      ...mem.analysis.scriptsIdentified,
    ]
      .join(' ')
      .toLowerCase();

    const relatedResourceChunks: KnowledgeChunkRecord[] = [];
    if (params.ecData && mem.recordType === 'uploaded_file') {
      const relatedSet = new Set(mem.relatedDocumentIds || []);
      for (const ch of params.ecData.chunks) {
        if (relatedSet.has(ch.resourceId)) {
          relatedResourceChunks.push({
            id: ch.id,
            recordId: mem.id,
            chunkIndex: relatedResourceChunks.length,
            pageNumber: ch.pageNumber,
            sectionHeading: ch.sectionHeading,
            sourceFilename: mem.originalFilename || mem.title,
            text: ch.text,
            tokens: [],
            semanticTerms: [],
          });
        }
      }
    }

    const recordChunks =
      (chunksByRecord.get(mem.id) || []).length > 0
        ? chunksByRecord.get(mem.id)!
        : relatedResourceChunks;

    let bestPage: number | null = mem.recordType === 'uploaded_file' ? 1 : null;
    let bestSection = mem.analysis.mainTopic || mem.category;
    let bestExcerptSource = mem.originalText || mem.analysis.aiSummary;
    let bestFullText = computeFullTextScore({
      rawLower,
      exactTokens,
      titleLower,
      bodyLower: `${mem.originalText} ${mem.analysis.aiSummary} ${mem.description}`.toLowerCase(),
      commandsLower,
    });

    const recordSemanticTerms =
      mem.semanticKeywords && mem.semanticKeywords.length > 0
        ? mem.semanticKeywords
        : extractSemanticTerms(
            `${mem.title} ${mem.originalText.slice(0, 4000)} ${mem.analysis.aiSummary} ${mem.tags.join(' ')}`,
          );
    let bestVector = cosineSimilarity(
      semanticVector,
      buildTermFrequencyVector(recordSemanticTerms),
    );

    // Check individual chunks independently to pinpoint the exact highest-scoring page & section
    let bestChunkScore = -1;
    for (const chunk of recordChunks) {
      const chunkFullText = computeFullTextScore({
        rawLower,
        exactTokens,
        titleLower: `${mem.title} ${chunk.sectionHeading}`.toLowerCase(),
        bodyLower: chunk.text.toLowerCase(),
        commandsLower,
      });
      const chunkTerms =
        chunk.semanticTerms.length > 0
          ? chunk.semanticTerms
          : extractSemanticTerms(chunk.text);
      const chunkVector = cosineSimilarity(
        semanticVector,
        buildTermFrequencyVector(chunkTerms),
      );
      const chunkTotal = chunkFullText + chunkVector * 7.5;
      if (chunkTotal > bestChunkScore) {
        bestChunkScore = chunkTotal;
        bestPage = chunk.pageNumber;
        bestSection = chunk.sectionHeading;
        bestExcerptSource = chunk.text;
        if (chunkFullText > bestFullText) {
          bestFullText = chunkFullText;
        }
        if (chunkVector > bestVector) {
          bestVector = chunkVector;
        }
      }
    }

    const experienceBoost =
      mem.verificationLabel === '[USER-CONFIRMED RESULT]'
        ? 0.9
        : mem.verificationLabel === '[OFFICIAL REFERENCE]'
          ? 0.5
          : 0;

    const combinedScore = Number(
      (bestFullText + bestVector * 7.5 + (bestFullText > 0 || bestVector >= 0.14 ? experienceBoost : 0)).toFixed(2),
    );

    if (bestFullText >= 1.1 || bestVector >= 0.15) {
      hits.push({
        recordId: mem.id,
        title: mem.title,
        sourceType: mem.recordType === 'uploaded_file' ? 'uploaded_file' : 'memory_record',
        category: mem.category,
        verificationLabel: mem.verificationLabel,
        filename: mem.originalFilename || mem.title,
        pageNumber: bestPage,
        sectionHeading: bestSection,
        excerpt: buildExcerpt(bestExcerptSource, exactTokens),
        sourceFilePath: mem.originalFilePath || mem.storagePath || '',
        storageBackend: mem.storageBackend,
        storageDownloadUrl: mem.storageDownloadUrl,
        score: combinedScore,
        fullTextScore: bestFullText,
        vectorScore: bestVector,
        record: mem,
      });
    }
  }

  // Also search EC-Council resources & chunks not yet duplicated in memories
  if (
    params.ecData &&
    (!params.categoryFilter || params.categoryFilter === 'all') &&
    (!params.provenanceFilter || params.provenanceFilter === 'all') &&
    (!params.verificationFilter || params.verificationFilter === 'all' || params.verificationFilter === 'confirmed')
  ) {
    const coveredFilenames = new Set(
      hits
        .filter((h) => h.sourceType === 'uploaded_file')
        .map((h) => h.filename.toLowerCase()),
    );

    const chunksByRes = new Map<string, EcCouncilRagChunk[]>();
    for (const chunk of params.ecData.chunks) {
      const list = chunksByRes.get(chunk.resourceId) || [];
      list.push(chunk);
      chunksByRes.set(chunk.resourceId, list);
    }

    const resMap = new Map<string, EcCouncilResource>(
      params.ecData.resources.map((r) => [r.id, r]),
    );

    for (const [resId, resChunks] of chunksByRes.entries()) {
      const res = resMap.get(resId);
      if (!res || res.processingStatus !== 'processed') {
        continue;
      }
      if (coveredFilenames.has(res.filename.toLowerCase())) {
        continue;
      }

      let bestChunk: EcCouncilRagChunk | null = null;
      let bestScore = 0;
      let bestFull = 0;
      let bestVec = 0;

      for (const ch of resChunks) {
        const full = computeFullTextScore({
          rawLower,
          exactTokens,
          titleLower: `${res.filename} ${ch.sectionHeading}`.toLowerCase(),
          bodyLower: ch.text.toLowerCase(),
          commandsLower: res.toolsCovered.join(' ').toLowerCase(),
        });
        const vec = cosineSimilarity(
          semanticVector,
          buildTermFrequencyVector(extractSemanticTerms(`${res.filename} ${ch.text}`)),
        );
        const total = full + vec * 7.5;
        if (total > bestScore) {
          bestScore = total;
          bestFull = full;
          bestVec = vec;
          bestChunk = ch;
        }
      }

      if (bestChunk && (bestFull >= 1.1 || bestVec >= 0.16)) {
        hits.push({
          recordId: res.id,
          title: res.filename,
          sourceType: 'ec_resource',
          category: 'official-information',
          verificationLabel: '[OFFICIAL REFERENCE]',
          filename: res.filename,
          pageNumber: bestChunk.pageNumber,
          sectionHeading: bestChunk.sectionHeading,
          excerpt: buildExcerpt(bestChunk.text, exactTokens),
          sourceFilePath: `ec-council/${res.filename}`,
          score: Number(bestScore.toFixed(2)),
          fullTextScore: bestFull,
          vectorScore: bestVec,
        });
      }
    }
  }

  return hits.sort((a, b) => b.score - a.score).slice(0, maxResults);
}
