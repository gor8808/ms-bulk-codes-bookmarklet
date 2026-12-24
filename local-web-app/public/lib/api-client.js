(function () {
  async function readJsonResponse(response) {
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.ok === false) {
      throw new Error(body.error || `Запрос завершился с ошибкой ${response.status}`);
    }

    return body;
  }

  async function postJson(url, payload) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return readJsonResponse(response);
  }

  function createRunEventSource(runId, handlers, basePath = '/api/runs') {
    const source = new EventSource(`${basePath}/${encodeURIComponent(runId)}/events`);
    source.onmessage = (event) => {
      const payload = JSON.parse(event.data);
      if (payload.type === 'progress' && handlers.onProgress) {
        handlers.onProgress(payload);
      }

      if (payload.type === 'done' && handlers.onDone) {
        handlers.onDone(payload.result);
        source.close();
      }
    };
    source.onerror = () => {
      if (handlers.onError) {
        handlers.onError(new Error('Соединение с локальным сервером потеряно'));
      }
      source.close();
    };
    return source;
  }

  function createPrintRunEventSource(runId, handlers) {
    const source = new EventSource(`/api/print/runs/${encodeURIComponent(runId)}/events`);
    source.onmessage = (event) => {
      const payload = JSON.parse(event.data);
      if (payload.type === 'progress' && handlers.onProgress) {
        handlers.onProgress(payload);
      }

      if (payload.type === 'done' && handlers.onDone) {
        handlers.onDone(payload.result);
        source.close();
      }
    };
    source.onerror = () => {
      if (handlers.onError) {
        handlers.onError(new Error('Соединение с локальным сервером потеряно'));
      }
      source.close();
    };
    return source;
  }

  window.ApiClient = {
    async loadSettings() {
      const response = await fetch('/api/settings');
      return readJsonResponse(response);
    },

    async saveSettings(settings) {
      return postJson('/api/settings', { settings });
    },

    async getReportConfig() {
      const response = await fetch('/api/report-config');
      return readJsonResponse(response);
    },

    async saveReportConfig(url) {
      return postJson('/api/report-config', { url });
    },

    async fetchOrganizations(settings) {
      return postJson('/api/organizations', { settings });
    },

    async startRun(payload) {
      return postJson('/api/runs', payload);
    },

    async startKizRun(payload) {
      return postJson('/api/shipment/kiz', payload);
    },

    subscribeKizRun(runId, handlers) {
      return createRunEventSource(runId, handlers, '/api/shipment/kiz');
    },

    async stopRun(runId) {
      return postJson(`/api/runs/${encodeURIComponent(runId)}/stop`, {});
    },

    async browserLogin() {
      return postJson('/api/browser/login', {});
    },

    async browserStatus() {
      const response = await fetch('/api/browser/status');
      return readJsonResponse(response);
    },

    async getUpdateStatus() {
      const response = await fetch('/api/update/status', { cache: 'no-store' });
      return readJsonResponse(response);
    },

    async checkForUpdates() {
      return postJson('/api/update/check', {});
    },

    async installUpdate(force) {
      return postJson('/api/update/install', { force: Boolean(force) });
    },

    async validatePrint(payload) {
      return postJson('/api/print/validate', payload);
    },

    async startPrintRun(payload) {
      return postJson('/api/print/run', payload);
    },

    async getPrintRun(runId) {
      const response = await fetch(`/api/print/runs/${encodeURIComponent(runId)}`, { cache: 'no-store' });
      return readJsonResponse(response);
    },

    getPrintDownloadUrl(runId) {
      return `/api/print/runs/${encodeURIComponent(runId)}/download`;
    },

    createRunEventSource,
    createPrintRunEventSource,
  };
}());
