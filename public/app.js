const API_BASE_URL = window.location.protocol === 'file:'
  ? 'http://localhost:3000'
  : window.location.origin;

const state = {
  models: [],
  conversations: [],
  activeConversationId: null,
  selectedModelId: null,
  modelSourceFilter: 'all',
  health: null,
  loading: false
};

const els = {};

document.addEventListener('DOMContentLoaded', () => {
  cacheElements();
  bindEvents();
  boot();
});

function cacheElements() {
  els.conversationList = document.getElementById('conversationList');
  els.newChatBtn = document.getElementById('newChatBtn');
  els.globalStatusDot = document.getElementById('globalStatusDot');
  els.globalStatusText = document.getElementById('globalStatusText');
  els.providerSummary = document.getElementById('providerSummary');
  els.modelsChip = document.getElementById('modelsChip');
  els.systemChip = document.getElementById('systemChip');
  els.sourceAllBtn = document.getElementById('sourceAllBtn');
  els.sourceLocalBtn = document.getElementById('sourceLocalBtn');
  els.sourceVmBtn = document.getElementById('sourceVmBtn');
  els.modelSelect = document.getElementById('modelSelect');
  els.modelMeta = document.getElementById('modelMeta');
  els.welcomeModels = document.getElementById('welcomeModels');
  els.welcomeScreen = document.getElementById('welcomeScreen');
  els.messageStream = document.getElementById('messageStream');
  els.chatForm = document.getElementById('chatForm');
  els.messageInput = document.getElementById('messageInput');
  els.sendButton = document.getElementById('sendButton');
  els.errorModal = document.getElementById('errorModal');
  els.errorText = document.getElementById('errorText');
  els.closeErrorBtn = document.getElementById('closeErrorBtn');
}

function bindEvents() {
  els.newChatBtn.addEventListener('click', createConversation);
  els.sourceAllBtn.addEventListener('click', () => setModelSourceFilter('all'));
  els.sourceLocalBtn.addEventListener('click', () => setModelSourceFilter('local'));
  els.sourceVmBtn.addEventListener('click', () => setModelSourceFilter('vm'));
  els.modelSelect.addEventListener('change', handleModelChange);
  els.chatForm.addEventListener('submit', sendMessage);
  els.messageInput.addEventListener('keydown', handleComposerKeydown);
  els.closeErrorBtn.addEventListener('click', closeErrorModal);
  els.errorModal.addEventListener('click', event => {
    if (event.target === els.errorModal) {
      closeErrorModal();
    }
  });
}

async function boot() {
  setStatus('Connexion en cours', false);

  try {
    await Promise.allSettled([loadHealth(), loadConversations(), loadModels()]);
    if (!state.models.length) {
      await loadModels().catch(() => null);
    }
    renderAll();
    setStatus('Système prêt', true);
  } catch (error) {
    showError(error.message || 'Impossible de lancer l’application');
    setStatus('Serveur indisponible', false);
  }

  setInterval(() => {
    loadHealth().catch(() => null);
  }, 30000);
}

async function loadHealth() {
  const response = await fetch(`${API_BASE_URL}/api/health`);
  if (!response.ok) {
    throw new Error('Impossible de joindre /api/health');
  }

  state.health = await response.json();
  const bestProvider = state.health.best_provider;
  const modelCount = Array.isArray(state.health.models) ? state.health.models.length : 0;

  els.modelsChip.textContent = `${modelCount} modèle${modelCount > 1 ? 's' : ''}`;
  els.systemChip.textContent = bestProvider ? 'Système ✓' : 'Système ∅';

  if (Array.isArray(state.health.models) && state.health.models.length > 0) {
    state.models = state.health.models;
    if (!state.selectedModelId || !state.models.some(model => model.id === state.selectedModelId)) {
      state.selectedModelId = state.health.best_model || state.models[0]?.id || state.selectedModelId;
    }
  }

  const providerLabels = [];
  if (state.health.providers?.lm_studio?.healthy) {
    providerLabels.push(`LM Studio (${state.health.providers.lm_studio.models.length})`);
  }
  if (state.health.providers?.ollama?.healthy) {
    providerLabels.push(`Ollama (${state.health.providers.ollama.models.length})`);
  }

  els.providerSummary.textContent = providerLabels.length > 0
    ? providerLabels.join(' • ')
    : 'Aucun provider disponible';

  if (bestProvider) {
    setStatus(`En ligne via ${bestProvider === 'lm_studio' ? 'LM Studio' : 'Ollama'}`, true);
  } else {
    setStatus('Aucun modèle détecté', false);
  }

  populateModelSelect();
}

async function loadModels() {
  const response = await fetch(`${API_BASE_URL}/api/models`);
  if (!response.ok) {
    throw new Error('Impossible de charger les modèles');
  }

  const data = await response.json();
  state.models = Array.isArray(data.models) ? data.models : [];
  state.selectedModelId = data.best_model || state.selectedModelId || state.models[0]?.id || null;
  populateModelSelect();
}

async function loadConversations() {
  const response = await fetch(`${API_BASE_URL}/api/conversations`);
  if (!response.ok) {
    throw new Error('Impossible de charger les conversations');
  }

  const data = await response.json();
  state.conversations = Array.isArray(data.conversations) ? data.conversations : [];
  state.activeConversationId = data.activeConversationId || state.conversations[0]?.id || null;

  const activeConversation = getActiveConversation();
  if (activeConversation?.modelId) {
    state.selectedModelId = activeConversation.modelId;
  }
}

function renderAll() {
  populateModelSelect();
  renderConversations();
  renderMessages();
  updateWelcomeState();
  updateSourceFilterButtons();
}

function populateModelSelect() {
  const models = getVisibleModels();
  els.modelSelect.innerHTML = '';

  if (models.length === 0) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'Aucun modèle disponible';
    els.modelSelect.appendChild(option);
    els.modelSelect.disabled = true;
    els.modelMeta.textContent = 'Vérifiez LM Studio ou Ollama';
    els.welcomeModels.textContent = 'aucun modèle détecté';
    return;
  }

  els.modelSelect.disabled = false;
  models.forEach(model => {
    const option = document.createElement('option');
    option.value = model.id;
    option.textContent = model.label || `${model.name} [${model.providerId}]`;
    if (model.id === state.selectedModelId) {
      option.selected = true;
    }
    els.modelSelect.appendChild(option);
  });

  const activeModel = models.find(model => model.id === state.selectedModelId) || models[0];
  if (activeModel) {
    state.selectedModelId = activeModel.id;
    els.modelMeta.textContent = `${activeModel.name} • ${activeModel.providerName}`;
    els.welcomeModels.textContent = models.map(model => model.name).join(' | ');
  }
}

function getVisibleModels() {
  if (state.modelSourceFilter === 'local') {
    return state.models.filter(model => model.providerId === 'lm_studio');
  }

  if (state.modelSourceFilter === 'vm') {
    return state.models.filter(model => model.providerId === 'ollama');
  }

  return state.models;
}

function updateSourceFilterButtons() {
  const buttons = [
    [els.sourceAllBtn, 'all'],
    [els.sourceLocalBtn, 'local'],
    [els.sourceVmBtn, 'vm']
  ];

  buttons.forEach(([button, filter]) => {
    if (button) {
      button.classList.toggle('active', state.modelSourceFilter === filter);
    }
  });
}

function setModelSourceFilter(filter) {
  state.modelSourceFilter = filter;

  const visibleModels = getVisibleModels();
  const modelStillVisible = visibleModels.some(model => model.id === state.selectedModelId);
  if (!modelStillVisible) {
    state.selectedModelId = visibleModels[0]?.id || state.models[0]?.id || null;
  }

  populateModelSelect();
  updateSourceFilterButtons();
  persistActiveConversationModel().catch(() => null);
}

function renderConversations() {
  els.conversationList.innerHTML = '';

  if (state.conversations.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'conversation-item';
    empty.innerHTML = '<div class="conversation-title">Aucune conversation</div><div class="conversation-meta"><span>Créez-en une</span><span>0</span></div>';
    els.conversationList.appendChild(empty);
    return;
  }

  state.conversations.forEach(conversation => {
    const item = document.createElement('div');
    item.className = `conversation-item${conversation.id === state.activeConversationId ? ' active' : ''}`;
    item.addEventListener('click', () => selectConversation(conversation.id));

    const messageCount = Math.max(0, (conversation.messages || []).filter(message => message.role !== 'assistant' || message.content !== 'Bienvenue dans ChatBot Intelligent. Sélectionnez un modèle pour commencer.').length);

    item.innerHTML = `
      <div class="conversation-title">${escapeHtml(conversation.title || 'Conversation')}</div>
      <div class="conversation-meta">
        <span>${conversation.providerId ? providerLabel(conversation.providerId) : 'Sans modèle'}</span>
        <span>${messageCount}</span>
      </div>
    `;

    els.conversationList.appendChild(item);
  });
}

function renderMessages() {
  const conversation = getActiveConversation();
  els.messageStream.innerHTML = '';

  if (!conversation || !Array.isArray(conversation.messages) || conversation.messages.length === 0) {
    updateWelcomeState();
    return;
  }

  conversation.messages.forEach(message => {
    if (message.role === 'assistant' && message.content === 'Bienvenue dans ChatBot Intelligent. Sélectionnez un modèle pour commencer.') {
      return;
    }
    els.messageStream.appendChild(createMessageElement(message));
  });

  updateWelcomeState();
  scrollMessagesToBottom();
}

function createMessageElement(message) {
  const node = document.createElement('article');
  node.className = `message ${message.role === 'user' ? 'user' : 'assistant'}`;

  const header = document.createElement('div');
  header.className = 'message-header';

  const role = document.createElement('span');
  role.textContent = message.role === 'user' ? 'Vous' : 'Assistant';

  const time = document.createElement('span');
  time.textContent = message.createdAt ? formatTime(message.createdAt) : formatTime(new Date().toISOString());

  const body = document.createElement('div');
  body.className = 'message-body';
  body.textContent = message.content;

  header.appendChild(role);
  header.appendChild(time);
  node.appendChild(header);
  node.appendChild(body);
  return node;
}

async function createConversation() {
  try {
    const response = await fetch(`${API_BASE_URL}/api/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Nouvelle conversation' })
    });

    if (!response.ok) {
      throw new Error('Impossible de créer une conversation');
    }

    const data = await response.json();
    state.conversations.unshift(data.conversation);
    state.activeConversationId = data.activeConversationId;
    renderAll();
  } catch (error) {
    showError(error.message);
  }
}

async function selectConversation(conversationId) {
  try {
    const response = await fetch(`${API_BASE_URL}/api/conversations/${encodeURIComponent(conversationId)}/select`, {
      method: 'POST'
    });

    if (!response.ok) {
      throw new Error('Impossible de sélectionner la conversation');
    }

    const data = await response.json();
    state.activeConversationId = data.activeConversationId;
    await loadConversations();
    renderAll();
  } catch (error) {
    showError(error.message);
  }
}

async function handleModelChange(event) {
  state.selectedModelId = event.target.value;
  const selected = state.models.find(model => model.id === state.selectedModelId);
  if (selected) {
    els.modelMeta.textContent = `${selected.name} • ${selected.providerName}`;
  }

  const conversation = getActiveConversation();
  if (conversation) {
    conversation.modelId = state.selectedModelId;
    conversation.providerId = selected?.providerId || conversation.providerId || null;
    await persistConversationSelection(conversation.id, state.selectedModelId);
  }
}

async function persistActiveConversationModel() {
  const conversation = getActiveConversation();
  if (!conversation || !state.selectedModelId) {
    return;
  }

  const selected = state.models.find(model => model.id === state.selectedModelId);
  conversation.modelId = state.selectedModelId;
  conversation.providerId = selected?.providerId || conversation.providerId || null;
  await persistConversationSelection(conversation.id, state.selectedModelId);
}

async function persistConversationSelection(conversationId, modelId) {
  await fetch(`${API_BASE_URL}/api/conversations/${encodeURIComponent(conversationId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ modelId })
  });
}

async function sendMessage(event) {
  event.preventDefault();

  const text = els.messageInput.value.trim();
  if (!text || state.loading) {
    return;
  }

  state.loading = true;
  els.sendButton.disabled = true;
  els.messageInput.disabled = true;
  els.messageInput.value = '';

  const conversation = getActiveConversation();
  if (!conversation) {
    state.loading = false;
    showError('Aucune conversation active');
    return;
  }

  conversation.messages.push({
    id: `local_${Date.now()}_user`,
    role: 'user',
    content: text,
    createdAt: new Date().toISOString()
  });
  renderAll();
  appendTypingIndicator();

  try {
    const response = await fetch(`${API_BASE_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: text,
        modelId: state.selectedModelId,
        conversationId: conversation.id
      })
    });

    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.error || 'Erreur lors de l’appel du modèle');
    }

    const data = await response.json();
    removeTypingIndicator();

    await loadConversations();
    if (data.model) {
      state.selectedModelId = data.model;
      populateModelSelect();
    }
    renderAll();
  } catch (error) {
    removeTypingIndicator();
    conversation.messages.push({
      id: `local_${Date.now()}_error`,
      role: 'assistant',
      content: `Erreur: ${error.message}`,
      createdAt: new Date().toISOString()
    });
    renderAll();
    showError(error.message);
  } finally {
    state.loading = false;
    els.sendButton.disabled = false;
    els.messageInput.disabled = false;
    els.messageInput.focus();
  }
}

function appendTypingIndicator() {
  removeTypingIndicator();
  const typing = document.createElement('article');
  typing.className = 'message assistant';
  typing.id = 'typingIndicator';
  typing.innerHTML = `
    <div class="message-header"><span>Assistant</span><span>...</span></div>
    <div class="message-body"><span class="typing"><span></span><span></span><span></span></span></div>
  `;
  els.messageStream.appendChild(typing);
  scrollMessagesToBottom();
}

function removeTypingIndicator() {
  const typing = document.getElementById('typingIndicator');
  if (typing) {
    typing.remove();
  }
}

function handleComposerKeydown(event) {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    els.chatForm.requestSubmit();
  }
}

function updateWelcomeState() {
  const conversation = getActiveConversation();
  const hasVisibleMessages = !!conversation && conversation.messages.some(message => !(message.role === 'assistant' && message.content === 'Bienvenue dans ChatBot Intelligent. Sélectionnez un modèle pour commencer.'));
  els.welcomeScreen.classList.toggle('hidden', hasVisibleMessages);
  els.messageStream.classList.toggle('has-messages', hasVisibleMessages);
}

function getActiveConversation() {
  return state.conversations.find(conversation => conversation.id === state.activeConversationId) || state.conversations[0] || null;
}

function scrollMessagesToBottom() {
  els.messageStream.scrollTop = els.messageStream.scrollHeight;
}

function providerLabel(providerId) {
  if (providerId === 'lm_studio') {
    return 'Local';
  }
  if (providerId === 'ollama') {
    return 'VM';
  }
  return 'système';
}

function setStatus(text, ok) {
  els.globalStatusText.textContent = text;
  els.globalStatusDot.style.background = ok ? '#8ff0a4' : '#ffd166';
}

function formatTime(iso) {
  return new Date(iso).toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit'
  });
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function showError(message) {
  els.errorText.textContent = message;
  els.errorModal.setAttribute('aria-hidden', 'false');
}

function closeErrorModal() {
  els.errorModal.setAttribute('aria-hidden', 'true');
}
