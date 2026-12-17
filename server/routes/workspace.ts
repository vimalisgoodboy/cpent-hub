import crypto from 'node:crypto';
import express from 'express';
import type {
  ChatMessage,
  CitationReference,
  ServerHealthStatus,
  WorkspaceSnapshot,
} from '../../src/types/workspace.ts';
import { getEcCouncilData } from '../eccouncil/store.ts';
import { listMemoryRecords } from '../memory/fileStore.ts';
import {
  extractBearerIdToken,
  fetchUserFirestoreKnowledge,
} from '../memory/firestoreRest.ts';
import { hybridSearchKnowledge } from '../memory/vectorSearch.ts';
import {
  NVIDIA_CHAT_COMPLETIONS_URL,
  WORKSPACE_ROADMAP,
  getAvailableModels,
  getNvidiaApiKey,
} from '../config.ts';
import {
  NvidiaConfigError,
  NvidiaUpstreamError,
  requestNemotronCompletion,
  verifyNvidiaConnection,
} from '../nvidiaClient.ts';
import {
  appendMessagesToThread,
  createProject,
  createThread,
  deleteProject,
  deleteThread,
  getWorkspaceData,
  updateProject,
  updateSettings,
} from '../store.ts';

export const workspaceRouter = express.Router();

workspaceRouter.get('/health', async (_req, res) => {
  const data = await getWorkspaceData();
  const payload: ServerHealthStatus = {
    status: 'ok',
    service: 'Nemotron AI Workspace',
    runtime: 'node-express',
    nvidiaConfigured: Boolean(getNvidiaApiKey()),
    nvidiaEndpoint: NVIDIA_CHAT_COMPLETIONS_URL,
    activeModel: data.settings.selectedModel,
    timestamp: new Date().toISOString(),
  };
  res.json(payload);
});

workspaceRouter.get('/workspace', async (_req, res) => {
  const data = await getWorkspaceData();
  const snapshot: WorkspaceSnapshot = {
    projects: data.projects,
    threads: data.threads,
    settings: data.settings,
    models: getAvailableModels(),
    roadmap: WORKSPACE_ROADMAP,
    nvidiaConfigured: Boolean(getNvidiaApiKey()),
    nvidiaEndpoint: NVIDIA_CHAT_COMPLETIONS_URL,
  };
  res.json(snapshot);
});

workspaceRouter.post('/projects', async (req, res) => {
  const body = req.body as {
    name?: unknown;
    domain?: unknown;
    description?: unknown;
  };

  if (typeof body?.name !== 'string' || !body.name.trim()) {
    res.status(400).json({ error: 'Project name is required.' });
    return;
  }

  const name = body.name.trim().slice(0, 120);
  const domain =
    typeof body.domain === 'string' && body.domain.trim()
      ? body.domain.trim().slice(0, 80)
      : 'Cybersecurity Research';
  const description =
    typeof body.description === 'string' ? body.description.trim().slice(0, 500) : '';

  const created = await createProject({ name, domain, description });
  res.status(201).json(created);
});

workspaceRouter.patch('/projects/:id', async (req, res) => {
  const projectId = req.params.id;
  const body = req.body as {
    name?: unknown;
    domain?: unknown;
    description?: unknown;
  };

  const updated = await updateProject(projectId, {
    name: typeof body.name === 'string' ? body.name.slice(0, 120) : undefined,
    domain: typeof body.domain === 'string' ? body.domain.slice(0, 80) : undefined,
    description:
      typeof body.description === 'string' ? body.description.slice(0, 500) : undefined,
  });

  if (!updated) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  res.json({ project: updated });
});

workspaceRouter.delete('/projects/:id', async (req, res) => {
  const deleted = await deleteProject(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  res.json({ deleted: true });
});

workspaceRouter.post('/projects/:id/threads', async (req, res) => {
  const body = req.body as { title?: unknown };
  const title =
    typeof body?.title === 'string' && body.title.trim()
      ? body.title.trim().slice(0, 140)
      : 'New Research Thread';

  const thread = await createThread(req.params.id, title);
  if (!thread) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  res.status(201).json({ thread });
});

workspaceRouter.delete('/threads/:id', async (req, res) => {
  const deleted = await deleteThread(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Thread not found.' });
    return;
  }
  res.json({ deleted: true });
});

workspaceRouter.patch('/settings', async (req, res) => {
  const body = req.body as Record<string, unknown>;
  const settings = await updateSettings({
    selectedModel: typeof body.selectedModel === 'string' ? body.selectedModel : undefined,
    temperature: typeof body.temperature === 'number' ? body.temperature : undefined,
    maxTokens: typeof body.maxTokens === 'number' ? body.maxTokens : undefined,
    systemPrompt: typeof body.systemPrompt === 'string' ? body.systemPrompt : undefined,
    requireExplicitScriptApproval:
      typeof body.requireExplicitScriptApproval === 'boolean'
        ? body.requireExplicitScriptApproval
        : undefined,
    includePageCitationsInPrompt:
      typeof body.includePageCitationsInPrompt === 'boolean'
        ? body.includePageCitationsInPrompt
        : undefined,
  });
  res.json({ settings });
});

workspaceRouter.post('/nvidia/verify', async (req, res) => {
  const body = req.body as { model?: unknown };
  const data = await getWorkspaceData();
  const modelId =
    typeof body?.model === 'string' ? body.model : data.settings.selectedModel;
  const result = await verifyNvidiaConnection(modelId);
  res.status(result.connected ? 200 : 503).json(result);
});

workspaceRouter.post('/chat/completions', async (req, res) => {
  const body = req.body as {
    threadId?: unknown;
    prompt?: unknown;
    model?: unknown;
    mode?: unknown;
    terminalOutput?: unknown;
    attachmentContext?: unknown;
    technicalCategory?: unknown;
    autoCapture?: unknown;
    history?: unknown;
  };

  if (typeof body?.threadId !== 'string' || !body.threadId.trim()) {
    res.status(400).json({ error: 'threadId is required.' });
    return;
  }

  const rawPrompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
  const terminalOutput =
    typeof body?.terminalOutput === 'string' ? body.terminalOutput.trim().slice(0, 8000) : '';
  const attachmentContext =
    typeof body?.attachmentContext === 'string' ? body.attachmentContext.trim().slice(0, 8000) : '';

  if (!rawPrompt && !terminalOutput && !attachmentContext) {
    res.status(400).json({ error: 'Message prompt, terminal output, or attachment cannot be empty.' });
    return;
  }

  const userPrompt = (rawPrompt || 'Analyze the attached terminal output and files.').slice(0, 12000);
  const mode =
    body.mode === 'learning' || body.mode === 'guided_lab' || body.mode === 'complete_procedure'
      ? body.mode
      : 'complete_procedure';
  const technicalCategory =
    typeof body.technicalCategory === 'string' && body.technicalCategory.trim()
      ? body.technicalCategory.trim().slice(0, 80)
      : '';
  const autoCapture = body.autoCapture === true;

  const data = await getWorkspaceData();
  const thread = data.threads.find((t) => t.id === body.threadId);
  const clientHistory = Array.isArray(body.history)
    ? body.history
        .filter(
          (m): m is { role: 'user' | 'assistant'; content: string } =>
            Boolean(m) &&
            typeof m === 'object' &&
            ((m as { role?: unknown }).role === 'user' ||
              (m as { role?: unknown }).role === 'assistant') &&
            typeof (m as { content?: unknown }).content === 'string',
        )
        .slice(-16)
    : null;

  if (!thread && !clientHistory) {
    res.status(404).json({ error: 'Research thread not found.' });
    return;
  }

  const selectedModel =
    typeof body.model === 'string' && body.model.trim()
      ? body.model.trim()
      : data.settings.selectedModel;

  const idToken = extractBearerIdToken(req.headers.authorization);
  const [localMemories, ecData, cloudData] = await Promise.all([
    listMemoryRecords(),
    getEcCouncilData(),
    idToken
      ? fetchUserFirestoreKnowledge(idToken)
      : Promise.resolve({ memories: [], chunks: [] }),
  ]);

  const byId = new Map(localMemories.map((m) => [m.id, m]));
  for (const m of cloudData.memories) {
    byId.set(m.id, m);
  }
  const mergedMemories = Array.from(byId.values());

  const searchQuery = [userPrompt, technicalCategory, terminalOutput.slice(0, 600), attachmentContext.slice(0, 600)]
    .filter(Boolean)
    .join('\n');

  const hits = hybridSearchKnowledge({
    query: searchQuery,
    memories: mergedMemories,
    memoryChunks: cloudData.chunks,
    ecData,
    limit: 6,
  });

  const queryLower = searchQuery.toLowerCase();
  const matchedScripts = ecData.scripts
    .filter(
      (s) =>
        queryLower.includes(s.filename.toLowerCase()) ||
        queryLower.includes(s.language.toLowerCase()) ||
        s.purpose
          .toLowerCase()
          .split(/\W+/)
          .some((w) => w.length > 3 && queryLower.includes(w)),
    )
    .slice(0, 3);

  const matchedMethodologies = ecData.methodologies
    .filter(
      (m) =>
        queryLower.includes(m.name.toLowerCase()) ||
        m.requiredTools.some((t) => queryLower.includes(t.toLowerCase())) ||
        m.category
          .toLowerCase()
          .split(/\W+/)
          .some((w) => w.length > 3 && queryLower.includes(w)),
    )
    .slice(0, 3);

  const memoryContextSection =
    hits.length > 0
      ? `\n\n=== RETRIEVED KNOWLEDGE BASE & UPLOADED FILES (CITE EXACT SOURCE & PAGE) ===\n${hits
          .map((h, i) => {
            const pageLabel = h.pageNumber ? `Page ${h.pageNumber}` : 'Full entry';
            const contentSnippet = h.record?.originalText
              ? h.record.originalText.slice(0, 800)
              : h.excerpt;
            return `[Source ${i + 1}] ${h.verificationLabel} Title: ${h.title} | File: ${h.filename} (${pageLabel}, Section: ${h.sectionHeading}) | Path: ${h.sourceFilePath}\nContent:\n${contentSnippet}`;
          })
          .join('\n---\n')}`
      : '';

  const methodologyContextSection =
    matchedMethodologies.length > 0
      ? `\n\n=== MATCHED METHODOLOGIES ===\n${matchedMethodologies
          .map(
            (m) =>
              `- ${m.name} (${m.sourceFilename}, ${m.pageReference}): ${m.steps.slice(0, 6).join(' -> ')} | Tools: ${m.requiredTools.join(', ')}`,
          )
          .join('\n')}`
      : '';

  const scriptContextSection =
    matchedScripts.length > 0
      ? `\n\n=== MATCHED UPLOADED SCRIPTS (REUSE FIRST BEFORE WRITING NEW ONES) ===\n${matchedScripts
          .map(
            (s) =>
              `- ${s.filename} (${s.language}, ${s.sourceFilename}): ${s.purpose} | Params: ${s.inputParameters.join(', ')}`,
          )
          .join('\n')}`
      : '';

  const modeInstruction =
    mode === 'learning'
      ? 'WORKING MODE: LEARN MODE. Teach the underlying technical mechanism, attack/enumeration workflow, tool flags, and relevant uploaded scripts clearly.'
      : mode === 'guided_lab'
        ? 'WORKING MODE: GUIDED MODE. Give only the immediate next step with exact objective, command using <PLACEHOLDER> tokens, and expected output, then ask for the actual terminal output before proceeding.'
        : 'WORKING MODE: COMPLETE PROCEDURE MODE. Deliver the full ordered procedure, exact commands with <PLACEHOLDER> tokens, prerequisites, expected output, verification checks, and failure recovery.';

  const citations: CitationReference[] = hits.slice(0, 5).map((h) => ({
    documentId: h.recordId,
    documentName: h.filename || h.title,
    pageNumber: h.pageNumber,
    excerpt: `${h.verificationLabel} ${h.excerpt}`.slice(0, 260),
  }));

  const historyMessages = thread
    ? thread.messages.slice(-16).map((m) => ({
        role: m.role,
        content: m.content,
      }))
    : (clientHistory || []);

  const composedUserContent = [
    technicalCategory ? `[Technical Category: ${technicalCategory}]` : '',
    userPrompt,
    terminalOutput ? `\n[SUBMITTED TERMINAL OUTPUT / ERROR]\n\`\`\`\n${terminalOutput}\n\`\`\`` : '',
    attachmentContext ? `\n[ATTACHED FILE CONTEXT]\n${attachmentContext}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const messagesToSend = [
    {
      role: 'system' as const,
      content: [
        data.settings.systemPrompt,
        modeInstruction,
        data.settings.includePageCitationsInPrompt
          ? 'Always cite exact document filenames and page numbers when referencing retrieved sources. Explicitly label unverified assumptions as [UNVERIFIED].'
          : '',
        'Never claim a command ran or fabricate terminal output. Analyze any submitted terminal stdout/stderr strictly from observed evidence.',
        memoryContextSection,
        methodologyContextSection,
        scriptContextSection,
      ]
        .filter(Boolean)
        .join('\n'),
    },
    ...historyMessages,
    {
      role: 'user' as const,
      content: composedUserContent,
    },
  ];

  try {
    const completion = await requestNemotronCompletion({
      model: selectedModel,
      messages: messagesToSend,
      temperature: data.settings.temperature,
      maxTokens: data.settings.maxTokens,
    });

    const userMessage: ChatMessage = {
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      role: 'user',
      content: composedUserContent,
      mode,
      technicalCategory: technicalCategory || undefined,
      createdAt: new Date().toISOString(),
    };

    const assistantMessage: ChatMessage = {
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      role: 'assistant',
      content: completion.content,
      model: completion.model,
      mode,
      technicalCategory: technicalCategory || undefined,
      citations: citations.length > 0 ? citations : undefined,
      createdAt: new Date().toISOString(),
      usage: completion.usage,
    };

    const updatedThread = thread
      ? await appendMessagesToThread(thread.id, [userMessage, assistantMessage])
      : null;

    let capturedMemory = null;
    if (autoCapture) {
      try {
        const { createMemoryRecordOnDisk } = await import('../memory/fileStore.ts');
        const { extractSemanticTerms } = await import('../memory/vectorSearch.ts');
        const { analyzeKnowledgeText } = await import('../memory/analyzer.ts');
        const memId = `mem-${crypto.randomUUID().slice(0, 8)}`;
        const title = userPrompt.split('\n')[0].slice(0, 96) || 'AI Workspace Finding';
        const combinedNote = [
          `Prompt: ${userPrompt}`,
          terminalOutput ? `\nTerminal Output:\n${terminalOutput}` : '',
          `\nNemotron Response (${completion.model}):\n${completion.content}`,
        ]
          .filter(Boolean)
          .join('\n');

        const analysis = await analyzeKnowledgeText({
          title,
          text: combinedNote,
          category: terminalOutput ? 'lab-experiences' : 'saved-solutions',
          sourceInfo: `AI Workspace (${mode})`,
          requestedProvenance: 'practical_lab_experience',
          runAiAnalysis: false,
          model: selectedModel,
        });

        const tags = Array.from(
          new Set([
            ...(technicalCategory ? [technicalCategory] : []),
            ...analysis.toolsIdentified.slice(0, 4),
            'ai-workspace',
          ]),
        );

        capturedMemory = await createMemoryRecordOnDisk({
          id: memId,
          recordType: 'lab_record',
          title,
          description: `Captured from AI Workspace (${mode})`,
          category: terminalOutput ? 'lab-experiences' : 'saved-solutions',
          provenance: 'practical_lab_experience',
          verificationLabel: '[AI ANALYSIS]',
          tags,
          sourceInfo: `AI Workspace (${mode})`,
          relatedProjectId: thread?.projectId,
          relatedDocumentIds: [],
          originalText: combinedNote,
          originalFilename: '',
          originalMimeType: 'text/markdown',
          originalSizeBytes: Buffer.byteLength(combinedNote, 'utf8'),
          pageCount: 1,
          contentHash: crypto.createHash('sha256').update(combinedNote).digest('hex'),
          storageBackend: 'server_disk',
          storagePath: '',
          storageDownloadUrl: '',
          semanticKeywords: extractSemanticTerms(`${title} ${combinedNote.slice(0, 4000)}`),
          analysis,
          analysisStatus: 'analyzed',
          links: [],
          conflicts: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
      } catch {
        capturedMemory = null;
      }
    }

    res.json({
      thread: updatedThread,
      userMessage,
      assistantMessage,
      capturedMemory,
    });
  } catch (err) {
    if (err instanceof NvidiaConfigError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof NvidiaUpstreamError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    const message =
      err instanceof Error ? err.message : 'Unexpected server error calling NVIDIA Build API.';
    res.status(502).json({ error: message, code: 'NVIDIA_PROXY_FAILURE' });
  }
});
