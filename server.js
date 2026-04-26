const express = require('express');
const cors = require('cors');
const axios = require('axios');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = Number(process.env.PORT || 3000);

function parseBaseUrls(envValue, fallbackUrls) {
  const envUrls = String(envValue || '')
    .split(/[;,\s]+/)
    .map(value => value.trim())
    .filter(Boolean);

  return [...new Set([...envUrls, ...fallbackUrls])];
}

function parseModelAllowlist(envValue) {
  return String(envValue || '')
    .split(',')
    .map(value => value.trim())
    .filter(Boolean);
}

function normalizeText(value) {
  return String(value || '').trim().toLowerCase();
}

function isEmbeddingModel(model) {
  const searchableText = [
    model?.id,
    model?.name,
    model?.object,
    model?.description,
    model?.details?.family,
    model?.details?.parameter_size,
    model?.details?.quantization_level
  ]
    .filter(Boolean)
    .map(value => String(value).toLowerCase())
    .join(' ');

  return /(text-)?embedding|\bembed\b|embedding-model|rerank/.test(searchableText);
}

function isAllowedModel(providerId, model) {
  const allowlist = MODEL_ALLOWLIST[providerId] || [];
  const modelId = normalizeText(model?.id || model?.name);

  if (!modelId) {
    return false;
  }

  if (providerId === 'lm_studio' && allowlist.length > 0) {
    return allowlist.some(allowed => {
      const normalizedAllowed = normalizeText(allowed);
      return modelId === normalizedAllowed || modelId.startsWith(`${normalizedAllowed}:`);
    });
  }

  return true;
}

function isChatCapableModel(providerId, model) {
  if (!model) {
    return false;
  }

  if (isEmbeddingModel(model)) {
    return false;
  }

  return isAllowedModel(providerId, model);
}

function formatModelRecord(providerId, model) {
  const rawId = String(model?.id || model?.name || '').trim();
  const displayName = providerId === 'ollama'
    ? String(model?.name || model?.id || '').replace(/:latest$/i, '')
    : (model?.name || model?.id || rawId);

  return {
    id: rawId,
    name: displayName,
    providerId,
    providerName: PROVIDERS[providerId].name,
    label: `${displayName} • ${PROVIDERS[providerId].name}`
  };
}

function buildOllamaPrompt(messages) {
  const transcript = [];
  let systemPrompt = '';

  for (const message of messages) {
    const content = String(message?.content || '').trim();
    if (!content) {
      continue;
    }

    if (message.role === 'system') {
      systemPrompt = systemPrompt ? `${systemPrompt}\n\n${content}` : content;
      continue;
    }

    if (message.role === 'user') {
      transcript.push(`User: ${content}`);
      continue;
    }

    if (message.role === 'assistant') {
      transcript.push(`Assistant: ${content}`);
    }
  }

  transcript.push('Assistant:');

  return {
    system: systemPrompt,
    prompt: transcript.join('\n\n')
  };
}

function buildChatContextMessages(messages) {
  const normalizedMessages = [];

  for (const message of messages) {
    if (message.role !== 'user' && message.role !== 'assistant') {
      continue;
    }

    if (isWelcomeMessage(message)) {
      continue;
    }

    const content = String(message.content || '').trim();
    if (!content) {
      continue;
    }

    const lastMessage = normalizedMessages[normalizedMessages.length - 1];
    if (lastMessage && lastMessage.role === message.role) {
      normalizedMessages[normalizedMessages.length - 1] = {
        role: message.role,
        content
      };
      continue;
    }

    normalizedMessages.push({
      role: message.role,
      content
    });
  }

  if (normalizedMessages[0]?.role === 'assistant') {
    normalizedMessages.shift();
  }

  return normalizedMessages.slice(-DEFAULTS.maxHistoryMessages);
}

const PROVIDERS = {
  lm_studio: {
    id: 'lm_studio',
    name: 'LM Studio',
    baseUrls: parseBaseUrls(process.env.LM_STUDIO_URLS || process.env.LM_STUDIO_URL, [
      'http://192.168.1.13:1234',
      'http://host.docker.internal:1234',
      'http://127.0.0.1:1234',
      'http://localhost:1234'
    ]),
    modelsPath: '/v1/models',
    chatPath: '/v1/chat/completions',
    type: 'openai'
  },
  ollama: {
    id: 'ollama',
    name: 'Ollama',
    baseUrls: parseBaseUrls(process.env.OLLAMA_URLS || process.env.OLLAMA_URL, [
      'http://172.17.0.1:11434',
      'http://host.docker.internal:11434',
      'http://127.0.0.1:11434',
      'http://localhost:11434'
    ]),
    modelsPath: '/api/tags',
    chatPath: '/api/generate',
    type: 'ollama'
  }
};

const DEFAULTS = {
  requestTimeout: 120000,
  healthTimeout: 10000,
  maxHistoryMessages: 24,
  maxConversationCount: 20
};

const OLLAMA_CHAT_OPTIONS = {
  temperature: 0.7,
  num_predict: 128,
  top_p: 0.9,
  keep_alive: '10m'
};

const MODEL_ALLOWLIST = {
  lm_studio: parseModelAllowlist(process.env.LM_STUDIO_MODELS),
  ollama: parseModelAllowlist(process.env.OLLAMA_MODELS)
};

const state = {
  conversations: [],
  activeConversationId: null,
  modelCache: [],
  modelCacheUpdatedAt: null
};

app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function nowIso() {
  return new Date().toISOString();
}

function getProviderBaseUrls(providerId) {
  return PROVIDERS[providerId].baseUrls;
}

async function requestFromAnyBaseUrl(providerId, requestFn) {
  const baseUrls = getProviderBaseUrls(providerId);
  const attempts = baseUrls.map(async baseUrl => {
    try {
      return await requestFn(baseUrl);
    } catch (error) {
      const wrappedError = new Error(`${baseUrl}: ${error.message || 'request failed'}`);
      wrappedError.cause = error;
      throw wrappedError;
    }
  });

  try {
    return await Promise.any(attempts);
  } catch (error) {
    const detail = Array.isArray(error?.errors) && error.errors.length > 0
      ? error.errors.map(item => item.message).join(' | ')
      : (error?.message || 'Unable to reach provider');
    const baseUrlList = baseUrls.join(', ');
    throw new Error(`${PROVIDERS[providerId].name} unreachable via: ${baseUrlList}. ${detail}`);
  }
}

function createConversation(title = 'Nouvelle conversation') {
  return {
    id: `conv_${Date.now()}_${Math.random().toString(16).slice(2)}`,
    title,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    modelId: null,
    providerId: null,
    messages: [
      {
        id: `msg_${Date.now()}_welcome`,
        role: 'assistant',
        content: 'Bienvenue dans ChatBot Intelligent. Sélectionnez un modèle pour commencer.',
        createdAt: nowIso()
      }
    ]
  };
}

function isWelcomeMessage(message) {
  return Boolean(message)
    && (message.id?.endsWith('_welcome')
      || message.content === 'Bienvenue dans ChatBot Intelligent. Sélectionnez un modèle pour commencer.');
}

function ensureActiveConversation() {
  if (!state.activeConversationId || !state.conversations.some(conversation => conversation.id === state.activeConversationId)) {
    const conversation = createConversation();
    state.conversations.unshift(conversation);
    state.activeConversationId = conversation.id;
  }
  return state.conversations.find(conversation => conversation.id === state.activeConversationId);
}

function trimConversations() {
  if (state.conversations.length > DEFAULTS.maxConversationCount) {
    state.conversations = state.conversations.slice(0, DEFAULTS.maxConversationCount);
  }
}

function normalizeModelRecord(providerId, model) {
  return formatModelRecord(providerId, model);
}

async function fetchProviderModels(providerId) {
  const provider = PROVIDERS[providerId];
  const response = await requestFromAnyBaseUrl(providerId, async baseUrl => {
    return axios.get(`${baseUrl}${provider.modelsPath}`, {
      timeout: DEFAULTS.healthTimeout
    });
  });

  if (providerId === 'lm_studio') {
    const models = Array.isArray(response.data?.data) ? response.data.data : [];
    return models
      .filter(model => isChatCapableModel(providerId, model))
      .map(model => normalizeModelRecord(providerId, {
        id: model.id,
        name: model.id
      }));
  }

  if (providerId === 'ollama') {
    const models = Array.isArray(response.data?.models) ? response.data.models : [];
    return models
      .filter(model => isChatCapableModel(providerId, model))
      .map(model => normalizeModelRecord(providerId, {
        id: model.name,
        name: model.name
      }));
  }

  return [];
}

async function refreshModelCache() {
  const results = await Promise.allSettled([
    fetchProviderModels('lm_studio'),
    fetchProviderModels('ollama')
  ]);

  const models = [];

  for (const result of results) {
    if (result.status === 'fulfilled') {
      models.push(...result.value);
    }
  }

  state.modelCache = models;
  state.modelCacheUpdatedAt = nowIso();
  return models;
}

async function getModelList() {
  return refreshModelCache();
}

async function getProviderHealth(providerId) {
  const provider = PROVIDERS[providerId];

  try {
    const models = await fetchProviderModels(providerId);
    return {
      id: provider.id,
      name: provider.name,
      baseUrl: provider.baseUrls[0],
      healthy: true,
      models
    };
  } catch (error) {
    return {
      id: provider.id,
      name: provider.name,
      baseUrl: provider.baseUrls[0],
      healthy: false,
      error: error.message,
      models: []
    };
  }
}

function findModelById(modelId) {
  return state.modelCache.find(model => model.id === modelId) || null;
}

function detectProviderForModel(modelId) {
  const model = findModelById(modelId);
  if (model) {
    return model.providerId;
  }

  if (typeof modelId === 'string' && modelId.includes('gemma')) {
    return 'lm_studio';
  }

  if (typeof modelId === 'string' && modelId.includes('llama3')) {
    return 'ollama';
  }

  return null;
}

function getOllamaModelUrls() {
  return PROVIDERS.ollama.baseUrls;
}

function selectDefaultModel(models) {
  const preferredOrder = [
    'llama3-chatqa-1.5-8b',
    'google/gemma-3n-e4b',
    'llama3'
  ];

  for (const preferred of preferredOrder) {
    const hit = models.find(model => model.id === preferred);
    if (hit) {
      return hit;
    }
  }

  return models[0] || null;
}

function buildChatFallbackCandidates(models, primaryModelId) {
  const referenceModel = selectDefaultModel(models);
  const orderedCandidates = [];
  const seenModelIds = new Set();

  const prioritizedModelIds = [primaryModelId, referenceModel?.id, ...models.map(model => model.id)];

  for (const modelId of prioritizedModelIds) {
    if (!modelId || seenModelIds.has(modelId)) {
      continue;
    }

    const model = models.find(item => item.id === modelId);
    if (!model) {
      continue;
    }

    seenModelIds.add(modelId);
    orderedCandidates.push(model);
  }

  return orderedCandidates;
}

async function callOpenAICompatibleChat(providerId, modelId, messages) {
  const provider = PROVIDERS[providerId];
  const response = await requestFromAnyBaseUrl(providerId, async baseUrl => {
    return axios.post(
      `${baseUrl}${provider.chatPath}`,
      {
        model: modelId,
        messages,
        temperature: 0.7,
        max_tokens: 2048,
        stream: false
      },
      {
        timeout: DEFAULTS.requestTimeout
      }
    );
  });

  const content = extractAssistantContent(providerId, response.data);
  if (typeof content === 'string' && content.trim()) {
    return content.trim();
  }

  throw new Error(`Réponse chat invalide de ${provider.name}`);
}

async function callOllamaGenerate(providerId, modelId, messages) {
  const provider = PROVIDERS[providerId];
  const { system, prompt } = buildOllamaPrompt(messages);
  const response = await requestFromAnyBaseUrl(providerId, async baseUrl => {
    return axios.post(
      `${baseUrl}${provider.chatPath}`,
      {
        model: modelId,
        system: system || undefined,
        prompt,
        stream: false,
        options: OLLAMA_CHAT_OPTIONS
      },
      {
        timeout: 300000
      }
    );
  });

  const content = extractAssistantContent(providerId, response.data);
  if (typeof content === 'string' && content.trim()) {
    return content.trim();
  }

  throw new Error(`Réponse chat invalide de ${provider.name}`);
}

function extractAssistantContent(providerId, data) {
  if (providerId === 'ollama') {
    return data?.message?.content
      || data?.response
      || data?.choices?.[0]?.message?.content
      || data?.choices?.[0]?.text
      || data?.message
      || data?.content
      || '';
  }

  return data?.choices?.[0]?.message?.content
    || data?.choices?.[0]?.text
    || data?.message?.content
    || data?.response
    || data?.content
    || '';
}

async function callLLM(providerId, modelId, messages) {
  if (providerId === 'lm_studio') {
    return callOpenAICompatibleChat(providerId, modelId, messages);
  }

  if (providerId === 'ollama') {
    return callOllamaGenerate(providerId, modelId, messages);
  }

  throw new Error(`Provider inconnu: ${providerId}`);
}

app.get('/api/health', async (req, res) => {
  try {
    const [lmStudio, ollama] = await Promise.all([
      getProviderHealth('lm_studio'),
      getProviderHealth('ollama')
    ]);

    const availableModels = [...lmStudio.models, ...ollama.models];
    const bestModel = selectDefaultModel(availableModels);

    res.json({
      status: 'ok',
      timestamp: nowIso(),
      providers: {
        lm_studio: lmStudio,
        ollama
      },
      models: availableModels,
      best_provider: lmStudio.healthy ? 'lm_studio' : (ollama.healthy ? 'ollama' : null),
      best_model: bestModel ? bestModel.id : null
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      error: error.message
    });
  }
});

app.get('/api/models', async (req, res) => {
  try {
    const models = await getModelList();
    const bestModel = selectDefaultModel(models);

    res.json({
      timestamp: nowIso(),
      models,
      best_model: bestModel ? bestModel.id : null
    });
  } catch (error) {
    res.status(503).json({
      error: error.message,
      models: []
    });
  }
});

app.get('/api/conversations', (req, res) => {
  ensureActiveConversation();
  res.json({
    conversations: state.conversations,
    activeConversationId: state.activeConversationId
  });
});

app.post('/api/conversations', (req, res) => {
  const title = typeof req.body?.title === 'string' && req.body.title.trim() ? req.body.title.trim() : 'Nouvelle conversation';
  const conversation = createConversation(title);

  state.conversations.unshift(conversation);
  state.activeConversationId = conversation.id;
  trimConversations();

  res.status(201).json({ conversation, activeConversationId: state.activeConversationId });
});

app.post('/api/conversations/:conversationId/select', (req, res) => {
  const conversation = state.conversations.find(item => item.id === req.params.conversationId);
  if (!conversation) {
    return res.status(404).json({ error: 'Conversation introuvable' });
  }

  state.activeConversationId = conversation.id;
  res.json({ conversation, activeConversationId: state.activeConversationId });
});

app.patch('/api/conversations/:conversationId', (req, res) => {
  const conversation = state.conversations.find(item => item.id === req.params.conversationId);
  if (!conversation) {
    return res.status(404).json({ error: 'Conversation introuvable' });
  }

  if (typeof req.body?.title === 'string' && req.body.title.trim()) {
    conversation.title = req.body.title.trim();
  }

  if (typeof req.body?.modelId === 'string' && req.body.modelId.trim()) {
    conversation.modelId = req.body.modelId.trim();
    conversation.providerId = detectProviderForModel(conversation.modelId);
  }

  conversation.updatedAt = nowIso();
  res.json({ conversation });
});

app.post('/api/clear', (req, res) => {
  state.conversations = [];
  state.activeConversationId = null;
  const conversation = createConversation();
  state.conversations.push(conversation);
  state.activeConversationId = conversation.id;
  res.json({ status: 'cleared' });
});

app.get('/api/history', (req, res) => {
  const conversation = ensureActiveConversation();
  res.json({ messages: conversation.messages });
});

app.post('/api/chat', async (req, res) => {
  try {
    const userMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!userMessage) {
      return res.status(400).json({ error: 'Message cannot be empty' });
    }

    const models = await getModelList();
    const requestedModelId = typeof req.body?.modelId === 'string' && req.body.modelId.trim() ? req.body.modelId.trim() : null;
    const requestedProviderId = typeof req.body?.providerId === 'string' && req.body.providerId.trim() ? req.body.providerId.trim() : null;

    const selectedModel = requestedModelId
      ? models.find(model => model.id === requestedModelId)
      : selectDefaultModel(models);

    if (!selectedModel) {
      return res.status(503).json({ error: 'Aucun modèle disponible. Vérifiez LM Studio et Ollama.' });
    }

    const inferredProviderId = selectedModel.providerId || detectProviderForModel(selectedModel.id);
    let providerId = inferredProviderId
      || (requestedProviderId && PROVIDERS[requestedProviderId] ? requestedProviderId : null);

    if (!providerId) {
      return res.status(503).json({ error: 'Impossible de déterminer le provider du modèle.' });
    }

    if (requestedProviderId && requestedProviderId !== providerId) {
      console.warn(`Provider mismatch ignored for model ${selectedModel.id}: requested=${requestedProviderId}, resolved=${providerId}`);
    }

    const conversation = ensureActiveConversation();
    if (!conversation.modelId) {
      conversation.modelId = selectedModel.id;
      conversation.providerId = providerId;
    }

    conversation.messages.push({
      id: `msg_${Date.now()}_user`,
      role: 'user',
      content: userMessage,
      createdAt: nowIso()
    });

    const contextMessages = buildChatContextMessages(conversation.messages);

    const fallbackCandidates = buildChatFallbackCandidates(models, selectedModel.id);
    let assistantResponse = null;
    let resolvedModel = null;
    const candidateErrors = [];

    for (const candidateModel of fallbackCandidates) {
      const candidateProviderId = candidateModel.providerId || detectProviderForModel(candidateModel.id);
      if (!candidateProviderId) {
        candidateErrors.push(`${candidateModel.id}: provider inconnu`);
        continue;
      }

      try {
        assistantResponse = await callLLM(candidateProviderId, candidateModel.id, contextMessages);
        resolvedModel = candidateModel;
        providerId = candidateProviderId;
        break;
      } catch (error) {
        candidateErrors.push(`${candidateModel.id}: ${error.message || 'request failed'}`);
      }
    }

    if (!assistantResponse || !resolvedModel) {
      const failedConversation = state.conversations.find(item => item.id === state.activeConversationId);
      if (failedConversation?.messages?.length > 0) {
        const lastMessage = failedConversation.messages[failedConversation.messages.length - 1];
        if (lastMessage?.role === 'user' && lastMessage?.content === userMessage) {
          failedConversation.messages.pop();
          failedConversation.updatedAt = nowIso();
        }
      }

      return res.status(503).json({
        error: `Aucun modèle n'a pu répondre. ${candidateErrors.join(' | ')}`
      });
    }

    conversation.messages.push({
      id: `msg_${Date.now()}_assistant`,
      role: 'assistant',
      content: assistantResponse,
      createdAt: nowIso()
    });

    conversation.updatedAt = nowIso();
    conversation.modelId = resolvedModel.id;
    conversation.providerId = providerId;

    if (conversation.title === 'Nouvelle conversation' && userMessage) {
      conversation.title = userMessage.slice(0, 32);
    }

    const responseId = `resp_${Date.now()}_${Math.random().toString(16).slice(2)}`;

    res.json({
      id: responseId,
      provider: providerId,
      content: assistantResponse,
      response: assistantResponse,
      providerName: PROVIDERS[providerId].name,
      model: resolvedModel.id,
      modelName: resolvedModel.name,
      requestedModel: selectedModel.id,
      requestedModelName: selectedModel.name,
      usedFallback: resolvedModel.id !== selectedModel.id,
      conversationId: conversation.id,
      timestamp: nowIso()
    });
  } catch (error) {
    res.status(503).json({
      error: error.message || 'Failed to get response from LLM'
    });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

const server = app.listen(PORT, async () => {
  await refreshModelCache().catch(() => null);
  ensureActiveConversation();

  console.log('\n' + '='.repeat(64));
  console.log('🤖 CHATBOT INTELLIGENT');
  console.log('='.repeat(64));
  console.log(`Server running on http://localhost:${PORT}`);
  console.log('Providers:');
  console.log(`- LM Studio: ${PROVIDERS.lm_studio.baseUrls.join(', ')}`);
  console.log(`- Ollama:    ${getOllamaModelUrls().join(', ')}`);
  console.log(`Model filters:`);
  console.log(`- LM Studio: ${MODEL_ALLOWLIST.lm_studio.join(', ')}`);
  console.log(`- Ollama:    ${MODEL_ALLOWLIST.ollama.join(', ')}`);
  console.log('Important: set LM_STUDIO_URLS / OLLAMA_URLS to reachable service addresses in the VM.');
  if (state.modelCache.length > 0) {
    console.log('Loaded models:');
    state.modelCache.forEach(model => {
      console.log(`- ${model.label}`);
    });
  } else {
    console.log('No models discovered yet. Check LM Studio / Ollama connectivity.');
  }
  console.log('='.repeat(64) + '\n');
});

server.on('error', error => {
  if (error.code === 'EADDRINUSE') {
    console.log(`Port ${PORT} is already in use. Another ChatBot server is probably already running.`);
    process.exit(0);
  }

  console.error('Server error:', error);
  process.exit(1);
});

process.on('SIGINT', () => {
  console.log('\nStopping server...');
  process.exit(0);
});
