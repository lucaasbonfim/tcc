import api from './api';

const file={headers:{'Content-Type':'application/octet-stream'}};

export const experiment = {
  async get(path, options) { return (await api.get(`/experiment${path}`,options)).data.data; },
  async post(path, data = {}) { return (await api.post(`/experiment${path}`,data)).data.data; },
  importSegments: async (projectId, documentId, content) =>
    (await api.post(`/experiment/projects/${projectId}/documents/${documentId}/segment-sets`,content,file)).data.data,
  importRules: async (projectId, setId, content) =>
    (await api.put(`/experiment/projects/${projectId}/segment-sets/${setId}/rules`,content,file)).data.data,
};
